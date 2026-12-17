import { z } from 'zod';
import { Ambiente, StatusAtividade, TipoAtividade } from '@prisma/client';
import { env } from '../config/env';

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
    if (url.protocol !== 'https:' || url.hostname !== 'app.artia.com') return false;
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
  ambiente: z.union([z.nativeEnum(Ambiente), z.null(), z.undefined()]).optional(),
  linkArtia: optionalLinkArtia.optional(),
  linkGlpi: optionalHttpsUrl.optional(),
  linkCommit: optionalHttpsUrl.optional(),
  syncArtiaAtualizado: z.boolean().optional().default(false),
  syncGlpiAtualizado: z.boolean().optional().default(false),
  responsavelId: z.string().uuid().optional(),
});

export type ValidatedAtividadeInput = {
  titulo: string;
  descricao: string | null;
  tipo: TipoAtividade;
  status: StatusAtividade;
  ambiente: Ambiente | null;
  linkArtia: string | null;
  linkGlpi: string | null;
  linkCommit: string | null;
  syncArtiaAtualizado: boolean;
  syncGlpiAtualizado: boolean;
  responsavelId?: string;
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
          ambiente: input.ambiente,
          linkArtia: input.linkArtia ?? null,
          linkGlpi: input.linkGlpi ?? null,
          linkCommit: input.linkCommit ?? null,
          syncArtiaAtualizado: false,
          syncGlpiAtualizado: false,
          responsavelId: input.responsavelId,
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
          ambiente: input.ambiente,
          linkArtia: input.linkArtia ?? null,
          linkGlpi: input.linkGlpi ?? null,
          linkCommit: null,
          syncArtiaAtualizado: Boolean(input.syncArtiaAtualizado),
          syncGlpiAtualizado: Boolean(input.syncGlpiAtualizado),
          responsavelId: input.responsavelId,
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
          ambiente: null,
          linkArtia: input.linkArtia ?? null,
          linkGlpi: input.linkGlpi ?? null,
          linkCommit: null,
          syncArtiaAtualizado: false,
          syncGlpiAtualizado: false,
          responsavelId: input.responsavelId,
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
          ambiente: null,
          linkArtia: null,
          linkGlpi: input.linkGlpi ?? null,
          linkCommit: null,
          syncArtiaAtualizado: false,
          syncGlpiAtualizado: false,
          responsavelId: input.responsavelId,
        },
      };
    }
  }
}
