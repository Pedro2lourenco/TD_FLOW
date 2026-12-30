import { Router } from 'express';
import {
  AcaoLog,
  Ambiente,
  EscopoAtividade,
  Perfil,
  Prisma,
  StatusAtividade,
  StatusSyncArtia,
  TipoAtividade,
} from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncHandler, isValidUuid } from '../lib/asyncHandler';
import { emitRealtimeEvent } from '../lib/realtime';
import { sanitizeString } from '../lib/sanitize';
import { authenticate, AuthUser, requireRole } from '../middleware/auth';
import {
  apontamentoPayloadSchema,
  validateAndNormalizeAtividade,
} from '../validators/atividade.validator';
import { env } from '../config/env';
import {
  registrarLog,
  registrarLogsDeAtualizacao,
} from '../services/audit.service';
import {
  ARTIA_READ_ONLY_MSG,
  alterarStatusAtividadeArtia,
  apontarHorasNoArtia,
  buildTimeEntryLockKey,
  comentarAtividadeArtia,
  criarAtividadeNoArtia,
  encontrarStatusArtiaParaLocal,
  extrairGlpiTicketId,
  extrairIdAtividadeArtia,
  mapArtiaStatusToLocal,
  obterMetadadosArtia,
  pastaAbertaExisteNaContaArtia,
  releaseTimeEntryLock,
  sincronizarComArtia,
  tryAcquireTimeEntryLock,
  validarCamposApontamentoArtia,
  verificarAcessoAtividadeArtia,
} from '../services/artia.service';

const router = Router();

function getAtividadeInclude(includeEmail: boolean) {
  return {
    responsavel: {
      select: {
        id: true,
        nome: true,
        email: includeEmail,
        perfil: true,
      },
    },
    ultimaAtualizacaoPor: {
      select: {
        id: true,
        nome: true,
        email: includeEmail,
        perfil: true,
      },
    },
    participantes: {
      include: {
        usuario: {
          select: {
            id: true,
            nome: true,
            email: includeEmail,
            perfil: true,
          },
        },
      },
      orderBy: { criadoEm: 'asc' },
    },
  } satisfies Prisma.AtividadeInclude;
}

function usuarioPodeAcessarAtividade(
  user: AuthUser,
  atividade: {
    responsavelId: string;
    participantes?: Array<{ usuarioId: string }>;
  }
): boolean {
  if (user.perfil !== Perfil.COLABORADOR) return true;
  return (
    atividade.responsavelId === user.id ||
    (atividade.participantes ?? []).some((p) => p.usuarioId === user.id)
  );
}

function coletarDestinatariosAtividade(atividade: {
  responsavelId: string;
  participantes?: Array<{ usuarioId: string }>;
}): string[] {
  return Array.from(
    new Set([
      atividade.responsavelId,
      ...(atividade.participantes ?? []).map((p) => p.usuarioId),
    ])
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

router.use(authenticate);

// GET /api/atividades
// Isolamento estrito no backend: COLABORADOR só enxerga atividades onde é responsável ou foi alocado como participante
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const andConditions: Prisma.AtividadeWhereInput[] = [];
    const where: Prisma.AtividadeWhereInput = {};

    if (user.perfil === Perfil.COLABORADOR) {
      andConditions.push({
        OR: [
          { responsavelId: user.id },
          { participantes: { some: { usuarioId: user.id } } },
        ],
      });
    } else {
      const responsavelId = req.query.responsavelId as string | undefined;
      if (responsavelId) {
        if (!isValidUuid(responsavelId)) {
          res.status(400).json({ error: 'Parâmetro responsavelId inválido.' });
          return;
        }
        andConditions.push({
          OR: [
            { responsavelId },
            { participantes: { some: { usuarioId: responsavelId } } },
          ],
        });
      }
    }

    const tipo = req.query.tipo as TipoAtividade | undefined;
    if (tipo && Object.values(TipoAtividade).includes(tipo)) {
      where.tipo = tipo;
    }

    const status = req.query.status as StatusAtividade | undefined;
    if (status && Object.values(StatusAtividade).includes(status)) {
      where.status = status;
    }

    const ambiente = req.query.ambiente as Ambiente | undefined;
    if (ambiente && Object.values(Ambiente).includes(ambiente)) {
      where.ambiente = ambiente;
    }

    const busca = (req.query.busca as string | undefined)?.trim();
    if (busca) {
      andConditions.push({
        OR: [
          { titulo: { contains: busca, mode: 'insensitive' } },
          { descricao: { contains: busca, mode: 'insensitive' } },
        ],
      });
    }

    const pendencia = req.query.pendencia as string | undefined;
    if (pendencia === 'sem_commit') {
      where.tipo = TipoAtividade.PROJETO;
      where.linkCommit = null;
    } else if (pendencia === 'sync_artia_erro') {
      where.artiaSyncStatus = {
        in: [StatusSyncArtia.ERRO, StatusSyncArtia.PENDENTE],
      };
    } else if (pendencia === 'sync_dupla_pendente') {
      where.tipo = TipoAtividade.PAINEL;
      andConditions.push({
        OR: [
          { syncArtiaAtualizado: false },
          { syncGlpiAtualizado: false },
        ],
      });
    } else if (pendencia === 'em_validacao') {
      where.status = StatusAtividade.PROCESSO_VALIDACAO;
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const include = getAtividadeInclude(user.perfil !== Perfil.TV);

    const atividades = await prisma.atividade.findMany({
      where,
      include,
      orderBy: [{ ultimaAtualizacaoEm: 'desc' }],
    });

    res.json({ atividades });
  })
);

