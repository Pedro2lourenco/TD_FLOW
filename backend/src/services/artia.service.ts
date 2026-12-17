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
  customStatusId: number | null;
  percentualConcluido: number;
  esforcoEstimado: number | null;
  esforcoReal: number | null;
  prazoEstimado: string | null;
  responsavelArtia: string | null;
  ehResponsavel: boolean;
  glpiTicketId: string | null;
  linkGlpi: string | null;
  linkArtia: string;
}

export interface ArtiaUserMatch {
  userId: number;
  name: string;
  email: string | null;
  role: string | null;
}

export interface ArtiaCustomFieldDef {
  id: string;
  hash: string;
  tableLabel: string;
  format: string;
  required: boolean;
  multiple: boolean;
  options: string[] | null;
}

export interface ArtiaCustomStatusDef {
  id: number;
  statusName: string;
  closesActivity: boolean;
}

export interface ArtiaMetadataResult {
  accountId: number;
  readOnly: boolean;
  customStatuses: ArtiaCustomStatusDef[];
  timeEntryFields: ArtiaCustomFieldDef[];
}

export interface ArtiaFolderSummary {
  id: number;
  name: string;
  path: string;
}

export interface ArtiaLiveTimeEntry {
  id: string;
  activityId: number;
  dateAt: string;
  startTime: string | null;
  endTime: string | null;
  duration: number;
  observation: string;
  registeredByName: string | null;
  status: string | null;
}

export interface ArtiaPendingListResult {
  artiaUserNome: string | null;
  artiaUser: ArtiaUserMatch | null;
  accountId: number;
  atividades: ArtiaPendingActivity[];
}

export interface ArtiaTeamMember {
  nome: string;
  perfil: 'COLABORADOR' | 'TECH_LEAD';
  artiaUserNome: string | null;
  atividades: ArtiaPendingActivity[];
}

export interface ArtiaTeamListResult {
  accountId: number;
  atualizadoEm: string;
  membros: ArtiaTeamMember[];
  atividadesGerais: ArtiaPendingActivity[];
}

export interface ArtiaSprintActivitySummary {
  artiaActivityId: string;
  titulo: string;
  statusArtia: string;
  concluida: boolean;
  responsavelArtia: string | null;
  horasEstimadas: number;
  horasRealizadas: number;
  linkArtia: string;
  linkGlpi: string | null;
}

export interface ArtiaClientSprintSummary {
  cliente: string;
  folderId: number;
  sprintNome: string;
  caminho: string;
  totalAtividades: number;
  atividadesConcluidas: number;
  atividadesPendentes: number;
  horasEstimadas: number;
  horasRealizadas: number;
  horasContratadas: number | null;
  horasDisponiveis: number | null;
  atividades: ArtiaSprintActivitySummary[];
}

export interface ArtiaSprintHoursResult {
  accountId: number;
  mesAno: string;
  atualizadoEm: string;
  totalClientes: number;
  totalAtividades: number;
  totalHorasRealizadas: number;
  totalHorasEstimadas: number;
  clientes: ArtiaClientSprintSummary[];
}

interface CachedArtiaToken {
  token: string;
  expiresAtMs: number;
  organizationId: string | null;
}

let cachedToken: CachedArtiaToken | null = null;
let inFlightTokenPromise: Promise<CachedArtiaToken> | null = null;
let cachedTeamResult: { data: ArtiaTeamListResult; expiresAtMs: number } | null = null;
let inFlightTeamPromise: Promise<ArtiaTeamListResult> | null = null;
const inFlightSprintPromises = new Map<string, Promise<ArtiaSprintHoursResult>>();
const cachedSprintResults = new Map<
  string,
  { data: ArtiaSprintHoursResult; expiresAtMs: number }
>();
let cachedMetadata: { data: ArtiaMetadataResult; expiresAtMs: number } | null = null;
let inFlightMetadataPromise: Promise<ArtiaMetadataResult> | null = null;
let cachedFolders: { data: ArtiaFolderSummary[]; expiresAtMs: number } | null = null;
let inFlightFoldersPromise: Promise<ArtiaFolderSummary[]> | null = null;
const cachedPendingByUser = new Map<
  string,
  { data: ArtiaPendingListResult; expiresAtMs: number }
>();
const inFlightPendingByUser = new Map<string, Promise<ArtiaPendingListResult>>();
// shortcut: trava em memória evita lançamento duplo simultâneo na mesma instância; com múltiplas instâncias, usar chave única no banco ou Redis.
const inFlightDirectTimeEntries = new Set<string>();

export const ARTIA_READ_ONLY_MSG =
  'Integração Artia está em modo somente leitura (ARTIA_READ_ONLY=true): nada foi enviado ao Artia.';

const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000; // Renova 5 minutos antes de expirar
const TEAM_CACHE_TTL_MS = 60 * 1000;
const USER_PENDING_CACHE_TTL_MS = 45 * 1000;
const METADATA_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_ARTIA_PAGES = 30;

export function invalidarCacheArtia(): void {
  cachedTeamResult = null;
  cachedSprintResults.clear();
  cachedPendingByUser.clear();
}

export function isAtividadeArtiaEncerrada(
  activity: {
    status?: boolean | string | null;
    customStatus?: { id?: string | number | null; statusName?: string | null } | null;
  },
  closingStatusIds?: ReadonlySet<number>
): boolean {
  if (activity.status === true || String(activity.status).toLowerCase() === 'true') {
    return true;
  }
  const csId =
    activity.customStatus?.id !== undefined && activity.customStatus?.id !== null
      ? Number.parseInt(String(activity.customStatus.id), 10)
      : Number.NaN;
  if (closingStatusIds && Number.isInteger(csId) && closingStatusIds.has(csId)) {
    return true;
  }
  const statusName = activity.customStatus?.statusName ?? '';
  return /conclu|cancelad|encerrad/i.test(statusName);
}

export function mapArtiaStatusToLocal(
  statusName: string,
  closesActivity: boolean
): 'PROCESSO_VALIDACAO' | 'ANDAMENTO' | 'ESPERA' | 'CONCLUIDO' {
  if (closesActivity || /conclu/i.test(statusName)) return 'CONCLUIDO';
  if (/valida|homolog|teste/i.test(statusName)) return 'PROCESSO_VALIDACAO';
  if (/andamento|execu|desenvolv|build/i.test(statusName)) return 'ANDAMENTO';
  return 'ESPERA';
}

