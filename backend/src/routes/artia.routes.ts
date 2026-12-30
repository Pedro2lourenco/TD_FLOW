import { Router } from 'express';
import {
  AcaoLog,
  Ambiente,
  Perfil,
  StatusAtividade,
  StatusSyncArtia,
  TipoAtividade,
} from '@prisma/client';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { asyncHandler, isValidUuid } from '../lib/asyncHandler';
import { sanitizeString } from '../lib/sanitize';
import { authenticate, requireRole } from '../middleware/auth';
import {
  ARTIA_READ_ONLY_MSG,
  alterarStatusAtividadeArtia,
  apagarApontamentoNoArtia,
  apagarComentarioAtividadeArtia,
  apontarHorasDiretoNoArtia,
  atualizarApontamentoNoArtia,
  buildArtiaActivityUrl,
  buscarApontamentoArtiaPorId,
  buscarAtividadesArtia,
  comentarAtividadeArtia,
  extrairIdAtividadeArtia,
  listarApontamentosAtividadeArtia,
  listarApontamentosContaArtia,
  listarAtividadesConcluidasArtia,
  listarAtividadesEquipeArtia,
  listarAtividadesPendentesArtia,
  listarComentariosAtividadeArtia,
  listarHorasSprintsArtia,
  listarPastasArtia,
  listarUsuariosNotificaveisAtividadeArtia,
  mapArtiaStatusToLocal,
  obterMetadadosArtia,
  resolverUsuarioArtia,
  verificarAcessoAtividadeArtia,
} from '../services/artia.service';
import { getGlpiWebBaseUrl } from '../services/glpi.service';
import { emitRealtimeEvent } from '../lib/realtime';
import { registrarLog } from '../services/audit.service';
import {
  apontamentoPayloadSchema,
  validateAndNormalizeAtividade,
} from '../validators/atividade.validator';

const router = Router();

export function mesAnoAtualSaoPaulo(agora = new Date()): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    month: '2-digit',
    year: 'numeric',
  }).format(agora);
}

const importarArtiaSchema = z.object({
  artiaActivityId: z
    .string()
    .trim()
    .regex(/^\d+$/, 'ID da atividade no Artia deve ser numérico.'),
  folderId: z.coerce.number().int().positive().nullable().optional(),
  titulo: z.string().trim().min(3, 'Título deve ter pelo menos 3 caracteres').max(200),
  descricao: z.string().trim().max(4000).nullable().optional(),
  tipo: z.nativeEnum(TipoAtividade).default(TipoAtividade.TRANSFORMACAO_DIGITAL),
  status: z.nativeEnum(StatusAtividade).default(StatusAtividade.ANDAMENTO),
  ambiente: z.nativeEnum(Ambiente).nullable().optional(),
  responsavelId: z.string().uuid().optional(),
});

const comentarioArtiaSchema = z.object({
  comentario: z
    .string()
    .trim()
    .min(1, 'Informe o texto do comentário.')
    .max(2000, 'Comentário muito longo (máximo 2000 caracteres).'),
  notificarUserIds: z
    .array(z.coerce.number().int().positive('ID de usuário para notificação inválido.'))
    .max(30, 'Máximo de 30 usuários notificados por comentário.')
    .optional()
    .default([]),
});

const statusArtiaSchema = z.object({
  customStatusId: z.coerce.number().int().positive('Status Artia inválido.'),
  folderId: z
    .union([z.coerce.number().int().positive(), z.null(), z.undefined()])
    .transform((v) => (typeof v === 'number' ? v : null))
    .optional(),
});

async function buscarAtividadeLocalVinculada(
  activityId: string,
  user: { id: string; perfil: Perfil }
) {
  const locais = await prisma.atividade.findMany({
    where: { linkArtia: { contains: `/activities/${activityId}` } },
    select: {
      id: true,
      tipo: true,
      status: true,
      linkArtia: true,
      linkCommit: true,
      responsavelId: true,
      participantes: { select: { usuarioId: true } },
    },
  });
  return locais.find(
    (a) =>
      a.linkArtia &&
      extrairIdAtividadeArtia(a.linkArtia) === activityId &&
      (user.perfil === Perfil.TECH_LEAD ||
        a.responsavelId === user.id ||
        (a.participantes ?? []).some((p) => p.usuarioId === user.id))
  );
}

async function espelharStatusArtiaNaAtividadeLocal(params: {
  localMatch: {
    id: string;
    tipo: TipoAtividade;
    status: StatusAtividade;
    linkCommit: string | null;
  };
  usuarioId: string;
  artiaActivityId: string;
  statusName: string;
  closesActivity: boolean;
  customStatusId: number | null;
}): Promise<{ statusLocal: StatusAtividade; aviso: string | null }> {
  const { localMatch, usuarioId, artiaActivityId, statusName, closesActivity, customStatusId } =
    params;
  const novoStatusLocal = mapArtiaStatusToLocal(statusName, closesActivity) as StatusAtividade;
  const agora = new Date();

  if (novoStatusLocal !== localMatch.status) {
    if (
      localMatch.tipo === TipoAtividade.PROJETO &&
      novoStatusLocal === StatusAtividade.CONCLUIDO &&
      !localMatch.linkCommit
    ) {
      await prisma.$transaction(async (tx) => {
        await tx.atividade.update({
          where: { id: localMatch.id },
          data: {
            artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
            artiaLastSyncAt: agora,
            artiaSyncError: null,
          },
        });
        await registrarLog(
          {
            atividadeId: localMatch.id,
            usuarioId,
            acao: AcaoLog.ATUALIZACAO,
            valorAnterior: { status: localMatch.status },
            valorNovo: {
              origem: 'ARTIA_STATUS',
              artiaActivityId,
              artiaStatusName: statusName,
              customStatusId,
              bloqueioLocal: 'PROJETO_SEM_COMMIT',
            },
          },
          tx
        );
      });
      return {
        statusLocal: localMatch.status,
        aviso:
          'Status atualizado no Artia, mas no FlowSync o Projeto exige Link do Commit para marcar como Concluído.',
      };
    }

    await prisma.$transaction(async (tx) => {
      await tx.atividade.update({
        where: { id: localMatch.id },
        data: {
          status: novoStatusLocal,
          artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
          artiaLastSyncAt: agora,
          artiaSyncError: null,
          ultimaAtualizacaoPorId: usuarioId,
          ultimaAtualizacaoEm: agora,
        },
      });
      await registrarLog(
        {
          atividadeId: localMatch.id,
          usuarioId,
          acao: AcaoLog.MUDANCA_STATUS,
          valorAnterior: { status: localMatch.status },
          valorNovo: {
            status: novoStatusLocal,
            origem: 'ARTIA_STATUS',
            artiaActivityId,
            artiaStatusName: statusName,
            customStatusId,
          },
        },
        tx
      );
    });
    return { statusLocal: novoStatusLocal, aviso: null };
  }

  await prisma.$transaction(async (tx) => {
    await tx.atividade.update({
      where: { id: localMatch.id },
      data: {
        artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
        artiaLastSyncAt: agora,
        artiaSyncError: null,
      },
    });
    await registrarLog(
      {
        atividadeId: localMatch.id,
        usuarioId,
        acao: AcaoLog.ATUALIZACAO,
        valorAnterior: null,
        valorNovo: {
          origem: 'ARTIA_STATUS',
          artiaActivityId,
          artiaStatusName: statusName,
          customStatusId,
        },
      },
      tx
    );
  });
  return { statusLocal: localMatch.status, aviso: null };
}