// GET /api/atividades/:id
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = String(req.params.id);
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'ID de atividade inválido.' });
      return;
    }

    const atividade = await prisma.atividade.findUnique({
      where: { id },
      include: getAtividadeInclude(user.perfil !== Perfil.TV),
    });

    if (!atividade) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (!usuarioPodeAcessarAtividade(user, atividade)) {
      res.status(403).json({
        error: 'Acesso negado. Você só pode visualizar suas próprias atividades ou aquelas em que foi alocado.',
      });
      return;
    }

    res.json({ atividade });
  })
);

// POST /api/atividades (Bloqueado para perfil TV)
router.post(
  '/',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Corpo da requisição deve ser um objeto JSON.' });
      return;
    }

    const user = req.user!;
    const validated = validateAndNormalizeAtividade(req.body);

    if (!validated.success) {
      res.status(400).json({
        error: validated.error,
        details: validated.fieldErrors,
      });
      return;
    }

    const data = validated.data;

    // COLABORADOR só cria atividade INDIVIDUAL para si; TECH_LEAD pode criar INDIVIDUAL ou EQUIPE alocando pessoas
    const escopoFinal =
      user.perfil === Perfil.TECH_LEAD
        ? data.escopo
        : EscopoAtividade.INDIVIDUAL;

    let responsavelAlvo: { id: string; nome: string; email: string } = {
      id: user.id,
      nome: user.nome,
      email: user.email,
    };

    if (
      user.perfil === Perfil.TECH_LEAD &&
      escopoFinal === EscopoAtividade.EQUIPE &&
      data.responsavelId &&
      data.responsavelId !== user.id
    ) {
      const alvo = await prisma.usuario.findUnique({
        where: { id: data.responsavelId },
        select: { id: true, nome: true, email: true, ativo: true, perfil: true },
      });
      if (!alvo || !alvo.ativo || alvo.perfil === Perfil.TV) {
        res.status(400).json({
          error: 'Responsável informado é inválido, inativo ou incompatível.',
        });
        return;
      }
      responsavelAlvo = { id: alvo.id, nome: alvo.nome, email: alvo.email };
    }

    let participantesValidados: Array<{ id: string; nome: string; email: string }> = [];
    if (
      user.perfil === Perfil.TECH_LEAD &&
      escopoFinal === EscopoAtividade.EQUIPE &&
      data.participantesIds.length > 0
    ) {
      const idsExtras = data.participantesIds.filter((pid) => pid !== responsavelAlvo.id);
      if (idsExtras.length > 0) {
        const encontrados = await prisma.usuario.findMany({
          where: { id: { in: idsExtras } },
          select: { id: true, nome: true, email: true, ativo: true, perfil: true },
        });
        if (
          encontrados.length !== idsExtras.length ||
          encontrados.some((u) => !u.ativo || u.perfil === Perfil.TV)
        ) {
          res.status(400).json({
            error: 'Um ou mais participantes alocados são inválidos, inativos ou incompatíveis.',
          });
          return;
        }
        participantesValidados = encontrados.map((u) => ({
          id: u.id,
          nome: u.nome,
          email: u.email,
        }));
      }
    }

    const criarNoArtia = req.body.criarNoArtia === true;
    const artiaFolderId =
      typeof req.body.artiaFolderId === 'number' ||
      (typeof req.body.artiaFolderId === 'string' && /^\d+$/.test(req.body.artiaFolderId))
        ? Number.parseInt(String(req.body.artiaFolderId), 10)
        : null;

    let linkArtiaFinal = data.linkArtia;
    let criadaNoArtiaAgora = false;

    if (criarNoArtia) {
      if (user.perfil !== Perfil.TECH_LEAD) {
        res.status(403).json({
          error: 'Apenas Tech Lead pode criar novas atividades diretamente no Artia.',
        });
        return;
      }
      if (env.ARTIA_READ_ONLY) {
        res.status(409).json({ error: ARTIA_READ_ONLY_MSG });
        return;
      }
      if (!artiaFolderId || artiaFolderId <= 0) {
        res.status(400).json({
          error: 'Selecione a pasta/projeto do Artia onde a atividade será criada.',
        });
        return;
      }
      try {
        const pastaValida = await pastaAbertaExisteNaContaArtia(artiaFolderId);
        if (!pastaValida) {
          res.status(400).json({
            error:
              'A pasta selecionada não pertence à conta Artia configurada ou não está aberta.',
          });
          return;
        }
        const sufixoGlpi =
          data.glpiTicketId && !extrairGlpiTicketId(data.titulo)
            ? ` (${data.glpiTicketId})`
            : '';
        const tituloArtia = `${data.titulo}${sufixoGlpi}`.slice(0, 200);
        const artiaRes = await criarAtividadeNoArtia({
          titulo: tituloArtia,
          descricao: data.descricao,
          folderId: artiaFolderId,
          responsavel: { nome: responsavelAlvo.nome, email: responsavelAlvo.email },
          participantes: participantesValidados.map((p) => ({
            nome: p.nome,
            email: p.email,
          })),
          criador: { nome: user.nome, email: user.email },
        });
        linkArtiaFinal = artiaRes.linkArtia;
        criadaNoArtiaAgora = true;
      } catch (err) {
        res.status(502).json({
          error: sanitizeString(
            err instanceof Error
              ? err.message
              : 'Não foi possível criar a atividade no Artia.'
          ),
        });
        return;
      }
    } else if (linkArtiaFinal) {
      const erroArtia = await verificarAcessoAtividadeArtia(user, linkArtiaFinal);
      if (erroArtia) {
        res.status(403).json({ error: erroArtia });
        return;
      }
    }

    const agora = new Date();
    const inicialArtiaStatus = criadaNoArtiaAgora
      ? StatusSyncArtia.SINCRONIZADO
      : linkArtiaFinal
        ? StatusSyncArtia.PENDENTE
        : StatusSyncArtia.NAO_APLICAVEL;

    // Gravação atômica da atividade + alocações + log de auditoria imutável
    const criada = await prisma.$transaction(async (tx) => {
      const created = await tx.atividade.create({
        data: {
          titulo: data.titulo,
          descricao: data.descricao,
          tipo: data.tipo,
          status: data.status,
          escopo: escopoFinal,
          ambiente: data.ambiente,
          linkArtia: linkArtiaFinal,
          linkGlpi: data.linkGlpi,
          linkCommit: data.linkCommit,
          syncArtiaAtualizado: data.syncArtiaAtualizado,
          syncGlpiAtualizado: data.syncGlpiAtualizado,
          artiaSyncStatus: inicialArtiaStatus,
          artiaLastSyncAt: criadaNoArtiaAgora ? agora : null,
          responsavelId: responsavelAlvo.id,
          ultimaAtualizacaoPorId: user.id,
          ultimaAtualizacaoEm: agora,
          ...(participantesValidados.length > 0
            ? {
                participantes: {
                  createMany: {
                    data: participantesValidados.map((p) => ({ usuarioId: p.id })),
                  },
                },
              }
            : {}),
        },
      });

      await registrarLog(
        {
          atividadeId: created.id,
          usuarioId: user.id,
          acao: AcaoLog.CRIACAO,
          valorAnterior: null,
          valorNovo: {
            titulo: created.titulo,
            tipo: created.tipo,
            status: created.status,
            escopo: created.escopo,
            ambiente: created.ambiente,
            responsavelId: responsavelAlvo.id,
            participantesIds: participantesValidados.map((p) => p.id),
            linkArtia: created.linkArtia,
            linkGlpi: created.linkGlpi,
            linkCommit: created.linkCommit,
            syncArtiaAtualizado: created.syncArtiaAtualizado,
            syncGlpiAtualizado: created.syncGlpiAtualizado,
          },
        },
        tx
      );

      return created;
    });

    if (criada.linkArtia && !criadaNoArtiaAgora) {
      await sincronizarComArtia(criada, user.id, 'CRIACAO');
    }

    const atualizada = await prisma.atividade.findUnique({
      where: { id: criada.id },
      include: getAtividadeInclude(true),
    });

    emitRealtimeEvent({
      tipo: 'atividade_atualizada',
      atividadeId: criada.id,
      destinatariosIds: [
        responsavelAlvo.id,
        user.id,
        ...participantesValidados.map((p) => p.id),
      ],
      origemUsuarioId: user.id,
    });

    res.status(201).json({ atividade: atualizada });
  })
);