export function encontrarStatusArtiaParaLocal(
  customStatuses: ArtiaCustomStatusDef[],
  localStatus: 'PROCESSO_VALIDACAO' | 'ANDAMENTO' | 'ESPERA' | 'CONCLUIDO'
): ArtiaCustomStatusDef | null {
  const byPattern = (regex: RegExp, closing?: boolean) =>
    customStatuses.find(
      (s) =>
        regex.test(s.statusName) &&
        (closing === undefined || s.closesActivity === closing)
    );

  switch (localStatus) {
    case 'CONCLUIDO':
      return (
        byPattern(/^conclu[ií]d[oa]$/i, true) ??
        byPattern(/conclu/i, true) ??
        customStatuses.find((s) => s.closesActivity) ??
        null
      );
    case 'ANDAMENTO':
      return (
        byPattern(/^em andamento$/i, false) ??
        byPattern(/andamento|execu/i, false) ??
        null
      );
    case 'PROCESSO_VALIDACAO':
      return (
        byPattern(/^homologa[cç][aã]o$/i, false) ??
        byPattern(/valida|homolog|teste/i, false) ??
        null
      );
    case 'ESPERA':
      return (
        byPattern(/^pausado$/i, false) ??
        byPattern(/aguardando atendimento|espera|pausado/i, false) ??
        null
      );
  }
}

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
    readOnly: env.ARTIA_READ_ONLY,
  };
}

export function extrairIdAtividadeArtia(linkArtia: string): string | null {
  const match = linkArtia.match(/(\d+)(?:\/?$|\?)/);
  return match ? match[1] : null;
}

// Extrai o número do chamado GLPI entre parênteses no título do Artia (ex.: "... (9156)" -> "9156")
export function extrairGlpiTicketId(titulo: string): string | null {
  const matches = titulo.match(/\((\d{3,8})\)/g);
  if (!matches || matches.length === 0) return null;
  return matches[matches.length - 1].slice(1, -1);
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
  if (env.ARTIA_READ_ONLY && /^\s*mutation\b/i.test(query)) {
    throw new Error(ARTIA_READ_ONLY_MSG);
  }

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
  role?: string | null;
  suspended?: boolean | null;
}

interface ArtiaActivityV2Node {
  id: string;
  title: string;
  status?: boolean | string | null;
  completedPercent?: number | null;
  estimatedEffort?: number | null;
  actualEffort?: number | null;
  estimatedEnd?: string | null;
  folderId?: number | null;
  customStatus?: { id?: string | number | null; statusName?: string | null } | null;
  responsible?: { id?: string | number | null; name?: string | null } | null;
}

// Correspondência estrita: e-mail exato, nome completo exato, ou prefixo apenas para nomes compostos (>= 8 chars)
export function encontrarUsuarioArtiaNaLista(
  orgUsers: ArtiaOrgUser[],
  alvo: { email?: string | null; nome: string }
): ArtiaOrgUser | undefined {
  const ativos = orgUsers.filter((u) => !u.suspended && Number.isInteger(u.userId));
  const emailNorm = alvo.email ? alvo.email.trim().toLowerCase() : '';
  const nomeNorm = normalizeText(alvo.nome);

  if (emailNorm) {
    const byEmail = ativos.find(
      (u) => (u.email ?? '').trim().toLowerCase() === emailNorm
    );
    if (byEmail) return byEmail;
  }

  if (!nomeNorm) return undefined;

  const exact = ativos.find((u) => normalizeText(u.name) === nomeNorm);
  if (exact) return exact;

  // Evita que um nome curto (ex.: "Ana") case com outra pessoa da organização
  const nomeComposto = nomeNorm.length >= 8 && nomeNorm.includes(' ');
  if (!nomeComposto) return undefined;

  return (
    ativos.find((u) => normalizeText(u.name).startsWith(`${nomeNorm} `)) ??
    ativos.find((u) => {
      const uNorm = normalizeText(u.name);
      return uNorm.length >= 8 && uNorm.includes(' ') && nomeNorm.startsWith(`${uNorm} `);
    })
  );
}

async function listarUsuariosOrganizacaoArtia(): Promise<ArtiaOrgUser[]> {
  const usersData = await callArtiaGraphQL<{
    listingOrganizationUsers?: ArtiaOrgUser[];
  }>(`
    query ListArtiaOrgUsers {
      listingOrganizationUsers {
        id
        userId
        name
        email
        role
        suspended
      }
    }
  `);
  return usersData.listingOrganizationUsers ?? [];
}

export async function resolverUsuarioArtia(alvo: {
  email?: string | null;
  nome: string;
}): Promise<ArtiaUserMatch | null> {
  const orgUsers = await listarUsuariosOrganizacaoArtia();
  const matched = encontrarUsuarioArtiaNaLista(orgUsers, alvo);
  if (!matched) return null;
  return {
    userId: matched.userId,
    name: matched.name.trim(),
    email: matched.email?.trim() || null,
    role: matched.role?.trim() || null,
  };
}

/**
 * Monta os campos personalizados do Artia para apontamento de horas (Tipo de Apontamento,
 * Autorizado_por e Justificativa) validando valores contra as opções cadastradas na organização.
 */
export function montarCamposPersonalizadosApontamento(
  fields: ArtiaCustomFieldDef[],
  input: {
    tipoApontamento: string;
    autorizadoPor?: string | null;
    justificativa?: string | null;
  }
): {
  customFields: Array<{ hashField: string; value: string }>;
  kindOfHours: 'normal' | 'extra';
} {
  const customFields: Array<{ hashField: string; value: string }> = [];

  const tipoField = fields.find((f) => {
    const label = normalizeText(f.tableLabel);
    return (label.includes('tipo') && label.includes('apontamento')) || label.includes('periodo');
  });

  if (tipoField) {
    let valorTipo = input.tipoApontamento.trim();
    if (tipoField.options && tipoField.options.length > 0) {
      const matchedOpt = tipoField.options.find(
        (opt) => normalizeText(opt) === normalizeText(valorTipo)
      );
      if (!matchedOpt) {
        throw new Error(
          `Tipo de apontamento inválido para o Artia. Opções aceitas: ${tipoField.options.join(', ')}.`
        );
      }
      valorTipo = matchedOpt;
    }
    customFields.push({ hashField: tipoField.hash, value: valorTipo });
  }

  const autorizadoField = fields.find((f) =>
    normalizeText(f.tableLabel).includes('autorizado')
  );
  if (autorizadoField && input.autorizadoPor) {
    let valorAut = input.autorizadoPor.trim();
    if (autorizadoField.options && autorizadoField.options.length > 0) {
      const matchedOpt = autorizadoField.options.find(
        (opt) => normalizeText(opt) === normalizeText(valorAut)
      );
      if (!matchedOpt) {
        throw new Error(
          `Autorizador "${valorAut}" não está na lista permitida do Artia.`
        );
      }
      valorAut = matchedOpt;
    }
    customFields.push({ hashField: autorizadoField.hash, value: valorAut });
  }

  const justificativaField = fields.find((f) =>
    normalizeText(f.tableLabel).includes('justificativa')
  );
  if (justificativaField && input.justificativa) {
    customFields.push({
      hashField: justificativaField.hash,
      value: input.justificativa.trim(),
    });
  }

  const kindOfHours: 'normal' | 'extra' = /extra/i.test(input.tipoApontamento)
    ? 'extra'
    : 'normal';

  return { customFields, kindOfHours };
}

