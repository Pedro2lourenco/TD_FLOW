import { Router } from 'express';
import { Perfil } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler, isValidUuid } from '../lib/asyncHandler';
import { encerrarConexoesUsuario } from '../lib/realtime';
import { authenticate, requireRole } from '../middleware/auth';

const router = Router();

const alterarPerfilSchema = z.object({
  perfil: z.enum(['COLABORADOR', 'TECH_LEAD']),
});

// Listagem de membros da equipe: TECH_LEAD (completo) e TV (dados públicos mínimos para rotação)
router.get(
  '/',
  authenticate,
  requireRole(Perfil.TECH_LEAD, Perfil.TV),
  asyncHandler(async (req, res) => {
    const isTv = req.user?.perfil === Perfil.TV;

    const usuarios = await prisma.usuario.findMany({
      where: {
        ativo: true,
        perfil: { not: Perfil.TV },
      },
      select: {
        id: true,
        nome: true,
        email: !isTv,
        perfil: true,
        fotoPerfilUrl: true,
      },
      orderBy: { nome: 'asc' },
    });

    res.json({ usuarios });
  })
);

// Promoção / ajuste de perfil restrito exclusivamente à TECH_LEAD
router.patch(
  '/:id/perfil',
  authenticate,
  requireRole(Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const targetId = String(req.params.id);
    if (!isValidUuid(targetId)) {
      res.status(400).json({ error: 'ID de usuário inválido.' });
      return;
    }

    if (targetId === req.user!.id) {
      res.status(400).json({
        error: 'Você não pode alterar o próprio perfil de liderança.',
      });
      return;
    }

    const parsed = alterarPerfilSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Perfil inválido.' });
      return;
    }

    const alvo = await prisma.usuario.findUnique({
      where: { id: targetId },
      select: { id: true, perfil: true, ativo: true },
    });

    if (!alvo || !alvo.ativo) {
      res.status(404).json({ error: 'Usuário não encontrado ou inativo.' });
      return;
    }

    if (alvo.perfil === Perfil.TV) {
      res.status(400).json({
        error: 'Contas dedicadas de TV não podem ter seu perfil alterado por esta rota.',
      });
      return;
    }

    const atualizado = await prisma.usuario.update({
      where: { id: targetId },
      data: {
        perfil:
          parsed.data.perfil === 'TECH_LEAD'
            ? Perfil.TECH_LEAD
            : Perfil.COLABORADOR,
      },
      select: {
        id: true,
        nome: true,
        email: true,
        perfil: true,
        fotoPerfilUrl: true,
      },
    });

    encerrarConexoesUsuario(atualizado.id);

    console.info(
      '[FlowSync Security Audit]',
      JSON.stringify({
        event: 'ROLE_CHANGED',
        actorId: req.user!.id,
        targetId: atualizado.id,
        from: alvo.perfil,
        to: atualizado.perfil,
        at: new Date().toISOString(),
      })
    );

    res.json({ usuario: atualizado });
  })
);

export default router;