function coletarDestinatariosLocal(
  userId: string,
  localMatch?: {
    responsavelId: string;
    participantes?: Array<{ usuarioId: string }>;
  }
): string[] {
  return Array.from(
    new Set([
      userId,
      ...(localMatch
        ? [
            localMatch.responsavelId,
            ...(localMatch.participantes ?? []).map((p) => p.usuarioId),
          ]
        : []),
    ])
  );
}

// Todas as rotas de integração do Artia exigem autenticação; escrita/importação continua bloqueada para TV
router.use(authenticate);

// GET /api/artia/contexto — registro do usuário logado no Artia + atividades + metadados (somente leitura)
router.get(
  '/contexto',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD, Perfil.TV),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const forceRefresh = req.query.refresh === '1';

    try {
      const [meta, pendentes] = await Promise.all([
        obterMetadadosArtia(forceRefresh),
        user.perfil === Perfil.TV
          ? Promise.resolve({
              artiaUserNome: null,
              artiaUser: null,
              accountId: Number.parseInt(env.ARTIA_ACCOUNT_ID, 10) || 0,
              atividades: [],
            })
          : listarAtividadesPendentesArtia(
              {
                email: user.email,
                nome: user.nome,
              },
              forceRefresh
            ),
      ]);

      res.json({
        accountId: meta.accountId,
        readOnly: meta.readOnly,
        glpiWebUrl: getGlpiWebBaseUrl(),
        artiaUser: pendentes.artiaUser,
        customStatuses: meta.customStatuses,
        timeEntryFields: meta.timeEntryFields,
        atividades: pendentes.atividades,
      });
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar o contexto do Artia.';
      res.status(502).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// GET /api/artia/pastas — pastas abertas no Artia (somente TECH_LEAD cria novas atividades no Artia)
router.get(
  '/pastas',
  requireRole(Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const busca = typeof req.query.busca === 'string' ? req.query.busca.trim() : '';
    const forceRefresh = req.query.refresh === '1';
    try {
      const pastas = await listarPastasArtia(busca, forceRefresh);
      res.json({ pastas });
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível listar as pastas do Artia.';
      res.status(502).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// GET /api/artia/apontamentos — listagem geral paginada de apontamentos no Artia
// COLABORADOR vê estritamente os seus; TECH_LEAD pode filtrar por ?usuarioId=<uuid> ou ver toda a conta
router.get(
  '/apontamentos',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const dataInicio =
      typeof req.query.dataInicio === 'string' && req.query.dataInicio.trim()
        ? req.query.dataInicio.trim()
        : null;
    const dataFim =
      typeof req.query.dataFim === 'string' && req.query.dataFim.trim()
        ? req.query.dataFim.trim()
        : null;

    const isIsoDate = (val: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
      const d = new Date(`${val}T12:00:00.000Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
    };

    if ((dataInicio && !dataFim) || (!dataInicio && dataFim)) {
      res.status(400).json({
        error: 'Informe tanto dataInicio quanto dataFim (AAAA-MM-DD) para filtrar por período.',
      });
      return;
    }
    if (dataInicio && dataFim) {
      if (!isIsoDate(dataInicio) || !isIsoDate(dataFim)) {
        res.status(400).json({ error: 'Datas inválidas. Use o formato AAAA-MM-DD.' });
        return;
      }
      if (dataInicio > dataFim) {
        res.status(400).json({ error: 'dataInicio não pode ser maior que dataFim.' });
        return;
      }
    }

    let activityId: number | null = null;
    if (typeof req.query.activityId === 'string' && req.query.activityId.trim()) {
      const rawAct = req.query.activityId.trim();
      if (!/^\d+$/.test(rawAct)) {
        res.status(400).json({ error: 'Parâmetro activityId deve ser numérico.' });
        return;
      }
      activityId = Number.parseInt(rawAct, 10);
    }

    const pageRaw =
      typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1;
    const page = Number.isInteger(pageRaw) && pageRaw >= 1 && pageRaw <= 100 ? pageRaw : 1;

    try {
      let filterArtiaUserId: number | null = null;

      if (user.perfil === Perfil.COLABORADOR) {
        const artiaUser = await resolverUsuarioArtia({
          email: user.email,
          nome: user.nome,
        });
        if (!artiaUser) {
          res.json({
            apontamentos: [],
            totalCount: 0,
            page: 1,
            totalPages: 1,
            totalHorasPagina: 0,
          });
          return;
        }
        filterArtiaUserId = artiaUser.userId;
      } else if (
        typeof req.query.usuarioId === 'string' &&
        req.query.usuarioId.trim()
      ) {
        const requestedId = req.query.usuarioId.trim();
        if (!isValidUuid(requestedId)) {
          res.status(400).json({ error: 'Parâmetro usuarioId inválido.' });
          return;
        }
        const alvo = await prisma.usuario.findUnique({
          where: { id: requestedId },
          select: { id: true, nome: true, email: true, ativo: true, perfil: true },
        });
        if (!alvo || !alvo.ativo || alvo.perfil === Perfil.TV) {
          res.status(404).json({ error: 'Colaborador não encontrado ou inativo.' });
          return;
        }
        const artiaAlvo = await resolverUsuarioArtia({
          email: alvo.email,
          nome: alvo.nome,
        });
        if (!artiaAlvo) {
          res.json({
            apontamentos: [],
            totalCount: 0,
            page: 1,
            totalPages: 1,
            totalHorasPagina: 0,
          });
          return;
        }
        filterArtiaUserId = artiaAlvo.userId;
      }

      const resultado = await listarApontamentosContaArtia({
        page,
        dataInicio,
        dataFim,
        activityId,
        filterArtiaUserId,
      });
      res.json(resultado);
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível listar os apontamentos de horas no Artia.';
      res.status(502).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// PATCH /api/artia/apontamentos/:timeEntryId — modificar apontamento no Artia (+ espelho local)
router.patch(
  '/apontamentos/:timeEntryId',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const timeEntryId = String(req.params.timeEntryId);
    if (!/^\d+$/.test(timeEntryId)) {
      res.status(400).json({ error: 'ID do apontamento no Artia deve ser numérico.' });
      return;
    }

    const parsed = apontamentoPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Dados de apontamento inválidos.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    if (env.ARTIA_READ_ONLY) {
      res.status(409).json({ error: ARTIA_READ_ONLY_MSG });
      return;
    }

    const user = req.user!;
    let existente: Awaited<ReturnType<typeof buscarApontamentoArtiaPorId>>;
    try {
      existente = await buscarApontamentoArtiaPorId(timeEntryId);
    } catch (err) {
      const msg =
        user.perfil === Perfil.COLABORADOR
          ? 'Não foi possível confirmar no Artia que este apontamento pertence a você. Tente novamente.'
          : sanitizeString(
              err instanceof Error ? err.message : 'Falha ao consultar apontamento no Artia.'
            );
      res.status(user.perfil === Perfil.COLABORADOR ? 403 : 502).json({ error: msg });
      return;
    }

    if (!existente) {
      res.status(404).json({ error: 'Apontamento não encontrado no Artia.' });
      return;
    }

    if (user.perfil === Perfil.COLABORADOR) {
      const artiaUser = await resolverUsuarioArtia({
        email: user.email,
        nome: user.nome,
      }).catch(() => null);
      if (!artiaUser || existente.userId !== artiaUser.userId) {
        res.status(403).json({
          error: 'Você só pode modificar seus próprios apontamentos de horas.',
        });
        return;
      }
    }

    try {
      const atualizado = await atualizarApontamentoNoArtia({
        timeEntryId,
        ator: { nome: user.nome, email: user.email },
        dataApontamento: parsed.data.dataApontamento,
        horaInicio: parsed.data.horaInicio,
        horas: parsed.data.horas,
        descricao: parsed.data.descricao,
        tipoApontamento: parsed.data.tipoApontamento,
        autorizadoPor: parsed.data.autorizadoPor,
        justificativa: parsed.data.justificativa,
      });

      const localApont = await prisma.apontamentoHoras.findFirst({
        where: { artiaTimeEntryId: timeEntryId },
      });
      const localMatch =
        existente.activityId > 0
          ? await buscarAtividadeLocalVinculada(String(existente.activityId), user)
          : undefined;

      if (localApont || localMatch) {
        const agora = new Date();
        await prisma.$transaction(async (tx) => {
          if (localApont) {
            await tx.apontamentoHoras.update({
              where: { id: localApont.id },
              data: {
                horas: parsed.data.horas,
                dataApontamento: new Date(`${parsed.data.dataApontamento}T12:00:00.000Z`),
                horaInicio: parsed.data.horaInicio,
                horaFim: parsed.data.horaFim,
                tipoApontamento: parsed.data.tipoApontamento,
                autorizadoPor: parsed.data.autorizadoPor,
                justificativa: parsed.data.justificativa,
                descricao: parsed.data.descricao,
                artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
                artiaLastSyncAt: agora,
                artiaSyncError: null,
              },
            });
          }
          const atividadeIdLog = localApont?.atividadeId ?? localMatch?.id;
          if (atividadeIdLog) {
            await registrarLog(
              {
                atividadeId: atividadeIdLog,
                usuarioId: user.id,
                acao: AcaoLog.APONTAMENTO_HORAS_ARTIA,
                valorAnterior: {
                  artiaTimeEntryId: timeEntryId,
                  data: existente.dateAt,
                  horaInicio: existente.startTime,
                  horaFim: existente.endTime,
                  horas: existente.duration,
                  tipoApontamento: existente.tipoApontamento,
                  autorizadoPor: existente.autorizadoPor,
                  descricao: existente.observation,
                },
                valorNovo: {
                  origem: 'EDICAO_APONTAMENTO_ARTIA',
                  artiaTimeEntryId: timeEntryId,
                  data: parsed.data.dataApontamento,
                  horaInicio: parsed.data.horaInicio,
                  horaFim: parsed.data.horaFim,
                  horas: parsed.data.horas,
                  tipoApontamento: parsed.data.tipoApontamento,
                  autorizadoPor: parsed.data.autorizadoPor,
                  descricao: parsed.data.descricao,
                },
              },
              tx
            );
          }
        });
      }

      emitRealtimeEvent({
        tipo: 'apontamento_criado',
        atividadeId: localApont?.atividadeId ?? localMatch?.id,
        artiaActivityId: existente.activityId > 0 ? String(existente.activityId) : undefined,
        destinatariosIds: coletarDestinatariosLocal(user.id, localMatch),
        origemUsuarioId: user.id,
      });

      res.json({ sucesso: true, apontamento: atualizado });
    } catch (err) {
      const statusCode =
        typeof (err as { statusCode?: number }).statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : err instanceof Error && /inválid|não está na lista|só pode ser informado/i.test(err.message)
            ? 400
            : 502;
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível atualizar o apontamento no Artia.';
      res.status(statusCode).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// DELETE /api/artia/apontamentos/:timeEntryId — apagar apontamento no Artia (+ espelho local)
router.delete(
  '/apontamentos/:timeEntryId',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const timeEntryId = String(req.params.timeEntryId);
    if (!/^\d+$/.test(timeEntryId)) {
      res.status(400).json({ error: 'ID do apontamento no Artia deve ser numérico.' });
      return;
    }

    if (env.ARTIA_READ_ONLY) {
      res.status(409).json({ error: ARTIA_READ_ONLY_MSG });
      return;
    }

    const user = req.user!;
    let existente: Awaited<ReturnType<typeof buscarApontamentoArtiaPorId>>;
    try {
      existente = await buscarApontamentoArtiaPorId(timeEntryId);
    } catch (err) {
      const msg =
        user.perfil === Perfil.COLABORADOR
          ? 'Não foi possível confirmar no Artia que este apontamento pertence a você. Tente novamente.'
          : sanitizeString(
              err instanceof Error ? err.message : 'Falha ao consultar apontamento no Artia.'
            );
      res.status(user.perfil === Perfil.COLABORADOR ? 403 : 502).json({ error: msg });
      return;
    }

    if (!existente) {
      res.status(404).json({ error: 'Apontamento não encontrado no Artia.' });
      return;
    }

    if (user.perfil === Perfil.COLABORADOR) {
      const artiaUser = await resolverUsuarioArtia({
        email: user.email,
        nome: user.nome,
      }).catch(() => null);
      if (!artiaUser || existente.userId !== artiaUser.userId) {
        res.status(403).json({
          error: 'Você só pode apagar seus próprios apontamentos de horas.',
        });
        return;
      }
    }

    try {
      const result = await apagarApontamentoNoArtia({ timeEntryId });

      const localApont = await prisma.apontamentoHoras.findFirst({
        where: { artiaTimeEntryId: timeEntryId },
      });
      const localMatch =
        existente.activityId > 0
          ? await buscarAtividadeLocalVinculada(String(existente.activityId), user)
          : undefined;

      if (localApont || localMatch) {
        await prisma.$transaction(async (tx) => {
          if (localApont) {
            await tx.apontamentoHoras.delete({ where: { id: localApont.id } });
          }
          const atividadeIdLog = localApont?.atividadeId ?? localMatch?.id;
          if (atividadeIdLog) {
            await registrarLog(
              {
                atividadeId: atividadeIdLog,
                usuarioId: user.id,
                acao: AcaoLog.APONTAMENTO_HORAS_ARTIA,
                valorAnterior: {
                  artiaTimeEntryId: timeEntryId,
                  data: existente.dateAt,
                  horaInicio: existente.startTime,
                  horaFim: existente.endTime,
                  horas: existente.duration,
                  tipoApontamento: existente.tipoApontamento,
                  autorizadoPor: existente.autorizadoPor,
                  descricao: existente.observation,
                },
                valorNovo: {
                  origem: 'EXCLUSAO_APONTAMENTO_ARTIA',
                  artiaTimeEntryId: timeEntryId,
                  excluido: true,
                },
              },
              tx
            );
          }
        });
      }

      emitRealtimeEvent({
        tipo: 'artia_atualizado',
        atividadeId: localApont?.atividadeId ?? localMatch?.id,
        artiaActivityId: existente.activityId > 0 ? String(existente.activityId) : undefined,
        destinatariosIds: coletarDestinatariosLocal(user.id, localMatch),
        origemUsuarioId: user.id,
      });

      res.json({ sucesso: true, deletedId: result.deletedId });
    } catch (err) {
      const statusCode =
        typeof (err as { statusCode?: number }).statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 502;
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível apagar o apontamento no Artia.';
      res.status(statusCode).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// GET /api/artia/atividades/:activityId/apontamentos — histórico ao vivo do Artia para a atividade
router.get(
  '/atividades/:activityId/apontamentos',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const activityId = String(req.params.activityId);
    if (!/^\d+$/.test(activityId)) {
      res.status(400).json({ error: 'ID da atividade no Artia deve ser numérico.' });
      return;
    }

    const user = req.user!;
    const accountId = Number.parseInt(env.ARTIA_ACCOUNT_ID, 10);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      res.status(500).json({ error: 'ARTIA_ACCOUNT_ID não configurado no backend.' });
      return;
    }

    const linkArtia = buildArtiaActivityUrl(accountId, activityId);
    const erroAcesso = await verificarAcessoAtividadeArtia(user, linkArtia, {
      permitirConcluidas: true,
    });
    if (erroAcesso) {
      res.status(403).json({ error: erroAcesso });
      return;
    }

    try {
      let filterArtiaUserId: number | null = null;
      if (user.perfil === Perfil.COLABORADOR) {
        const artiaUser = await resolverUsuarioArtia({
          email: user.email,
          nome: user.nome,
        });
        if (!artiaUser) {
          res.json({ apontamentos: [] });
          return;
        }
        filterArtiaUserId = artiaUser.userId;
      }
      const apontamentos = await listarApontamentosAtividadeArtia(activityId, {
        filterArtiaUserId,
      });
      res.json({ apontamentos });
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar os apontamentos desta atividade no Artia.';
      res.status(502).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// POST /api/artia/atividades/:activityId/apontamentos — apontamento direto no Artia (+ comentário/status opcionais)
router.post(
  '/atividades/:activityId/apontamentos',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const activityId = String(req.params.activityId);
    if (!/^\d+$/.test(activityId)) {
      res.status(400).json({ error: 'ID da atividade no Artia deve ser numérico.' });
      return;
    }

    const parsed = apontamentoPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Dados de apontamento inválidos.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    if (env.ARTIA_READ_ONLY) {
      res.status(409).json({ error: ARTIA_READ_ONLY_MSG });
      return;
    }

    const user = req.user!;
    const accountId = Number.parseInt(env.ARTIA_ACCOUNT_ID, 10);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      res.status(500).json({ error: 'ARTIA_ACCOUNT_ID não configurado no backend.' });
      return;
    }

    const linkArtia = buildArtiaActivityUrl(accountId, activityId, parsed.data.folderId);
    const erroAcesso = await verificarAcessoAtividadeArtia(user, linkArtia, {
      permitirConcluidas: true,
    });
    if (erroAcesso) {
      res.status(403).json({ error: erroAcesso });
      return;
    }

    try {
      const resultado = await apontarHorasDiretoNoArtia({
        usuario: { id: user.id, nome: user.nome, email: user.email },
        artiaActivityId: activityId,
        folderId: parsed.data.folderId,
        dataApontamento: parsed.data.dataApontamento,
        horaInicio: parsed.data.horaInicio,
        horaFim: parsed.data.horaFim,
        horas: parsed.data.horas,
        descricao: parsed.data.descricao,
        tipoApontamento: parsed.data.tipoApontamento,
        autorizadoPor: parsed.data.autorizadoPor,
        justificativa: parsed.data.justificativa,
        comentarioAtividade: parsed.data.comentarioAtividade,
        customStatusId: parsed.data.customStatusId,
      });

      // Se a atividade também existe no banco local, espelha o apontamento, status (se alterado) e grava auditoria imutável
      const localMatch = await buscarAtividadeLocalVinculada(activityId, user);
      if (localMatch) {
        const agora = new Date();
        await prisma.$transaction(async (tx) => {
          const apLocal = await tx.apontamentoHoras.create({
            data: {
              atividadeId: localMatch.id,
              usuarioId: user.id,
              horas: parsed.data.horas,
              dataApontamento: new Date(`${parsed.data.dataApontamento}T12:00:00.000Z`),
              horaInicio: parsed.data.horaInicio,
              horaFim: parsed.data.horaFim,
              tipoApontamento: parsed.data.tipoApontamento,
              autorizadoPor: parsed.data.autorizadoPor,
              justificativa: parsed.data.justificativa,
              descricao: parsed.data.descricao,
              artiaTimeEntryId: resultado.artiaTimeEntryId,
              artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
              artiaLastSyncAt: agora,
            },
          });
          await registrarLog(
            {
              atividadeId: localMatch.id,
              usuarioId: user.id,
              acao: AcaoLog.APONTAMENTO_HORAS_ARTIA,
              valorAnterior: null,
              valorNovo: {
                origem: 'ARTIA_DIRETO',
                apontamentoId: apLocal.id,
                artiaTimeEntryId: resultado.artiaTimeEntryId,
                artiaActivityId: activityId,
                horas: parsed.data.horas,
                horaInicio: parsed.data.horaInicio,
                horaFim: parsed.data.horaFim,
                tipoApontamento: parsed.data.tipoApontamento,
                autorizadoPor: parsed.data.autorizadoPor,
                commentId: resultado.commentId,
                statusAtualizado: resultado.statusAtualizado,
              },
            },
            tx
          );
        });

        if (resultado.statusAtualizado) {
          const espelho = await espelharStatusArtiaNaAtividadeLocal({
            localMatch,
            usuarioId: user.id,
            artiaActivityId: activityId,
            statusName: resultado.statusAtualizado,
            closesActivity: Boolean(resultado.statusClosesActivity),
            customStatusId: parsed.data.customStatusId,
          });
          if (espelho.aviso) {
            resultado.avisos.push(espelho.aviso);
          }
        }
      }

      emitRealtimeEvent({
        tipo: 'apontamento_criado',
        atividadeId: localMatch?.id,
        artiaActivityId: activityId,
        destinatariosIds: coletarDestinatariosLocal(user.id, localMatch),
        origemUsuarioId: user.id,
      });

      res.status(201).json({
        sucessoArtia: true,
        ...resultado,
      });
    } catch (err) {
      const statusCode =
        typeof (err as { statusCode?: number }).statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : err instanceof Error && /inválid|não está na lista/i.test(err.message)
            ? 400
            : 502;
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível registrar o apontamento de horas no Artia.';
      res.status(statusCode).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// GET /api/artia/atividades/:activityId/comentarios — listar comentários da atividade no Artia (somente leitura)
router.get(
  '/atividades/:activityId/comentarios',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const activityId = String(req.params.activityId);
    if (!/^\d+$/.test(activityId)) {
      res.status(400).json({ error: 'ID da atividade no Artia deve ser numérico.' });
      return;
    }

    const user = req.user!;
    const accountId = Number.parseInt(env.ARTIA_ACCOUNT_ID, 10);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      res.status(500).json({ error: 'ARTIA_ACCOUNT_ID não configurado no backend.' });
      return;
    }

    const linkArtia = buildArtiaActivityUrl(accountId, activityId);
    const erroAcesso = await verificarAcessoAtividadeArtia(user, linkArtia, {
      permitirConcluidas: true,
    });
    if (erroAcesso) {
      res.status(403).json({ error: erroAcesso });
      return;
    }

    try {
      const artiaUser = await resolverUsuarioArtia({
        email: user.email,
        nome: user.nome,
      }).catch(() => null);
      const [resultado, usuariosNotificaveis] = await Promise.all([
        listarComentariosAtividadeArtia(activityId, {
          currentArtiaUserId: artiaUser?.userId ?? null,
        }),
        listarUsuariosNotificaveisAtividadeArtia(
          activityId,
          artiaUser?.userId ?? null
        ).catch(() => []),
      ]);
      res.json({
        ...resultado,
        usuariosNotificaveis,
      });
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar os comentários desta atividade no Artia.';
      res.status(502).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// POST /api/artia/atividades/:activityId/comentarios — adicionar comentário direto no Artia (com menção/notificação opcional)
router.post(
  '/atividades/:activityId/comentarios',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const activityId = String(req.params.activityId);
    if (!/^\d+$/.test(activityId)) {
      res.status(400).json({ error: 'ID da atividade no Artia deve ser numérico.' });
      return;
    }

    const parsed = comentarioArtiaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Comentário inválido.',
      });
      return;
    }

    if (env.ARTIA_READ_ONLY) {
      res.status(409).json({ error: ARTIA_READ_ONLY_MSG });
      return;
    }

    const user = req.user!;
    const accountId = Number.parseInt(env.ARTIA_ACCOUNT_ID, 10);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      res.status(500).json({ error: 'ARTIA_ACCOUNT_ID não configurado no backend.' });
      return;
    }

    const linkArtia = buildArtiaActivityUrl(accountId, activityId);
    const erroAcesso = await verificarAcessoAtividadeArtia(user, linkArtia, {
      permitirConcluidas: true,
    });
    if (erroAcesso) {
      res.status(403).json({ error: erroAcesso });
      return;
    }

    try {
      const result = await comentarAtividadeArtia({
        artiaActivityId: activityId,
        comentario: parsed.data.comentario,
        ator: { nome: user.nome, email: user.email },
        notificarUserIds: parsed.data.notificarUserIds,
      });

      const localMatch = await buscarAtividadeLocalVinculada(activityId, user);
      if (localMatch) {
        await registrarLog({
          atividadeId: localMatch.id,
          usuarioId: user.id,
          acao: AcaoLog.ATUALIZACAO,
          valorAnterior: null,
          valorNovo: {
            origem: 'ARTIA_COMENTARIO',
            artiaActivityId: activityId,
            commentId: result.commentId,
            notificadosCount: parsed.data.notificarUserIds.length,
          },
        });
      }

      emitRealtimeEvent({
        tipo: 'artia_atualizado',
        atividadeId: localMatch?.id,
        artiaActivityId: activityId,
        destinatariosIds: coletarDestinatariosLocal(user.id, localMatch),
        origemUsuarioId: user.id,
      });

      res.status(201).json({ sucesso: true, commentId: result.commentId });
    } catch (err) {
      const statusCode =
        typeof (err as { statusCode?: number }).statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 502;
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar o comentário ao Artia.';
      res.status(statusCode).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// DELETE /api/artia/atividades/:activityId/comentarios/:commentId — excluir comentário próprio no Artia
router.delete(
  '/atividades/:activityId/comentarios/:commentId',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const activityId = String(req.params.activityId);
    const commentId = String(req.params.commentId);
    if (!/^\d+$/.test(activityId) || !/^\d+$/.test(commentId)) {
      res.status(400).json({ error: 'IDs da atividade e do comentário no Artia devem ser numéricos.' });
      return;
    }

    if (env.ARTIA_READ_ONLY) {
      res.status(409).json({ error: ARTIA_READ_ONLY_MSG });
      return;
    }

    const user = req.user!;
    const accountId = Number.parseInt(env.ARTIA_ACCOUNT_ID, 10);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      res.status(500).json({ error: 'ARTIA_ACCOUNT_ID não configurado no backend.' });
      return;
    }

    const linkArtia = buildArtiaActivityUrl(accountId, activityId);
    const erroAcesso = await verificarAcessoAtividadeArtia(user, linkArtia, {
      permitirConcluidas: true,
    });
    if (erroAcesso) {
      res.status(403).json({ error: erroAcesso });
      return;
    }

    try {
      const result = await apagarComentarioAtividadeArtia({
        artiaActivityId: activityId,
        commentId,
        ator: { nome: user.nome, email: user.email },
      });

      const localMatch = await buscarAtividadeLocalVinculada(activityId, user);
      if (localMatch) {
        await registrarLog({
          atividadeId: localMatch.id,
          usuarioId: user.id,
          acao: AcaoLog.ATUALIZACAO,
          valorAnterior: { artiaActivityId: activityId, commentId },
          valorNovo: {
            origem: 'EXCLUSAO_COMENTARIO_ARTIA',
            artiaActivityId: activityId,
            commentId,
            excluido: true,
          },
        });
      }

      emitRealtimeEvent({
        tipo: 'artia_atualizado',
        atividadeId: localMatch?.id,
        artiaActivityId: activityId,
        destinatariosIds: coletarDestinatariosLocal(user.id, localMatch),
        origemUsuarioId: user.id,
      });

      res.json({ sucesso: true, deletedId: result.deletedId });
    } catch (err) {
      const statusCode =
        typeof (err as { statusCode?: number }).statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 502;
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível excluir o comentário no Artia.';
      res.status(statusCode).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// PATCH /api/artia/atividades/:activityId/status — alterar status da atividade diretamente no Artia
router.patch(
  '/atividades/:activityId/status',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const activityId = String(req.params.activityId);
    if (!/^\d+$/.test(activityId)) {
      res.status(400).json({ error: 'ID da atividade no Artia deve ser numérico.' });
      return;
    }

    const parsed = statusArtiaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Status inválido.',
      });
      return;
    }

    if (env.ARTIA_READ_ONLY) {
      res.status(409).json({ error: ARTIA_READ_ONLY_MSG });
      return;
    }

    const user = req.user!;
    const accountId = Number.parseInt(env.ARTIA_ACCOUNT_ID, 10);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      res.status(500).json({ error: 'ARTIA_ACCOUNT_ID não configurado no backend.' });
      return;
    }

    const linkArtia = buildArtiaActivityUrl(accountId, activityId, parsed.data.folderId);
    const erroAcesso = await verificarAcessoAtividadeArtia(user, linkArtia, {
      permitirConcluidas: true,
    });
    if (erroAcesso) {
      res.status(403).json({ error: erroAcesso });
      return;
    }

    try {
      const result = await alterarStatusAtividadeArtia({
        artiaActivityId: activityId,
        customStatusId: parsed.data.customStatusId,
        folderId: parsed.data.folderId,
      });

      const localMatch = await buscarAtividadeLocalVinculada(activityId, user);
      let atividadeLocalStatus: StatusAtividade | null = null;
      let aviso: string | null = null;
      if (localMatch) {
        const espelho = await espelharStatusArtiaNaAtividadeLocal({
          localMatch,
          usuarioId: user.id,
          artiaActivityId: activityId,
          statusName: result.statusName,
          closesActivity: result.closesActivity,
          customStatusId: parsed.data.customStatusId,
        });
        atividadeLocalStatus = espelho.statusLocal;
        aviso = espelho.aviso;
      }

      emitRealtimeEvent({
        tipo: 'artia_atualizado',
        atividadeId: localMatch?.id,
        artiaActivityId: activityId,
        destinatariosIds: coletarDestinatariosLocal(user.id, localMatch),
        origemUsuarioId: user.id,
      });

      res.json({
        sucesso: true,
        ...result,
        atividadeLocalId: localMatch?.id ?? null,
        atividadeLocalStatus,
        aviso,
      });
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível atualizar o status no Artia.';
      const statusCode = /não encontrado/i.test(rawMsg) ? 400 : 502;
      res.status(statusCode).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// GET /api/artia/concluidas — últimas atividades concluídas ordenadas por data de conclusão (paginadas 10 em 10)
// COLABORADOR vê estritamente as suas; TECH_LEAD vê da conta ou filtra por ?usuarioId=<uuid>
router.get(
  '/concluidas',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const pageRaw =
      typeof req.query.page === 'string' ? Number.parseInt(req.query.page, 10) : 1;
    const page = Number.isInteger(pageRaw) && pageRaw >= 1 && pageRaw <= 100 ? pageRaw : 1;

    let pageSize = 10;
    if (typeof req.query.pageSize === 'string' && req.query.pageSize.trim()) {
      const psRaw = Number.parseInt(req.query.pageSize, 10);
      if (!Number.isInteger(psRaw) || psRaw < 1 || psRaw > 25) {
        res.status(400).json({ error: 'Parâmetro pageSize deve ser um inteiro entre 1 e 25.' });
        return;
      }
      pageSize = psRaw;
    }

    const busca = typeof req.query.busca === 'string' ? req.query.busca.trim() : '';
    if (busca.length > 120) {
      res.status(400).json({ error: 'Busca muito longa (máximo 120 caracteres).' });
      return;
    }
    const forceRefresh = req.query.refresh === '1';

    let alvoUsuario: { email?: string | null; nome: string } | null = null;
    if (user.perfil === Perfil.COLABORADOR) {
      alvoUsuario = { email: user.email, nome: user.nome };
    } else if (typeof req.query.usuarioId === 'string' && req.query.usuarioId.trim()) {
      const requestedId = req.query.usuarioId.trim();
      if (!isValidUuid(requestedId)) {
        res.status(400).json({ error: 'Parâmetro usuarioId inválido.' });
        return;
      }
      const alvo = await prisma.usuario.findUnique({
        where: { id: requestedId },
        select: { id: true, nome: true, email: true, ativo: true, perfil: true },
      });
      if (!alvo || !alvo.ativo || alvo.perfil === Perfil.TV) {
        res.status(404).json({ error: 'Colaborador não encontrado ou inativo.' });
        return;
      }
      alvoUsuario = { email: alvo.email, nome: alvo.nome };
    }

    try {
      const resultado = await listarAtividadesConcluidasArtia({
        alvoUsuario,
        page,
        pageSize,
        busca: busca || null,
        forceRefresh,
      });
      res.json(resultado);
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar as atividades concluídas no Artia.';
      res.status(502).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// GET /api/artia/pendentes
// COLABORADOR só consulta suas próprias atividades no Artia; TECH_LEAD e TV (somente leitura) podem informar ?usuarioId=<uuid>
router.get(
  '/pendentes',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD, Perfil.TV),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    let alvoUsuario = {
      id: user.id,
      nome: user.nome,
      email: user.email,
    };

    const podeEscolherUsuario =
      user.perfil === Perfil.TECH_LEAD || user.perfil === Perfil.TV;

    if (
      podeEscolherUsuario &&
      typeof req.query.usuarioId === 'string' &&
      req.query.usuarioId.trim()
    ) {
      const requestedId = req.query.usuarioId.trim();
      if (!isValidUuid(requestedId)) {
        res.status(400).json({ error: 'Parâmetro usuarioId inválido.' });
        return;
      }
      const encontrado = await prisma.usuario.findUnique({
        where: { id: requestedId },
        select: { id: true, nome: true, email: true, ativo: true, perfil: true },
      });
      if (!encontrado || !encontrado.ativo || encontrado.perfil === Perfil.TV) {
        res.status(404).json({ error: 'Colaborador não encontrado ou inativo.' });
        return;
      }
      alvoUsuario = {
        id: encontrado.id,
        nome: encontrado.nome,
        email: encontrado.email,
      };
    } else if (user.perfil === Perfil.TV) {
      // Conta TV não existe no Artia: usa ARTIA_DEFAULT_USER do .env (sem precisar gravar no Neon) ou o primeiro colaborador ativo
      if (env.ARTIA_DEFAULT_USER.trim()) {
        alvoUsuario = {
          id: user.id,
          nome: env.ARTIA_DEFAULT_USER.trim(),
          email: '',
        };
      } else {
        const primeiro = await prisma.usuario.findFirst({
          where: { ativo: true, perfil: { not: Perfil.TV } },
          orderBy: { nome: 'asc' },
          select: { id: true, nome: true, email: true },
        });
        if (!primeiro) {
          res.json({
            artiaUserNome: null,
            accountId: Number.parseInt(env.ARTIA_ACCOUNT_ID, 10) || 0,
            alvoUsuarioId: user.id,
            atividades: [],
          });
          return;
        }
        alvoUsuario = primeiro;
      }
    }

    try {
      const forceRefresh = req.query.refresh === '1';
      const resultado = await listarAtividadesPendentesArtia(
        {
          email: alvoUsuario.email,
          nome: alvoUsuario.nome,
        },
        forceRefresh
      );

      const existentes = await prisma.atividade.findMany({
        where: {
          responsavelId: alvoUsuario.id,
          linkArtia: { not: null },
        },
        select: { linkArtia: true },
      });

      const idsJaImportados = new Set(
        existentes
          .map((e) => (e.linkArtia ? extrairIdAtividadeArtia(e.linkArtia) : null))
          .filter((id): id is string => Boolean(id))
      );

      res.json({
        artiaUserNome: resultado.artiaUserNome,
        accountId: resultado.accountId,
        alvoUsuarioId: alvoUsuario.id,
        atividades: resultado.atividades.map((item) => ({
          ...item,
          jaImportada: idsJaImportados.has(item.artiaActivityId),
        })),
      });
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar as atividades pendentes no Artia.';
      res.status(502).json({
        error: sanitizeString(rawMsg),
      });
    }
  })
);

// GET /api/artia/buscar?q=... (Somente leitura — busca atividades por título no Artia, incluindo concluídas)
router.get(
  '/buscar',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2 || q.length > 150) {
      res.json({ atividades: [] });
      return;
    }
    try {
      const atividades = await buscarAtividadesArtia(req.user!, q);
      res.json({ atividades });
    } catch (err) {
      const rawMsg =
        err instanceof Error ? err.message : 'Erro ao buscar atividades no Artia.';
      res.status(502).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// GET /api/artia/equipe (Somente TECH_LEAD e TV — visão geral + rotação por membro da equipe do usuário no Artia)
router.get(
  '/equipe',
  requireRole(Perfil.TECH_LEAD, Perfil.TV),
  asyncHandler(async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    const teamId =
      typeof req.query.teamId === 'string' && /^\d+$/.test(req.query.teamId.trim())
        ? req.query.teamId.trim()
        : undefined;
    try {
      const resultado = await listarAtividadesEquipeArtia(req.user!, {
        teamId,
        forceRefresh,
      });
      res.json(resultado);
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível consultar as atividades da equipe no Artia.';
      res.status(502).json({
        error: sanitizeString(rawMsg),
      });
    }
  })
);

// GET /api/artia/sprints-horas (Exclusivo TECH_LEAD — horas por cliente/sprint MM/AAAA)
router.get(
  '/sprints-horas',
  requireRole(Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    // Mês atual no fuso da equipe, não no do servidor (em UTC o mês "vira" às 21h do último dia)
    const defaultMesAno = mesAnoAtualSaoPaulo();
    const mesAno =
      typeof req.query.mesAno === 'string' && req.query.mesAno.trim()
        ? req.query.mesAno.trim()
        : defaultMesAno;

    if (!/^(0[1-9]|1[0-2])\/\d{4}$/.test(mesAno)) {
      res.status(400).json({
        error: 'Parâmetro mesAno inválido. Use o formato MM/AAAA (ex.: 12/2026).',
      });
      return;
    }

    const forceRefresh = req.query.refresh === '1';
    try {
      const resultado = await listarHorasSprintsArtia(mesAno, forceRefresh, req.user!);
      res.json(resultado);
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível contabilizar as horas das sprints no Artia.';
      res.status(502).json({
        error: sanitizeString(rawMsg),
      });
    }
  })
);

// POST /api/artia/importar (Bloqueado para perfil TV)
router.post(
  '/importar',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const parsed = importarArtiaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Dados de importação inválidos.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const user = req.user!;
    const input = parsed.data;

    let responsavelId = user.id;
    if (user.perfil === Perfil.TECH_LEAD && input.responsavelId) {
      const alvo = await prisma.usuario.findUnique({
        where: { id: input.responsavelId },
        select: { id: true, ativo: true, perfil: true },
      });
      if (!alvo || !alvo.ativo || alvo.perfil === Perfil.TV) {
        res.status(400).json({
          error: 'Responsável informado é inválido, inativo ou incompatível.',
        });
        return;
      }
      responsavelId = alvo.id;
    }

    const accountId = Number.parseInt(env.ARTIA_ACCOUNT_ID, 10);
    if (!Number.isInteger(accountId) || accountId <= 0) {
      res.status(500).json({
        error: 'ARTIA_ACCOUNT_ID não configurado no backend.',
      });
      return;
    }

    // Evita importação duplicada da mesma atividade do Artia para o mesmo responsável
    const existentes = await prisma.atividade.findMany({
      where: {
        responsavelId,
        linkArtia: { not: null },
      },
      select: { id: true, linkArtia: true },
    });

    const duplicada = existentes.some(
      (a) => a.linkArtia && extrairIdAtividadeArtia(a.linkArtia) === input.artiaActivityId
    );
    if (duplicada) {
      res.status(409).json({
        error: 'Esta atividade do Artia já foi importada para este responsável.',
      });
      return;
    }

    const linkArtia = buildArtiaActivityUrl(
      accountId,
      input.artiaActivityId,
      input.folderId ?? null
    );

    const erroArtia = await verificarAcessoAtividadeArtia(user, linkArtia);
    if (erroArtia) {
      res.status(403).json({ error: erroArtia });
      return;
    }

    const validated = validateAndNormalizeAtividade({
      titulo: input.titulo,
      descricao: input.descricao ?? null,
      tipo: input.tipo,
      status: input.status,
      ambiente:
        input.tipo === TipoAtividade.PROJETO || input.tipo === TipoAtividade.PAINEL
          ? input.ambiente ?? Ambiente.VALIDACAO
          : null,
      linkArtia,
      linkGlpi: null,
      linkCommit: null,
      syncArtiaAtualizado: input.tipo === TipoAtividade.PAINEL,
      syncGlpiAtualizado: false,
      responsavelId,
    });

    if (!validated.success) {
      res.status(400).json({
        error: validated.error,
        details: validated.fieldErrors,
      });
      return;
    }

    const data = validated.data;
    const agora = new Date();

    const criada = await prisma.$transaction(async (tx) => {
      const created = await tx.atividade.create({
        data: {
          titulo: data.titulo,
          descricao: data.descricao,
          tipo: data.tipo,
          status: data.status,
          ambiente: data.ambiente,
          linkArtia: data.linkArtia,
          linkGlpi: data.linkGlpi,
          linkCommit: data.linkCommit,
          syncArtiaAtualizado: data.syncArtiaAtualizado,
          syncGlpiAtualizado: data.syncGlpiAtualizado,
          artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
          artiaLastSyncAt: agora,
          artiaSyncError: null,
          responsavelId,
          ultimaAtualizacaoPorId: user.id,
          ultimaAtualizacaoEm: agora,
        },
        include: {
          responsavel: {
            select: {
              id: true,
              nome: true,
              email: true,
              perfil: true,
            },
          },
          ultimaAtualizacaoPor: {
            select: {
              id: true,
              nome: true,
              email: true,
              perfil: true,
            },
          },
        },
      });

      await registrarLog(
        {
          atividadeId: created.id,
          usuarioId: user.id,
          acao: AcaoLog.CRIACAO,
          valorAnterior: null,
          valorNovo: {
            origem: 'IMPORTACAO_ARTIA',
            artiaActivityId: input.artiaActivityId,
            titulo: created.titulo,
            tipo: created.tipo,
            status: created.status,
            ambiente: created.ambiente,
            linkArtia: created.linkArtia,
          },
        },
        tx
      );

      return created;
    });

    emitRealtimeEvent({
      tipo: 'atividade_atualizada',
      atividadeId: criada.id,
      artiaActivityId: input.artiaActivityId,
      destinatariosIds: [responsavelId, user.id],
      origemUsuarioId: user.id,
    });

    res.status(201).json({ atividade: criada });
  })
);

export default router;
