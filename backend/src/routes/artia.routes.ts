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
  buildArtiaActivityUrl,
  extrairIdAtividadeArtia,
  listarAtividadesEquipeArtia,
  listarAtividadesPendentesArtia,
  listarHorasSprintsArtia,
  verificarAcessoAtividadeArtia,
} from '../services/artia.service';
import { registrarLog } from '../services/audit.service';
import { validateAndNormalizeAtividade } from '../validators/atividade.validator';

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

// Todas as rotas de integração do Artia exigem autenticação; escrita/importação continua bloqueada para TV
router.use(authenticate);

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
      const resultado = await listarAtividadesPendentesArtia({
        email: alvoUsuario.email,
        nome: alvoUsuario.nome,
      });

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

// GET /api/artia/equipe (Somente TECH_LEAD e TV — visão geral + rotação por membro da equipe no Artia)
router.get(
  '/equipe',
  requireRole(Perfil.TECH_LEAD, Perfil.TV),
  asyncHandler(async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    try {
      const resultado = await listarAtividadesEquipeArtia(forceRefresh);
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
      const resultado = await listarHorasSprintsArtia(mesAno, forceRefresh);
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

    res.status(201).json({ atividade: criada });
  })
);

export default router;
