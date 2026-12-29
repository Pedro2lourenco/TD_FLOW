import { Router } from 'express';
import { Ambiente, Perfil, Prisma } from '@prisma/client';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { asyncHandler, isValidUuid } from '../lib/asyncHandler';
import { authenticate, requireRole } from '../middleware/auth';
import {
  extrairIdsArtiaDeReferencias,
  verificarAtividadesArtiaConcluidas,
} from '../services/artia.service';

const router = Router();

function isSafeHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizarChamadoMudanca(raw: string | null | undefined):
  | { ok: true; value: string | null }
  | { ok: false; error: string } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { ok: true, value: null };

  const numMatch = trimmed.match(/^#?(\d{2,10})$/);
  if (numMatch) {
    const base = env.GLPI_WEB_URL.trim().replace(/\/+$/, '');
    return {
      ok: true,
      value: base ? `${base}/front/ticket.form.php?id=${numMatch[1]}` : `#${numMatch[1]}`,
    };
  }

  if (isSafeHttpsUrl(trimmed)) {
    return { ok: true, value: trimmed };
  }

  return {
    ok: false,
    error:
      'Chamado da mudança deve ser o número do chamado (ex.: 8026) ou um link https:// válido.',
  };
}

const optionalHttpsUrl = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .optional()
  .refine((v) => !v || isSafeHttpsUrl(v), 'O link deve começar com https://');

const atualizarPainelSchema = z.object({
  estado: z.nativeEnum(Ambiente),
  observacao: z.string().trim().max(2000).nullable().optional(),
});

const criarPendenciaSchema = z.object({
  chamadoMudanca: z.string().trim().min(1, 'Informe o número ou link do chamado.').max(500),
  linkCommit: optionalHttpsUrl,
  linkValidacao: optionalHttpsUrl,
  atividadeId: z.string().uuid().nullable().optional(),
  atividadeRef: z.string().trim().max(300).nullable().optional(),
  observacao: z.string().trim().max(2000).nullable().optional(),
});

const atualizarPendenciaSchema = z.object({
  pendente: z.boolean().optional(),
  chamadoMudanca: z.string().trim().min(1, 'Informe o número ou link do chamado.').max(500).optional(),
  linkCommit: optionalHttpsUrl,
  linkValidacao: optionalHttpsUrl,
  atividadeId: z.string().uuid().nullable().optional(),
  atividadeRef: z.string().trim().max(300).nullable().optional(),
  observacao: z.string().trim().max(2000).nullable().optional(),
});

const ATIVIDADE_SELECT = {
  id: true,
  titulo: true,
  tipo: true,
  status: true,
  responsavelId: true,
  participantes: { select: { usuarioId: true } },
};

const PAINEL_INCLUDE = {
  atividade: { select: ATIVIDADE_SELECT },
  ultimaAtualizacaoPor: {
    select: { id: true, nome: true, perfil: true },
  },
  pendencias: {
    orderBy: [{ pendente: 'desc' as const }, { criadoEm: 'desc' as const }],
    include: {
      atividade: { select: ATIVIDADE_SELECT },
      criadoPor: { select: { id: true, nome: true, perfil: true } },
    },
  },
};

type PainelCompleto = Prisma.PainelGetPayload<{ include: typeof PAINEL_INCLUDE }>;

// COLABORADOR só recebe os dados das atividades em que atua, como em /api/atividades
function painelParaResposta(painel: PainelCompleto, user: { id: string; perfil: Perfil }) {
  const filtrar = (atividade: PainelCompleto['atividade']) => {
    if (!atividade) return null;
    const { responsavelId, participantes, ...dados } = atividade;
    const podeVer =
      user.perfil !== Perfil.COLABORADOR ||
      responsavelId === user.id ||
      participantes.some((p) => p.usuarioId === user.id);
    return podeVer ? dados : null;
  };
  return {
    ...painel,
    atividade: filtrar(painel.atividade),
    pendencias: painel.pendencias.map((pd) => ({ ...pd, atividade: filtrar(pd.atividade) })),
  };
}