// PATCH /api/atividades/:id (Bloqueado para perfil TV)
router.patch(
  '/:id',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'ID de atividade inválido.' });
      return;
    }

    if (!isPlainObject(req.body)) {
      res.status(400).json({ error: 'Corpo da requisição deve ser um objeto JSON.' });
      return;
    }

    const user = req.user!;
    const existente = await prisma.atividade.findUnique({
      where: { id },
      include: { participantes: { select: { usuarioId: true } } },
    });

    if (!existente) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (!usuarioPodeAcessarAtividade(user, existente)) {
      res.status(403).json({
        error: 'Acesso negado. Você só pode editar suas próprias atividades ou aquelas em que foi alocado.',
      });
      return;
    }

    const body = req.body;
    const participantesAtuais = (existente.participantes ?? []).map((p) => p.usuarioId);
    const mergedInput = {
      titulo: body.titulo ?? existente.titulo,
      descricao:
        body.descricao !== undefined ? body.descricao : existente.descricao,
      tipo: body.tipo ?? existente.tipo,
      status: body.status ?? existente.status,
      escopo:
        user.perfil === Perfil.TECH_LEAD && body.escopo !== undefined
          ? body.escopo
          : existente.escopo,
      ambiente:
        body.ambiente !== undefined ? body.ambiente : existente.ambiente,
      linkArtia:
        body.linkArtia !== undefined ? body.linkArtia : existente.linkArtia,
      linkGlpi:
        body.linkGlpi !== undefined
          ? body.linkGlpi
          : body.glpiTicketId !== undefined && String(body.glpiTicketId ?? '').trim() !== ''
            ? null
            : existente.linkGlpi,
      glpiTicketId: body.glpiTicketId,
      linkCommit:
        body.linkCommit !== undefined ? body.linkCommit : existente.linkCommit,
      syncArtiaAtualizado:
        body.syncArtiaAtualizado !== undefined
          ? body.syncArtiaAtualizado
          : existente.syncArtiaAtualizado,
      syncGlpiAtualizado:
        body.syncGlpiAtualizado !== undefined
          ? body.syncGlpiAtualizado
          : existente.syncGlpiAtualizado,
      responsavelId:
        user.perfil === Perfil.TECH_LEAD && typeof body.responsavelId === 'string'
          ? body.responsavelId
          : existente.responsavelId,
      participantesIds:
        user.perfil === Perfil.TECH_LEAD && Array.isArray(body.participantesIds)
          ? body.participantesIds
          : participantesAtuais,
    };

    const validated = validateAndNormalizeAtividade(mergedInput);
    if (!validated.success) {
      res.status(400).json({
        error: validated.error,
        details: validated.fieldErrors,
      });
      return;
    }

    const data = validated.data;

    // Valida reatribuição de responsável e participantes pela Tech Lead (não pode ser inativo nem perfil TV)
    let responsavelIdFinal = existente.responsavelId;
    if (
      user.perfil === Perfil.TECH_LEAD &&
      data.responsavelId &&
      data.responsavelId !== existente.responsavelId
    ) {
      const alvo = await prisma.usuario.findUnique({
        where: { id: data.responsavelId },
        select: { id: true, ativo: true, perfil: true },
      });
      if (!alvo || !alvo.ativo || alvo.perfil === Perfil.TV) {
        res.status(400).json({
          error: 'Responsável informado é inválido, inativo ou incompatível.',
        });
        return;
      }
      responsavelIdFinal = alvo.id;
    }

    let participantesFinaisIds = participantesAtuais;
    let atualizarParticipantes = false;
    if (
      user.perfil === Perfil.TECH_LEAD &&
      (Array.isArray(body.participantesIds) || body.escopo !== undefined)
    ) {
      atualizarParticipantes = true;
      participantesFinaisIds =
        data.escopo === EscopoAtividade.EQUIPE
          ? data.participantesIds.filter((pid) => pid !== responsavelIdFinal)
          : [];
      if (participantesFinaisIds.length > 0) {
        const encontrados = await prisma.usuario.findMany({
          where: { id: { in: participantesFinaisIds } },
          select: { id: true, ativo: true, perfil: true },
        });
        if (
          encontrados.length !== participantesFinaisIds.length ||
          encontrados.some((u) => !u.ativo || u.perfil === Perfil.TV)
        ) {
          res.status(400).json({
            error: 'Um ou mais participantes alocados são inválidos, inativos ou incompatíveis.',
          });
          return;
        }
      }
    }

    if (data.linkArtia && data.linkArtia !== existente.linkArtia) {
      const erroArtia = await verificarAcessoAtividadeArtia(user, data.linkArtia);
      if (erroArtia) {
        res.status(403).json({ error: erroArtia });
        return;
      }
    }

    let artiaCustomStatusId: number | null = null;
    if (
      body.artiaCustomStatusId !== undefined &&
      body.artiaCustomStatusId !== null &&
      body.artiaCustomStatusId !== ''
    ) {
      const parsedStatusId = Number(body.artiaCustomStatusId);
      if (!Number.isInteger(parsedStatusId) || parsedStatusId <= 0) {
        res.status(400).json({ error: 'Status do Artia inválido.' });
        return;
      }
      artiaCustomStatusId = parsedStatusId;
    }

    const mudouStatusLocal = data.status !== existente.status;
    const mudouOutrosCamposArtia =
      Boolean(data.linkArtia) &&
      (data.linkArtia !== existente.linkArtia ||
        data.titulo !== existente.titulo ||
        data.ambiente !== existente.ambiente);
    const deveRefletirStatusArtia =
      Boolean(data.linkArtia) && (mudouStatusLocal || artiaCustomStatusId !== null);
    const precisaSincronizarArtia = mudouOutrosCamposArtia || deveRefletirStatusArtia;

    const agora = new Date();

    // Atualização atômica da atividade + alocações + gravação de logs de auditoria
    const atualizada = await prisma.$transaction(async (tx) => {
      const updated = await tx.atividade.update({
        where: { id: existente.id },
        data: {
          titulo: data.titulo,
          descricao: data.descricao,
          tipo: data.tipo,
          status: data.status,
          escopo: data.escopo,
          ambiente: data.ambiente,
          linkArtia: data.linkArtia,
          linkGlpi: data.linkGlpi,
          linkCommit: data.linkCommit,
          syncArtiaAtualizado: data.syncArtiaAtualizado,
          syncGlpiAtualizado: data.syncGlpiAtualizado,
          responsavelId: responsavelIdFinal,
          artiaSyncStatus: !data.linkArtia
            ? StatusSyncArtia.NAO_APLICAVEL
            : precisaSincronizarArtia
              ? StatusSyncArtia.PENDENTE
              : existente.artiaSyncStatus,
          ultimaAtualizacaoPorId: user.id,
          ultimaAtualizacaoEm: agora,
        },
      });

      if (atualizarParticipantes) {
        await tx.atividadeParticipante.deleteMany({
          where: { atividadeId: existente.id },
        });
        if (participantesFinaisIds.length > 0) {
          await tx.atividadeParticipante.createMany({
            data: participantesFinaisIds.map((usuarioId) => ({
              atividadeId: existente.id,
              usuarioId,
            })),
          });
        }
      }

      await registrarLogsDeAtualizacao(existente, updated, user.id, tx, {
        participantesAntes: participantesAtuais,
        participantesDepois: participantesFinaisIds,
      });
      return updated;
    });

    let artiaStatusAtualizado: string | null = null;
    let avisoArtia: string | null = null;
    let erroAcessoArtia: string | null = null;
    const artiaActivityId = atualizada.linkArtia
      ? extrairIdAtividadeArtia(atualizada.linkArtia)
      : null;

    if (deveRefletirStatusArtia && atualizada.linkArtia && artiaActivityId) {
      if (env.ARTIA_READ_ONLY) {
        avisoArtia = ARTIA_READ_ONLY_MSG;
      } else {
        erroAcessoArtia = await verificarAcessoAtividadeArtia(user, atualizada.linkArtia);
        if (erroAcessoArtia) {
          avisoArtia = erroAcessoArtia;
          await prisma.atividade.update({
            where: { id: atualizada.id },
            data: {
              artiaSyncStatus: StatusSyncArtia.ERRO,
              artiaSyncError: erroAcessoArtia,
            },
          });
        } else {
          try {
            let targetStatusId = artiaCustomStatusId;
            if (!targetStatusId) {
              const meta = await obterMetadadosArtia();
              targetStatusId =
                encontrarStatusArtiaParaLocal(meta.customStatuses, data.status)?.id ?? null;
            }
            if (targetStatusId) {
              const st = await alterarStatusAtividadeArtia({
                artiaActivityId,
                customStatusId: targetStatusId,
              });
              artiaStatusAtualizado = st.statusName;
              const syncAgora = new Date();
              await prisma.atividade.update({
                where: { id: atualizada.id },
                data: {
                  artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
                  artiaLastSyncAt: syncAgora,
                  artiaSyncError: null,
                },
              });
              await registrarLog({
                atividadeId: atualizada.id,
                usuarioId: user.id,
                acao: AcaoLog.SYNC_ARTIA_SUCESSO,
                valorAnterior: { artiaSyncStatus: atualizada.artiaSyncStatus },
                valorNovo: {
                  origem: 'REFLEXO_STATUS_ARTIA',
                  artiaActivityId,
                  artiaStatusName: st.statusName,
                  customStatusId: targetStatusId,
                },
              });
            }
          } catch (err) {
            avisoArtia = sanitizeString(
              err instanceof Error
                ? err.message
                : 'Atividade atualizada localmente, mas falhou ao refletir status no Artia.'
            );
            const erroAgora = new Date();
            await prisma.atividade.update({
              where: { id: atualizada.id },
              data: {
                artiaSyncStatus: StatusSyncArtia.ERRO,
                artiaLastSyncAt: erroAgora,
                artiaSyncError: avisoArtia,
              },
            });
            await registrarLog({
              atividadeId: atualizada.id,
              usuarioId: user.id,
              acao: AcaoLog.SYNC_ARTIA_ERRO,
              valorAnterior: { artiaSyncStatus: atualizada.artiaSyncStatus },
              valorNovo: {
                origem: 'REFLEXO_STATUS_ARTIA',
                artiaActivityId,
                erro: avisoArtia,
              },
            });
          }
        }
      }
    }

    if (
      !erroAcessoArtia &&
      (mudouOutrosCamposArtia ||
        (deveRefletirStatusArtia && !artiaStatusAtualizado && !avisoArtia) ||
        (deveRefletirStatusArtia && env.ARTIA_READ_ONLY))
    ) {
      await sincronizarComArtia(atualizada, user.id, 'ATUALIZACAO');
    }

    const resultado = await prisma.atividade.findUnique({
      where: { id: atualizada.id },
      include: getAtividadeInclude(true),
    });

    emitRealtimeEvent({
      tipo: artiaStatusAtualizado ? 'artia_atualizado' : 'atividade_atualizada',
      atividadeId: atualizada.id,
      artiaActivityId: artiaActivityId ?? undefined,
      destinatariosIds: Array.from(
        new Set([
          existente.responsavelId,
          responsavelIdFinal,
          ...participantesAtuais,
          ...participantesFinaisIds,
        ])
      ),
      origemUsuarioId: user.id,
    });

    res.json({ atividade: resultado, artiaStatusAtualizado, avisoArtia });
  })
);

