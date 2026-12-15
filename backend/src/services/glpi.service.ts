import { env } from '../config/env';
import { sanitizeString } from '../lib/sanitize';

export interface GlpiStatusResult {
  configurado: boolean;
  url?: string;
  conectado?: boolean;
  erro?: string;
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

export async function verificarConexaoGlpi(): Promise<GlpiStatusResult> {
  if (!env.GLPI_API_URL || !env.GLPI_APP_TOKEN || !env.GLPI_USER_TOKEN) {
    return {
      configurado: false,
      erro: 'Credenciais do GLPI (GLPI_API_URL, GLPI_APP_TOKEN, GLPI_USER_TOKEN) não configuradas no .env.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.GLPI_SYNC_TIMEOUT_MS);

  try {
    const baseUrl = env.GLPI_API_URL.replace(/\/+$/, '');
    const initRes = await fetch(`${baseUrl}/initSession`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'App-Token': env.GLPI_APP_TOKEN,
        Authorization: `user_token ${env.GLPI_USER_TOKEN}`,
      },
    });

    if (!initRes.ok) {
      throw new Error(`GLPI initSession retornou HTTP ${initRes.status}`);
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

    return {
      configurado: true,
      url: env.GLPI_API_URL,
      conectado: true,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha ao conectar ao GLPI';
    return {
      configurado: true,
      url: env.GLPI_API_URL,
      conectado: false,
      erro: sanitizeString(msg),
    };
  } finally {
    clearTimeout(timeout);
  }
}
