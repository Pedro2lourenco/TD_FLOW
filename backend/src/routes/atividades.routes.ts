import { Router } from 'express';
import {
  AcaoLog,
  Ambiente,
  Perfil,
  Prisma,
  StatusAtividade,
  StatusSyncArtia,
  TipoAtividade,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler, isValidUuid } from '../lib/asyncHandler';
import { authenticate, requireRole } from '../middleware/auth';
import { validateAndNormalizeAtividade } from '../validators/atividade.validator';
import { env } from '../config/env';
import {
  registrarLog,
  registrarLogsDeAtualizacao,
} from '../services/audit.service';
import {
  ARTIA_READ_ONLY_MSG,
  apontarHorasNoArtia,
  sincronizarComArtia,
  verificarAcessoAtividadeArtia,
} from '../services/artia.service';

const router = Router();

const apontamentoSchema = z.object({
  horas: z.coerce
    .number()
    .positive('Informe uma quantidade de horas maior que zero')
    .max(24, 'O apontamento não pode exceder 24 horas por lançamento'),
  dataApontamento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe a data no formato AAAA-MM-DD')
    .refine((val) => {
      const d = new Date(`${val}T12:00:00.000Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
    }, 'Data de calendário inválida'),
  descricao: z
    .string()
    .trim()
    .min(3, 'Informe uma descrição com pelo menos 3 caracteres')
    .max(500, 'Descrição muito longa'),
});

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
  } satisfies Prisma.AtividadeInclude;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

router.use(authenticate);

// GET /api/atividades
// Isolamento estrito no backend: COLABORADOR só enxerga atividades onde responsavelId == req.user.id
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const andConditions: Prisma.AtividadeWhereInput[] = [];
    const where: Prisma.AtividadeWhereInput = {};

    if (user.perfil === Perfil.COLABORADOR) {
      where.responsavelId = user.id;
    } else {
      const responsavelId = req.query.responsavelId as string | undefined;
      if (responsavelId) {
        if (!isValidUuid(responsavelId)) {
          res.status(400).json({ error: 'Parâmetro responsavelId inválido.' });
          return;
        }
        where.responsavelId = responsavelId;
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

    if (user.perfil === Perfil.COLABORADOR && atividade.responsavelId !== user.id) {
      res.status(403).json({
        error: 'Acesso negado. Você só pode visualizar suas próprias atividades.',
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

    // COLABORADOR só pode criar atividades para si mesmo; TECH_LEAD não pode atribuir à conta TV
    let responsavelId = user.id;
    if (user.perfil === Perfil.TECH_LEAD && data.responsavelId) {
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
      responsavelId = alvo.id;
    }

    if (data.linkArtia) {
      const erroArtia = await verificarAcessoAtividadeArtia(user, data.linkArtia);
      if (erroArtia) {
        res.status(403).json({ error: erroArtia });
        return;
      }
    }

    const agora = new Date();
    const inicialArtiaStatus = data.linkArtia
      ? StatusSyncArtia.PENDENTE
      : StatusSyncArtia.NAO_APLICAVEL;

    // Gravação atômica da atividade + log de auditoria imutável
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
          artiaSyncStatus: inicialArtiaStatus,
          responsavelId,
          ultimaAtualizacaoPorId: user.id,
          ultimaAtualizacaoEm: agora,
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
            ambiente: created.ambiente,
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

    if (criada.linkArtia) {
      await sincronizarComArtia(criada, user.id, 'CRIACAO');
    }

    const atualizada = await prisma.atividade.findUnique({
      where: { id: criada.id },
      include: getAtividadeInclude(true),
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
    });

    if (!existente) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (user.perfil === Perfil.COLABORADOR && existente.responsavelId !== user.id) {
      res.status(403).json({
        error: 'Acesso negado. Você só pode editar suas próprias atividades.',
      });
      return;
    }

    const body = req.body;
    const mergedInput = {
      titulo: body.titulo ?? existente.titulo,
      descricao:
        body.descricao !== undefined ? body.descricao : existente.descricao,
      tipo: body.tipo ?? existente.tipo,
      status: body.status ?? existente.status,
      ambiente:
        body.ambiente !== undefined ? body.ambiente : existente.ambiente,
      linkArtia:
        body.linkArtia !== undefined ? body.linkArtia : existente.linkArtia,
      linkGlpi:
        body.linkGlpi !== undefined ? body.linkGlpi : existente.linkGlpi,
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

    // Valida reatribuição de responsável pela Tech Lead (não pode ser inativo nem perfil TV)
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

    if (data.linkArtia && data.linkArtia !== existente.linkArtia) {
      const erroArtia = await verificarAcessoAtividadeArtia(user, data.linkArtia);
      if (erroArtia) {
        res.status(403).json({ error: erroArtia });
        return;
      }
    }

    // Só comenta no Artia quando muda algo que aparece no comentário (evita spam e espera de até 15s)
    const precisaSincronizarArtia =
      Boolean(data.linkArtia) &&
      (data.linkArtia !== existente.linkArtia ||
        data.titulo !== existente.titulo ||
        data.status !== existente.status ||
        data.ambiente !== existente.ambiente);

    const agora = new Date();

    // Atualização atômica da atividade + gravação de logs de auditoria
    const atualizada = await prisma.$transaction(async (tx) => {
      const updated = await tx.atividade.update({
        where: { id: existente.id },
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

      await registrarLogsDeAtualizacao(existente, updated, user.id, tx);
      return updated;
    });

    if (precisaSincronizarArtia) {
      await sincronizarComArtia(atualizada, user.id, 'ATUALIZACAO');
    }

    const resultado = await prisma.atividade.findUnique({
      where: { id: atualizada.id },
      include: getAtividadeInclude(true),
    });

    res.json({ atividade: resultado });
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
    });

    if (!atividade) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (user.perfil === Perfil.COLABORADOR && atividade.responsavelId !== user.id) {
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
      select: { id: true, responsavelId: true },
    });

    if (!atividade) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (user.perfil === Perfil.COLABORADOR && atividade.responsavelId !== user.id) {
      res.status(403).json({
        error: 'Acesso negado aos apontamentos desta atividade.',
      });
      return;
    }

    const apontamentos = await prisma.apontamentoHoras.findMany({
      where: { atividadeId: id },
      include: {
        usuario: {
          select: { id: true, nome: true, perfil: true, fotoPerfilUrl: true },
        },
      },
      orderBy: [{ dataApontamento: 'desc' }, { criadoEm: 'desc' }],
    });

    res.json({ apontamentos });
  })
);

// POST /api/atividades/:id/apontamentos (Apontar horas no Artia)
router.post(
  '/:id/apontamentos',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'ID de atividade inválido.' });
      return;
    }

    const parsed = apontamentoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Dados de apontamento inválidos.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const user = req.user!;
    const atividade = await prisma.atividade.findUnique({
      where: { id },
    });

    if (!atividade) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (user.perfil === Perfil.COLABORADOR && atividade.responsavelId !== user.id) {
      res.status(403).json({
        error: 'Acesso negado. Você só pode apontar horas nas suas próprias atividades.',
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

    const criado = await prisma.apontamentoHoras.create({
      data: {
        atividadeId: atividade.id,
        usuarioId: user.id,
        horas: parsed.data.horas,
        dataApontamento: new Date(`${parsed.data.dataApontamento}T12:00:00.000Z`),
        descricao: parsed.data.descricao,
        artiaSyncStatus: StatusSyncArtia.PENDENTE,
      },
    });

    const syncResult = await apontarHorasNoArtia(criado, atividade, user.id);

    const atualizado = await prisma.apontamentoHoras.findUnique({
      where: { id: criado.id },
      include: {
        usuario: {
          select: { id: true, nome: true, perfil: true, fotoPerfilUrl: true },
        },
      },
    });

    res.status(201).json({
      sucessoArtia: syncResult.sucesso,
      erroArtia: syncResult.erro,
      apontamento: atualizado,
    });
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
    const atividade = await prisma.atividade.findUnique({ where: { id } });
    if (!atividade) {
      res.status(404).json({ error: 'Atividade não encontrada.' });
      return;
    }

    if (user.perfil === Perfil.COLABORADOR && atividade.responsavelId !== user.id) {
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

    const syncResult = await apontarHorasNoArtia(apontamento, atividade, user.id);

    const atualizado = await prisma.apontamentoHoras.findUnique({
      where: { id: apontamento.id },
      include: {
        usuario: {
          select: { id: true, nome: true, perfil: true, fotoPerfilUrl: true },
        },
      },
    });

    res.status(syncResult.sucesso ? 200 : 502).json({
      sucessoArtia: syncResult.sucesso,
      erroArtia: syncResult.erro,
      error: syncResult.erro,
      apontamento: atualizado,
    });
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