// POST /api/atividades/:id/sync-artia (Reenvio manual - Bloqueado para perfil TV)
router.post(
  '/:id/sync-artia',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'ID de atividade inválido.' });
      return;
    }

    const user = req.user!;
    const atividade = await prisma.atividade.findUnique({
      where: { id },
      include: { participantes: { select: { usuarioId: true } } },
    });

    if (!atividade) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (!usuarioPodeAcessarAtividade(user, atividade)) {
      res.status(403).json({
        error: 'Acesso negado. Você só pode sincronizar suas próprias atividades.',
      });
      return;
    }

    if (!atividade.linkArtia) {
      res.status(400).json({
        error: 'Esta atividade não possui Link do Artia configurado.',
      });
      return;
    }

    const syncResult = await sincronizarComArtia(
      atividade,
      user.id,
      'REENVIO_MANUAL'
    );

    const atualizada = await prisma.atividade.findUnique({
      where: { id: atividade.id },
      include: getAtividadeInclude(true),
    });

    emitRealtimeEvent({
      tipo: 'atividade_atualizada',
      atividadeId: atividade.id,
      destinatariosIds: coletarDestinatariosAtividade(atividade),
      origemUsuarioId: user.id,
    });

    res.status(syncResult.sucesso ? 200 : 502).json({
      sucesso: syncResult.sucesso,
      erro: syncResult.erro,
      error: syncResult.erro, // o front exibe o campo "error" das respostas de falha
      atividade: atualizada,
    });
  })
);

