import { ServicoConectividade, StatusConectividade } from '@prisma/client';
import { env } from '../config/env';
import { sanitizeString } from '../lib/sanitize';
import {
  classificarStatusHttpConectividade,
  registrarLogConectividade,
} from './conectividadeLog.service';

export interface GlpiStatusResult {
  configurado: boolean;
  modo?: 'api' | 'web_only' | 'nao_configurado';
  status?: StatusConectividade | 'NAO_CONFIGURADO';
  url?: string;
  conectado?: boolean;
  httpStatus?: number | null;
  latenciaMs?: number | null;
  requestId?: string | null;
  erro?: string;
}

export function getGlpiWebBaseUrl(): string | null {
  const raw = env.GLPI_WEB_URL.trim().replace(/\/+$/, '');
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? raw : null;
  } catch {
    return null;
  }
}

export function buildGlpiTicketUrl(
  ticketId: string,
  baseUrl?: string | null
): string | null {
  const cleanId = ticketId.trim();
  if (!/^\d{1,10}$/.test(cleanId)) return null;
  const base =
    baseUrl !== undefined
      ? baseUrl?.trim().replace(/\/+$/, '') || null
      : getGlpiWebBaseUrl();
  if (!base) return null;
  try {
    const parsed = new URL(base);
    if (parsed.protocol !== 'https:') return null;
    return `${base}/front/ticket.form.php?id=${cleanId}`;
  } catch {
    return null;
  }
}

export function extractGlpiTicketIdFromUrl(
  url: string | null | undefined
): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    const idParam = parsed.searchParams.get('id');
    return idParam && /^\d{1,10}$/.test(idParam) ? idParam : null;
  } catch {
    return null;
  }
}

/**
 * Integração com o ambiente de teste/produção do GLPI via REST API (apirest.php).
 * Credenciais (GLPI_APP_TOKEN e GLPI_USER_TOKEN) nunca saem do backend.
 */
export function getGlpiConfigStatus(): GlpiStatusResult {
  const configurado = Boolean(
    env.GLPI_API_URL && env.GLPI_APP_TOKEN && env.GLPI_USER_TOKEN
  );
  return {
    configurado,
    url: env.GLPI_API_URL || undefined,
  };
}

