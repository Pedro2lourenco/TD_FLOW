import { Router } from 'express';
import { Perfil, TipoExcecaoCalendario } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler, isValidUuid } from '../lib/asyncHandler';
import { sanitizeString } from '../lib/sanitize';
import { authenticate, requireRole } from '../middleware/auth';
import { emitRealtimeEvent } from '../lib/realtime';
import {
  ArtiaMonthCalendarEntry,
  listarApontamentosMesArtia,
  listarMembrosEquipeArtiaResumo,
  resolverUsuarioArtia,
} from '../services/artia.service';
import {
  calcularCalendarioMes,
  HORAS_DIA_UTIL_PADRAO,
  HORAS_MEIO_EXPEDIENTE_PADRAO,
  obterHojeSaoPauloIso,
  parseMesAno,
} from '../services/calendario.service';

const router = Router();
router.use(authenticate);

function mesAnoAtualSaoPaulo(): string {
  const hoje = obterHojeSaoPauloIso();
  const [ano, mes] = hoje.split('-');
  return `${mes}/${ano}`;
}

function isIsoDateValid(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const d = new Date(`${val}T12:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
}

const excecaoCalendarioSchema = z.object({
  tipo: z.nativeEnum(TipoExcecaoCalendario),
  nome: z
    .string()
    .trim()
    .min(2, 'Informe a descrição do feriado ou expediente (mínimo 2 caracteres).')
    .max(120, 'Descrição muito longa (máximo 120 caracteres).'),
  horasEsperadas: z.coerce
    .number()
    .min(0, 'Horas esperadas não podem ser negativas.')
    .max(12, 'Horas esperadas não podem exceder 12h.')
    .optional(),
});

interface DivisaoPorTipo {
  trabalho: number;
  horaExtra: number;
  ausencia: number;
  outros: number;
}

interface DivisaoPorDestino {
  destino: string;
  horas: number;
  emSprint: boolean;
}

function classificarTipoApontamento(tipo?: string | null): keyof DivisaoPorTipo {
  if (!tipo) return 'trabalho';
  const norm = tipo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  if (norm.includes('extra')) return 'horaExtra';
  if (norm.includes('ausenc') || norm.includes('falta') || norm.includes('atestado')) {
    return 'ausencia';
  }
  if (norm.includes('trabalho') || norm.includes('normal') || norm.includes('periodo')) {
    return 'trabalho';
  }
  return 'outros';
}

function agregarDivisoes(entries: ArtiaMonthCalendarEntry[]): {
  totalHoras: number;
  totalLancamentos: number;
  porTipo: DivisaoPorTipo;
  porDestino: DivisaoPorDestino[];
} {
  const porTipo: DivisaoPorTipo = { trabalho: 0, horaExtra: 0, ausencia: 0, outros: 0 };
  const destMap = new Map<string, { destino: string; horas: number; emSprint: boolean }>();
  let totalHoras = 0;

  for (const e of entries) {
    const dur = typeof e.duration === 'number' && e.duration > 0 ? e.duration : 0;
    if (dur <= 0) continue;
    totalHoras += dur;
    porTipo[classificarTipoApontamento(e.tipoApontamento)] += dur;

    const destKey = `${e.destino}::${e.emSprint ? 's' : 'f'}`;
    const prev = destMap.get(destKey);
    if (prev) {
      prev.horas += dur;
    } else {
      destMap.set(destKey, { destino: e.destino, horas: dur, emSprint: e.emSprint });
    }
  }

  return {
    totalHoras: Number(totalHoras.toFixed(2)),
    totalLancamentos: entries.length,
    porTipo: {
      trabalho: Number(porTipo.trabalho.toFixed(2)),
      horaExtra: Number(porTipo.horaExtra.toFixed(2)),
      ausencia: Number(porTipo.ausencia.toFixed(2)),
      outros: Number(porTipo.outros.toFixed(2)),
    },
    porDestino: Array.from(destMap.values())
      .map((d) => ({ ...d, horas: Number(d.horas.toFixed(2)) }))
      .sort((a, b) => b.horas - a.horas || a.destino.localeCompare(b.destino)),
  };
}

function calcularPercentual(valor: number, meta: number): number {
  if (meta <= 0) return valor > 0 ? 100 : 0;
  return Number(((valor / meta) * 100).toFixed(1));
}

// GET /api/calendario/mensal?mesAno=MM/AAAA&usuarioId=<uuid>&artiaUserId=<int>&refresh=1
router.get(
  '/mensal',
  requireRole(Perfil.COLABORADOR, Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const mesAnoRaw =
      typeof req.query.mesAno === 'string' && req.query.mesAno.trim()
        ? req.query.mesAno.trim()
        : mesAnoAtualSaoPaulo();
    const forceRefresh = req.query.refresh === '1';

    const parsedMes = parseMesAno(mesAnoRaw);
    if (!parsedMes) {
      res.status(400).json({ error: 'Parâmetro mesAno inválido. Use MM/AAAA (ex.: 12/2026).' });
      return;
    }

    const requestedUsuarioId =
      typeof req.query.usuarioId === 'string' && req.query.usuarioId.trim()
        ? req.query.usuarioId.trim()
        : null;
    const requestedArtiaUserIdRaw =
      typeof req.query.artiaUserId === 'string' && req.query.artiaUserId.trim()
        ? req.query.artiaUserId.trim()
        : null;

    // Anti-IDOR: COLABORADOR só pode consultar o próprio calendário/progresso
    if (user.perfil === Perfil.COLABORADOR) {
      if (
        (requestedUsuarioId && requestedUsuarioId !== user.id) ||
        requestedArtiaUserIdRaw
      ) {
        res.status(403).json({
          error: 'Colaboradores podem visualizar apenas o próprio calendário de horas.',
        });
        return;
      }
    }

    let requestedArtiaUserId: number | null = null;
    if (requestedArtiaUserIdRaw) {
      if (!/^\d+$/.test(requestedArtiaUserIdRaw)) {
        res.status(400).json({ error: 'Parâmetro artiaUserId inválido.' });
        return;
      }
      requestedArtiaUserId = Number.parseInt(requestedArtiaUserIdRaw, 10);
    }

    const excecoesDb = await prisma.calendarioExcecao.findMany({
      where: {
        data: {
          gte: parsedMes.dataInicio,
          lte: parsedMes.dataFim,
        },
      },
      orderBy: { data: 'asc' },
    });

    const calendario = calcularCalendarioMes(
      parsedMes.mesAno,
      excecoesDb.map((e) => ({
        id: e.id,
        data: e.data,
        tipo: e.tipo,
        nome: e.nome,
        horasEsperadas: e.horasEsperadas,
      }))
    );

    try {
      let alvoNome = user.nome;
      let alvoEmail: string | null = user.email;
      let alvoUsuarioId: string | null = user.id;
      let alvoArtiaUserId: number | null = null;

      if (user.perfil === Perfil.TECH_LEAD && requestedUsuarioId) {
        if (!isValidUuid(requestedUsuarioId)) {
          res.status(400).json({ error: 'Parâmetro usuarioId inválido.' });
          return;
        }
        const alvo = await prisma.usuario.findUnique({
          where: { id: requestedUsuarioId },
          select: { id: true, nome: true, email: true, ativo: true, perfil: true },
        });
        if (!alvo || !alvo.ativo || alvo.perfil === Perfil.TV) {
          res.status(404).json({ error: 'Colaborador não encontrado ou inativo.' });
          return;
        }
        alvoNome = alvo.nome;
        alvoEmail = alvo.email;
        alvoUsuarioId = alvo.id;
      }

      if (user.perfil === Perfil.COLABORADOR) {
        const artiaUser = await resolverUsuarioArtia({
          email: user.email,
          nome: user.nome,
        });
        alvoArtiaUserId = artiaUser?.userId ?? null;
        if (artiaUser?.name) alvoNome = artiaUser.name;

        const monthRes = alvoArtiaUserId
          ? await listarApontamentosMesArtia({
              dataInicio: calendario.dataInicio,
              dataFim: calendario.dataFim,
              filterArtiaUserId: alvoArtiaUserId,
              forceRefresh,
            })
          : { apontamentos: [] as ArtiaMonthCalendarEntry[] };

        const entriesAlvo = monthRes.apontamentos;
        const resumoAlvo = agregarDivisoes(entriesAlvo);
        const entriesByDate = new Map<string, ArtiaMonthCalendarEntry[]>();
        for (const e of entriesAlvo) {
          const d = e.dateAt.slice(0, 10);
          const arr = entriesByDate.get(d);
          if (arr) arr.push(e);
          else entriesByDate.set(d, [e]);
        }

        const diasComApontamentos = calendario.dias.map((dia) => {
          const lista = entriesByDate.get(dia.data) ?? [];
          const horasApontadas = Number(
            lista.reduce((acc, item) => acc + item.duration, 0).toFixed(2)
          );
          return {
            ...dia,
            horasApontadas,
            apontamentos: lista,
          };
        });

        res.json({
          calendario: {
            ...calendario,
            dias: diasComApontamentos,
          },
          usuarioAlvo: {
            usuarioId: alvoUsuarioId,
            artiaUserId: alvoArtiaUserId,
            nome: alvoNome,
            ehProprioUsuario: true,
          },
          resumo: {
            ...resumoAlvo,
            horasEsperadasMes: calendario.horasEsperadasMes,
            horasEsperadasAteHoje: calendario.horasEsperadasAteHoje,
            percentualMes: calcularPercentual(
              resumoAlvo.totalHoras,
              calendario.horasEsperadasMes
            ),
            percentualAteHoje: calcularPercentual(
              resumoAlvo.totalHoras,
              calendario.horasEsperadasAteHoje
            ),
            saldoMes: Number(
              (resumoAlvo.totalHoras - calendario.horasEsperadasMes).toFixed(2)
            ),
            saldoAteHoje: Number(
              (resumoAlvo.totalHoras - calendario.horasEsperadasAteHoje).toFixed(2)
            ),
          },
          equipeResumo: null,
        });
        return;
      }

      // Visão TECH_LEAD: busca equipe + apontamentos do mês para barra de progresso de todos e calendário do alvo
      const [membrosEquipe, usuariosLocais] = await Promise.all([
        listarMembrosEquipeArtiaResumo(
          { nome: user.nome, email: user.email, perfil: user.perfil },
          forceRefresh
        ),
        prisma.usuario.findMany({
          where: { ativo: true, perfil: { not: Perfil.TV } },
          select: { id: true, nome: true, email: true, perfil: true },
        }),
      ]);

      const localByEmail = new Map<string, { id: string; nome: string }>();
      for (const u of usuariosLocais) {
        localByEmail.set(u.email.trim().toLowerCase(), { id: u.id, nome: u.nome });
      }

      const accountIdsExtras = Array.from(
        new Set(membrosEquipe.flatMap((m) => m.accountIds))
      );

      // Resolve o Artia userId alvo
      if (requestedArtiaUserId) {
        alvoArtiaUserId = requestedArtiaUserId;
        const m = membrosEquipe.find((x) => x.artiaUserId === requestedArtiaUserId);
        if (m) {
          alvoNome = m.nome;
          alvoEmail = m.email;
          alvoUsuarioId = m.email
            ? localByEmail.get(m.email.toLowerCase())?.id ?? null
            : null;
        }
      } else {
        const artiaUser = await resolverUsuarioArtia({
          email: alvoEmail,
          nome: alvoNome,
        });
        alvoArtiaUserId = artiaUser?.userId ?? null;
        if (artiaUser?.name) alvoNome = artiaUser.name;
      }

      const monthAllRes = await listarApontamentosMesArtia({
        dataInicio: calendario.dataInicio,
        dataFim: calendario.dataFim,
        filterArtiaUserId: null,
        accountIdsExtras,
        forceRefresh,
      });

      const entriesByUserId = new Map<number, ArtiaMonthCalendarEntry[]>();
      const nameByUserId = new Map<number, string>();
      for (const e of monthAllRes.apontamentos) {
        if (typeof e.userId === 'number' && e.userId > 0) {
          const list = entriesByUserId.get(e.userId);
          if (list) list.push(e);
          else entriesByUserId.set(e.userId, [e]);
          if (e.registeredByName && !nameByUserId.has(e.userId)) {
            nameByUserId.set(e.userId, e.registeredByName);
          }
        }
      }

      // Se o Tech Lead selecionou alguém que não está na equipe padrão, garante os apontamentos dele
      let entriesAlvo = alvoArtiaUserId ? entriesByUserId.get(alvoArtiaUserId) ?? [] : [];
      if (alvoArtiaUserId && entriesAlvo.length === 0 && requestedArtiaUserId) {
        const specificRes = await listarApontamentosMesArtia({
          dataInicio: calendario.dataInicio,
          dataFim: calendario.dataFim,
          filterArtiaUserId: alvoArtiaUserId,
          forceRefresh,
        });
        entriesAlvo = specificRes.apontamentos;
      }

      const resumoAlvo = agregarDivisoes(entriesAlvo);
      const entriesByDate = new Map<string, ArtiaMonthCalendarEntry[]>();
      for (const e of entriesAlvo) {
        const d = e.dateAt.slice(0, 10);
        const arr = entriesByDate.get(d);
        if (arr) arr.push(e);
        else entriesByDate.set(d, [e]);
      }

      const diasComApontamentos = calendario.dias.map((dia) => {
        const lista = entriesByDate.get(dia.data) ?? [];
        const horasApontadas = Number(
          lista.reduce((acc, item) => acc + item.duration, 0).toFixed(2)
        );
        return {
          ...dia,
          horasApontadas,
          apontamentos: lista,
        };
      });

      // Monta visão de progresso + divisões para todos os membros da equipe
      const teamMemberIds = new Set<number>(membrosEquipe.map((m) => m.artiaUserId));
      const equipeResumo = membrosEquipe.map((m) => {
        const userEntries = entriesByUserId.get(m.artiaUserId) ?? [];
        const agg = agregarDivisoes(userEntries);
        const local = m.email ? localByEmail.get(m.email.toLowerCase()) : undefined;
        return {
          usuarioId: local?.id ?? null,
          artiaUserId: m.artiaUserId,
          nome: m.nome,
          ...agg,
          horasEsperadasMes: calendario.horasEsperadasMes,
          horasEsperadasAteHoje: calendario.horasEsperadasAteHoje,
          percentualMes: calcularPercentual(agg.totalHoras, calendario.horasEsperadasMes),
          percentualAteHoje: calcularPercentual(
            agg.totalHoras,
            calendario.horasEsperadasAteHoje
          ),
          saldoMes: Number((agg.totalHoras - calendario.horasEsperadasMes).toFixed(2)),
          saldoAteHoje: Number((agg.totalHoras - calendario.horasEsperadasAteHoje).toFixed(2)),
        };
      });

      // Se a equipe configurada não retornou outros membros além do próprio líder, inclui quem apontou no mês
      if (equipeResumo.length <= 1) {
        for (const [uid, userEntries] of entriesByUserId.entries()) {
          if (teamMemberIds.has(uid)) continue;
          const agg = agregarDivisoes(userEntries);
          equipeResumo.push({
            usuarioId: null,
            artiaUserId: uid,
            nome: nameByUserId.get(uid) ?? `Usuário Artia #${uid}`,
            ...agg,
            horasEsperadasMes: calendario.horasEsperadasMes,
            horasEsperadasAteHoje: calendario.horasEsperadasAteHoje,
            percentualMes: calcularPercentual(agg.totalHoras, calendario.horasEsperadasMes),
            percentualAteHoje: calcularPercentual(
              agg.totalHoras,
              calendario.horasEsperadasAteHoje
            ),
            saldoMes: Number((agg.totalHoras - calendario.horasEsperadasMes).toFixed(2)),
            saldoAteHoje: Number((agg.totalHoras - calendario.horasEsperadasAteHoje).toFixed(2)),
          });
        }
      }

      equipeResumo.sort(
        (a, b) => b.totalHoras - a.totalHoras || a.nome.localeCompare(b.nome)
      );

      res.json({
        calendario: {
          ...calendario,
          dias: diasComApontamentos,
        },
        usuarioAlvo: {
          usuarioId: alvoUsuarioId,
          artiaUserId: alvoArtiaUserId,
          nome: alvoNome,
          ehProprioUsuario:
            alvoUsuarioId === user.id ||
            (alvoEmail !== null &&
              alvoEmail.trim().toLowerCase() === user.email.trim().toLowerCase()),
        },
        resumo: {
          ...resumoAlvo,
          horasEsperadasMes: calendario.horasEsperadasMes,
          horasEsperadasAteHoje: calendario.horasEsperadasAteHoje,
          percentualMes: calcularPercentual(
            resumoAlvo.totalHoras,
            calendario.horasEsperadasMes
          ),
          percentualAteHoje: calcularPercentual(
            resumoAlvo.totalHoras,
            calendario.horasEsperadasAteHoje
          ),
          saldoMes: Number(
            (resumoAlvo.totalHoras - calendario.horasEsperadasMes).toFixed(2)
          ),
          saldoAteHoje: Number(
            (resumoAlvo.totalHoras - calendario.horasEsperadasAteHoje).toFixed(2)
          ),
        },
        equipeResumo,
      });
    } catch (err) {
      const rawMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar o calendário mensal de apontamentos.';
      res.status(502).json({ error: sanitizeString(rawMsg) });
    }
  })
);