// GET /api/atividades/:id/apontamentos
router.get(
  '/:id/apontamentos',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'ID de atividade inválido.' });
      return;
    }

    const user = req.user!;
    const atividade = await prisma.atividade.findUnique({
      where: { id },
      select: {
        id: true,
        responsavelId: true,
        participantes: { select: { usuarioId: true } },
      },
    });

    if (!atividade) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (!usuarioPodeAcessarAtividade(user, atividade)) {
      res.status(403).json({
        error: 'Acesso negado aos apontamentos desta atividade.',
      });
      return;
    }

    const apontamentos = await prisma.apontamentoHoras.findMany({
      where: {
        atividadeId: id,
        ...(user.perfil === Perfil.COLABORADOR ? { usuarioId: user.id } : {}),
      },
      include: {
        usuario: {
          select: { id: true, nome: true, perfil: true },
        },
      },
      orderBy: [{ dataApontamento: 'desc' }, { criadoEm: 'desc' }],
    });

    res.json({ apontamentos });
  })
);

// POST /api/atividades/:id/apontamentos (Apontar horas no Artia com início/fim, período, autorizador, comentário e status)
router.post(
  '/:id/apontamentos',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'ID de atividade inválido.' });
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

    const user = req.user!;
    const atividade = await prisma.atividade.findUnique({
      where: { id },
      include: { participantes: { select: { usuarioId: true } } },
    });

    if (!atividade) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (!usuarioPodeAcessarAtividade(user, atividade)) {
      res.status(403).json({
        error: 'Acesso negado. Você só pode apontar horas nas suas próprias atividades ou nas em que foi alocado.',
      });
      return;
    }

    if (!atividade.linkArtia) {
      res.status(400).json({
        error: 'Esta atividade não possui Link do Artia configurado para apontamento de horas.',
      });
      return;
    }

    if (env.ARTIA_READ_ONLY) {
      res.status(409).json({ error: ARTIA_READ_ONLY_MSG });
      return;
    }

    const artiaActivityId = extrairIdAtividadeArtia(atividade.linkArtia);
    if (!artiaActivityId) {
      res.status(400).json({
        error: 'Não foi possível identificar o ID da atividade no Link do Artia.',
      });
      return;
    }

    const erroAcessoArtia = await verificarAcessoAtividadeArtia(user, atividade.linkArtia);
    if (erroAcessoArtia) {
      res.status(403).json({ error: erroAcessoArtia });
      return;
    }

    try {
      await validarCamposApontamentoArtia({
        tipoApontamento: parsed.data.tipoApontamento,
        autorizadoPor: parsed.data.autorizadoPor,
        justificativa: parsed.data.justificativa,
      });
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível validar os campos do apontamento no Artia.';
      const statusCode = /inválid|não está na lista/i.test(rawMsg) ? 400 : 502;
      res.status(statusCode).json({ error: sanitizeString(rawMsg) });
      return;
    }

    const lockKey = buildTimeEntryLockKey({
      usuarioId: user.id,
      artiaActivityId,
      dataApontamento: parsed.data.dataApontamento,
      horaInicio: parsed.data.horaInicio,
      horaFim: parsed.data.horaFim,
      horas: parsed.data.horas,
    });
    if (!tryAcquireTimeEntryLock(lockKey)) {
      res.status(409).json({
        error:
          'Este apontamento já está sendo enviado ao Artia. Aguarde a conclusão para evitar duplicidade.',
      });
      return;
    }

    try {
      const criado = await prisma.apontamentoHoras.create({
        data: {
          atividadeId: atividade.id,
          usuarioId: user.id,
          horas: parsed.data.horas,
          dataApontamento: new Date(`${parsed.data.dataApontamento}T12:00:00.000Z`),
          horaInicio: parsed.data.horaInicio,
          horaFim: parsed.data.horaFim,
          tipoApontamento: parsed.data.tipoApontamento,
          autorizadoPor: parsed.data.autorizadoPor,
          justificativa: parsed.data.justificativa,
          descricao: parsed.data.descricao,
          artiaSyncStatus: StatusSyncArtia.PENDENTE,
        },
      });

      const syncResult = await apontarHorasNoArtia(criado, atividade, user.id, {
        nome: user.nome,
        email: user.email,
      });

      const avisos: string[] = [];
      if (syncResult.avisoAutorizador) {
        avisos.push(syncResult.avisoAutorizador);
      }
      let statusAtualizado: string | null = null;
      if (syncResult.sucesso) {
        if (parsed.data.comentarioAtividade) {
          try {
            const c = await comentarAtividadeArtia({
              artiaActivityId,
              comentario: parsed.data.comentarioAtividade,
              ator: { nome: user.nome, email: user.email },
            });
            await registrarLog({
              atividadeId: atividade.id,
              usuarioId: user.id,
              acao: AcaoLog.ATUALIZACAO,
              valorAnterior: null,
              valorNovo: {
                origem: 'APONTAMENTO_COMENTARIO_ARTIA',
                artiaActivityId,
                commentId: c.commentId,
              },
            });
          } catch (err) {
            avisos.push(
              `Horas enviadas, mas o comentário falhou: ${sanitizeString(err instanceof Error ? err.message : 'erro desconhecido')}`
            );
          }
        }
        if (parsed.data.customStatusId) {
          try {
            const st = await alterarStatusAtividadeArtia({
              artiaActivityId,
              customStatusId: parsed.data.customStatusId,
              folderId: parsed.data.folderId,
            });
            statusAtualizado = st.statusName;
            const novoStatusLocal = mapArtiaStatusToLocal(
              st.statusName,
              st.closesActivity
            ) as StatusAtividade;
            const bloqueadoPorCommit =
              atividade.tipo === TipoAtividade.PROJETO &&
              novoStatusLocal === StatusAtividade.CONCLUIDO &&
              !atividade.linkCommit;
            if (novoStatusLocal !== atividade.status && !bloqueadoPorCommit) {
              const agora = new Date();
              await prisma.$transaction(async (tx) => {
                await tx.atividade.update({
                  where: { id: atividade.id },
                  data: {
                    status: novoStatusLocal,
                    ultimaAtualizacaoPorId: user.id,
                    ultimaAtualizacaoEm: agora,
                  },
                });
                await registrarLog(
                  {
                    atividadeId: atividade.id,
                    usuarioId: user.id,
                    acao: AcaoLog.MUDANCA_STATUS,
                    valorAnterior: { status: atividade.status },
                    valorNovo: {
                      status: novoStatusLocal,
                      origem: 'APONTAMENTO_STATUS_ARTIA',
                      artiaActivityId,
                      artiaStatusName: st.statusName,
                      customStatusId: parsed.data.customStatusId,
                    },
                  },
                  tx
                );
              });
            } else {
              if (bloqueadoPorCommit) {
                avisos.push(
                  'Status atualizado no Artia, mas no FlowSync o Projeto exige Link do Commit para marcar como Concluído.'
                );
              }
              await registrarLog({
                atividadeId: atividade.id,
                usuarioId: user.id,
                acao: AcaoLog.ATUALIZACAO,
                valorAnterior: null,
                valorNovo: {
                  origem: 'APONTAMENTO_STATUS_ARTIA',
                  artiaActivityId,
                  artiaStatusName: st.statusName,
                  customStatusId: parsed.data.customStatusId,
                  ...(bloqueadoPorCommit ? { bloqueioLocal: 'PROJETO_SEM_COMMIT' } : {}),
                },
              });
            }
          } catch (err) {
            avisos.push(
              `Horas enviadas, mas o status no Artia falhou: ${sanitizeString(err instanceof Error ? err.message : 'erro desconhecido')}`
            );
          }
        }
      }

      const atualizado = await prisma.apontamentoHoras.findUnique({
        where: { id: criado.id },
        include: {
          usuario: {
            select: { id: true, nome: true, perfil: true },
          },
        },
      });

      emitRealtimeEvent({
        tipo: 'apontamento_criado',
        atividadeId: atividade.id,
        artiaActivityId,
        destinatariosIds: coletarDestinatariosAtividade(atividade),
        origemUsuarioId: user.id,
      });

      res.status(201).json({
        sucessoArtia: syncResult.sucesso,
        erroArtia: syncResult.erro,
        statusAtualizado,
        avisos,
        apontamento: atualizado,
      });
    } finally {
      releaseTimeEntryLock(lockKey);
    }
  })
);