/** Devolve o erro a responder se alguma atividade vinculada não estiver concluída no Artia. */
async function erroAtividadesArtiaAbertas(
  refs: Array<string | null | undefined>
): Promise<{ status: number; error: string } | null> {
  const artiaIds = extrairIdsArtiaDeReferencias(refs);
  if (artiaIds.length === 0) return null;
  try {
    const check = await verificarAtividadesArtiaConcluidas(artiaIds);
    if (check.todasConcluidas) return null;
    // Só o ID: o status revelaria atividades de grupos do Artia que a pessoa não acessa
    const lista = check.pendentes.map((a) => `#${a.id}`).join(', ');
    return {
      status: 400,
      error: `Finalize primeiro no Artia as atividades em aberto: ${lista}.`,
    };
  } catch {
    return {
      status: 502,
      error:
        'Não foi possível confirmar no Artia se as atividades vinculadas foram finalizadas. Tente novamente.',
    };
  }
}

async function validarAtividadeVinculada(
  atividadeId: string | null | undefined,
  user: { id: string; perfil: Perfil }
): Promise<{ ok: true; value: string | null } | { ok: false; status: number; error: string }> {
  if (!atividadeId) return { ok: true, value: null };
  const atv = await prisma.atividade.findUnique({
    where: { id: atividadeId },
    select: { id: true, responsavelId: true },
  });
  if (!atv) {
    return { ok: false, status: 400, error: 'Atividade vinculada não encontrada.' };
  }
  if (user.perfil === Perfil.COLABORADOR && atv.responsavelId !== user.id) {
    return {
      ok: false,
      status: 403,
      error: 'Você só pode vincular suas próprias atividades.',
    };
  }
  return { ok: true, value: atv.id };
}

router.use(authenticate);

// GET /api/paineis
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const where: { projeto?: string; estado?: Ambiente } = {};
    if (typeof req.query.projeto === 'string' && req.query.projeto.trim()) {
      where.projeto = req.query.projeto.trim().slice(0, 120);
    }
    if (
      typeof req.query.estado === 'string' &&
      Object.values(Ambiente).includes(req.query.estado as Ambiente)
    ) {
      where.estado = req.query.estado as Ambiente;
    }

    const paineis = await prisma.painel.findMany({
      where,
      include: PAINEL_INCLUDE,
      orderBy: [{ projeto: 'asc' }, { categoria: 'asc' }, { nome: 'asc' }],
    });

    const artiaAccountId = Number.parseInt(env.ARTIA_ACCOUNT_ID, 10);
    const artiaBaseUrl =
      Number.isInteger(artiaAccountId) && artiaAccountId > 0
        ? `https://app.artia.com/a/${artiaAccountId}`
        : null;

    res.json({
      paineis: paineis.map((p) => painelParaResposta(p, req.user!)),
      artiaBaseUrl,
    });
  })
);

