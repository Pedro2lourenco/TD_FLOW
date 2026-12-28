import { z } from 'zod';
import {
  Ambiente,
  EscopoAtividade,
  StatusAtividade,
  TipoAtividade,
} from '@prisma/client';
import { env } from '../config/env';
import { buildGlpiTicketUrl } from '../services/glpi.service';

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export function calcularDuracaoHorario(
  horaInicio: string,
  horaFim: string
): number | null {
  if (!HHMM_REGEX.test(horaInicio) || !HHMM_REGEX.test(horaFim)) return null;
  const [hIni, mIni] = horaInicio.split(':').map(Number);
  const [hFim, mFim] = horaFim.split(':').map(Number);
  const diffMin = hFim * 60 + mFim - (hIni * 60 + mIni);
  if (diffMin <= 0 || diffMin > 24 * 60) return null;
  return Number((diffMin / 60).toFixed(2));
}

const optionalTrimmed = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null(), z.undefined()])
    .transform((v) => (v && v.length > 0 ? v : null))
    .optional();

export const apontamentoPayloadSchema = z
  .object({
    dataApontamento: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe a data no formato AAAA-MM-DD')
      .refine((val) => {
        const d = new Date(`${val}T12:00:00.000Z`);
        return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
      }, 'Data de calendário inválida'),
    horaInicio: z
      .union([z.string().trim().regex(HHMM_REGEX, 'Hora de início inválida (HH:MM)'), z.literal(''), z.null(), z.undefined()])
      .transform((v) => (v && v.length > 0 ? v : null))
      .optional(),
    horaFim: z
      .union([z.string().trim().regex(HHMM_REGEX, 'Hora de fim inválida (HH:MM)'), z.literal(''), z.null(), z.undefined()])
      .transform((v) => (v && v.length > 0 ? v : null))
      .optional(),
    horas: z.coerce
      .number()
      .positive('Informe uma quantidade de horas maior que zero')
      .max(24, 'O apontamento não pode exceder 24 horas por lançamento')
      .optional(),
    descricao: z
      .string()
      .trim()
      .min(3, 'Informe uma descrição com pelo menos 3 caracteres')
      .max(500, 'Descrição muito longa'),
    tipoApontamento: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .default('Período de Trabalho'),
    autorizadoPor: optionalTrimmed(120),
    justificativa: optionalTrimmed(500),
    comentarioAtividade: optionalTrimmed(2000),
    customStatusId: z
      .union([z.coerce.number().int().positive(), z.null(), z.undefined()])
      .transform((v) => (typeof v === 'number' ? v : null))
      .optional(),
    folderId: z
      .union([z.coerce.number().int().positive(), z.null(), z.undefined()])
      .transform((v) => (typeof v === 'number' ? v : null))
      .optional(),
  })
  .superRefine((data, ctx) => {
    const temInicio = Boolean(data.horaInicio);
    const temFim = Boolean(data.horaFim);
    if (temInicio !== temFim) {
      ctx.addIssue({
        code: 'custom',
        path: [temInicio ? 'horaFim' : 'horaInicio'],
        message: 'Informe tanto a hora de início quanto a hora de fim.',
      });
      return;
    }
    if (data.horaInicio && data.horaFim) {
      const dur = calcularDuracaoHorario(data.horaInicio, data.horaFim);
      if (dur === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['horaFim'],
          message: 'A hora de fim deve ser maior que a hora de início.',
        });
      }
    } else if (data.horas === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['horaInicio'],
        message: 'Informe hora de início/fim ou a quantidade de horas.',
      });
    }

    const ehHoraExtra = /extra/i.test(data.tipoApontamento);
    if (!ehHoraExtra && data.autorizadoPor) {
      ctx.addIssue({
        code: 'custom',
        path: ['autorizadoPor'],
        message: 'Autorizador só deve ser informado para apontamentos de Hora Extra.',
      });
    }
  })
  .transform((data) => {
    const horasCalculadas =
      data.horaInicio && data.horaFim
        ? (calcularDuracaoHorario(data.horaInicio, data.horaFim) as number)
        : (data.horas as number);
    const ehHoraExtra = /extra/i.test(data.tipoApontamento);
    return {
      dataApontamento: data.dataApontamento,
      horaInicio: data.horaInicio ?? null,
      horaFim: data.horaFim ?? null,
      horas: horasCalculadas,
      descricao: data.descricao,
      tipoApontamento: data.tipoApontamento,
      autorizadoPor: ehHoraExtra ? data.autorizadoPor ?? null : null,
      justificativa: data.justificativa ?? null,
      comentarioAtividade: data.comentarioAtividade ?? null,
      customStatusId: data.customStatusId ?? null,
      folderId: data.folderId ?? null,
    };
  });

