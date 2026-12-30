import {
  Prisma,
  ServicoConectividade,
  StatusConectividade,
} from '@prisma/client';
import { prisma } from '../lib/prisma';
import { sanitizeForLog, sanitizeString } from '../lib/sanitize';

export interface ConectividadeLogInput {
  servico: ServicoConectividade;
  status: StatusConectividade;
  operacao: string;
  endpoint?: string | null;
  httpStatus?: number | null;
  latenciaMs?: number | null;
  requestId?: string | null;
  mensagem?: string | null;
  detalhes?: Record<string, unknown> | null;
  usuarioId?: string | null;
}

/**
 * Remove credenciais, query strings e fragmentos de URLs antes de persistir no log.
 */
export function sanitizarEndpointLog(endpoint?: string | null): string | null {
  if (!endpoint) return null;
  const trimmed = endpoint.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const clean = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
    return clean.slice(0, 255);
  } catch {
    return sanitizeString(trimmed).split('?')[0].slice(0, 255);
  }
}

export function classificarStatusHttpConectividade(
  httpStatus?: number | null,
  isTimeout = false
): StatusConectividade {
  if (isTimeout) return StatusConectividade.TIMEOUT;
  if (typeof httpStatus !== 'number') return StatusConectividade.ERRO;
  if (httpStatus >= 200 && httpStatus < 300) return StatusConectividade.OK;
  if (httpStatus === 401 || httpStatus === 403) {
    return StatusConectividade.ERRO_AUTENTICACAO;
  }
  if (
    httpStatus === 429 ||
    httpStatus === 502 ||
    httpStatus === 503 ||
    httpStatus === 504
  ) {
    return StatusConectividade.INDISPONIVEL;
  }
  return StatusConectividade.ERRO;
}

const ultimoStatusPorServico = new Map<ServicoConectividade, StatusConectividade>();

export function resetarEstadoLogConectividade(): void {
  ultimoStatusPorServico.clear();
}

/**
 * Grava registro imutável na tabela `conectividade_logs` (Neon) apenas quando há
 * erro ou mudança de status (evita gravar `OK` repetido a cada polling), sem propagar
 * erro de persistência e sem gravar segredos/tokens.
 */
export async function registrarLogConectividade(
  input: ConectividadeLogInput
): Promise<void> {
  const statusAnterior = ultimoStatusPorServico.get(input.servico);
  const ehErro = input.status !== StatusConectividade.OK;
  const mudouStatus = statusAnterior !== input.status;

  if (!ehErro && !mudouStatus) {
    return;
  }

  ultimoStatusPorServico.set(input.servico, input.status);

  try {
    const operacaoLimpa = sanitizeString(input.operacao.trim()).slice(0, 120) || 'desconhecida';
    const endpointLimpo = sanitizarEndpointLog(input.endpoint);
    const requestIdLimpo = input.requestId
      ? sanitizeString(input.requestId.trim()).slice(0, 120)
      : null;
    const mensagemLimpa = input.mensagem
      ? sanitizeString(input.mensagem.trim()).slice(0, 2000)
      : null;
    const latenciaLimpa =
      typeof input.latenciaMs === 'number' && Number.isFinite(input.latenciaMs)
        ? Math.max(0, Math.round(input.latenciaMs))
        : null;
    const httpStatusLimpo =
      typeof input.httpStatus === 'number' &&
      Number.isInteger(input.httpStatus) &&
      input.httpStatus >= 100 &&
      input.httpStatus <= 599
        ? input.httpStatus
        : null;
    const detalhesLimpos = input.detalhes
      ? (sanitizeForLog(input.detalhes) as Prisma.InputJsonValue)
      : Prisma.JsonNull;

    await prisma.conectividadeLog.create({
      data: {
        servico: input.servico,
        status: input.status,
        operacao: operacaoLimpa,
        endpoint: endpointLimpo,
        httpStatus: httpStatusLimpo,
        latenciaMs: latenciaLimpa,
        requestId: requestIdLimpo,
        mensagem: mensagemLimpa,
        detalhes: detalhesLimpos,
        usuarioId: input.usuarioId ?? null,
      },
    });
  } catch (err) {
    // Nunca quebra a requisição principal se o banco estiver indisponível
    const msg = err instanceof Error ? sanitizeString(err.message) : 'erro desconhecido';
    console.error('[FlowSync ConectividadeLog Error]:', msg);
  }
}