// PUT /api/calendario/excecoes/:data — cadastra/atualiza feriado, meio expediente ou dia útil normal (exclusivo TECH_LEAD)
router.put(
  '/excecoes/:data',
  requireRole(Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const data = String(req.params.data ?? '').trim();
    if (!isIsoDateValid(data)) {
      res.status(400).json({ error: 'Data inválida. Use o formato AAAA-MM-DD.' });
      return;
    }

    const parsed = excecaoCalendarioSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'Dados de exceção de calendário inválidos.',
      });
      return;
    }

    const { tipo, nome } = parsed.data;
    const horasEsperadas =
      tipo === TipoExcecaoCalendario.FERIADO
        ? 0
        : parsed.data.horasEsperadas !== undefined
          ? Number(parsed.data.horasEsperadas.toFixed(2))
          : tipo === TipoExcecaoCalendario.MEIO_EXPEDIENTE
            ? HORAS_MEIO_EXPEDIENTE_PADRAO
            : HORAS_DIA_UTIL_PADRAO;

    const salvo = await prisma.calendarioExcecao.upsert({
      where: { data },
      create: {
        data,
        tipo,
        nome,
        horasEsperadas,
        criadoPorId: req.user!.id,
      },
      update: {
        tipo,
        nome,
        horasEsperadas,
        criadoPorId: req.user!.id,
      },
    });

    emitRealtimeEvent({
      tipo: 'calendario_atualizado',
      origemUsuarioId: req.user!.id,
    });
    res.json({ excecao: salvo });
  })
);

// DELETE /api/calendario/excecoes/:data — remove ajuste manual e restaura regra automática (exclusivo TECH_LEAD)
router.delete(
  '/excecoes/:data',
  requireRole(Perfil.TECH_LEAD),
  asyncHandler(async (req, res) => {
    const data = String(req.params.data ?? '').trim();
    if (!isIsoDateValid(data)) {
      res.status(400).json({ error: 'Data inválida. Use o formato AAAA-MM-DD.' });
      return;
    }

    await prisma.calendarioExcecao.deleteMany({ where: { data } });
    emitRealtimeEvent({
      tipo: 'calendario_atualizado',
      origemUsuarioId: req.user!.id,
    });
    res.json({ ok: true, data });
  })
);

export default router;