export type ValidatedApontamentoInput = z.infer<typeof apontamentoPayloadSchema>;

const httpsUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'O link deve ser uma URL válida iniciada por https://' }
  );

const optionalHttpsUrl = z
  .union([httpsUrlSchema, z.literal(''), z.null(), z.undefined()])
  .transform((val) => {
    if (!val || val.trim() === '') return null;
    return val.trim();
  });

// O ID da atividade no Artia sai deste link e a conta de serviço escreve nele:
// só aceitamos links da conta configurada, nunca de outro host.
export function isLinkArtiaDaConta(link: string): boolean {
  try {
    const url = new URL(link);
    if (url.protocol !== 'https:' || !/^app\d*\.artia\.com$/i.test(url.hostname)) {
      return false;
    }
    return !env.ARTIA_ACCOUNT_ID || url.pathname.startsWith(`/a/${env.ARTIA_ACCOUNT_ID}/`);
  } catch {
    return false;
  }
}

const optionalLinkArtia = optionalHttpsUrl.refine(
  (val) => val === null || isLinkArtiaDaConta(val),
  {
    message: env.ARTIA_ACCOUNT_ID
      ? `O Link do Artia deve ser da conta configurada (https://app.artia.com/a/${env.ARTIA_ACCOUNT_ID}/...)`
      : 'O Link do Artia deve começar com https://app.artia.com/',
  }
);