// POST /api/atividades/:id/apontamentos/:apontamentoId/sync-artia (Reenvio manual)
router.post(
  '/:id/apontamentos/:apontamentoId/sync-artia',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const apontamentoId = String(req.params.apontamentoId);
    if (!isValidUuid(id) || !isValidUuid(apontamentoId)) {
      res.status(400).json({ error: 'Identificadores inválidos.' });
      return;
    }

    const user = req.user!;
    const atividade = await prisma.atividade.findUnique({
      where: { id },
      include: { participantes: { select: { usuarioId: true } } },
    });
    if (!atividade) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (!usuarioPodeAcessarAtividade(user, atividade)) {
      res.status(403).json({ error: 'Acesso negado.' });
      return;
    }

    const apontamento = await prisma.apontamentoHoras.findFirst({
      where: { id: apontamentoId, atividadeId: id },
    });
    if (!apontamento) {
      res.status(404).json({ error: 'Apontamento não encontrado.' });
      return;
    }

    if (apontamento.artiaSyncStatus === StatusSyncArtia.SINCRONIZADO) {
      res.status(409).json({
        error: 'Este apontamento já foi sincronizado com o Artia.',
      });
      return;
    }

    if (env.ARTIA_READ_ONLY) {
      res.status(409).json({ error: ARTIA_READ_ONLY_MSG });
      return;
    }

    // Reserva atômica: de dois reenvios simultâneos só um passa, senão as horas entram em dobro no Artia.
    // Um PENDENTE parado há mais de 2 min (ex.: servidor caiu no meio do envio) pode ser reenviado.
    const agora = new Date();
    const limitePendente = new Date(agora.getTime() - 2 * 60 * 1000);
    const reservado = await prisma.apontamentoHoras.updateMany({
      where: {
        id: apontamento.id,
        OR: [
          { artiaSyncStatus: StatusSyncArtia.ERRO },
          {
            artiaSyncStatus: StatusSyncArtia.PENDENTE,
            OR: [
              { artiaLastSyncAt: { lt: limitePendente } },
              { artiaLastSyncAt: null, criadoEm: { lt: limitePendente } },
            ],
          },
        ],
      },
      data: { artiaSyncStatus: StatusSyncArtia.PENDENTE, artiaLastSyncAt: agora },
    });
    if (reservado.count !== 1) {
      res.status(409).json({
        error: 'Este apontamento já está sendo enviado ao Artia. Aguarde e atualize a tela.',
      });
      return;
    }

    if (atividade.linkArtia) {
      const erroAcessoArtia = await verificarAcessoAtividadeArtia(user, atividade.linkArtia);
      if (erroAcessoArtia) {
        await prisma.apontamentoHoras.update({
          where: { id: apontamento.id },
          data: { artiaSyncStatus: apontamento.artiaSyncStatus },
        });
        res.status(403).json({ error: erroAcessoArtia });
        return;
      }
    }

    const syncResult = await apontarHorasNoArtia(apontamento, atividade, user.id, {
      nome: user.nome,
      email: user.email,
    });

    const atualizado = await prisma.apontamentoHoras.findUnique({
      where: { id: apontamento.id },
      include: {
        usuario: {
          select: { id: true, nome: true, perfil: true },
        },
      },
    });

    emitRealtimeEvent({
      tipo: 'apontamento_criado',
      atividadeId: atividade.id,
      destinatariosIds: coletarDestinatariosAtividade(atividade),
      origemUsuarioId: user.id,
    });

    res.status(syncResult.sucesso ? 200 : 502).json({
      sucessoArtia: syncResult.sucesso,
      erroArtia: syncResult.erro,
      error: syncResult.erro,
      apontamento: atualizado,
    });
  })
);