/**
 * Consulta somente leitura dos status de atividade e campos personalizados de apontamento
 * configurados na organização Artia (cache de 5 min).
 */
export async function obterMetadadosArtia(
  forceRefresh = false
): Promise<ArtiaMetadataResult> {
  const now = Date.now();
  if (!forceRefresh && cachedMetadata && cachedMetadata.expiresAtMs > now) {
    return { ...cachedMetadata.data, readOnly: env.ARTIA_READ_ONLY };
  }
  if (inFlightMetadataPromise) return inFlightMetadataPromise;

  const runner = (async (): Promise<ArtiaMetadataResult> => {
    const accountId = getConfiguredAccountIdInt();
    const res = await callArtiaGraphQL<{
      cfTime?: {
        customFields?: Array<{
          id: string;
          hash: string;
          tableLabel: string;
          format: string;
          kind: string;
          required: boolean;
          multiple: boolean;
          options?: string[] | null;
        }>;
      };
      statuses?: Array<{
        id: string | number;
        statusName: string;
        status: boolean | string;
      }>;
    }>(
      `
        query ArtiaFlowSyncMetadata($accounts: [Int!]) {
          cfTime: listingCustomFieldsV2(filters: { entity: TIME_ENTRY }, page: 1) {
            customFields {
              id
              hash
              tableLabel
              format
              kind
              required
              multiple
              options
            }
          }
          statuses: listingCustomStatus(
            accounts: $accounts
            inactive: false
            statusObject: "Activity"
          ) {
            id
            statusName
            status
          }
        }
      `,
      { accounts: [accountId] }
    );

    const timeEntryFields: ArtiaCustomFieldDef[] = (res.cfTime?.customFields ?? [])
      .filter((f) => String(f.kind).toUpperCase() === 'FIELD')
      .map((f) => ({
        id: String(f.id),
        hash: f.hash,
        tableLabel: f.tableLabel,
        format: f.format,
        required: Boolean(f.required),
        multiple: Boolean(f.multiple),
        options: Array.isArray(f.options) ? f.options : null,
      }));

    const customStatuses: ArtiaCustomStatusDef[] = (res.statuses ?? [])
      .map((s) => ({
        id: Number.parseInt(String(s.id), 10),
        statusName: s.statusName.trim(),
        closesActivity: s.status === true || String(s.status).toLowerCase() === 'true',
      }))
      .filter((s) => Number.isInteger(s.id) && s.id > 0);

    const data: ArtiaMetadataResult = {
      accountId,
      readOnly: env.ARTIA_READ_ONLY,
      customStatuses,
      timeEntryFields,
    };
    cachedMetadata = { data, expiresAtMs: Date.now() + METADATA_CACHE_TTL_MS };
    return data;
  })();

  inFlightMetadataPromise = runner.finally(() => {
    inFlightMetadataPromise = null;
  });
  return inFlightMetadataPromise;
}

async function obterTodasPastasAbertasArtia(
  forceRefresh = false
): Promise<ArtiaFolderSummary[]> {
  const now = Date.now();
  if (!forceRefresh && cachedFolders && cachedFolders.expiresAtMs > now) {
    return cachedFolders.data;
  }
  if (inFlightFoldersPromise) {
    return inFlightFoldersPromise;
  }

  const runner = (async (): Promise<ArtiaFolderSummary[]> => {
    const accountId = getConfiguredAccountIdInt();
    const q = `
      query ListOpenFolders($accountId: Int!, $page: Int!) {
        listingFoldersV2(accountId: $accountId, page: $page, filter: { status: false }) {
          totalPages
          folders {
            id
            name
            path
          }
        }
      }
    `;
    const first = await callArtiaGraphQL<{
      listingFoldersV2?: { totalPages?: number; folders?: ArtiaFolderNode[] };
    }>(q, { accountId, page: 1 });
    const totalPages = Math.min(first.listingFoldersV2?.totalPages ?? 1, 8);
    const nodes: ArtiaFolderNode[] = [...(first.listingFoldersV2?.folders ?? [])];
    for (let page = 2; page <= totalPages; page += 1) {
      const res = await callArtiaGraphQL<{
        listingFoldersV2?: { folders?: ArtiaFolderNode[] };
      }>(q, { accountId, page });
      nodes.push(...(res.listingFoldersV2?.folders ?? []));
    }
    const mapped = nodes
      .map((f) => ({
        id: Number.parseInt(f.id, 10),
        name: (f.name || '').trim(),
        path: (f.path || f.name || '').trim().replace(/\s+/g, ' '),
      }))
      .filter((f) => Number.isInteger(f.id) && f.id > 0 && f.name.length > 0)
      .sort((a, b) => a.path.localeCompare(b.path));
    cachedFolders = { data: mapped, expiresAtMs: Date.now() + METADATA_CACHE_TTL_MS };
    return mapped;
  })();

  inFlightFoldersPromise = runner.finally(() => {
    inFlightFoldersPromise = null;
  });
  return inFlightFoldersPromise;
}

export async function listarPastasArtia(
  busca = '',
  forceRefresh = false
): Promise<ArtiaFolderSummary[]> {
  const all = await obterTodasPastasAbertasArtia(forceRefresh);
  const qNorm = normalizeText(busca);
  if (!qNorm) return all.slice(0, 120);
  return all
    .filter((f) => normalizeText(f.path).includes(qNorm) || normalizeText(f.name).includes(qNorm))
    .slice(0, 120);
}

export async function pastaAbertaExisteNaContaArtia(
  folderId: number
): Promise<boolean> {
  if (!Number.isInteger(folderId) || folderId <= 0) return false;
  const all = await obterTodasPastasAbertasArtia(false);
  if (all.some((f) => f.id === folderId)) return true;
  // Revalida sem cache uma vez caso a pasta tenha acabado de ser criada no Artia
  const refreshed = await obterTodasPastasAbertasArtia(true);
  return refreshed.some((f) => f.id === folderId);
}

/**
 * Consulta somente leitura das atividades pendentes (abertas) de um usuário no Artia,
 * com cache curto (45s) e deduplicação em voo para evitar varreduras repetidas.
 */
