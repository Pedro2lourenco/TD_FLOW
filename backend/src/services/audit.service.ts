import { AcaoLog, Atividade, Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { sanitizeForLog } from '../lib/sanitize';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface LogEntryInput {
  atividadeId: string;
  usuarioId: string;
  acao: AcaoLog;
  valorAnterior?: Record<string, unknown> | null;
  valorNovo?: Record<string, unknown> | null;
}

/**
 * Grava um registro imutável na tabela AtividadeLog.
 * Todos os payloads são sanitizados antes de persistir para nunca gravar tokens ou senhas.
 */
export async function registrarLog(
  input: LogEntryInput,
  db: DbClient = prisma
): Promise<void> {
  const sanitizedAnterior = input.valorAnterior
    ? (sanitizeForLog(input.valorAnterior) as Prisma.InputJsonValue)
    : Prisma.JsonNull;

  const sanitizedNovo = input.valorNovo
    ? (sanitizeForLog(input.valorNovo) as Prisma.InputJsonValue)
    : Prisma.JsonNull;

  await db.atividadeLog.create({
    data: {
      atividadeId: input.atividadeId,
      usuarioId: input.usuarioId,
      acao: input.acao,
      valorAnterior: sanitizedAnterior,
      valorNovo: sanitizedNovo,
    },
  });
}

export async function registrarLogsDeAtualizacao(
  antes: Atividade,
  depois: Atividade,
  usuarioId: string,
  db: DbClient = prisma,
  opcoes?: {
    participantesAntes?: string[];
    participantesDepois?: string[];
  }
): Promise<void> {
  const logs: LogEntryInput[] = [];

  if (antes.status !== depois.status) {
    logs.push({
      atividadeId: depois.id,
      usuarioId,
      acao: AcaoLog.MUDANCA_STATUS,
      valorAnterior: { status: antes.status },
      valorNovo: { status: depois.status },
    });
  }

  if (antes.ambiente !== depois.ambiente) {
    logs.push({
      atividadeId: depois.id,
      usuarioId,
      acao: AcaoLog.MUDANCA_AMBIENTE,
      valorAnterior: { ambiente: antes.ambiente },
      valorNovo: { ambiente: depois.ambiente },
    });
  }

  if (antes.linkCommit !== depois.linkCommit) {
    logs.push({
      atividadeId: depois.id,
      usuarioId,
      acao: AcaoLog.VINCULO_COMMIT,
      valorAnterior: { linkCommit: antes.linkCommit },
      valorNovo: { linkCommit: depois.linkCommit },
    });
  }

  if (
    antes.syncArtiaAtualizado !== depois.syncArtiaAtualizado ||
    antes.syncGlpiAtualizado !== depois.syncGlpiAtualizado
  ) {
    logs.push({
      atividadeId: depois.id,
      usuarioId,
      acao: AcaoLog.SYNC_DUPLA_PAINEL,
      valorAnterior: {
        syncArtiaAtualizado: antes.syncArtiaAtualizado,
        syncGlpiAtualizado: antes.syncGlpiAtualizado,
      },
      valorNovo: {
        syncArtiaAtualizado: depois.syncArtiaAtualizado,
        syncGlpiAtualizado: depois.syncGlpiAtualizado,
      },
    });
  }

  const outrosCamposAlterados: Record<string, { antes: unknown; depois: unknown }> = {};
  const camposGerais: Array<keyof Atividade> = [
    'titulo',
    'descricao',
    'tipo',
    'escopo',
    'linkArtia',
    'linkGlpi',
    'responsavelId',
  ];

  for (const campo of camposGerais) {
    if (antes[campo] !== depois[campo]) {
      outrosCamposAlterados[campo] = {
        antes: antes[campo],
        depois: depois[campo],
      };
    }
  }

  if (opcoes?.participantesAntes && opcoes?.participantesDepois) {
    const antesOrdenado = Array.from(new Set(opcoes.participantesAntes)).sort();
    const depoisOrdenado = Array.from(new Set(opcoes.participantesDepois)).sort();
    if (
      antesOrdenado.length !== depoisOrdenado.length ||
      antesOrdenado.some((id, i) => id !== depoisOrdenado[i])
    ) {
      outrosCamposAlterados.participantesIds = {
        antes: antesOrdenado,
        depois: depoisOrdenado,
      };
    }
  }

  if (Object.keys(outrosCamposAlterados).length > 0) {
    const valorAnterior: Record<string, unknown> = {};
    const valorNovo: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(outrosCamposAlterados)) {
      valorAnterior[k] = v.antes;
      valorNovo[k] = v.depois;
    }

    logs.push({
      atividadeId: depois.id,
      usuarioId,
      acao: AcaoLog.ATUALIZACAO,
      valorAnterior,
      valorNovo,
    });
  }

  for (const log of logs) {
    await registrarLog(log, db);
  }
}