// DELETE /api/atividades/:id/apontamentos/:apontamentoId — apagar apontamento local ainda não sincronizado
router.delete(
  '/:id/apontamentos/:apontamentoId',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const apontamentoId = String(req.params.apontamentoId);
    if (!isValidUuid(id) || !isValidUuid(apontamentoId)) {
      res.status(400).json({ error: 'Identificadores inválidos.' });
      return;
    }

    const user = req.user!;
    const atividade = await prisma.atividade.findUnique({
      where: { id },
      include: { participantes: { select: { usuarioId: true } } },
    });
    if (!atividade) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }
    if (!usuarioPodeAcessarAtividade(user, atividade)) {
      res.status(403).json({ error: 'Acesso negado.' });
      return;
    }

    const apontamento = await prisma.apontamentoHoras.findFirst({
      where: { id: apontamentoId, atividadeId: id },
    });
    if (!apontamento) {
      res.status(404).json({ error: 'Apontamento não encontrado.' });
      return;
    }
    if (user.perfil === Perfil.COLABORADOR && apontamento.usuarioId !== user.id) {
      res.status(403).json({
        error: 'Você só pode apagar seus próprios apontamentos de horas.',
      });
      return;
    }
    if (apontamento.artiaTimeEntryId) {
      res.status(409).json({
        error:
          'Este apontamento já está sincronizado no Artia. Use a exclusão integrada com o Artia.',
      });
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.apontamentoHoras.delete({ where: { id: apontamento.id } });
      await registrarLog(
        {
          atividadeId: atividade.id,
          usuarioId: user.id,
          acao: AcaoLog.APONTAMENTO_HORAS_ARTIA,
          valorAnterior: {
            apontamentoId: apontamento.id,
            horas: apontamento.horas,
            data: apontamento.dataApontamento.toISOString().slice(0, 10),
            descricao: apontamento.descricao,
            artiaSyncStatus: apontamento.artiaSyncStatus,
          },
          valorNovo: {
            origem: 'EXCLUSAO_APONTAMENTO_LOCAL',
            apontamentoId: apontamento.id,
            excluido: true,
          },
        },
        tx
      );
    });

    emitRealtimeEvent({
      tipo: 'apontamento_criado',
      atividadeId: atividade.id,
      destinatariosIds: coletarDestinatariosAtividade(atividade),
      origemUsuarioId: user.id,
    });

    res.json({ sucesso: true, deletedId: apontamento.id });
  })
);

// GET /api/atividades/:id/logs (Somente TECH_LEAD)
router.get(
  '/:id/logs',
  requireRole(Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const atividadeId = String(req.params.id);
    if (!isValidUuid(atividadeId)) {
      res.status(400).json({ error: 'ID de atividade inválido.' });
      return;
    }

    const logs = await prisma.atividadeLog.findMany({
      where: { atividadeId },
      include: {
        usuario: {
          select: { id: true, nome: true, email: true, perfil: true },
        },
      },
      orderBy: { criadoEm: 'desc' },
    });

    res.json({ logs });
  })
);

export default router;