export async function listarAtividadesPendentesArtia(
  alvo: {
    email?: string | null;
    nome: string;
  },
  forceRefresh = false
): Promise<ArtiaPendingListResult> {
  const cacheKey = `${(alvo.email ?? '').trim().toLowerCase()}::${normalizeText(alvo.nome)}`;
  const now = Date.now();
  const cached = cachedPendingByUser.get(cacheKey);
  if (!forceRefresh && cached && cached.expiresAtMs > now) {
    return cached.data;
  }

  const emVoo = inFlightPendingByUser.get(cacheKey);
  if (emVoo) return emVoo;

  const runner = (async (): Promise<ArtiaPendingListResult> => {
    const accountId = getConfiguredAccountIdInt();
    const [orgUsers, meta] = await Promise.all([
      listarUsuariosOrganizacaoArtia(),
      obterMetadadosArtia().catch(() => null),
    ]);
    const matchedUser = encontrarUsuarioArtiaNaLista(orgUsers, alvo);

    if (!matchedUser || !Number.isInteger(matchedUser.userId)) {
      const vazio: ArtiaPendingListResult = {
        artiaUserNome: null,
        artiaUser: null,
        accountId,
        atividades: [],
      };
      cachedPendingByUser.set(cacheKey, {
        data: vazio,
        expiresAtMs: Date.now() + USER_PENDING_CACHE_TTL_MS,
      });
      return vazio;
    }

    const artiaUserId = matchedUser.userId;
    const closingStatusIds = new Set(
      (meta?.customStatuses ?? []).filter((s) => s.closesActivity).map((s) => s.id)
    );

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
            status
            completedPercent
            estimatedEffort
            actualEffort
            estimatedEnd
            folderId
            customStatus {
              id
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

    const pendentes = allActivities.filter(
      (a) => !isAtividadeArtiaEncerrada(a, closingStatusIds)
    );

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
        normalizeText(responsavelNome) === normalizeText(matchedUser.name);

      const glpiTicketId = extrairGlpiTicketId(a.title || '');
      const glpiWebBase = env.GLPI_WEB_URL.trim().replace(/\/+$/, '');
      const linkGlpi =
        glpiTicketId && glpiWebBase
          ? `${glpiWebBase}/front/ticket.form.php?id=${glpiTicketId}`
          : null;

      return {
        artiaActivityId: String(a.id),
        accountId,
        folderId,
        pasta: folderId ? folderMap.get(folderId) ?? null : null,
        titulo: (a.title || '').trim(),
        statusArtia: a.customStatus?.statusName?.trim() || 'Sem status',
        customStatusId:
          a.customStatus?.id !== undefined && a.customStatus?.id !== null
            ? Number.parseInt(String(a.customStatus.id), 10) || null
            : null,
        percentualConcluido:
          typeof a.completedPercent === 'number' ? a.completedPercent : 0,
        esforcoEstimado:
          typeof a.estimatedEffort === 'number' ? a.estimatedEffort : null,
        esforcoReal: typeof a.actualEffort === 'number' ? a.actualEffort : null,
        prazoEstimado: a.estimatedEnd || null,
        responsavelArtia: responsavelNome,
        ehResponsavel,
        glpiTicketId,
        linkGlpi,
        linkArtia: buildArtiaActivityUrl(accountId, a.id, folderId),
      };
    });

    const resultado: ArtiaPendingListResult = {
      artiaUserNome: matchedUser.name.trim(),
      artiaUser: {
        userId: matchedUser.userId,
        name: matchedUser.name.trim(),
        email: matchedUser.email?.trim() || null,
        role: matchedUser.role?.trim() || null,
      },
      accountId,
      atividades,
    };

    cachedPendingByUser.set(cacheKey, {
      data: resultado,
      expiresAtMs: Date.now() + USER_PENDING_CACHE_TTL_MS,
    });
    return resultado;
  })();

  inFlightPendingByUser.set(cacheKey, runner);
  try {
    return await runner;
  } finally {
    inFlightPendingByUser.delete(cacheKey);
  }
}

export function parseArtiaTeamMembers(
  raw = env.ARTIA_TEAM_MEMBERS
): Array<{ nome: string; perfil: 'COLABORADOR' | 'TECH_LEAD' }> {
  return raw
    .split('|')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [nomeRaw, perfilRaw] = entry.split(':');
      const nome = (nomeRaw ?? '').trim();
      const perfil =
        (perfilRaw ?? '').trim().toUpperCase() === 'TECH_LEAD'
          ? ('TECH_LEAD' as const)
          : ('COLABORADOR' as const);
      return { nome, perfil };
    })
    .filter((m) => m.nome.length > 0);
}

/**
 * Consulta somente leitura das atividades pendentes de toda a equipe configurada em
 * ARTIA_TEAM_MEMBERS, com cache de 60s em memória e deduplicação na visão geral.
 */
export async function listarAtividadesEquipeArtia(
  forceRefresh = false
): Promise<ArtiaTeamListResult> {
  const now = Date.now();
  if (!forceRefresh && cachedTeamResult && cachedTeamResult.expiresAtMs > now) {
    return cachedTeamResult.data;
  }

  // Mesmo com refresh, reaproveita uma varredura em andamento (ela já traz dados novos)
  if (inFlightTeamPromise) {
    return inFlightTeamPromise;
  }

  const runner = (async (): Promise<ArtiaTeamListResult> => {
    const accountId = getConfiguredAccountIdInt();
    const configured = parseArtiaTeamMembers();

    const membros: ArtiaTeamMember[] = await Promise.all(
      configured.map(async (m) => {
        const res = await listarAtividadesPendentesArtia({ nome: m.nome }, forceRefresh);
        return {
          nome: m.nome,
          perfil: m.perfil,
          artiaUserNome: res.artiaUserNome,
          atividades: res.atividades,
        };
      })
    );

    // Visão Geral — Equipe: remove duplicatas quando 2+ membros participam da mesma atividade
    const uniqueMap = new Map<string, ArtiaPendingActivity>();
    for (const membro of membros) {
      for (const act of membro.atividades) {
        const existing = uniqueMap.get(act.artiaActivityId);
        if (!existing || (!existing.ehResponsavel && act.ehResponsavel)) {
          uniqueMap.set(act.artiaActivityId, act);
        }
      }
    }

    const data: ArtiaTeamListResult = {
      accountId,
      atualizadoEm: new Date().toISOString(),
      membros,
      atividadesGerais: Array.from(uniqueMap.values()),
    };

    cachedTeamResult = { data, expiresAtMs: Date.now() + TEAM_CACHE_TTL_MS };
    return data;
  })();

  inFlightTeamPromise = runner.finally(() => {
    inFlightTeamPromise = null;
  });

  return inFlightTeamPromise;
}

