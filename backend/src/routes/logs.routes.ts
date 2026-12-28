import { Router } from 'express';
import {
  AcaoLog,
  Perfil,
  Prisma,
  ServicoConectividade,
  StatusConectividade,
} from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncHandler, isValidUuid } from '../lib/asyncHandler';
import { authenticate, requireRole } from '../middleware/auth';

const router = Router();

// Logs gerais da equipe são exclusivos da Tech Lead
router.use(authenticate, requireRole(Perfil.TECH_LEAD));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const where: Prisma.AtividadeLogWhereInput = {};

    const atividadeId = req.query.atividadeId as string | undefined;
    if (atividadeId) {
      if (!isValidUuid(atividadeId)) {
        res.status(400).json({ error: 'Parâmetro atividadeId inválido.' });
        return;
      }
      where.atividadeId = atividadeId;
    }

    const usuarioId = req.query.usuarioId as string | undefined;
    if (usuarioId) {
      if (!isValidUuid(usuarioId)) {
        res.status(400).json({ error: 'Parâmetro usuarioId inválido.' });
        return;
      }
      where.usuarioId = usuarioId;
    }

    const acao = req.query.acao as AcaoLog | undefined;
    if (acao && Object.values(AcaoLog).includes(acao)) {
      where.acao = acao;
    }

    const limitRaw = Number(req.query.limit ?? 100);
    const take = Number.isFinite(limitRaw)
      ? Math.min(Math.max(limitRaw, 1), 250)
      : 100;

    const logs = await prisma.atividadeLog.findMany({
      where,
      take,
      include: {
        usuario: {
          select: { id: true, nome: true, email: true, perfil: true },
        },
        atividade: {
          select: { id: true, titulo: true, tipo: true, status: true },
        },
      },
      orderBy: { criadoEm: 'desc' },
    });

    res.json({ logs });
  })
);

// GET /api/logs/conectividade — histórico de conectividade (Artia, Neon, GLPI, SMTP) exclusivo para TECH_LEAD
router.get(
  '/conectividade',
  asyncHandler(async (req, res) => {
    const where: Prisma.ConectividadeLogWhereInput = {};

    const servico = req.query.servico as ServicoConectividade | undefined;
    if (servico) {
      if (!Object.values(ServicoConectividade).includes(servico)) {
        res.status(400).json({ error: 'Parâmetro servico inválido.' });
        return;
      }
      where.servico = servico;
    }

    const status = req.query.status as StatusConectividade | undefined;
    if (status) {
      if (!Object.values(StatusConectividade).includes(status)) {
        res.status(400).json({ error: 'Parâmetro status inválido.' });
        return;
      }
      where.status = status;
    }

    const limitRaw = Number(req.query.limit ?? 100);
    const take = Number.isFinite(limitRaw)
      ? Math.min(Math.max(limitRaw, 1), 250)
      : 100;

    const logs = await prisma.conectividadeLog.findMany({
      where,
      take,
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
