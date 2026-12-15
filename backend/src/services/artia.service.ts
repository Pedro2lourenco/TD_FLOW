import {
  AcaoLog,
  ApontamentoHoras,
  Atividade,
  StatusSyncArtia,
} from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { sanitizeString } from '../lib/sanitize';
import { registrarLog } from './audit.service';

export interface ArtiaSyncResult {
  sucesso: boolean;
  status: StatusSyncArtia;
  erro?: string;
  sincronizadoEm: Date;
}

export function getArtiaConfigStatus() {
  return {
    configurado: Boolean(env.ARTIA_API_URL && env.ARTIA_API_TOKEN),
    url: env.ARTIA_API_URL,
    accountIdConfigurado: Boolean(env.ARTIA_ACCOUNT_ID),
  };
}

function extrairIdAtividadeArtia(linkArtia: string): string | null {
  const match = linkArtia.match(/(\d+)(?:\/?$|\?)/);
  return match ? match[1] : null;
}

const STATUS_LABELS: Record<string, string> = {
  PROCESSO_VALIDACAO: 'Processo de Validação',
  ANDAMENTO: 'Andamento',
  ESPERA: 'Espera',
  CONCLUIDO: 'Concluído',
};

async function callArtiaGraphQL(
  query: string,
  variables: Record<string, unknown>
): Promise<void> {
  if (!env.ARTIA_API_TOKEN) {
    throw new Error(
      'ARTIA_API_TOKEN não configurado no backend. Configure as credenciais do ambiente de teste do Artia no arquivo .env.'
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.ARTIA_SYNC_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.ARTIA_API_TOKEN}`,
    };
    if (env.ARTIA_ACCOUNT_ID) {
      headers['OrganizationId'] = env.ARTIA_ACCOUNT_ID;
    }

    const response = await fetch(env.ARTIA_API_URL, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify({ query, variables }),
    });

    if (!response.ok) {
      throw new Error(`Artia API retornou HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      errors?: Array<{ message: string }>;
    };
    if (payload.errors && payload.errors.length > 0) {
      throw new Error(payload.errors.map((e) => e.message).join('; '));
    }
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Dispara a sincronização real com a API do Artia para atividades que possuem linkArtia.
 * Em caso de falha ou credencial ausente, mantém os dados salvos localmente, marca ERRO e registra log imutável.
 */
export async function sincronizarComArtia(
  atividade: Atividade,
  usuarioId: string,
  motivo: 'CRIACAO' | 'ATUALIZACAO' | 'REENVIO_MANUAL'
): Promise<ArtiaSyncResult> {
  const agora = new Date();

  if (!atividade.linkArtia) {
    await prisma.atividade.update({
      where: { id: atividade.id },
      data: {
        artiaSyncStatus: StatusSyncArtia.NAO_APLICAVEL,
        artiaSyncError: null,
      },
    });
    return {
      sucesso: true,
      status: StatusSyncArtia.NAO_APLICAVEL,
      sincronizadoEm: agora,
    };
  }

  const artiaActivityId = extrairIdAtividadeArtia(atividade.linkArtia);
  const comentario = `[FlowSync] ${motivo}: "${atividade.titulo}" | Status: ${
    STATUS_LABELS[atividade.status] ?? atividade.status
  }${atividade.ambiente ? ` | Ambiente: ${atividade.ambiente}` : ''}`;

  try {
    await callArtiaGraphQL(
      `
        mutation RegisterFlowSyncComment($id: ID!, $content: String!) {
          createComment(input: { activityId: $id, content: $content }) {
            id
          }
        }
      `,
      {
        id: artiaActivityId ?? atividade.linkArtia,
        content: comentario,
      }
    );

    await prisma.atividade.update({
      where: { id: atividade.id },
      data: {
        artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
        artiaLastSyncAt: agora,
        artiaSyncError: null,
      },
    });

    await registrarLog({
      atividadeId: atividade.id,
      usuarioId,
      acao: AcaoLog.SYNC_ARTIA_SUCESSO,
      valorAnterior: { artiaSyncStatus: atividade.artiaSyncStatus },
      valorNovo: {
        artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
        artiaActivityId,
        motivo,
      },
    });

    return {
      sucesso: true,
      status: StatusSyncArtia.SINCRONIZADO,
      sincronizadoEm: agora,
    };
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.message
        : 'Erro desconhecido ao sincronizar com o Artia';
    const erroSanitizado = sanitizeString(rawMsg);

    await prisma.atividade.update({
      where: { id: atividade.id },
      data: {
        artiaSyncStatus: StatusSyncArtia.ERRO,
        artiaLastSyncAt: agora,
        artiaSyncError: erroSanitizado,
      },
    });

    await registrarLog({
      atividadeId: atividade.id,
      usuarioId,
      acao: AcaoLog.SYNC_ARTIA_ERRO,
      valorAnterior: { artiaSyncStatus: atividade.artiaSyncStatus },
      valorNovo: {
        artiaSyncStatus: StatusSyncArtia.ERRO,
        motivo,
        erro: erroSanitizado,
      },
    });

    return {
      sucesso: false,
      status: StatusSyncArtia.ERRO,
      erro: erroSanitizado,
      sincronizadoEm: agora,
    };
  }
}

/**
 * Envia o apontamento de horas para a API do Artia e grava o evento no AtividadeLog.
 */
export async function apontarHorasNoArtia(
  apontamento: ApontamentoHoras,
  atividade: Atividade,
  usuarioId: string
): Promise<ArtiaSyncResult> {
  const agora = new Date();
  const artiaActivityId = atividade.linkArtia
    ? extrairIdAtividadeArtia(atividade.linkArtia)
    : null;
  const dataIso = apontamento.dataApontamento.toISOString().slice(0, 10);

  try {
    if (!atividade.linkArtia) {
      throw new Error('Atividade não possui Link do Artia vinculado.');
    }

    await callArtiaGraphQL(
      `
        mutation RegisterFlowSyncTimeEntry($activityId: ID!, $date: String!, $effort: Float!, $note: String!) {
          createTimeEntry(input: { activityId: $activityId, date: $date, effort: $effort, note: $note }) {
            id
          }
        }
      `,
      {
        activityId: artiaActivityId ?? atividade.linkArtia,
        date: dataIso,
        effort: apontamento.horas,
        note: `[FlowSync] ${apontamento.descricao}`,
      }
    );

    await prisma.apontamentoHoras.update({
      where: { id: apontamento.id },
      data: {
        artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
        artiaLastSyncAt: agora,
        artiaSyncError: null,
      },
    });

    await registrarLog({
      atividadeId: atividade.id,
      usuarioId,
      acao: AcaoLog.APONTAMENTO_HORAS_ARTIA,
      valorAnterior: null,
      valorNovo: {
        apontamentoId: apontamento.id,
        horas: apontamento.horas,
        data: dataIso,
        descricao: apontamento.descricao,
        artiaActivityId,
        artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
      },
    });

    return {
      sucesso: true,
      status: StatusSyncArtia.SINCRONIZADO,
      sincronizadoEm: agora,
    };
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.message
        : 'Erro desconhecido ao enviar apontamento de horas ao Artia';
    const erroSanitizado = sanitizeString(rawMsg);

    await prisma.apontamentoHoras.update({
      where: { id: apontamento.id },
      data: {
        artiaSyncStatus: StatusSyncArtia.ERRO,
        artiaLastSyncAt: agora,
        artiaSyncError: erroSanitizado,
      },
    });

    await registrarLog({
      atividadeId: atividade.id,
      usuarioId,
      acao: AcaoLog.APONTAMENTO_HORAS_ARTIA,
      valorAnterior: null,
      valorNovo: {
        apontamentoId: apontamento.id,
        horas: apontamento.horas,
        data: dataIso,
        descricao: apontamento.descricao,
        artiaSyncStatus: StatusSyncArtia.ERRO,
        erro: erroSanitizado,
      },
    });

    return {
      sucesso: false,
      status: StatusSyncArtia.ERRO,
      erro: erroSanitizado,
      sincronizadoEm: agora,
    };
  }
}
