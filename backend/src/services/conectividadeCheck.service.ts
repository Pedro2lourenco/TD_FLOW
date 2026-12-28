import { ServicoConectividade, StatusConectividade } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { verificarConexaoArtia } from './artia.service';
import { verificarConexaoGlpi } from './glpi.service';

export type StatusServicoVisual = StatusConectividade | 'NAO_CONFIGURADO';

export interface ServicoConectividadeResumo {
  servico: 'ARTIA' | 'GLPI';
  nome: string;
  configurado: boolean;
  modo: 'api' | 'web_only' | 'nao_configurado';
  status: StatusServicoVisual;
  conectado: boolean;
  httpStatus: number | null;
  latenciaMs: number | null;
  requestId: string | null;
  mensagem: string;
  verificadoEm: string;
}

export interface ConectividadeEventoResumo {
  id: string;
  servico: ServicoConectividade;
  status: StatusConectividade;
  operacao: string;
  httpStatus: number | null;
  latenciaMs: number | null;
  requestId: string | null;
  mensagem: string | null;
  criadoEm: string;
}

export interface ConectividadeIntegracoesResumo {
  atualizadoEm: string;
  emCache: boolean;
  artia: ServicoConectividadeResumo;
  glpi: ServicoConectividadeResumo;
  ultimosEventos: ConectividadeEventoResumo[];
}

const CACHE_TTL_MS = 120 * 1000;
const MIN_REFRESH_INTERVAL_MS = 15 * 1000;

let cachedProbes: {
  checkedAtMs: number;
  atualizadoEm: string;
  artia: ServicoConectividadeResumo;
  glpi: ServicoConectividadeResumo;
} | null = null;

let inFlightProbe: Promise<{
  checkedAtMs: number;
  atualizadoEm: string;
  artia: ServicoConectividadeResumo;
  glpi: ServicoConectividadeResumo;
}> | null = null;

export function resetarCacheConectividade(): void {
  cachedProbes = null;
  inFlightProbe = null;
}

async function executarSondas(usuarioId?: string | null) {
  const [artiaRes, glpiRes] = await Promise.all([
    verificarConexaoArtia(usuarioId),
    verificarConexaoGlpi(usuarioId),
  ]);
  const agora = new Date();
  const atualizadoEm = agora.toISOString();

  const artia: ServicoConectividadeResumo = {
    servico: 'ARTIA',
    nome: 'Artia API',
    configurado: artiaRes.configurado,
    modo: artiaRes.configurado ? 'api' : 'nao_configurado',
    status: artiaRes.status,
    conectado: artiaRes.conectado,
    httpStatus: artiaRes.httpStatus,
    latenciaMs: artiaRes.latenciaMs,
    requestId: artiaRes.requestId,
    mensagem: artiaRes.mensagem,
    verificadoEm: atualizadoEm,
  };

  const glpiModo = glpiRes.modo ?? (glpiRes.configurado ? 'api' : 'nao_configurado');
  const glpiStatus: StatusServicoVisual =
    glpiRes.status ??
    (glpiRes.conectado
      ? StatusConectividade.OK
      : glpiModo === 'nao_configurado'
        ? 'NAO_CONFIGURADO'
        : StatusConectividade.ERRO);

  const glpi: ServicoConectividadeResumo = {
    servico: 'GLPI',
    nome: 'GLPI API',
    configurado: glpiRes.configurado,
    modo: glpiModo,
    status: glpiStatus,
    conectado: Boolean(glpiRes.conectado),
    httpStatus: glpiRes.httpStatus ?? null,
    latenciaMs: glpiRes.latenciaMs ?? null,
    requestId: glpiRes.requestId ?? null,
    mensagem:
      glpiRes.erro ??
      (glpiRes.conectado
        ? 'API REST do GLPI conectada e respondendo normalmente.'
        : 'Não foi possível conectar ao GLPI.'),
    verificadoEm: atualizadoEm,
  };

  return {
    checkedAtMs: agora.getTime(),
    atualizadoEm,
    artia,
    glpi,
  };
}

async function buscarUltimosEventosSeguros(): Promise<ConectividadeEventoResumo[]> {
  try {
    const rows = await prisma.conectividadeLog.findMany({
      where: {
        servico: {
          in: [
            ServicoConectividade.ARTIA_AUTH,
            ServicoConectividade.ARTIA_GRAPHQL,
            ServicoConectividade.GLPI,
          ],
        },
      },
      orderBy: { criadoEm: 'desc' },
      take: 6,
      select: {
        id: true,
        servico: true,
        status: true,
        operacao: true,
        httpStatus: true,
        latenciaMs: true,
        requestId: true,
        mensagem: true,
        criadoEm: true,
      },
    });
    return rows.map((r) => ({
      id: r.id,
      servico: r.servico,
      status: r.status,
      operacao: r.operacao,
      httpStatus: r.httpStatus,
      latenciaMs: r.latenciaMs,
      requestId: r.requestId,
      mensagem: r.mensagem,
      criadoEm: r.criadoEm.toISOString(),
    }));
  } catch {
    return [];
  }
}

export async function obterResumoConectividadeApis(options: {
  forceRefresh?: boolean;
  usuarioId?: string | null;
} = {}): Promise<ConectividadeIntegracoesResumo> {
  const now = Date.now();
  const forceRefresh = Boolean(options.forceRefresh);

  const cacheValido =
    cachedProbes &&
    (forceRefresh
      ? now - cachedProbes.checkedAtMs < MIN_REFRESH_INTERVAL_MS
      : now - cachedProbes.checkedAtMs < CACHE_TTL_MS);

  let probe = cachedProbes;
  let emCache = false;

  if (cacheValido && cachedProbes) {
    probe = cachedProbes;
    emCache = true;
  } else {
    if (!inFlightProbe) {
      inFlightProbe = executarSondas(options.usuarioId)
        .then((fresh) => {
          cachedProbes = fresh;
          return fresh;
        })
        .finally(() => {
          inFlightProbe = null;
        });
    }
    probe = await inFlightProbe;
    emCache = false;
  }

  const ultimosEventos = await buscarUltimosEventosSeguros();

  return {
    atualizadoEm: probe.atualizadoEm,
    emCache,
    artia: probe.artia,
    glpi: probe.glpi,
    ultimosEventos,
  };
}
