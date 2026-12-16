import {
  AcaoLog,
  ApontamentoHoras,
  Atividade,
  Perfil,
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

export interface ArtiaPendingActivity {
  artiaActivityId: string;
  accountId: number;
  folderId: number | null;
  pasta: string | null;
  titulo: string;
  statusArtia: string;
  percentualConcluido: number;
  esforcoEstimado: number | null;
  esforcoReal: number | null;
  prazoEstimado: string | null;
  responsavelArtia: string | null;
  ehResponsavel: boolean;
  linkArtia: string;
}

export interface ArtiaPendingListResult {
  artiaUserNome: string | null;
  accountId: number;
  atividades: ArtiaPendingActivity[];
}

interface CachedArtiaToken {
  token: string;
  expiresAtMs: number;
  organizationId: string | null;
}

let cachedToken: CachedArtiaToken | null = null;
let inFlightTokenPromise: Promise<CachedArtiaToken> | null = null;

const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000; // Renova 5 minutos antes de expirar
const MAX_ARTIA_PAGES = 30;

function hasClientCredentials(): boolean {
  return Boolean(env.ARTIA_CLIENT_ID && env.ARTIA_CLIENT_SECRET);
}

export function getArtiaConfigStatus() {
  const viaClient = hasClientCredentials();
  const viaStaticToken = Boolean(env.ARTIA_API_TOKEN);
  return {
    configurado: Boolean(env.ARTIA_API_URL && (viaClient || viaStaticToken)),
    authMode: viaClient ? 'client_credentials' : viaStaticToken ? 'static_token' : 'none',
    url: env.ARTIA_API_URL,
    organizationIdConfigurado: Boolean(env.ARTIA_ORGANIZATION_ID),
    accountIdConfigurado: Boolean(env.ARTIA_ACCOUNT_ID),
  };
}

export function extrairIdAtividadeArtia(linkArtia: string): string | null {
  const match = linkArtia.match(/(\d+)(?:\/?$|\?)/);
  return match ? match[1] : null;
}

export function buildArtiaActivityUrl(
  accountId: number,
  activityId: string | number,
  folderId?: number | null
): string {
  if (folderId) {
    return `https://app.artia.com/a/${accountId}/f/${folderId}/activities/${activityId}`;
  }
  return `https://app.artia.com/a/${accountId}/activities/${activityId}`;
}

function parseJwtMetadata(token: string): {
  expiresAtMs: number;
  organizationId: string | null;
} {
  const fallbackExpiry = Date.now() + 50 * 60 * 1000;
  try {
    const parts = token.split('.');
    if (parts.length < 2) {
      return { expiresAtMs: fallbackExpiry, organizationId: null };
    }
    const payload = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8')
    ) as { exp?: number; organization_id?: number | string };
    const expiresAtMs =
      typeof payload.exp === 'number' ? payload.exp * 1000 : fallbackExpiry;
    const organizationId =
      payload.organization_id !== undefined && payload.organization_id !== null
        ? String(payload.organization_id)
        : null;
    return { expiresAtMs, organizationId };
  } catch {
    return { expiresAtMs: fallbackExpiry, organizationId: null };
  }
}