const optionalGlpiTicketId = z
  .union([
    z
      .string()
      .trim()
      .transform((val) => val.replace(/^#/, '').trim())
      .refine((val) => val === '' || /^\d{1,10}$/.test(val), {
        message: 'O ID do chamado GLPI deve conter apenas números (até 10 dígitos).',
      }),
    z.number().int().positive().max(9999999999).transform((n) => String(n)),
    z.null(),
    z.undefined(),
  ])
  .transform((val) => {
    if (val === null || val === undefined) return null;
    const str = String(val).trim();
    return str.length > 0 ? str : null;
  });

export const baseAtividadeSchema = z.object({
  titulo: z
    .string()
    .trim()
    .min(3, 'O título deve ter pelo menos 3 caracteres')
    .max(200, 'O título deve ter no máximo 200 caracteres'),
  descricao: z
    .union([z.string().trim().max(2000), z.null(), z.undefined()])
    .transform((val) => (val && val.length > 0 ? val : null))
    // zod 4: sem .optional() a chave ausente vira obrigatória, mesmo aceitando undefined
    .optional(),
  tipo: z.nativeEnum(TipoAtividade),
  status: z.nativeEnum(StatusAtividade).default(StatusAtividade.ANDAMENTO),
  escopo: z.nativeEnum(EscopoAtividade).default(EscopoAtividade.INDIVIDUAL),
  ambiente: z.union([z.nativeEnum(Ambiente), z.null(), z.undefined()]).optional(),
  linkArtia: optionalLinkArtia.optional(),
  linkGlpi: optionalHttpsUrl.optional(),
  glpiTicketId: optionalGlpiTicketId.optional(),
  linkCommit: optionalHttpsUrl.optional(),
  syncArtiaAtualizado: z.boolean().optional().default(false),
  syncGlpiAtualizado: z.boolean().optional().default(false),
  responsavelId: z.string().uuid().optional(),
  participantesIds: z
    .array(z.string().uuid('ID de participante inválido'))
    .max(30, 'Máximo de 30 participantes por atividade')
    .optional()
    .default([]),
});

export type ValidatedAtividadeInput = {
  titulo: string;
  descricao: string | null;
  tipo: TipoAtividade;
  status: StatusAtividade;
  escopo: EscopoAtividade;
  ambiente: Ambiente | null;
  linkArtia: string | null;
  linkGlpi: string | null;
  glpiTicketId: string | null;
  linkCommit: string | null;
  syncArtiaAtualizado: boolean;
  syncGlpiAtualizado: boolean;
  responsavelId?: string;
  participantesIds: string[];
};

export function validateAndNormalizeAtividade(
  raw: unknown
):
  | { success: true; data: ValidatedAtividadeInput }
  | { success: false; error: string; fieldErrors?: Record<string, string[]> } {
  const parsed = baseAtividadeSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      success: false,
      error: 'Dados da atividade inválidos.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const input = parsed.data;
  const glpiTicketId = input.glpiTicketId ?? null;
  let linkGlpiFinal = input.linkGlpi ?? null;

  if (glpiTicketId && !linkGlpiFinal) {
    const generatedUrl = buildGlpiTicketUrl(glpiTicketId);
    if (!generatedUrl) {
      return {
        success: false,
        error:
          'Não foi possível montar o Link do GLPI a partir do ID informado (GLPI_WEB_URL não configurado com https:// no servidor).',
        fieldErrors: {
          glpiTicketId: ['GLPI_WEB_URL não configurado com https:// no servidor.'],
        },
      };
    }
    linkGlpiFinal = generatedUrl;
  }

  // Normalização e regras de negócio por tipo de atividade
  switch (input.tipo) {
    case TipoAtividade.PROJETO: {
      if (!input.ambiente) {
        return {
          success: false,
          error: 'Atividades do tipo Projeto exigem a seleção de Ambiente (Validação ou Produção).',
          fieldErrors: { ambiente: ['Selecione Validação ou Produção'] },
        };
      }
      if (
        input.status === StatusAtividade.CONCLUIDO &&
        !input.linkCommit
      ) {
        return {
          success: false,
          error:
            'Regra de negócio: não é permitido alterar o status de um Projeto para Concluído sem informar o Link do Commit.',
          fieldErrors: {
            linkCommit: ['Link do Commit é obrigatório para concluir um Projeto'],
          },
        };
      }
      return {
        success: true,
        data: {
          titulo: input.titulo,
          descricao: input.descricao ?? null,
          tipo: input.tipo,
          status: input.status,
          escopo: input.escopo,
          ambiente: input.ambiente,
          linkArtia: input.linkArtia ?? null,
          linkGlpi: linkGlpiFinal,
          glpiTicketId,
          linkCommit: input.linkCommit ?? null,
          syncArtiaAtualizado: false,
          syncGlpiAtualizado: false,
          responsavelId: input.responsavelId,
          participantesIds: Array.from(new Set(input.participantesIds)),
        },
      };
    }

    case TipoAtividade.PAINEL: {
      if (!input.ambiente) {
        return {
          success: false,
          error: 'Atividades do tipo Painel exigem a seleção de Ambiente (Validação ou Produção).',
          fieldErrors: { ambiente: ['Selecione Validação ou Produção'] },
        };
      }
      return {
        success: true,
        data: {
          titulo: input.titulo,
          descricao: input.descricao ?? null,
          tipo: input.tipo,
          status: input.status,
          escopo: input.escopo,
          ambiente: input.ambiente,
          linkArtia: input.linkArtia ?? null,
          linkGlpi: linkGlpiFinal,
          glpiTicketId,
          linkCommit: null,
          syncArtiaAtualizado: Boolean(input.syncArtiaAtualizado),
          syncGlpiAtualizado: Boolean(input.syncGlpiAtualizado),
          responsavelId: input.responsavelId,
          participantesIds: Array.from(new Set(input.participantesIds)),
        },
      };
    }

    case TipoAtividade.TRANSFORMACAO_DIGITAL: {
      return {
        success: true,
        data: {
          titulo: input.titulo,
          descricao: input.descricao ?? null,
          tipo: input.tipo,
          status: input.status,
          escopo: input.escopo,
          ambiente: null,
          linkArtia: input.linkArtia ?? null,
          linkGlpi: linkGlpiFinal,
          glpiTicketId,
          linkCommit: null,
          syncArtiaAtualizado: false,
          syncGlpiAtualizado: false,
          responsavelId: input.responsavelId,
          participantesIds: Array.from(new Set(input.participantesIds)),
        },
      };
    }

    case TipoAtividade.CONTATO_GLPI: {
      return {
        success: true,
        data: {
          titulo: input.titulo,
          descricao: input.descricao ?? null,
          tipo: input.tipo,
          status: input.status,
          escopo: input.escopo,
          ambiente: null,
          linkArtia: null,
          linkGlpi: linkGlpiFinal,
          glpiTicketId,
          linkCommit: null,
          syncArtiaAtualizado: false,
          syncGlpiAtualizado: false,
          responsavelId: input.responsavelId,
          participantesIds: Array.from(new Set(input.participantesIds)),
        },
      };
    }
  }
}