// Extrai o nome do cliente do path Artia: "Projetos - Conta > Cliente Exemplo > Sprints > Sprint 12/2026"
export function extrairClienteDePathSprint(folderPath: string): string | null {
  const parts = folderPath
    .split('>')
    .map((p) => p.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  const sprintsIdx = parts.findIndex((p) => /^sprints?$/i.test(p));
  if (sprintsIdx <= 0) return null;
  return parts[sprintsIdx - 1];
}

function stripGenericHospitalPrefix(normalized: string): string {
  return normalized.replace(/^hospital\s+/, '').trim();
}

export function buscarCotaMensalCliente(
  clienteArtia: string,
  cotas: Map<string, number>
): number | null {
  const alvo = normalizeText(clienteArtia);
  const alvoSemHosp = stripGenericHospitalPrefix(alvo);
  const exact = cotas.get(alvo);
  if (exact !== undefined) return exact;

  // Compara por palavra inteira ("ana" não casa com "mariana") e, entre as que casam,
  // fica com a cota de nome mais longo: "sao lucas norte" vence "sao lucas".
  const contem = (texto: string, trecho: string) => ` ${texto} `.includes(` ${trecho} `);
  let melhor: { chave: string; horas: number } | null = null;
  for (const [chave, horas] of cotas.entries()) {
    const chaveSemHosp = stripGenericHospitalPrefix(chave);
    const casa =
      contem(alvo, chave) ||
      contem(chave, alvo) ||
      (chaveSemHosp.length >= 4 && contem(alvo, chaveSemHosp)) ||
      (alvoSemHosp.length >= 4 && contem(chave, alvoSemHosp));
    if (casa && (!melhor || chave.length > melhor.chave.length)) {
      melhor = { chave, horas };
    }
  }
  return melhor ? melhor.horas : null;
}

function parseClientMonthlyHours(raw = env.ARTIA_CLIENT_MONTHLY_HOURS): Map<string, number> {
  const map = new Map<string, number>();
  for (const entry of raw.split('|')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const idx = trimmed.lastIndexOf(':');
    if (idx <= 0) continue;
    const nome = normalizeText(trimmed.slice(0, idx));
    const horas = Number(trimmed.slice(idx + 1).trim());
    if (nome && Number.isFinite(horas) && horas >= 0) {
      map.set(nome, horas);
    }
  }
  return map;
}

interface ArtiaFolderNode {
  id: string;
  name: string;
  path?: string | null;
}

/**
 * Contabiliza as horas apontadas e estimadas das atividades em todas as pastas
 * "<Cliente> > Sprints > *<MM/AAAA>*" dentro de ARTIA_ACCOUNT_ID (somente leitura).
 */
export async function listarHorasSprintsArtia(
  mesAno: string,
  forceRefresh = false
): Promise<ArtiaSprintHoursResult> {
  const now = Date.now();
  const cached = cachedSprintResults.get(mesAno);
  if (!forceRefresh && cached && cached.expiresAtMs > now) {
    return cached.data;
  }

  // Dois pedidos ao mesmo tempo para o mesmo mês dividem uma única varredura no Artia
  const emAndamento = inFlightSprintPromises.get(mesAno);
  if (emAndamento) return emAndamento;

  const varredura = varrerHorasSprintsArtia(mesAno).finally(() => {
    inFlightSprintPromises.delete(mesAno);
  });
  inFlightSprintPromises.set(mesAno, varredura);
  return varredura;
}

async function varrerHorasSprintsArtia(mesAno: string): Promise<ArtiaSprintHoursResult> {
  const accountId = getConfiguredAccountIdInt();
  const cotasPorCliente = parseClientMonthlyHours();
  const glpiWebBase = env.GLPI_WEB_URL.trim().replace(/\/+$/, '');

  const queryFolders = `
    query ListSprintFolders($accountId: Int!, $page: Int!, $name: String!) {
      listingFoldersV2(accountId: $accountId, page: $page, filter: { name: $name }) {
        totalPages
        folders {
          id
          name
          path
        }
      }
    }
  `;

  const firstFolders = await callArtiaGraphQL<{
    listingFoldersV2?: { totalPages?: number; folders?: ArtiaFolderNode[] };
  }>(queryFolders, { accountId, page: 1, name: mesAno });

  const totalFolderPages = Math.min(
    firstFolders.listingFoldersV2?.totalPages ?? 1,
    10
  );
  const allFolders: ArtiaFolderNode[] = [
    ...(firstFolders.listingFoldersV2?.folders ?? []),
  ];

  for (let page = 2; page <= totalFolderPages; page += 1) {
    const res = await callArtiaGraphQL<{
      listingFoldersV2?: { folders?: ArtiaFolderNode[] };
    }>(queryFolders, { accountId, page, name: mesAno });
    allFolders.push(...(res.listingFoldersV2?.folders ?? []));
  }

  const sprintFolders = allFolders
    .map((f) => ({
      folderId: Number.parseInt(f.id, 10),
      sprintNome: (f.name || '').trim(),
      caminho: (f.path || '').trim().replace(/\s+/g, ' '),
      cliente: extrairClienteDePathSprint(f.path || ''),
    }))
    .filter(
      (f): f is { folderId: number; sprintNome: string; caminho: string; cliente: string } =>
        Number.isInteger(f.folderId) && f.folderId > 0 && Boolean(f.cliente)
    );

  const queryFolderActivities = `
    query ListSprintActivities($accountId: Int!, $folderId: Int!, $page: Int!) {
      listingActivitiesV2(accountId: $accountId, folderId: $folderId, page: $page) {
        totalPages
        activities {
          id
          title
          estimatedEffort
          actualEffort
          customStatus {
            statusName
          }
          responsible {
            name
          }
        }
      }
    }
  `;

  const clientes: ArtiaClientSprintSummary[] = await Promise.all(
    sprintFolders.map(async (sf) => {
      const firstActs = await callArtiaGraphQL<{
        listingActivitiesV2?: { totalPages?: number; activities?: ArtiaActivityV2Node[] };
      }>(queryFolderActivities, {
        accountId,
        folderId: sf.folderId,
        page: 1,
      });

      const totalActPages = Math.min(
        firstActs.listingActivitiesV2?.totalPages ?? 1,
        MAX_ARTIA_PAGES
      );
      const rawActs: ArtiaActivityV2Node[] = [
        ...(firstActs.listingActivitiesV2?.activities ?? []),
      ];

      for (let page = 2; page <= totalActPages; page += 1) {
        const res = await callArtiaGraphQL<{
          listingActivitiesV2?: { activities?: ArtiaActivityV2Node[] };
        }>(queryFolderActivities, {
          accountId,
          folderId: sf.folderId,
          page,
        });
        rawActs.push(...(res.listingActivitiesV2?.activities ?? []));
      }

      let horasRealizadas = 0;
      let horasEstimadas = 0;
      let atividadesConcluidas = 0;

      const atividades: ArtiaSprintActivitySummary[] = rawActs.map((a) => {
        const est = typeof a.estimatedEffort === 'number' ? a.estimatedEffort : 0;
        const real = typeof a.actualEffort === 'number' ? a.actualEffort : 0;
        const statusArtia = a.customStatus?.statusName?.trim() || 'Sem status';
        const concluida = /conclu/i.test(statusArtia);

        horasEstimadas += est;
        horasRealizadas += real;
        if (concluida) atividadesConcluidas += 1;

        const glpiId = extrairGlpiTicketId(a.title || '');
        const linkGlpi =
          glpiId && glpiWebBase
            ? `${glpiWebBase}/front/ticket.form.php?id=${glpiId}`
            : null;

        return {
          artiaActivityId: String(a.id),
          titulo: (a.title || '').trim(),
          statusArtia,
          concluida,
          responsavelArtia: a.responsible?.name?.trim() || null,
          horasEstimadas: Number(est.toFixed(2)),
          horasRealizadas: Number(real.toFixed(2)),
          linkArtia: buildArtiaActivityUrl(accountId, a.id, sf.folderId),
          linkGlpi,
        };
      });

      const horasRealRounded = Number(horasRealizadas.toFixed(2));
      const horasEstRounded = Number(horasEstimadas.toFixed(2));
      const horasContratadas = buscarCotaMensalCliente(sf.cliente, cotasPorCliente);
      const horasDisponiveis =
        horasContratadas !== null
          ? Number((horasContratadas - horasRealRounded).toFixed(2))
          : null;

      return {
        cliente: sf.cliente,
        folderId: sf.folderId,
        sprintNome: sf.sprintNome,
        caminho: sf.caminho,
        totalAtividades: atividades.length,
        atividadesConcluidas,
        atividadesPendentes: atividades.length - atividadesConcluidas,
        horasEstimadas: horasEstRounded,
        horasRealizadas: horasRealRounded,
        horasContratadas,
        horasDisponiveis,
        atividades,
      };
    })
  );

  clientes.sort((a, b) => b.horasRealizadas - a.horasRealizadas || a.cliente.localeCompare(b.cliente));

  const data: ArtiaSprintHoursResult = {
    accountId,
    mesAno,
    atualizadoEm: new Date().toISOString(),
    totalClientes: clientes.length,
    totalAtividades: clientes.reduce((acc, c) => acc + c.totalAtividades, 0),
    totalHorasRealizadas: Number(
      clientes.reduce((acc, c) => acc + c.horasRealizadas, 0).toFixed(2)
    ),
    totalHorasEstimadas: Number(
      clientes.reduce((acc, c) => acc + c.horasEstimadas, 0).toFixed(2)
    ),
    clientes,
  };

  cachedSprintResults.set(mesAno, { data, expiresAtMs: Date.now() + TEAM_CACHE_TTL_MS });
  return data;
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

  // Somente leitura: nada é enviado. Grava isso no banco (senão a atividade fica "pendente"
  // para sempre) e não responde sucesso, para a tela não dizer "sincronizada".
  if (env.ARTIA_READ_ONLY) {
    await prisma.atividade.update({
      where: { id: atividade.id },
      data: {
        artiaSyncStatus: StatusSyncArtia.NAO_APLICAVEL,
        artiaSyncError: ARTIA_READ_ONLY_MSG,
      },
    });
    return {
      sucesso: false,
      status: StatusSyncArtia.NAO_APLICAVEL,
      erro: ARTIA_READ_ONLY_MSG,
      sincronizadoEm: agora,
    };
  }

  const artiaActivityId = extrairIdAtividadeArtia(atividade.linkArtia);
  const artiaActivityIdInt = artiaActivityId
    ? Number.parseInt(artiaActivityId, 10)
    : Number.NaN;
  const comentario = `[FlowSync] ${motivo}: "${atividade.titulo}" | Status: ${STATUS_LABELS[atividade.status] ?? atividade.status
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

export function buildTimeEntryLockKey(params: {
  usuarioId: string;
  artiaActivityId: string | number;
  dataApontamento: string;
  horaInicio: string | null;
  horaFim: string | null;
  horas: number;
}): string {
  return `${params.usuarioId}:${params.artiaActivityId}:${params.dataApontamento}:${params.horaInicio ?? ''}:${params.horaFim ?? ''}:${params.horas}`;
}

export function tryAcquireTimeEntryLock(lockKey: string): boolean {
  if (inFlightDirectTimeEntries.has(lockKey)) return false;
  inFlightDirectTimeEntries.add(lockKey);
  return true;
}

export function releaseTimeEntryLock(lockKey: string): void {
  inFlightDirectTimeEntries.delete(lockKey);
}

/**
 * Valida previamente os campos personalizados no Artia (Tipo de Apontamento / Autorizado_por / Justificativa)
 * antes de persistir localmente ou enviar a mutação.
 */
export async function validarCamposApontamentoArtia(input: {
  tipoApontamento: string;
  autorizadoPor?: string | null;
  justificativa?: string | null;
}): Promise<{
  customFields: Array<{ hashField: string; value: string }>;
  kindOfHours: 'normal' | 'extra';
}> {
  const meta = await obterMetadadosArtia();
  return montarCamposPersonalizadosApontamento(meta.timeEntryFields, input);
}

async function enviarTimeEntryArtia(params: {
  accountId: number;
  activityId: number;
  dataIso: string;
  horaInicio: string | null;
  horas: number;
  descricao: string;
  tipoApontamento: string;
  autorizadoPor: string | null;
  justificativa: string | null;
  ator?: { nome: string; email: string };
}): Promise<{ artiaTimeEntryId: string | null }> {
  const { customFields, kindOfHours } = await validarCamposApontamentoArtia({
    tipoApontamento: params.tipoApontamento,
    autorizadoPor: params.autorizadoPor,
    justificativa: params.justificativa,
  });

  const artiaAtor = params.ator
    ? await resolverUsuarioArtia(params.ator).catch(() => null)
    : null;
  const createdBy = artiaAtor?.email || undefined;

  try {
    const result = await callArtiaGraphQL<{ createTimeEntry?: { id?: string } }>(
      `
        mutation RegisterFlowSyncTimeEntry(
          $accountId: Int!
          $activityId: Int!
          $dateAt: DateTime!
          $startTime: HoursTime
          $duration: Float!
          $createdBy: String
          $observation: String
          $kindOfHours: String
          $customField: [OrganizationCustomFieldsInput!]
        ) {
          createTimeEntry(
            accountId: $accountId
            activityId: $activityId
            dateAt: $dateAt
            startTime: $startTime
            duration: $duration
            createdBy: $createdBy
            observation: $observation
            kindOfHours: $kindOfHours
            customField: $customField
          ) {
            id
          }
        }
      `,
      {
        accountId: params.accountId,
        activityId: params.activityId,
        dateAt: `${params.dataIso}T12:00:00Z`,
        startTime: params.horaInicio ?? undefined,
        duration: params.horas,
        createdBy,
        observation: params.descricao,
        kindOfHours,
        customField: customFields.length > 0 ? customFields : undefined,
      }
    );

    invalidarCacheArtia();
    return {
      artiaTimeEntryId: result.createTimeEntry?.id
        ? String(result.createTimeEntry.id)
        : null,
    };
  } catch (err) {
    // Tempo esgotado não significa que falhou: o Artia pode ter gravado e só demorado a responder.
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'O Artia não respondeu a tempo. As horas podem ter sido registradas: confira no Artia antes de reenviar.'
      );
    }
    throw err;
  }
}

/**
 * Envia o apontamento de horas para a API do Artia (reutilizando enviarTimeEntryArtia) e grava no log.
 */
export async function apontarHorasNoArtia(
  apontamento: ApontamentoHoras,
  atividade: Atividade,
  usuarioId: string,
  ator?: { nome: string; email: string }
): Promise<ArtiaSyncResult & { artiaTimeEntryId?: string | null }> {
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

    const { artiaTimeEntryId } = await enviarTimeEntryArtia({
      accountId,
      activityId: artiaActivityIdInt,
      dataIso,
      horaInicio: apontamento.horaInicio,
      horas: apontamento.horas,
      descricao: apontamento.descricao,
      tipoApontamento: apontamento.tipoApontamento || 'Período de Trabalho',
      autorizadoPor: apontamento.autorizadoPor,
      justificativa: apontamento.justificativa,
      ator,
    });

    await prisma.apontamentoHoras.update({
      where: { id: apontamento.id },
      data: {
        artiaTimeEntryId,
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
        artiaTimeEntryId,
        horas: apontamento.horas,
        data: dataIso,
        horaInicio: apontamento.horaInicio,
        horaFim: apontamento.horaFim,
        tipoApontamento: apontamento.tipoApontamento,
        autorizadoPor: apontamento.autorizadoPor,
        descricao: apontamento.descricao,
        artiaActivityId,
        artiaSyncStatus: StatusSyncArtia.SINCRONIZADO,
      },
    });

    return {
      sucesso: true,
      status: StatusSyncArtia.SINCRONIZADO,
      artiaTimeEntryId,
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

/**
 * Consulta somente leitura dos apontamentos já registrados diretamente no Artia para uma atividade.
 */
export async function listarApontamentosAtividadeArtia(
  artiaActivityId: string
): Promise<ArtiaLiveTimeEntry[]> {
  const accountId = getConfiguredAccountIdInt();
  const activityId = Number.parseInt(artiaActivityId, 10);
  if (!Number.isInteger(activityId) || activityId <= 0) {
    throw new Error('ID numérico da atividade Artia inválido.');
  }

  const res = await callArtiaGraphQL<{
    listingTimeEntries?: Array<{
      id: string | number;
      activityId?: number | null;
      dateAt?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      duration?: number | null;
      observation?: string | null;
      status?: string | null;
      registeredBy?: { name?: string | null } | null;
    }>;
  }>(
    `
      query ListActivityTimeEntries($accountId: Int!, $activityId: Int!) {
        listingTimeEntries(accountId: $accountId, activityId: $activityId) {
          id
          activityId
          dateAt
          startTime
          endTime
          duration
          observation
          status
          registeredBy {
            name
          }
        }
      }
    `,
    { accountId, activityId }
  );

  return (res.listingTimeEntries ?? [])
    .map((e) => ({
      id: String(e.id),
      activityId: e.activityId ?? activityId,
      dateAt: e.dateAt ? String(e.dateAt).slice(0, 10) : '',
      startTime: e.startTime || null,
      endTime: e.endTime || null,
      duration: typeof e.duration === 'number' ? Number(e.duration.toFixed(2)) : 0,
      observation: (e.observation || '').trim(),
      registeredByName: e.registeredBy?.name?.trim() || null,
      status: e.status || null,
    }))
    .sort((a, b) => b.dateAt.localeCompare(a.dateAt) || b.id.localeCompare(a.id));
}

export async function comentarAtividadeArtia(params: {
  artiaActivityId: string;
  comentario: string;
  ator: { nome: string; email: string };
}): Promise<{ commentId: string | null }> {
  if (env.ARTIA_READ_ONLY) {
    throw new Error(ARTIA_READ_ONLY_MSG);
  }
  const accountId = getConfiguredAccountIdInt();
  const activityId = Number.parseInt(params.artiaActivityId, 10);
  if (!Number.isInteger(activityId) || activityId <= 0) {
    throw new Error('ID numérico da atividade Artia inválido.');
  }

  const artiaAtor = await resolverUsuarioArtia(params.ator).catch(() => null);
  const res = await callArtiaGraphQL<{ createComment?: { id?: string } }>(
    `
      mutation CreateArtiaActivityComment(
        $accountId: Int!
        $id: Int!
        $object: String!
        $content: String!
        $createdBy: String
      ) {
        createComment(
          accountId: $accountId
          id: $id
          object: $object
          content: $content
          createdBy: $createdBy
        ) {
          id
        }
      }
    `,
    {
      accountId,
      id: activityId,
      object: 'activity',
      content: params.comentario.trim(),
      createdBy: artiaAtor?.email || undefined,
    }
  );

  invalidarCacheArtia();
  return { commentId: res.createComment?.id ? String(res.createComment.id) : null };
}

export async function alterarStatusAtividadeArtia(params: {
  artiaActivityId: string;
  customStatusId: number;
  folderId?: number | null;
}): Promise<{ statusName: string; closesActivity: boolean }> {
  if (env.ARTIA_READ_ONLY) {
    throw new Error(ARTIA_READ_ONLY_MSG);
  }
  const accountId = getConfiguredAccountIdInt();
  const meta = await obterMetadadosArtia();
  const statusDef = meta.customStatuses.find((s) => s.id === params.customStatusId);
  if (!statusDef) {
    throw new Error('Status informado não encontrado nos status ativos de atividade do Artia.');
  }

  let folderId = params.folderId ?? null;
  if (!folderId) {
    const show = await callArtiaGraphQL<{
      showActivity?: { folderId?: number | null };
    }>(
      `
        query ShowArtiaActivityFolder($accountId: Int!, $id: ID!) {
          showActivity(accountId: $accountId, id: $id) {
            folderId
          }
        }
      `,
      { accountId, id: params.artiaActivityId }
    );
    folderId = show.showActivity?.folderId ?? null;
  }

  if (!folderId || folderId <= 0) {
    throw new Error('Não foi possível identificar a pasta da atividade no Artia para atualizar o status.');
  }

  // Artia exige customStatusId e status (booleano) juntos na mesma mutação
  await callArtiaGraphQL(
    `
      mutation ChangeArtiaActivityStatus(
        $id: ID!
        $accountId: Int!
        $folderId: Int!
        $customStatusId: Int!
        $status: Boolean!
      ) {
        changeCustomStatusActivity(
          id: $id
          accountId: $accountId
          folderId: $folderId
          customStatusId: $customStatusId
          status: $status
        ) {
          id
        }
      }
    `,
    {
      id: params.artiaActivityId,
      accountId,
      folderId,
      customStatusId: statusDef.id,
      status: statusDef.closesActivity,
    }
  );

  invalidarCacheArtia();
  return {
    statusName: statusDef.statusName,
    closesActivity: statusDef.closesActivity,
  };
}

export interface DirectArtiaTimeEntryResult {
  artiaTimeEntryId: string | null;
  commentId: string | null;
  statusAtualizado: string | null;
  statusClosesActivity: boolean | null;
  avisos: string[];
}

/**
 * Aponta horas diretamente em uma atividade listada do Artia (mesmo sem importação prévia),
 * com trava contra envio duplo concorrente, preenchimento dos campos personalizados do Artia
 * e suporte opcional a comentário + mudança de status na mesma operação.
 */
export async function apontarHorasDiretoNoArtia(params: {
  usuario: { id: string; nome: string; email: string };
  artiaActivityId: string;
  folderId?: number | null;
  dataApontamento: string;
  horaInicio: string | null;
  horaFim: string | null;
  horas: number;
  descricao: string;
  tipoApontamento: string;
  autorizadoPor: string | null;
  justificativa: string | null;
  comentarioAtividade: string | null;
  customStatusId: number | null;
}): Promise<DirectArtiaTimeEntryResult> {
  if (env.ARTIA_READ_ONLY) {
    throw new Error(ARTIA_READ_ONLY_MSG);
  }

  const accountId = getConfiguredAccountIdInt();
  const activityId = Number.parseInt(params.artiaActivityId, 10);
  if (!Number.isInteger(activityId) || activityId <= 0) {
    throw new Error('ID numérico da atividade Artia inválido.');
  }

  const lockKey = buildTimeEntryLockKey({
    usuarioId: params.usuario.id,
    artiaActivityId: activityId,
    dataApontamento: params.dataApontamento,
    horaInicio: params.horaInicio,
    horaFim: params.horaFim,
    horas: params.horas,
  });
  if (!tryAcquireTimeEntryLock(lockKey)) {
    const err = new Error(
      'Este apontamento já está sendo enviado ao Artia. Aguarde a conclusão para evitar duplicidade.'
    ) as Error & { statusCode?: number };
    err.statusCode = 409;
    throw err;
  }

  try {
    const { artiaTimeEntryId } = await enviarTimeEntryArtia({
      accountId,
      activityId,
      dataIso: params.dataApontamento,
      horaInicio: params.horaInicio,
      horas: params.horas,
      descricao: params.descricao,
      tipoApontamento: params.tipoApontamento,
      autorizadoPor: params.autorizadoPor,
      justificativa: params.justificativa,
      ator: params.usuario,
    });

    const avisos: string[] = [];
    let commentId: string | null = null;
    let statusAtualizado: string | null = null;
    let statusClosesActivity: boolean | null = null;

    if (params.comentarioAtividade) {
      try {
        const c = await comentarAtividadeArtia({
          artiaActivityId: params.artiaActivityId,
          comentario: params.comentarioAtividade,
          ator: params.usuario,
        });
        commentId = c.commentId;
      } catch (err) {
        avisos.push(
          `Horas lançadas, mas o comentário falhou: ${sanitizeString(err instanceof Error ? err.message : 'erro desconhecido')}`
        );
      }
    }

    if (params.customStatusId) {
      try {
        const st = await alterarStatusAtividadeArtia({
          artiaActivityId: params.artiaActivityId,
          customStatusId: params.customStatusId,
          folderId: params.folderId,
        });
        statusAtualizado = st.statusName;
        statusClosesActivity = st.closesActivity;
      } catch (err) {
        avisos.push(
          `Horas lançadas, mas a mudança de status falhou: ${sanitizeString(err instanceof Error ? err.message : 'erro desconhecido')}`
        );
      }
    }

    return { artiaTimeEntryId, commentId, statusAtualizado, statusClosesActivity, avisos };
  } finally {
    releaseTimeEntryLock(lockKey);
  }
}

export async function criarAtividadeNoArtia(params: {
  titulo: string;
  descricao: string | null;
  folderId: number;
  responsavel: { nome: string; email: string };
  participantes: Array<{ nome: string; email: string }>;
  criador: { nome: string; email: string };
}): Promise<{ artiaActivityId: string; linkArtia: string }> {
  if (env.ARTIA_READ_ONLY) {
    throw new Error(ARTIA_READ_ONLY_MSG);
  }
  const accountId = getConfiguredAccountIdInt();
  const orgUsers = await listarUsuariosOrganizacaoArtia();

  const respMatch = encontrarUsuarioArtiaNaLista(orgUsers, params.responsavel);
  const criadorMatch = encontrarUsuarioArtiaNaLista(orgUsers, params.criador);
  const participantInputs = params.participantes
    .map((p) => encontrarUsuarioArtiaNaLista(orgUsers, p))
    .filter((u): u is ArtiaOrgUser => Boolean(u))
    .filter((u) => !respMatch || u.userId !== respMatch.userId)
    .map((u) => ({ userId: u.userId, role: 'PARTICIPANT' as const }));

  const res = await callArtiaGraphQL<{ createActivity?: { id?: string } }>(
    `
      mutation CreateFlowSyncArtiaActivity(
        $title: String!
        $folderId: Int!
        $accountId: Int!
        $responsibleId: Int
        $description: String
        $createdBy: String
        $participants: [ActivityParticipantInput!]
      ) {
        createActivity(
          title: $title
          folderId: $folderId
          accountId: $accountId
          responsibleId: $responsibleId
          description: $description
          createdBy: $createdBy
          participants: $participants
        ) {
          id
        }
      }
    `,
    {
      title: params.titulo,
      folderId: params.folderId,
      accountId,
      responsibleId: respMatch?.userId ?? undefined,
      description: params.descricao ?? undefined,
      createdBy: criadorMatch?.email ?? undefined,
      participants: participantInputs.length > 0 ? participantInputs : undefined,
    }
  );

  const createdId = res.createActivity?.id ? String(res.createActivity.id) : null;
  if (!createdId) {
    throw new Error('API do Artia não retornou o ID da atividade criada.');
  }

  invalidarCacheArtia();
  return {
    artiaActivityId: createdId,
    linkArtia: buildArtiaActivityUrl(accountId, createdId, params.folderId),
  };
}