export async function verificarConexaoGlpi(
  usuarioId?: string | null
): Promise<GlpiStatusResult> {
  const temApiRest = Boolean(
    env.GLPI_API_URL && env.GLPI_APP_TOKEN && env.GLPI_USER_TOKEN
  );

  // Fallback seguro: se a API REST ainda não estiver configurada, testa alcance do portal web (GLPI_WEB_URL)
  if (!temApiRest) {
    const webUrl = getGlpiWebBaseUrl();
    if (!webUrl) {
      return {
        configurado: false,
        modo: 'nao_configurado',
        status: 'NAO_CONFIGURADO',
        conectado: false,
        httpStatus: null,
        latenciaMs: null,
        requestId: null,
        erro: 'GLPI não configurado no .env (defina GLPI_API_URL/tokens ou GLPI_WEB_URL).',
      };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), env.GLPI_SYNC_TIMEOUT_MS);
    const inicioMs = Date.now();
    try {
      const res = await fetch(webUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });
      const latenciaMs = Date.now() - inicioMs;
      const requestId = res.headers.get('x-request-id') || res.headers.get('cf-ray');
      const acessivel = res.status >= 200 && res.status < 400;
      const statusLog = acessivel
        ? StatusConectividade.OK
        : classificarStatusHttpConectividade(res.status);
      const mensagem = acessivel
        ? `Portal web GLPI acessível (HTTP ${res.status}); API REST (tokens) não configurada no .env.`
        : `Portal web GLPI retornou HTTP ${res.status}.`;

      void registrarLogConectividade({
        servico: ServicoConectividade.GLPI,
        status: statusLog,
        operacao: 'web_reachability',
        endpoint: webUrl,
        httpStatus: res.status,
        latenciaMs,
        requestId,
        mensagem,
        detalhes: { modo: 'web_only' },
        usuarioId,
      });

      return {
        configurado: false,
        modo: 'web_only',
        status: statusLog,
        url: webUrl,
        conectado: acessivel,
        httpStatus: res.status,
        latenciaMs,
        requestId,
        erro: mensagem,
      };
    } catch (err) {
      const latenciaMs = Date.now() - inicioMs;
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      const statusLog = classificarStatusHttpConectividade(null, isTimeout);
      const msg = sanitizeString(
        isTimeout
          ? 'Tempo esgotado ao acessar o portal web do GLPI.'
          : err instanceof Error
            ? err.message
            : 'Falha ao acessar o portal web do GLPI.'
      );

      void registrarLogConectividade({
        servico: ServicoConectividade.GLPI,
        status: statusLog,
        operacao: 'web_reachability',
        endpoint: webUrl,
        latenciaMs,
        mensagem: msg,
        detalhes: { modo: 'web_only' },
        usuarioId,
      });

      return {
        configurado: false,
        modo: 'web_only',
        status: statusLog,
        url: webUrl,
        conectado: false,
        httpStatus: null,
        latenciaMs,
        requestId: null,
        erro: msg,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.GLPI_SYNC_TIMEOUT_MS);
  const inicioMs = Date.now();
  const baseUrl = env.GLPI_API_URL.replace(/\/+$/, '');
  const endpoint = `${baseUrl}/initSession`;

  try {
    const initRes = await fetch(endpoint, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'App-Token': env.GLPI_APP_TOKEN,
        Authorization: `user_token ${env.GLPI_USER_TOKEN}`,
      },
    });
    const latenciaMs = Date.now() - inicioMs;
    const requestId = initRes.headers.get('x-request-id') || initRes.headers.get('cf-ray');

    if (!initRes.ok) {
      const statusLog = classificarStatusHttpConectividade(initRes.status);
      const msg = `API REST do GLPI retornou HTTP ${initRes.status} em initSession.`;
      void registrarLogConectividade({
        servico: ServicoConectividade.GLPI,
        status: statusLog,
        operacao: 'initSession',
        endpoint,
        httpStatus: initRes.status,
        latenciaMs,
        requestId,
        mensagem: msg,
        detalhes: { modo: 'api' },
        usuarioId,
      });
      return {
        configurado: true,
        modo: 'api',
        status: statusLog,
        url: env.GLPI_API_URL,
        conectado: false,
        httpStatus: initRes.status,
        latenciaMs,
        requestId,
        erro: msg,
      };
    }

    const payload = (await initRes.json()) as { session_token?: string };
    if (payload.session_token) {
      // Encerra sessão de teste imediatamente
      await fetch(`${baseUrl}/killSession`, {
        method: 'GET',
        headers: {
          'App-Token': env.GLPI_APP_TOKEN,
          'Session-Token': payload.session_token,
        },
      }).catch(() => {});
    }

    void registrarLogConectividade({
      servico: ServicoConectividade.GLPI,
      status: StatusConectividade.OK,
      operacao: 'initSession',
      endpoint,
      httpStatus: initRes.status,
      latenciaMs,
      requestId,
      mensagem: 'Sessão de teste validada na API REST do GLPI.',
      detalhes: { modo: 'api' },
      usuarioId,
    });

    return {
      configurado: true,
      modo: 'api',
      status: StatusConectividade.OK,
      url: env.GLPI_API_URL,
      conectado: true,
      httpStatus: initRes.status,
      latenciaMs,
      requestId,
    };
  } catch (err) {
    const latenciaMs = Date.now() - inicioMs;
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const statusLog = classificarStatusHttpConectividade(null, isTimeout);
    const msg = sanitizeString(
      isTimeout
        ? 'Tempo esgotado ao conectar à API REST do GLPI.'
        : err instanceof Error
          ? err.message
          : 'Falha ao conectar ao GLPI.'
    );
    void registrarLogConectividade({
      servico: ServicoConectividade.GLPI,
      status: statusLog,
      operacao: 'initSession',
      endpoint,
      latenciaMs,
      mensagem: msg,
      detalhes: { modo: 'api' },
      usuarioId,
    });
    return {
      configurado: true,
      modo: 'api',
      status: statusLog,
      url: env.GLPI_API_URL,
      conectado: false,
      httpStatus: null,
      latenciaMs,
      requestId: null,
      erro: msg,
    };
  } finally {
    clearTimeout(timeout);
  }
}