// PATCH /api/paineis/:id (Altera somente o estado entre Validação e Produção — bloqueia Produção se houver atividade Artia aberta)
router.patch(
  '/:id',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'ID de painel inválido.' });
      return;
    }

    const parsed = atualizarPainelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Dados inválidos para atualizar o estado do painel.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const user = req.user!;
    const existente = await prisma.painel.findUnique({
      where: { id },
      include: {
        atividade: { select: { linkArtia: true } },
        pendencias: {
          where: { pendente: true },
          include: { atividade: { select: { linkArtia: true } } },
        },
      },
    });
    if (!existente) {
      res.status(404).json({ error: 'Painel não encontrado.' });
      return;
    }

    // Regra: só permite mudar para Produção quando todas as atividades vinculadas no Artia estiverem concluídas
    if (parsed.data.estado === Ambiente.PRODUCAO) {
      const refs = [
        existente.atividadeRef,
        existente.atividade?.linkArtia,
        ...existente.pendencias.flatMap((pd) => [
          pd.atividadeRef,
          pd.atividade?.linkArtia,
        ]),
      ];
      const erroArtia = await erroAtividadesArtiaAbertas(refs);
      if (erroArtia) {
        res.status(erroArtia.status).json({ error: erroArtia.error });
        return;
      }
    }

    const observacaoFinal =
      parsed.data.observacao !== undefined
        ? parsed.data.observacao?.trim() || null
        : existente.observacao;
    const agora = new Date();

    const atualizado = await prisma.$transaction(async (tx) => {
      await tx.painel.update({
        where: { id: existente.id },
        data: {
          estado: parsed.data.estado,
          observacao: observacaoFinal,
          ultimaAtualizacaoPorId: user.id,
          ultimaAtualizacaoEm: agora,
        },
      });

      await tx.painelLog.create({
        data: {
          painelId: existente.id,
          usuarioId: user.id,
          estadoAnterior: existente.estado,
          estadoNovo: parsed.data.estado,
          chamadoMudanca: existente.chamadoMudanca,
          linkCommit: existente.linkCommit,
          linkValidacao: existente.linkValidacao,
          atividadeId: existente.atividadeId,
          atividadeRef: existente.atividadeRef,
          observacao: observacaoFinal,
        },
      });

      return tx.painel.findUniqueOrThrow({
        where: { id: existente.id },
        include: PAINEL_INCLUDE,
      });
    });

    res.json({ painel: painelParaResposta(atualizado, user) });
  })
);

// POST /api/paineis/:id/pendencias (Adiciona mais um chamado/commit/link de validação ao painel)
router.post(
  '/:id/pendencias',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'ID de painel inválido.' });
      return;
    }

    const parsed = criarPendenciaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Dados inválidos para adicionar chamado ao painel.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const chamado = normalizarChamadoMudanca(parsed.data.chamadoMudanca);
    if (!chamado.ok || !chamado.value) {
      res.status(400).json({
        error: chamado.ok ? 'Informe o chamado da mudança.' : chamado.error,
      });
      return;
    }

    const user = req.user!;
    const existente = await prisma.painel.findUnique({ where: { id } });
    if (!existente) {
      res.status(404).json({ error: 'Painel não encontrado.' });
      return;
    }

    const atvCheck = await validarAtividadeVinculada(parsed.data.atividadeId, user);
    if (!atvCheck.ok) {
      res.status(atvCheck.status).json({ error: atvCheck.error });
      return;
    }

    const linkCommitFinal = parsed.data.linkCommit?.trim() || null;
    const linkValidacaoFinal = parsed.data.linkValidacao?.trim() || null;
    const atividadeRefFinal = parsed.data.atividadeRef?.trim() || null;
    const observacaoFinal = parsed.data.observacao?.trim() || null;
    const agora = new Date();

    const atualizado = await prisma.$transaction(async (tx) => {
      await tx.painelPendencia.create({
        data: {
          painelId: existente.id,
          chamadoMudanca: chamado.value!,
          linkCommit: linkCommitFinal,
          linkValidacao: linkValidacaoFinal,
          atividadeId: atvCheck.value,
          atividadeRef: atividadeRefFinal,
          observacao: observacaoFinal,
          pendente: true,
          criadoPorId: user.id,
        },
      });

      // Ao anexar um chamado pendente, garante o painel em Validação e atualiza última alteração
      await tx.painel.update({
        where: { id: existente.id },
        data: {
          estado: Ambiente.VALIDACAO,
          chamadoMudanca: chamado.value!,
          linkCommit: linkCommitFinal ?? existente.linkCommit,
          linkValidacao: linkValidacaoFinal ?? existente.linkValidacao,
          ultimaAtualizacaoPorId: user.id,
          ultimaAtualizacaoEm: agora,
        },
      });

      await tx.painelLog.create({
        data: {
          painelId: existente.id,
          usuarioId: user.id,
          estadoAnterior: existente.estado,
          estadoNovo: Ambiente.VALIDACAO,
          chamadoMudanca: chamado.value!,
          linkCommit: linkCommitFinal,
          linkValidacao: linkValidacaoFinal,
          atividadeId: atvCheck.value,
          atividadeRef: atividadeRefFinal,
          observacao: observacaoFinal
            ? `[Novo chamado] ${observacaoFinal}`
            : '[Novo chamado anexado]',
        },
      });

      return tx.painel.findUniqueOrThrow({
        where: { id: existente.id },
        include: PAINEL_INCLUDE,
      });
    });

    res.status(201).json({ painel: painelParaResposta(atualizado, user) });
  })
);