async function fetchArtiaTokenByClient(): Promise<CachedArtiaToken> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.ARTIA_SYNC_TIMEOUT_MS);

  try {
    const response = await fetch(env.ARTIA_API_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: `
          mutation AuthenticateArtiaClient($clientId: String!, $secret: String!) {
            authenticationByClient(clientId: $clientId, secret: $secret) {
              token
            }
          }
        `,
        variables: {
          clientId: env.ARTIA_CLIENT_ID,
          secret: env.ARTIA_CLIENT_SECRET,
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Falha na autenticação com o Artia (HTTP ${response.status}).`);
    }

    const payload = (await response.json()) as {
      data?: { authenticationByClient?: { token?: string } };
      errors?: Array<{ message: string }>;
    };

    if (payload.errors && payload.errors.length > 0) {
      throw new Error(
        `Falha na autenticação com o Artia: ${payload.errors.map((e) => e.message).join('; ')}`
      );
    }

    const token = payload.data?.authenticationByClient?.token;
    if (!token) {
      throw new Error('API do Artia não retornou token de autenticação.');
    }

    const meta = parseJwtMetadata(token);
    return {
      token,
      expiresAtMs: meta.expiresAtMs,
      organizationId: meta.organizationId,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function getValidArtiaAuth(forceRefresh = false): Promise<{
  token: string;
  organizationId: string | null;
}> {
  if (hasClientCredentials()) {
    const now = Date.now();
    if (
      !forceRefresh &&
      cachedToken &&
      cachedToken.expiresAtMs - TOKEN_REFRESH_MARGIN_MS > now
    ) {
      return {
        token: cachedToken.token,
        organizationId: env.ARTIA_ORGANIZATION_ID || cachedToken.organizationId,
      };
    }

    if (!inFlightTokenPromise) {
      inFlightTokenPromise = fetchArtiaTokenByClient()
        .then((fresh) => {
          cachedToken = fresh;
          return fresh;
        })
        .finally(() => {
          inFlightTokenPromise = null;
        });
    }

    const fresh = await inFlightTokenPromise;
    return {
      token: fresh.token,
      organizationId: env.ARTIA_ORGANIZATION_ID || fresh.organizationId,
    };
  }

  if (env.ARTIA_API_TOKEN) {
    const meta = parseJwtMetadata(env.ARTIA_API_TOKEN);
    return {
      token: env.ARTIA_API_TOKEN,
      organizationId: env.ARTIA_ORGANIZATION_ID || meta.organizationId,
    };
  }

  throw new Error(
    'Credenciais do Artia não configuradas no backend. Configure ARTIA_CLIENT_ID e ARTIA_CLIENT_SECRET no arquivo .env.'
  );
}

const STATUS_LABELS: Record<string, string> = {
  PROCESSO_VALIDACAO: 'Processo de Validação',
  ANDAMENTO: 'Andamento',
  ESPERA: 'Espera',
  CONCLUIDO: 'Concluído',
};

async function callArtiaGraphQL<T = Record<string, unknown>>(
  query: string,
  variables: Record<string, unknown> = {},
  isRetry = false
): Promise<T> {
  const { token, organizationId } = await getValidArtiaAuth(isRetry);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.ARTIA_SYNC_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
    if (organizationId) {
      headers['OrganizationId'] = organizationId;
    }

    const response = await fetch(env.ARTIA_API_URL, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify({ query, variables }),
    });

    if (response.status === 401 && !isRetry && hasClientCredentials()) {
      cachedToken = null;
      return callArtiaGraphQL<T>(query, variables, true);
    }

    if (!response.ok) {
      throw new Error(`Artia API retornou HTTP ${response.status}`);
    }

    const payload = (await response.json()) as {
      data?: T;
      errors?: Array<{ message: string }>;
    };
    if (payload.errors && payload.errors.length > 0) {
      throw new Error(payload.errors.map((e) => e.message).join('; '));
    }

    return (payload.data ?? {}) as T;
  } finally {
    clearTimeout(timeout);
  }
}

function getConfiguredAccountIdInt(): number {
  const parsed = Number.parseInt(env.ARTIA_ACCOUNT_ID, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(
      'ARTIA_ACCOUNT_ID não configurado ou inválido no arquivo .env.'
    );
  }
  return parsed;
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

interface ArtiaOrgUser {
  id: string;
  userId: number;
  name: string;
  email?: string | null;
}

interface ArtiaActivityV2Node {
  id: string;
  title: string;
  completedPercent?: number | null;
  estimatedEffort?: number | null;
  actualEffort?: number | null;
  estimatedEnd?: string | null;
  folderId?: number | null;
  customStatus?: { statusName?: string | null } | null;
  responsible?: { id?: string | number | null; name?: string | null } | null;
}

/**
 * Consulta somente leitura das atividades pendentes (não concluídas) de um usuário no Artia,
 * utilizando `participantUserIds` na conta configurada (`ARTIA_ACCOUNT_ID`).
 */
export async function listarAtividadesPendentesArtia(alvo: {
  email?: string | null;
  nome: string;
}): Promise<ArtiaPendingListResult> {
  const accountId = getConfiguredAccountIdInt();

  const usersData = await callArtiaGraphQL<{
    listingOrganizationUsers?: ArtiaOrgUser[];
  }>(`
    query ListArtiaOrgUsers {
      listingOrganizationUsers {
        id
        userId
        name
        email
      }
    }
  `);

  const orgUsers = usersData.listingOrganizationUsers ?? [];
  const emailNorm = alvo.email ? alvo.email.trim().toLowerCase() : '';
  const nomeNorm = normalizeText(alvo.nome);

  // Prioriza correspondência exata por e-mail; depois nome exato ou prefixo (ex.: "Samuel Alexandre" -> "Samuel Alexandre de Sousa Barbosa")
  let matchedUser =
    (emailNorm
      ? orgUsers.find((u) => (u.email ?? '').trim().toLowerCase() === emailNorm)
      : undefined) ??
    orgUsers.find((u) => normalizeText(u.name) === nomeNorm) ??
    orgUsers.find((u) => normalizeText(u.name).startsWith(nomeNorm)) ??
    orgUsers.find((u) => nomeNorm.startsWith(normalizeText(u.name)));

  if (!matchedUser || !Number.isInteger(matchedUser.userId)) {
    return {
      artiaUserNome: null,
      accountId,
      atividades: [],
    };
  }

  const artiaUserId = matchedUser.userId;

  const queryPage = `
    query ListPendingArtiaActivities($accountId: Int!, $page: Int!, $userIds: [Int!]) {
      listingActivitiesV2(
        accountId: $accountId
        page: $page
        filter: { participantUserIds: $userIds }
      ) {
        totalPages
        activities {
          id
          title
          completedPercent
          estimatedEffort
          actualEffort
          estimatedEnd
          folderId
          customStatus {
            statusName
          }
          responsible {
            id
            name
          }
        }
      }
    }
  `;

  const firstPage = await callArtiaGraphQL<{
    listingActivitiesV2?: {
      totalPages?: number;
      activities?: ArtiaActivityV2Node[];
    };
  }>(queryPage, { accountId, page: 1, userIds: [artiaUserId] });

  const totalPages = Math.min(
    firstPage.listingActivitiesV2?.totalPages ?? 1,
    MAX_ARTIA_PAGES
  );
  const allActivities: ArtiaActivityV2Node[] = [
    ...(firstPage.listingActivitiesV2?.activities ?? []),
  ];

  // Pagina em lotes pequenos para não sobrecarregar a API do Artia
  for (let start = 2; start <= totalPages; start += 5) {
    const batch: number[] = [];
    for (let p = start; p < start + 5 && p <= totalPages; p += 1) {
      batch.push(p);
    }
    const pagesData = await Promise.all(
      batch.map((page) =>
        callArtiaGraphQL<{
          listingActivitiesV2?: { activities?: ArtiaActivityV2Node[] };
        }>(queryPage, { accountId, page, userIds: [artiaUserId] })
      )
    );
    for (const pageRes of pagesData) {
      allActivities.push(...(pageRes.listingActivitiesV2?.activities ?? []));
    }
  }

  const pendentes = allActivities.filter((a) => {
    const statusName = a.customStatus?.statusName ?? '';
    return !/conclu|cancelad|encerrad/i.test(statusName);
  });

  // Resolve os nomes das pastas apenas para as atividades pendentes
  const folderIds = Array.from(
    new Set(
      pendentes
        .map((a) => a.folderId)
        .filter((fid): fid is number => typeof fid === 'number' && fid > 0)
    )
  );
  const folderMap = new Map<number, string>();

  await Promise.all(
    folderIds.map(async (fid) => {
      try {
        const res = await callArtiaGraphQL<{
          showFolder?: { id: string; name: string };
        }>(
          `
            query ShowArtiaFolder($id: Int!) {
              showFolder(id: $id) {
                id
                name
              }
            }
          `,
          { id: fid }
        );
        if (res.showFolder?.name) {
          folderMap.set(fid, res.showFolder.name.trim());
        }
      } catch {
        // Ignora erro individual de pasta para não bloquear a listagem
      }
    })
  );

  const atividades: ArtiaPendingActivity[] = pendentes.map((a) => {
    const folderId = a.folderId ?? null;
    const responsavelNome = a.responsible?.name?.trim() || null;
    const ehResponsavel =
      responsavelNome !== null &&
      normalizeText(responsavelNome) === normalizeText(matchedUser!.name);

    return {
      artiaActivityId: String(a.id),
      accountId,
      folderId,
      pasta: folderId ? folderMap.get(folderId) ?? null : null,
      titulo: (a.title || '').trim(),
      statusArtia: a.customStatus?.statusName?.trim() || 'Sem status',
      percentualConcluido:
        typeof a.completedPercent === 'number' ? a.completedPercent : 0,
      esforcoEstimado:
        typeof a.estimatedEffort === 'number' ? a.estimatedEffort : null,
      esforcoReal: typeof a.actualEffort === 'number' ? a.actualEffort : null,
      prazoEstimado: a.estimatedEnd || null,
      responsavelArtia: responsavelNome,
      ehResponsavel,
      linkArtia: buildArtiaActivityUrl(accountId, a.id, folderId),
    };
  });

  return {
    artiaUserNome: matchedUser.name.trim(),
    accountId,
    atividades,
  };
}

/**
 * A conta de serviço escreve no Artia em nome de quem vincula o link. COLABORADOR só pode
 * vincular atividades do Artia em que participa. Retorna a mensagem de erro, ou null se permitido.
 */
export async function verificarAcessoAtividadeArtia(
  user: { perfil: Perfil; nome: string; email: string },
  linkArtia: string
): Promise<string | null> {
  if (user.perfil !== Perfil.COLABORADOR) return null;

  const artiaActivityId = extrairIdAtividadeArtia(linkArtia);
  if (!artiaActivityId) {
    return 'Não foi possível identificar o ID da atividade no Link do Artia.';
  }

  try {
    const { atividades } = await listarAtividadesPendentesArtia({
      email: user.email,
      nome: user.nome,
    });
    return atividades.some((a) => a.artiaActivityId === artiaActivityId)
      ? null
      : 'Você só pode vincular atividades do Artia em que participa e que não estejam concluídas.';
  } catch {
    return 'Não foi possível confirmar no Artia que você participa desta atividade. Tente novamente.';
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
  const artiaActivityIdInt = artiaActivityId
    ? Number.parseInt(artiaActivityId, 10)
    : Number.NaN;
  const comentario = `[FlowSync] ${motivo}: "${atividade.titulo}" | Status: ${
    STATUS_LABELS[atividade.status] ?? atividade.status
  }${atividade.ambiente ? ` | Ambiente: ${atividade.ambiente}` : ''}`;

  try {
    const accountId = getConfiguredAccountIdInt();
    if (!Number.isInteger(artiaActivityIdInt) || artiaActivityIdInt <= 0) {
      throw new Error(
        'Não foi possível extrair o ID numérico da atividade a partir do Link do Artia.'
      );
    }

    await callArtiaGraphQL(
      `
        mutation RegisterFlowSyncComment(
          $accountId: Int!
          $id: Int!
          $object: String!
          $content: String!
        ) {
          createComment(
            accountId: $accountId
            id: $id
            object: $object
            content: $content
          ) {
            id
          }
        }
      `,
      {
        accountId,
        id: artiaActivityIdInt,
        object: 'activity',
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
  const artiaActivityIdInt = artiaActivityId
    ? Number.parseInt(artiaActivityId, 10)
    : Number.NaN;
  const dataIso = apontamento.dataApontamento.toISOString().slice(0, 10);

  try {
    if (!atividade.linkArtia) {
      throw new Error('Atividade não possui Link do Artia vinculado.');
    }

    const accountId = getConfiguredAccountIdInt();
    if (!Number.isInteger(artiaActivityIdInt) || artiaActivityIdInt <= 0) {
      throw new Error(
        'Não foi possível extrair o ID numérico da atividade a partir do Link do Artia.'
      );
    }

    await callArtiaGraphQL(
      `
        mutation RegisterFlowSyncTimeEntry(
          $accountId: Int!
          $activityId: Int!
          $dateAt: DateTime!
          $duration: Float!
          $observation: String!
        ) {
          createTimeEntry(
            accountId: $accountId
            activityId: $activityId
            dateAt: $dateAt
            duration: $duration
            observation: $observation
          ) {
            id
          }
        }
      `,
      {
        accountId,
        activityId: artiaActivityIdInt,
        dateAt: `${dataIso}T12:00:00Z`,
        duration: apontamento.horas,
        observation: `[FlowSync] ${apontamento.descricao}`,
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
    // Tempo esgotado não significa que falhou: o Artia pode ter gravado e só demorado a responder.
    const rawMsg =
      err instanceof Error && err.name === 'AbortError'
        ? 'O Artia não respondeu a tempo. As horas podem ter sido registradas: confira no Artia antes de reenviar.'
        : err instanceof Error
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