// PATCH /api/paineis/:id/pendencias/:pendenciaId (Editar ou concluir/reabrir um chamado específico)
router.patch(
  '/:id/pendencias/:pendenciaId',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const pendenciaId = String(req.params.pendenciaId);
    if (!isValidUuid(id) || !isValidUuid(pendenciaId)) {
      res.status(400).json({ error: 'Identificadores inválidos.' });
      return;
    }

    const parsed = atualizarPendenciaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Dados inválidos para atualizar o chamado.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const user = req.user!;
    const pendencia = await prisma.painelPendencia.findFirst({
      where: { id: pendenciaId, painelId: id },
      include: { atividade: { select: { linkArtia: true } } },
    });
    if (!pendencia) {
      res.status(404).json({ error: 'Chamado pendente não encontrado.' });
      return;
    }

    // O vínculo decide se o Artia é conferido: se um COLABORADOR pudesse tirá-lo, pularia a regra de Produção.
    // Referências soltas em texto (sem ID de atividade local nem ID do Artia) podem ser completadas pelo colaborador.
    const temVinculo =
      Boolean(pendencia.atividadeId) ||
      extrairIdsArtiaDeReferencias([pendencia.atividadeRef]).length > 0;
    const mudouVinculo =
      (parsed.data.atividadeId !== undefined &&
        (parsed.data.atividadeId ?? null) !== pendencia.atividadeId) ||
      (parsed.data.atividadeRef !== undefined &&
        (parsed.data.atividadeRef || null) !== pendencia.atividadeRef);
    if (user.perfil === Perfil.COLABORADOR && temVinculo && mudouVinculo) {
      res.status(403).json({
        error: 'Apenas Tech Lead pode trocar ou remover a atividade vinculada a um chamado.',
      });
      return;
    }

    const painelAtual = await prisma.painel.findUnique({
      where: { id },
      include: { atividade: { select: { linkArtia: true } } },
    });
    if (!painelAtual) {
      res.status(404).json({ error: 'Painel não encontrado.' });
      return;
    }

    // Concluir o último chamado leva o painel a Produção: aí valem também os vínculos do próprio painel
    let podeIrParaProducao = false;
    if (parsed.data.pendente === false) {
      const outrosPendentes = await prisma.painelPendencia.count({
        where: { painelId: id, pendente: true, id: { not: pendenciaId } },
      });
      podeIrParaProducao = outrosPendentes === 0;
      const erroArtia = await erroAtividadesArtiaAbertas([
        pendencia.atividadeRef,
        pendencia.atividade?.linkArtia,
        ...(podeIrParaProducao
          ? [painelAtual.atividadeRef, painelAtual.atividade?.linkArtia]
          : []),
      ]);
      if (erroArtia) {
        res.status(erroArtia.status).json({ error: erroArtia.error });
        return;
      }
    }

    let chamadoFinal = pendencia.chamadoMudanca;
    if (parsed.data.chamadoMudanca !== undefined) {
      const chamado = normalizarChamadoMudanca(parsed.data.chamadoMudanca);
      if (!chamado.ok || !chamado.value) {
        res.status(400).json({
          error: chamado.ok ? 'Informe o chamado da mudança.' : chamado.error,
        });
        return;
      }
      chamadoFinal = chamado.value;
    }

    let atividadeIdFinal = pendencia.atividadeId;
    if (
      parsed.data.atividadeId !== undefined &&
      (parsed.data.atividadeId ?? null) !== pendencia.atividadeId
    ) {
      const atvCheck = await validarAtividadeVinculada(parsed.data.atividadeId, user);
      if (!atvCheck.ok) {
        res.status(atvCheck.status).json({ error: atvCheck.error });
        return;
      }
      atividadeIdFinal = atvCheck.value;
    }

    const linkCommitFinal =
      parsed.data.linkCommit !== undefined
        ? parsed.data.linkCommit?.trim() || null
        : pendencia.linkCommit;
    const linkValidacaoFinal =
      parsed.data.linkValidacao !== undefined
        ? parsed.data.linkValidacao?.trim() || null
        : pendencia.linkValidacao;
    const atividadeRefFinal =
      parsed.data.atividadeRef !== undefined
        ? parsed.data.atividadeRef?.trim() || null
        : pendencia.atividadeRef;
    const observacaoFinal =
      parsed.data.observacao !== undefined
        ? parsed.data.observacao?.trim() || null
        : pendencia.observacao;
    const pendenteFinal =
      parsed.data.pendente !== undefined ? parsed.data.pendente : pendencia.pendente;

    const agora = new Date();
    const atualizado = await prisma.$transaction(async (tx) => {
      await tx.painelPendencia.update({
        where: { id: pendencia.id },
        data: {
          chamadoMudanca: chamadoFinal,
          linkCommit: linkCommitFinal,
          linkValidacao: linkValidacaoFinal,
          atividadeId: atividadeIdFinal,
          atividadeRef: atividadeRefFinal,
          observacao: observacaoFinal,
          pendente: pendenteFinal,
          resolvidoEm:
            parsed.data.pendente !== undefined
              ? pendenteFinal
                ? null
                : agora
              : pendencia.resolvidoEm,
        },
      });

      const restantes = await tx.painelPendencia.count({
        where: { painelId: id, pendente: true },
      });
      const novoEstado =
        parsed.data.pendente !== undefined
          ? restantes === 0 && podeIrParaProducao
            ? Ambiente.PRODUCAO
            : Ambiente.VALIDACAO
          : painelAtual.estado;

      await tx.painel.update({
        where: { id },
        data: {
          estado: novoEstado,
          ultimaAtualizacaoPorId: user.id,
          ultimaAtualizacaoEm: agora,
        },
      });

      const obsLog =
        parsed.data.pendente !== undefined
          ? pendenteFinal
            ? '[Chamado reaberto]'
            : '[Chamado concluído]'
          : observacaoFinal
            ? `[Chamado editado] ${observacaoFinal}`
            : '[Chamado editado]';

      await tx.painelLog.create({
        data: {
          painelId: id,
          usuarioId: user.id,
          estadoAnterior: painelAtual.estado,
          estadoNovo: novoEstado,
          chamadoMudanca: chamadoFinal,
          linkCommit: linkCommitFinal,
          linkValidacao: linkValidacaoFinal,
          atividadeId: atividadeIdFinal,
          atividadeRef: atividadeRefFinal,
          observacao: obsLog,
        },
      });

      return tx.painel.findUniqueOrThrow({
        where: { id },
        include: PAINEL_INCLUDE,
      });
    });

    res.json({ painel: painelParaResposta(atualizado, user) });
  })
);

// GET /api/paineis/:id/logs (Bloqueado para conta TV e limitado aos 100 registros mais recentes)
router.get(
  '/:id/logs',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    if (!isValidUuid(id)) {
      res.status(400).json({ error: 'ID de painel inválido.' });
      return;
    }

    const logs = await prisma.painelLog.findMany({
      where: { painelId: id },
      take: 100,
      include: {
        usuario: { select: { id: true, nome: true, perfil: true } },
      },
      orderBy: { criadoEm: 'desc' },
    });

    res.json({ logs });
  })
);

export default router;
