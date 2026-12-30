import {
  AcaoLog,
  ApontamentoHoras,
  Atividade,
  Perfil,
  ServicoConectividade,
  StatusConectividade,
  StatusSyncArtia,
} from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { sanitizeString } from '../lib/sanitize';
import { registrarLog } from './audit.service';
import {
  classificarStatusHttpConectividade,
  registrarLogConectividade,
} from './conectividadeLog.service';
import { buildGlpiTicketUrl } from './glpi.service';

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

export interface ArtiaCompletedActivity extends ArtiaPendingActivity {
  dataConclusao: string | null;
}

export interface ArtiaCompletedPageResult {
  accountId: number;
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
  atividades: ArtiaCompletedActivity[];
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
  activityTitle?: string | null;
  linkArtia?: string | null;
  userId?: number | null;
  dateAt: string;
  startTime: string | null;
  endTime: string | null;
  duration: number;
  observation: string;
  registeredByName: string | null;
  tipoApontamento?: string | null;
  autorizadoPor?: string | null;
  justificativa?: string | null;
  status: string | null;
}

export interface ArtiaCommentNotifiableUser {
  userId: number;
  name: string;
  naAtividade: boolean;
}

export interface ArtiaActivityComment {
  id: string;
  content: string;
  createdAt: string | null;
  authorId: number | null;
  authorName: string | null;
  mentionedUsers: string[];
  canDelete: boolean;
}

export interface ArtiaTimeEntriesPageResult {
  apontamentos: ArtiaLiveTimeEntry[];
  totalCount: number;
  page: number;
  totalPages: number;
  totalHorasPagina: number;
}

export interface ArtiaMonthCalendarEntry extends ArtiaLiveTimeEntry {
  folderId: number | null;
  destino: string;
  emSprint: boolean;
}

export interface ArtiaMonthTimeEntriesResult {
  accountId: number;
  dataInicio: string;
  dataFim: string;
  apontamentos: ArtiaMonthCalendarEntry[];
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

export interface ArtiaTeamOption {
  id: string;
  nome: string;
}

export interface ArtiaTeamListResult {
  accountId: number;
  atualizadoEm: string;
  equipeAtivaId: string | null;
  equipeAtivaNome: string | null;
  equipesDisponiveis: ArtiaTeamOption[];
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
  emSprint: boolean;
  pasta: string | null;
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
  horasEmSprint: number;
  horasForaSprint: number;
  horasContratadas: number | null;
  horasDisponiveis: number | null;
  atividades: ArtiaSprintActivitySummary[];
}

export interface ArtiaEmployeeMonthDestination {
  destino: string;
  horas: number;
  emSprint: boolean;
}

export interface ArtiaEmployeeMonthActivity {
  artiaActivityId: string;
  folderId: number | null;
  destino: string;
  pasta: string | null;
  emSprint: boolean;
  horas: number;
  ultimaData: string | null;
  observacao: string | null;
  linkArtia: string;
}

export interface ArtiaEmployeeMonthSummary {
  nome: string;
  totalHoras: number;
  horasEmSprint: number;
  horasForaSprint: number;
  totalLancamentos: number;
  porDestino: ArtiaEmployeeMonthDestination[];
  atividades: ArtiaEmployeeMonthActivity[];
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
  funcionarios: ArtiaEmployeeMonthSummary[];
}

interface CachedArtiaToken {
  token: string;
  expiresAtMs: number;
  organizationId: string | null;
}

interface ArtiaCacheEntry<T> {
  data: T;
  expiresAtMs: number;
  staleUntilMs: number;
}

const STALE_CACHE_MAX_AGE_MS = 30 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const MAX_DETAIL_CACHE_ENTRIES = 500;

function criarEntradaCache<T>(data: T, ttlMs: number): ArtiaCacheEntry<T> {
  const now = Date.now();
  return {
    data,
    expiresAtMs: now + ttlMs,
    staleUntilMs: now + Math.max(ttlMs, STALE_CACHE_MAX_AGE_MS),
  };
}

function setBoundedMap<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxEntries = MAX_CACHE_ENTRIES
): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

function obterStaleSeDisponivel<T>(
  entry: ArtiaCacheEntry<T> | null | undefined
): T | null {
  if (!entry) return null;
  return Date.now() <= entry.staleUntilMs ? entry.data : null;
}

let cachedToken: CachedArtiaToken | null = null;
let inFlightTokenPromise: Promise<CachedArtiaToken> | null = null;
const cachedTeamResults = new Map<string, ArtiaCacheEntry<ArtiaTeamListResult>>();
const inFlightTeamPromises = new Map<string, Promise<ArtiaTeamListResult>>();
const inFlightSprintPromises = new Map<string, Promise<ArtiaSprintHoursResult>>();
const cachedSprintResults = new Map<string, ArtiaCacheEntry<ArtiaSprintHoursResult>>();

interface ArtiaRawTeam {
  id: string;
  name: string;
  responsible?: { id?: string; name?: string | null } | null;
  members?: Array<{ id?: string; name?: string | null }> | null;
}

let cachedArtiaTeams: ArtiaCacheEntry<ArtiaRawTeam[]> | null = null;
let inFlightArtiaTeamsPromise: Promise<ArtiaRawTeam[]> | null = null;
const ARTIA_TEAMS_META_TTL_MS = 5 * 60 * 1000;
let cachedMetadata: ArtiaCacheEntry<ArtiaMetadataResult> | null = null;
let inFlightMetadataPromise: Promise<ArtiaMetadataResult> | null = null;
let cachedFolders: ArtiaCacheEntry<ArtiaFolderSummary[]> | null = null;
let inFlightFoldersPromise: Promise<ArtiaFolderSummary[]> | null = null;
let cachedOrgUsers: ArtiaCacheEntry<ArtiaOrgUser[]> | null = null;
let inFlightOrgUsersPromise: Promise<ArtiaOrgUser[]> | null = null;
const cachedActivityTitles = new Map<
  number,
  ArtiaCacheEntry<{ title: string; folderId: number | null }>
>();
const cachedPendingByUser = new Map<string, ArtiaCacheEntry<ArtiaPendingListResult>>();
const inFlightPendingByUser = new Map<string, Promise<ArtiaPendingListResult>>();
const cachedCompletedPages = new Map<string, ArtiaCacheEntry<ArtiaCompletedPageResult>>();
const inFlightCompletedPages = new Map<string, Promise<ArtiaCompletedPageResult>>();
const cachedMonthEntries = new Map<string, ArtiaCacheEntry<ArtiaMonthTimeEntriesResult>>();
const inFlightMonthEntries = new Map<string, Promise<ArtiaMonthTimeEntriesResult>>();
// shortcut: trava em memória evita lançamento duplo simultâneo na mesma instância; com múltiplas instâncias, usar chave única no banco ou Redis.
const inFlightDirectTimeEntries = new Set<string>();

export const ARTIA_READ_ONLY_MSG =
  'Integração Artia está em modo somente leitura (ARTIA_READ_ONLY=true): nada foi enviado ao Artia.';

const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000; // Renova 5 minutos antes de expirar
const TEAM_CACHE_TTL_MS = 60 * 1000;
const USER_PENDING_CACHE_TTL_MS = 45 * 1000;
const COMPLETED_CACHE_TTL_MS = 30 * 1000;
const METADATA_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_ARTIA_PAGES = 30;

export function invalidarCacheArtia(incluirMetadados = false): void {
  cachedTeamResults.clear();
  cachedArtiaTeams = null;
  cachedSprintResults.clear();
  cachedPendingByUser.clear();
  cachedCompletedPages.clear();
  cachedMonthEntries.clear();
  if (incluirMetadados) {
    cachedMetadata = null;
    cachedOrgUsers = null;
    cachedFolders = null;
    cachedFolderDetails.clear();
    cachedActivityTitles.clear();
  }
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

export interface ArtiaConnectivityCheckResult {
  configurado: boolean;
  conectado: boolean;
  status: StatusConectividade | 'NAO_CONFIGURADO';
  httpStatus: number | null;
  latenciaMs: number | null;
  requestId: string | null;
  mensagem: string;
}

/**
 * Sonda somente leitura da conectividade com a API GraphQL do Artia (token + `{ __typename }`),
 * registrando o resultado na tabela `conectividade_logs` do Neon.
 */
export async function verificarConexaoArtia(
  usuarioId?: string | null
): Promise<ArtiaConnectivityCheckResult> {
  const cfg = getArtiaConfigStatus();
  if (!cfg.configurado) {
    return {
      configurado: false,
      conectado: false,
      status: 'NAO_CONFIGURADO',
      httpStatus: null,
      latenciaMs: null,
      requestId: null,
      mensagem: 'Credenciais do Artia não configuradas no .env.',
    };
  }

  const inicioMs = Date.now();
  try {
    const { token, organizationId } = await getValidArtiaAuth(false, true);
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
      const res = await fetch(env.ARTIA_API_URL, {
        method: 'POST',
        signal: controller.signal,
        headers,
        body: JSON.stringify({ query: 'query FlowSyncHealthCheck { __typename }' }),
      });
      const latenciaMs = Date.now() - inicioMs;
      const requestId = res.headers.get('x-request-id') || res.headers.get('cf-ray');
      const artiaAppError = res.headers.get('x-artia-app-error') === 'true';

      if (!res.ok) {
        const ehTransitorio = isArtiaTransientHttpStatus(res.status);
        if (ehTransitorio) {
          registrarFalhaTransitoriaArtia(parseRetryAfterMs(res.headers.get('retry-after')));
        }
        const statusLog = classificarStatusHttpConectividade(res.status);
        const mensagem =
          res.status === 429
            ? 'API GraphQL do Artia limitou a taxa de requisições (HTTP 429).'
            : ehTransitorio
              ? `API GraphQL do Artia temporariamente indisponível (HTTP ${res.status}).`
              : `API GraphQL do Artia retornou HTTP ${res.status}.`;
        void registrarLogConectividade({
          servico: ServicoConectividade.ARTIA_GRAPHQL,
          status: statusLog,
          operacao: 'FlowSyncHealthCheck',
          endpoint: env.ARTIA_API_URL,
          httpStatus: res.status,
          latenciaMs,
          requestId,
          mensagem,
          detalhes: { server: res.headers.get('server'), artiaAppError },
          usuarioId,
        });
        return {
          configurado: true,
          conectado: false,
          status: statusLog,
          httpStatus: res.status,
          latenciaMs,
          requestId,
          mensagem,
        };
      }

      registrarSucessoArtia();
      const mensagem = 'API GraphQL do Artia conectada e respondendo normalmente.';
      void registrarLogConectividade({
        servico: ServicoConectividade.ARTIA_GRAPHQL,
        status: StatusConectividade.OK,
        operacao: 'FlowSyncHealthCheck',
        endpoint: env.ARTIA_API_URL,
        httpStatus: res.status,
        latenciaMs,
        requestId,
        mensagem,
        usuarioId,
      });
      return {
        configurado: true,
        conectado: true,
        status: StatusConectividade.OK,
        httpStatus: res.status,
        latenciaMs,
        requestId,
        mensagem,
      };
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    const latenciaMs = Date.now() - inicioMs;
    const typed = err as Error & {
      httpStatus?: number;
      requestId?: string | null;
      conectividadeStatus?: StatusConectividade;
    };
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const httpStatus = typeof typed.httpStatus === 'number' ? typed.httpStatus : null;
    const statusLog =
      typed.conectividadeStatus ?? classificarStatusHttpConectividade(httpStatus, isTimeout);
    const mensagem = sanitizeString(
      isTimeout
        ? 'Tempo esgotado ao conectar à API GraphQL do Artia.'
        : err instanceof Error
          ? err.message
          : 'Falha ao conectar à API GraphQL do Artia.'
    );
    return {
      configurado: true,
      conectado: false,
      status: statusLog,
      httpStatus,
      latenciaMs,
      requestId: typed.requestId ?? null,
      mensagem,
    };
  }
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

function extrairNomeOperacaoGraphQL(query: string): string {
  const m = query.match(/\b(?:query|mutation)\s+([A-Za-z0-9_]+)/i);
  return m ? m[1] : 'graphql';
}

async function fetchArtiaTokenByClient(
  bypassCircuit = false
): Promise<CachedArtiaToken> {
  if (!bypassCircuit) {
    assertArtiaCircuitPermiteEntrada();
  }

  return withArtiaConcurrencyLimit(async () => {
    let ehProbeHalfOpen = false;
    if (!bypassCircuit) {
      ehProbeHalfOpen = adquirirSlotCircuitoArtia();
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), env.ARTIA_SYNC_TIMEOUT_MS);
    const inicioMs = Date.now();
    let jaLogado = false;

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

      const requestId = response.headers.get('x-request-id') || response.headers.get('cf-ray');
      const artiaAppError = response.headers.get('x-artia-app-error') === 'true';

      if (!response.ok) {
        const ehTransitorio = isArtiaTransientHttpStatus(response.status);
        const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
        if (ehTransitorio) {
          registrarFalhaTransitoriaArtia(retryAfterMs, response.status === 429);
        }
        const statusLog = classificarStatusHttpConectividade(response.status);
        const msg =
          response.status === 429
            ? 'API GraphQL do Artia limitou a taxa de requisições (HTTP 429). Tente novamente em instantes.'
            : ehTransitorio
              ? `API GraphQL do Artia temporariamente indisponível (HTTP ${response.status}). Não é erro de login/credenciais — tente novamente em alguns minutos.`
              : `Falha na autenticação com o Artia (HTTP ${response.status}).`;
        jaLogado = true;
        void registrarLogConectividade({
          servico: ServicoConectividade.ARTIA_AUTH,
          status: statusLog,
          operacao: 'authenticationByClient',
          endpoint: env.ARTIA_API_URL,
          httpStatus: response.status,
          latenciaMs: Date.now() - inicioMs,
          requestId,
          mensagem: msg,
          detalhes: {
            server: response.headers.get('server'),
            artiaAppError,
          },
        });
        const err = new Error(msg) as ArtiaTaggedError;
        err.httpStatus = response.status;
        err.requestId = requestId;
        err.conectividadeStatus = statusLog;
        if (ehTransitorio) {
          err.artiaTransitorio = true;
          err.retryAfterMs = retryAfterMs;
        }
        throw err;
      }

      registrarSucessoArtia();
      const payload = (await response.json()) as {
        data?: { authenticationByClient?: { token?: string } };
        errors?: Array<{ message: string }>;
      };

      if (payload.errors && payload.errors.length > 0) {
        const msg = `Falha na autenticação com o Artia: ${payload.errors.map((e) => e.message).join('; ')}`;
        jaLogado = true;
        void registrarLogConectividade({
          servico: ServicoConectividade.ARTIA_AUTH,
          status: StatusConectividade.ERRO_AUTENTICACAO,
          operacao: 'authenticationByClient',
          endpoint: env.ARTIA_API_URL,
          httpStatus: response.status,
          latenciaMs: Date.now() - inicioMs,
          requestId,
          mensagem: msg,
        });
        throw new Error(msg);
      }

      const token = payload.data?.authenticationByClient?.token;
      if (!token) {
        const msg = 'API do Artia não retornou token de autenticação.';
        jaLogado = true;
        void registrarLogConectividade({
          servico: ServicoConectividade.ARTIA_AUTH,
          status: StatusConectividade.ERRO_AUTENTICACAO,
          operacao: 'authenticationByClient',
          endpoint: env.ARTIA_API_URL,
          httpStatus: response.status,
          latenciaMs: Date.now() - inicioMs,
          requestId,
          mensagem: msg,
        });
        throw new Error(msg);
      }

      void registrarLogConectividade({
        servico: ServicoConectividade.ARTIA_AUTH,
        status: StatusConectividade.OK,
        operacao: 'authenticationByClient',
        endpoint: env.ARTIA_API_URL,
        httpStatus: response.status,
        latenciaMs: Date.now() - inicioMs,
        requestId,
        mensagem: 'Token Artia obtido com sucesso.',
      });

      const meta = parseJwtMetadata(token);
      return {
        token,
        expiresAtMs: meta.expiresAtMs,
        organizationId: meta.organizationId,
      };
    } catch (err) {
      if (!jaLogado) {
        registrarFalhaTransitoriaArtia();
        marcarErroTransitorioArtia(err);
        const isTimeout = err instanceof Error && err.name === 'AbortError';
        void registrarLogConectividade({
          servico: ServicoConectividade.ARTIA_AUTH,
          status: classificarStatusHttpConectividade(null, isTimeout),
          operacao: 'authenticationByClient',
          endpoint: env.ARTIA_API_URL,
          latenciaMs: Date.now() - inicioMs,
          mensagem: err instanceof Error ? err.message : 'Erro de rede ao autenticar no Artia.',
        });
      }
      throw err;
    } finally {
      clearTimeout(timeout);
      if (ehProbeHalfOpen) {
        liberarSlotHalfOpenArtia();
      }
    }
  });
}

async function getValidArtiaAuth(
  forceRefresh = false,
  bypassCircuit = false
): Promise<{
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
      inFlightTokenPromise = fetchArtiaTokenByClient(bypassCircuit)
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

interface ArtiaTaggedError extends Error {
  httpStatus?: number;
  requestId?: string | null;
  conectividadeStatus?: StatusConectividade;
  artiaTransitorio?: boolean;
  retryAfterMs?: number | null;
}

const MAX_CONCURRENT_ARTIA_REQUESTS = 3;
const MAX_ARTIA_QUEUE_SIZE = 40;
let artiaActiveRequests = 0;
const artiaRequestQueue: Array<() => void> = [];

const ARTIA_CIRCUIT_FAILURE_THRESHOLD = 3;
const ARTIA_CIRCUIT_OPEN_MS = 45 * 1000;
const ARTIA_CIRCUIT_MAX_OPEN_MS = 120 * 1000;
const ARTIA_QUERY_MAX_RETRIES = 1;
const ARTIA_CIRCUIT_OPEN_MSG =
  'API do Artia temporariamente indisponível (pausa automática para evitar fila). Tente novamente em instantes.';

let artiaConsecutiveOutages = 0;
let artiaCircuitOpenUntilMs = 0;
let artiaHalfOpenProbeInFlight = false;

function isArtiaTransientHttpStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function parseRetryAfterMs(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const secs = Number.parseInt(trimmed, 10);
    return Number.isFinite(secs) && secs > 0 ? secs * 1000 : null;
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const diff = dateMs - Date.now();
    return diff > 0 ? diff : null;
  }
  return null;
}

function criarErroTransitorioArtia(
  message: string,
  extra?: Partial<Pick<ArtiaTaggedError, 'httpStatus' | 'requestId' | 'retryAfterMs'>>
): ArtiaTaggedError {
  const err = new Error(message) as ArtiaTaggedError;
  err.artiaTransitorio = true;
  if (extra?.httpStatus !== undefined) err.httpStatus = extra.httpStatus;
  if (extra?.requestId !== undefined) err.requestId = extra.requestId;
  if (extra?.retryAfterMs !== undefined) err.retryAfterMs = extra.retryAfterMs;
  return err;
}

function marcarErroTransitorioArtia(err: unknown): void {
  if (err && typeof err === 'object') {
    (err as ArtiaTaggedError).artiaTransitorio = true;
  }
}

function isErroTransitorioArtia(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const typed = err as ArtiaTaggedError;
  return typed.artiaTransitorio === true || typed.name === 'AbortError';
}

export function resetarCircuitBreakerArtia(): void {
  artiaConsecutiveOutages = 0;
  artiaCircuitOpenUntilMs = 0;
  artiaHalfOpenProbeInFlight = false;
}

export function obterEstadoResilienciaArtia() {
  const now = Date.now();
  return {
    circuitoAberto: artiaCircuitOpenUntilMs > now,
    circuitoAbertoAteMs: artiaCircuitOpenUntilMs > now ? artiaCircuitOpenUntilMs : null,
    halfOpenEmAndamento: artiaHalfOpenProbeInFlight,
    falhasConsecutivas: artiaConsecutiveOutages,
    requisicoesAtivas: artiaActiveRequests,
    filaAguardando: artiaRequestQueue.length,
    limiteConcorrencia: MAX_CONCURRENT_ARTIA_REQUESTS,
    limiteFila: MAX_ARTIA_QUEUE_SIZE,
  };
}

function assertArtiaCircuitPermiteEntrada(): void {
  const now = Date.now();
  if (artiaCircuitOpenUntilMs > now || artiaHalfOpenProbeInFlight) {
    throw criarErroTransitorioArtia(ARTIA_CIRCUIT_OPEN_MSG);
  }
}

function adquirirSlotCircuitoArtia(): boolean {
  const now = Date.now();
  if (artiaCircuitOpenUntilMs > now) {
    throw criarErroTransitorioArtia(ARTIA_CIRCUIT_OPEN_MSG);
  }
  if (artiaCircuitOpenUntilMs > 0) {
    // Half-open: permite apenas 1 sonda de recuperação por vez para evitar enxurrada ao voltar
    if (artiaHalfOpenProbeInFlight) {
      throw criarErroTransitorioArtia(ARTIA_CIRCUIT_OPEN_MSG);
    }
    artiaHalfOpenProbeInFlight = true;
    return true;
  }
  return false;
}

function liberarSlotHalfOpenArtia(): void {
  artiaHalfOpenProbeInFlight = false;
}

function registrarFalhaTransitoriaArtia(
  retryAfterMs?: number | null,
  ehRateLimit429 = false
): void {
  artiaConsecutiveOutages += 1;
  const deveAbrirPorRetryAfter =
    ehRateLimit429 && typeof retryAfterMs === 'number' && retryAfterMs >= 5000;
  if (
    deveAbrirPorRetryAfter ||
    artiaConsecutiveOutages >= ARTIA_CIRCUIT_FAILURE_THRESHOLD
  ) {
    const duracaoMs =
      typeof retryAfterMs === 'number' && retryAfterMs > 0
        ? Math.min(Math.max(retryAfterMs, 1000), ARTIA_CIRCUIT_MAX_OPEN_MS)
        : ARTIA_CIRCUIT_OPEN_MS;
    artiaCircuitOpenUntilMs = Date.now() + duracaoMs;
  }
}

function registrarSucessoArtia(): void {
  artiaConsecutiveOutages = 0;
  artiaCircuitOpenUntilMs = 0;
  artiaHalfOpenProbeInFlight = false;
}

async function withArtiaConcurrencyLimit<T>(fn: () => Promise<T>): Promise<T> {
  if (artiaActiveRequests < MAX_CONCURRENT_ARTIA_REQUESTS) {
    artiaActiveRequests += 1;
  } else {
    if (artiaRequestQueue.length >= MAX_ARTIA_QUEUE_SIZE) {
      throw criarErroTransitorioArtia(
        'Fila de requisições para o Artia temporariamente lotada. Tente novamente em instantes.'
      );
    }
    // O slot é transferido diretamente pelo chamador anterior no finally, evitando ultrapassar o limite entre microtasks
    await new Promise<void>((resolve) => {
      artiaRequestQueue.push(resolve);
    });
  }
  try {
    return await fn();
  } finally {
    const next = artiaRequestQueue.shift();
    if (next) {
      next();
    } else {
      artiaActiveRequests = Math.max(0, artiaActiveRequests - 1);
    }
  }
}

function calcularBackoffQueryArtiaMs(retryAfterMs?: number | null): number {
  if (env.NODE_ENV === 'test') return 10;
  if (typeof retryAfterMs === 'number' && retryAfterMs > 0 && retryAfterMs <= 2000) {
    return retryAfterMs;
  }
  return 300 + Math.floor(Math.random() * 200);
}

const FOLDER_DETAIL_CACHE_TTL_MS = 15 * 60 * 1000;
const cachedFolderDetails = new Map<
  number,
  ArtiaCacheEntry<{ name: string; path: string; destino: string; emSprint: boolean }>
>();

async function obterDetalhePastaArtia(
  fid: number
): Promise<{ name: string; path: string; destino: string; emSprint: boolean } | null> {
  const now = Date.now();
  const cached = cachedFolderDetails.get(fid);
  if (cached && cached.expiresAtMs > now) {
    return cached.data;
  }
  try {
    const res = await callArtiaGraphQL<{
      showFolder?: { id: string; name: string; path?: string | null };
    }>(
      `
        query ShowFolderForTimeEntry($id: ID!) {
          showFolder(id: $id) {
            id
            name
            path
          }
        }
      `,
      { id: String(fid) }
    );
    if (!res.showFolder) return null;
    const pathStr = (res.showFolder.path || '').trim().replace(/\s+/g, ' ');
    const emSprint = /\bsprints?\b/i.test(pathStr);
    const destino = emSprint
      ? extrairClienteDePathSprint(pathStr) ??
        extrairDestinoDePath(pathStr, res.showFolder.name)
      : extrairDestinoDePath(pathStr, res.showFolder.name);
    const info = {
      name: (res.showFolder.name || '').trim(),
      path: pathStr,
      destino,
      emSprint,
    };
    setBoundedMap(
      cachedFolderDetails,
      fid,
      criarEntradaCache(info, FOLDER_DETAIL_CACHE_TTL_MS),
      MAX_DETAIL_CACHE_ENTRIES
    );
    return info;
  } catch {
    return obterStaleSeDisponivel(cached);
  }
}

async function callArtiaGraphQL<T = Record<string, unknown>>(
  query: string,
  variables: Record<string, unknown> = {},
  isRetry = false,
  transientAttempt = 0
): Promise<T> {
  const isMutation = /^\s*mutation\b/i.test(query);
  if (env.ARTIA_READ_ONLY && isMutation) {
    throw new Error(ARTIA_READ_ONLY_MSG);
  }

  assertArtiaCircuitPermiteEntrada();

  const { token, organizationId } = await getValidArtiaAuth(isRetry);

  let needsAuthRetry = false;
  let retryDelayMs: number | null = null;
  const result = await withArtiaConcurrencyLimit<T | undefined>(async () => {
    const ehProbeHalfOpen = adquirirSlotCircuitoArtia();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), env.ARTIA_SYNC_TIMEOUT_MS);
    const inicioMs = Date.now();
    const operacao = extrairNomeOperacaoGraphQL(query);
    let jaLogado = false;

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
        needsAuthRetry = true;
        return undefined;
      }

      const requestId = response.headers.get('x-request-id') || response.headers.get('cf-ray');
      const artiaAppError = response.headers.get('x-artia-app-error') === 'true';

      if (!response.ok) {
        const ehIndisponibilidade = isArtiaTransientHttpStatus(response.status);
        const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
        if (ehIndisponibilidade) {
          registrarFalhaTransitoriaArtia(retryAfterMs, response.status === 429);
        }
        const msg =
          response.status === 429
            ? 'API GraphQL do Artia limitou a taxa de requisições (HTTP 429).'
            : ehIndisponibilidade
              ? `API GraphQL do Artia temporariamente indisponível (HTTP ${response.status}).`
              : `Artia API retornou HTTP ${response.status}`;
        jaLogado = true;
        void registrarLogConectividade({
          servico: ServicoConectividade.ARTIA_GRAPHQL,
          status: classificarStatusHttpConectividade(response.status),
          operacao,
          endpoint: env.ARTIA_API_URL,
          httpStatus: response.status,
          latenciaMs: Date.now() - inicioMs,
          requestId,
          mensagem: msg,
          detalhes: {
            server: response.headers.get('server'),
            artiaAppError,
          },
        });

        // Somente leituras (query) fazem retry com backoff; mutations nunca repetem para evitar duplicidade
        const podeRepetirLeitura =
          !isMutation &&
          ehIndisponibilidade &&
          transientAttempt < ARTIA_QUERY_MAX_RETRIES &&
          Date.now() >= artiaCircuitOpenUntilMs;
        if (podeRepetirLeitura) {
          retryDelayMs = calcularBackoffQueryArtiaMs(retryAfterMs);
          return undefined;
        }

        if (ehIndisponibilidade) {
          throw criarErroTransitorioArtia(msg, {
            httpStatus: response.status,
            requestId,
            retryAfterMs,
          });
        }
        throw new Error(msg);
      }

      registrarSucessoArtia();
      const payload = (await response.json()) as {
        data?: T;
        errors?: Array<{ message: string }>;
      };
      if (payload.errors && payload.errors.length > 0) {
        const msg = payload.errors.map((e) => e.message).join('; ');
        jaLogado = true;
        void registrarLogConectividade({
          servico: ServicoConectividade.ARTIA_GRAPHQL,
          status: StatusConectividade.ERRO,
          operacao,
          endpoint: env.ARTIA_API_URL,
          httpStatus: response.status,
          latenciaMs: Date.now() - inicioMs,
          requestId,
          mensagem: msg,
        });
        throw new Error(msg);
      }

      return (payload.data ?? {}) as T;
    } catch (err) {
      if (!jaLogado) {
        registrarFalhaTransitoriaArtia();
        marcarErroTransitorioArtia(err);
        const isTimeout = err instanceof Error && err.name === 'AbortError';
        void registrarLogConectividade({
          servico: ServicoConectividade.ARTIA_GRAPHQL,
          status: classificarStatusHttpConectividade(null, isTimeout),
          operacao,
          endpoint: env.ARTIA_API_URL,
          latenciaMs: Date.now() - inicioMs,
          mensagem: err instanceof Error ? err.message : 'Erro de rede na chamada GraphQL do Artia.',
        });
        const podeRepetirRede =
          !isMutation &&
          !isTimeout &&
          transientAttempt < ARTIA_QUERY_MAX_RETRIES &&
          Date.now() >= artiaCircuitOpenUntilMs;
        if (podeRepetirRede) {
          retryDelayMs = calcularBackoffQueryArtiaMs(null);
          return undefined;
        }
      }
      throw err;
    } finally {
      clearTimeout(timeout);
      if (ehProbeHalfOpen) {
        liberarSlotHalfOpenArtia();
      }
    }
  });

  if (needsAuthRetry) {
    return callArtiaGraphQL<T>(query, variables, true, transientAttempt);
  }
  if (retryDelayMs !== null) {
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs!));
    return callArtiaGraphQL<T>(query, variables, isRetry, transientAttempt + 1);
  }
  return result as T;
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
  participants?: Array<{ accountId?: number | null; state?: string | null }> | null;
}

interface ArtiaActivityV2Node {
  id: string;
  title: string;
  status?: boolean | string | null;
  completedPercent?: number | null;
  estimatedEffort?: number | null;
  actualEffort?: number | null;
  estimatedEnd?: string | null;
  actualEnd?: string | null;
  customStatusEnteredAt?: string | null;
  updatedAt?: string | null;
  folderId?: number | null;
  customStatus?: { id?: string | number | null; statusName?: string | null } | null;
  responsible?: { id?: string | number | null; name?: string | null } | null;
}

// Com e-mail, só o e-mail vale: o nome é escolhido pela própria pessoa no cadastro e permitiria se passar por um colega.
// Sem e-mail (nomes vindos do próprio Artia ou do .env): nome completo exato, ou prefixo para nomes compostos (>= 8 chars)
export function encontrarUsuarioArtiaNaLista(
  orgUsers: ArtiaOrgUser[],
  alvo: { email?: string | null; nome: string }
): ArtiaOrgUser | undefined {
  const ativos = orgUsers.filter((u) => !u.suspended && Number.isInteger(u.userId));
  const emailNorm = alvo.email ? alvo.email.trim().toLowerCase() : '';
  const nomeNorm = normalizeText(alvo.nome);

  if (emailNorm) {
    return ativos.find((u) => (u.email ?? '').trim().toLowerCase() === emailNorm);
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

async function listarUsuariosOrganizacaoArtia(
  forceRefresh = false
): Promise<ArtiaOrgUser[]> {
  const now = Date.now();
  const stale = obterStaleSeDisponivel(cachedOrgUsers);
  if (!forceRefresh && cachedOrgUsers && cachedOrgUsers.expiresAtMs > now) {
    return cachedOrgUsers.data;
  }
  if (inFlightOrgUsersPromise) {
    return inFlightOrgUsersPromise;
  }

  const runner = (async (): Promise<ArtiaOrgUser[]> => {
    try {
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
            participants {
              accountId
              state
            }
          }
        }
      `);
      const list = usersData.listingOrganizationUsers ?? [];
      cachedOrgUsers = criarEntradaCache(list, METADATA_CACHE_TTL_MS);
      return list;
    } catch (err) {
      if (stale && isErroTransitorioArtia(err)) {
        return stale;
      }
      throw err;
    }
  })();

  inFlightOrgUsersPromise = runner.finally(() => {
    inFlightOrgUsersPromise = null;
  });
  return inFlightOrgUsersPromise;
}

export function resolverNomeAutorApontamentoArtia(
  entry: {
    userId?: number | null;
    registeredBy?: { name?: string | null } | null;
  },
  userMap: ReadonlyMap<number, string>
): string | null {
  if (typeof entry.userId === 'number' && entry.userId > 0) {
    // Quando userId existe, nunca usar registeredBy (que traz a conta de serviço da API)
    return userMap.get(entry.userId) ?? null;
  }
  return entry.registeredBy?.name?.trim() || null;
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
    incluirJustificativaVazia?: boolean;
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

  const ehHoraExtra = /extra/i.test(input.tipoApontamento);
  const valorAutRaw = input.autorizadoPor?.trim() || '';
  if (!ehHoraExtra && valorAutRaw) {
    throw new Error(
      'Autorizador só pode ser informado para apontamentos de Hora Extra.'
    );
  }

  const autorizadoField = fields.find((f) =>
    normalizeText(f.tableLabel).includes('autorizado')
  );
  if (autorizadoField) {
    if (ehHoraExtra && valorAutRaw) {
      let valorAut = valorAutRaw;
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
    } else {
      // Reflete explicitamente a opção vazia no Artia para evitar seleção padrão indevida
      customFields.push({ hashField: autorizadoField.hash, value: '' });
    }
  }

  const justificativaField = fields.find((f) =>
    normalizeText(f.tableLabel).includes('justificativa')
  );
  if (justificativaField) {
    const justVal = input.justificativa?.trim() ?? '';
    if (justVal) {
      customFields.push({
        hashField: justificativaField.hash,
        value: justVal,
      });
    } else if (input.incluirJustificativaVazia) {
      customFields.push({
        hashField: justificativaField.hash,
        value: '',
      });
    }
  }

  const kindOfHours: 'normal' | 'extra' = ehHoraExtra ? 'extra' : 'normal';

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
  const stale = obterStaleSeDisponivel(cachedMetadata);
  if (!forceRefresh && cachedMetadata && cachedMetadata.expiresAtMs > now) {
    return { ...cachedMetadata.data, readOnly: env.ARTIA_READ_ONLY };
  }
  if (inFlightMetadataPromise) return inFlightMetadataPromise;

  const runner = (async (): Promise<ArtiaMetadataResult> => {
    try {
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
      cachedMetadata = criarEntradaCache(data, METADATA_CACHE_TTL_MS);
      return data;
    } catch (err) {
      if (stale && isErroTransitorioArtia(err)) {
        return { ...stale, readOnly: env.ARTIA_READ_ONLY };
      }
      throw err;
    }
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
  const stale = obterStaleSeDisponivel(cachedFolders);
  if (!forceRefresh && cachedFolders && cachedFolders.expiresAtMs > now) {
    return cachedFolders.data;
  }
  if (inFlightFoldersPromise) {
    return inFlightFoldersPromise;
  }

  const runner = (async (): Promise<ArtiaFolderSummary[]> => {
    try {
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
      cachedFolders = criarEntradaCache(mapped, METADATA_CACHE_TTL_MS);
      return mapped;
    } catch (err) {
      if (stale && isErroTransitorioArtia(err)) {
        return stale;
      }
      throw err;
    }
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
  const stale = obterStaleSeDisponivel(cached);
  if (!forceRefresh && cached && cached.expiresAtMs > now) {
    return cached.data;
  }

  const emVoo = inFlightPendingByUser.get(cacheKey);
  if (emVoo) return emVoo;

  const runner = (async (): Promise<ArtiaPendingListResult> => {
    try {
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
      setBoundedMap(
        cachedPendingByUser,
        cacheKey,
        criarEntradaCache(vazio, USER_PENDING_CACHE_TTL_MS)
      );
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

    // Descobre automaticamente todos os grupos (accounts) ativos do usuário no Artia (somente leitura)
    const userAccountIds = Array.from(
      new Set([
        accountId,
        ...(matchedUser.participants ?? [])
          .filter(
            (p) =>
              (!p.state || p.state === 'active') &&
              typeof p.accountId === 'number' &&
              p.accountId > 0
          )
          .map((p) => p.accountId!),
      ])
    );

    const matchedUserNorm = normalizeText(matchedUser.name);

    const listarPorConta = async (
      accId: number
    ): Promise<Array<{ accId: number; act: ArtiaActivityV2Node }>> => {
      try {
        const firstPage = await callArtiaGraphQL<{
          listingActivitiesV2?: {
            totalPages?: number;
            activities?: ArtiaActivityV2Node[];
          };
        }>(queryPage, { accountId: accId, page: 1, userIds: [artiaUserId] });

        const totalPages = Math.min(
          firstPage.listingActivitiesV2?.totalPages ?? 1,
          MAX_ARTIA_PAGES
        );
        const acts: ArtiaActivityV2Node[] = [
          ...(firstPage.listingActivitiesV2?.activities ?? []),
        ];

        for (let start = 2; start <= totalPages; start += 5) {
          const batch: number[] = [];
          for (let p = start; p < start + 5 && p <= totalPages; p += 1) {
            batch.push(p);
          }
          const pagesData = await Promise.all(
            batch.map((page) =>
              callArtiaGraphQL<{
                listingActivitiesV2?: { activities?: ArtiaActivityV2Node[] };
              }>(queryPage, { accountId: accId, page, userIds: [artiaUserId] })
            )
          );
          for (const pageRes of pagesData) {
            acts.push(...(pageRes.listingActivitiesV2?.activities ?? []));
          }
        }

        return acts.map((act) => ({ accId, act }));
      } catch (err) {
        // Se for a conta principal, propaga o erro; para grupos secundários, ignora falha isolada
        if (accId === accountId) throw err;
        return [];
      }
    };

    const porConta = await Promise.all(userAccountIds.map((accId) => listarPorConta(accId)));
    const pendentesPorId = new Map<string, { accId: number; act: ArtiaActivityV2Node }>();

    for (const lista of porConta) {
      for (const item of lista) {
        const { accId, act } = item;
        if (isAtividadeArtiaEncerrada(act, closingStatusIds)) continue;

        const respNome = act.responsible?.name?.trim() || null;
        const ehResponsavel =
          (respNome !== null && normalizeText(respNome) === matchedUserNorm) ||
          (act.responsible?.id !== undefined &&
            act.responsible?.id !== null &&
            String(act.responsible.id) === String(artiaUserId));

        // Em grupos secundários (fora da conta principal), traz todas as atividades sob responsabilidade do usuário
        if (accId !== accountId && !ehResponsavel) continue;

        const idStr = String(act.id);
        if (!pendentesPorId.has(idStr)) {
          pendentesPorId.set(idStr, { accId, act });
        }
      }
    }

    const pendentes = Array.from(pendentesPorId.values());

    // Resolve os nomes das pastas com cache (15 min) apenas para as atividades pendentes
    const folderIds = Array.from(
      new Set(
        pendentes
          .map(({ act }) => act.folderId)
          .filter((fid): fid is number => typeof fid === 'number' && fid > 0)
      )
    );
    const folderMap = new Map<number, string>();

    await Promise.all(
      folderIds.map(async (fid) => {
        const info = await obterDetalhePastaArtia(fid);
        if (info?.name) {
          folderMap.set(fid, info.name);
        }
      })
    );

    const atividades: ArtiaPendingActivity[] = pendentes.map(({ accId, act: a }) => {
      const folderId = a.folderId ?? null;
      const responsavelNome = a.responsible?.name?.trim() || null;
      const ehResponsavel =
        (responsavelNome !== null && normalizeText(responsavelNome) === matchedUserNorm) ||
        (a.responsible?.id !== undefined &&
          a.responsible?.id !== null &&
          String(a.responsible.id) === String(artiaUserId));

      const glpiTicketId = extrairGlpiTicketId(a.title || '');
      const linkGlpi = glpiTicketId ? buildGlpiTicketUrl(glpiTicketId) : null;

      return {
        artiaActivityId: String(a.id),
        accountId: accId,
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
        linkArtia: buildArtiaActivityUrl(accId, a.id, folderId),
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

    setBoundedMap(
      cachedPendingByUser,
      cacheKey,
      criarEntradaCache(resultado, USER_PENDING_CACHE_TTL_MS)
    );
    return resultado;
    } catch (err) {
      if (stale && isErroTransitorioArtia(err)) {
        return stale;
      }
      throw err;
    }
  })();

  inFlightPendingByUser.set(cacheKey, runner);
  try {
    return await runner;
  } finally {
    inFlightPendingByUser.delete(cacheKey);
  }
}

const ARTIA_ACTIVITIES_PAGE_SIZE = 25;

function extrairDataConclusaoArtia(a: ArtiaActivityV2Node): string | null {
  const candidates = [a.actualEnd, a.customStatusEnteredAt, a.updatedAt];
  for (const raw of candidates) {
    if (!raw) continue;
    const match = String(raw).trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  return null;
}

function extrairChaveOrdenacaoConclusao(a: ArtiaActivityV2Node): string {
  const actual = a.actualEnd?.trim().match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? '';
  const entered = a.customStatusEnteredAt?.trim() ?? '';
  const updated = a.updatedAt?.trim() ?? '';
  const dataPrincipal = actual || entered.slice(0, 10) || updated.slice(0, 10) || '0000-00-00';
  return `${dataPrincipal}|${entered || updated || '0000-00-00'}|${String(a.id).padStart(12, '0')}`;
}

/**
 * Lista as últimas atividades concluídas no Artia ordenadas por data de conclusão (mais recentes primeiro),
 * paginadas (padrão 10 por página). COLABORADOR vê estritamente as suas; TECH_LEAD pode filtrar por colaborador ou ver a conta.
 */
export async function listarAtividadesConcluidasArtia(params: {
  alvoUsuario?: { email?: string | null; nome: string } | null;
  page?: number;
  pageSize?: number;
  busca?: string | null;
  forceRefresh?: boolean;
}): Promise<ArtiaCompletedPageResult> {
  const accountId = getConfiguredAccountIdInt();
  const page = Math.max(1, Math.min(100, params.page ?? 1));
  const pageSize = Math.max(1, Math.min(25, params.pageSize ?? 10));
  const busca = params.busca?.trim() || '';
  const alvoKey = params.alvoUsuario
    ? `${(params.alvoUsuario.email ?? '').trim().toLowerCase()}::${normalizeText(params.alvoUsuario.nome)}`
    : 'all';
  const cacheKey = `${alvoKey}::p=${page}::s=${pageSize}::q=${normalizeText(busca)}`;

  const now = Date.now();
  const cached = cachedCompletedPages.get(cacheKey);
  const stale = obterStaleSeDisponivel(cached);
  if (!params.forceRefresh && cached && cached.expiresAtMs > now) {
    return cached.data;
  }

  const emVoo = inFlightCompletedPages.get(cacheKey);
  if (emVoo) return emVoo;

  const runner = (async (): Promise<ArtiaCompletedPageResult> => {
    try {
  const [meta, orgUsers] = await Promise.all([
    obterMetadadosArtia(params.forceRefresh),
    params.alvoUsuario
      ? listarUsuariosOrganizacaoArtia(params.forceRefresh)
      : Promise.resolve([] as ArtiaOrgUser[]),
  ]);

  const closingStatusIds = meta.customStatuses
    .filter((s) => s.closesActivity)
    .map((s) => s.id);

  if (closingStatusIds.length === 0) {
    return {
      accountId,
      page,
      pageSize,
      totalCount: 0,
      totalPages: 1,
      atividades: [],
    };
  }

  let matchedUser: ArtiaOrgUser | undefined;
  let userAccountIds: number[] = [accountId];
  if (params.alvoUsuario) {
    matchedUser = encontrarUsuarioArtiaNaLista(orgUsers, params.alvoUsuario);
    if (!matchedUser || !Number.isInteger(matchedUser.userId)) {
      return {
        accountId,
        page,
        pageSize,
        totalCount: 0,
        totalPages: 1,
        atividades: [],
      };
    }
    userAccountIds = Array.from(
      new Set([
        accountId,
        ...(matchedUser.participants ?? [])
          .filter(
            (p) =>
              (!p.state || p.state === 'active') &&
              typeof p.accountId === 'number' &&
              p.accountId > 0
          )
          .map((p) => p.accountId!),
      ])
    );
  }

  const queryCompleted = `
    query ListCompletedArtiaActivities(
      $accountId: Int!
      $page: Int!
      $filter: ActivityFilterV2Input
    ) {
      listingActivitiesV2(
        accountId: $accountId
        page: $page
        sortBy: ACTUAL_END
        sortType: DESC
        filter: $filter
      ) {
        totalCount
        totalPages
        activities {
          id
          title
          status
          completedPercent
          estimatedEffort
          actualEffort
          estimatedEnd
          actualEnd
          customStatusEnteredAt
          updatedAt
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

  const startIdx = (page - 1) * pageSize;
  const endIdx = startIdx + pageSize;
  let slicedItems: Array<{ accId: number; act: ArtiaActivityV2Node }> = [];
  let totalCount = 0;

  if (userAccountIds.length === 1) {
    const filter: Record<string, unknown> = {
      customStatusIds: closingStatusIds,
    };
    if (matchedUser) {
      filter.participantUserIds = [matchedUser.userId];
    }
    if (busca) {
      filter.title = busca;
    }

    const firstArtiaPage = Math.floor(startIdx / ARTIA_ACTIVITIES_PAGE_SIZE) + 1;
    const lastArtiaPage = Math.floor((endIdx - 1) / ARTIA_ACTIVITIES_PAGE_SIZE) + 1;
    const pagesToFetch: number[] = [];
    for (let p = firstArtiaPage; p <= lastArtiaPage; p += 1) {
      pagesToFetch.push(p);
    }

    const responses = await Promise.all(
      pagesToFetch.map((p) =>
        callArtiaGraphQL<{
          listingActivitiesV2?: {
            totalCount?: number;
            totalPages?: number;
            activities?: ArtiaActivityV2Node[];
          };
        }>(queryCompleted, { accountId, page: p, filter })
      )
    );

    totalCount = responses[0]?.listingActivitiesV2?.totalCount ?? 0;
    const combined: ArtiaActivityV2Node[] = [];
    for (const r of responses) {
      combined.push(...(r.listingActivitiesV2?.activities ?? []));
    }
    const localOffset = startIdx - (firstArtiaPage - 1) * ARTIA_ACTIVITIES_PAGE_SIZE;
    slicedItems = combined
      .slice(localOffset, localOffset + pageSize)
      .map((act) => ({ accId: accountId, act }));
  } else {
    // Usuário participa de múltiplos grupos: coleta páginas necessárias até endIdx e mescla ordenando por conclusão
    const pagesNeeded = Math.min(Math.ceil(endIdx / ARTIA_ACTIVITIES_PAGE_SIZE), 5);
    const porConta = await Promise.all(
      userAccountIds.map(async (accId) => {
        const filter: Record<string, unknown> = {
          customStatusIds: closingStatusIds,
        };
        if (matchedUser) {
          if (accId === accountId) {
            filter.participantUserIds = [matchedUser.userId];
          } else {
            filter.responsibleUserIds = [matchedUser.userId];
          }
        }
        if (busca) {
          filter.title = busca;
        }
        try {
          const first = await callArtiaGraphQL<{
            listingActivitiesV2?: {
              totalCount?: number;
              totalPages?: number;
              activities?: ArtiaActivityV2Node[];
            };
          }>(queryCompleted, { accountId: accId, page: 1, filter });

          const accTotal = first.listingActivitiesV2?.totalCount ?? 0;
          const maxP = Math.min(first.listingActivitiesV2?.totalPages ?? 1, pagesNeeded);
          const acts: ArtiaActivityV2Node[] = [...(first.listingActivitiesV2?.activities ?? [])];

          if (maxP > 1) {
            const extraPages: number[] = [];
            for (let p = 2; p <= maxP; p += 1) extraPages.push(p);
            const rest = await Promise.all(
              extraPages.map((p) =>
                callArtiaGraphQL<{
                  listingActivitiesV2?: { activities?: ArtiaActivityV2Node[] };
                }>(queryCompleted, { accountId: accId, page: p, filter })
              )
            );
            for (const r of rest) {
              acts.push(...(r.listingActivitiesV2?.activities ?? []));
            }
          }

          return { accId, total: accTotal, acts };
        } catch (err) {
          if (accId === accountId) throw err;
          return { accId, total: 0, acts: [] as ArtiaActivityV2Node[] };
        }
      })
    );

    const uniqueById = new Map<string, { accId: number; act: ArtiaActivityV2Node }>();
    for (const bloco of porConta) {
      totalCount += bloco.total;
      for (const act of bloco.acts) {
        const idStr = String(act.id);
        if (!uniqueById.has(idStr)) {
          uniqueById.set(idStr, { accId: bloco.accId, act });
        }
      }
    }

    const ordenadas = Array.from(uniqueById.values()).sort((a, b) =>
      extrairChaveOrdenacaoConclusao(b.act).localeCompare(extrairChaveOrdenacaoConclusao(a.act))
    );
    slicedItems = ordenadas.slice(startIdx, endIdx);
  }

  // Resolve nomes das pastas apenas para os itens da página atual (máx. 10)
  const folderIds = Array.from(
    new Set(
      slicedItems
        .map(({ act }) => act.folderId)
        .filter((fid): fid is number => typeof fid === 'number' && fid > 0)
    )
  );
  const folderMap = new Map<number, string>();
  await Promise.all(
    folderIds.map(async (fid) => {
      const info = await obterDetalhePastaArtia(fid);
      if (info?.name) folderMap.set(fid, info.name);
    })
  );

  const matchedUserNorm = matchedUser ? normalizeText(matchedUser.name) : '';
  const atividades: ArtiaCompletedActivity[] = slicedItems.map(({ accId, act: a }) => {
    const folderId = a.folderId ?? null;
    const responsavelNome = a.responsible?.name?.trim() || null;
    const ehResponsavel = Boolean(
      matchedUser &&
        ((responsavelNome !== null && normalizeText(responsavelNome) === matchedUserNorm) ||
          (a.responsible?.id !== undefined &&
            a.responsible?.id !== null &&
            String(a.responsible.id) === String(matchedUser.userId)))
    );
    const glpiTicketId = extrairGlpiTicketId(a.title || '');
    const linkGlpi = glpiTicketId ? buildGlpiTicketUrl(glpiTicketId) : null;

    return {
      artiaActivityId: String(a.id),
      accountId: accId,
      folderId,
      pasta: folderId ? folderMap.get(folderId) ?? null : null,
      titulo: (a.title || '').trim(),
      statusArtia: a.customStatus?.statusName?.trim() || 'Concluído',
      customStatusId:
        a.customStatus?.id !== undefined && a.customStatus?.id !== null
          ? Number.parseInt(String(a.customStatus.id), 10) || null
          : null,
      percentualConcluido:
        typeof a.completedPercent === 'number' ? a.completedPercent : 100,
      esforcoEstimado:
        typeof a.estimatedEffort === 'number' ? a.estimatedEffort : null,
      esforcoReal: typeof a.actualEffort === 'number' ? a.actualEffort : null,
      prazoEstimado: a.estimatedEnd || null,
      dataConclusao: extrairDataConclusaoArtia(a),
      responsavelArtia: responsavelNome,
      ehResponsavel,
      glpiTicketId,
      linkGlpi,
      linkArtia: buildArtiaActivityUrl(accId, a.id, folderId),
    };
  });

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const resultado: ArtiaCompletedPageResult = {
    accountId,
    page,
    pageSize,
    totalCount,
    totalPages,
    atividades,
  };

  setBoundedMap(
    cachedCompletedPages,
    cacheKey,
    criarEntradaCache(resultado, COMPLETED_CACHE_TTL_MS)
  );
  return resultado;
    } catch (err) {
      if (stale && isErroTransitorioArtia(err)) {
        return stale;
      }
      throw err;
    }
  })();

  inFlightCompletedPages.set(cacheKey, runner);
  try {
    return await runner;
  } finally {
    inFlightCompletedPages.delete(cacheKey);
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
 * Busca somente leitura de atividades no Artia por trecho do título (inclui concluídas e pendentes).
 * COLABORADOR só encontra as atividades em que participa.
 */
export async function buscarAtividadesArtia(
  user: { perfil: Perfil; nome: string; email: string },
  termo: string
): Promise<Array<{ artiaActivityId: string; titulo: string; statusArtia: string; linkArtia: string }>> {
  const accountId = getConfiguredAccountIdInt();
  const q = termo.trim();
  if (q.length < 2) return [];

  const orgUsers = await listarUsuariosOrganizacaoArtia().catch(() => []);
  const matchedUser = encontrarUsuarioArtiaNaLista(orgUsers, user);

  let userIds: number[] | undefined;
  if (user.perfil === Perfil.COLABORADOR) {
    if (!matchedUser || !Number.isInteger(matchedUser.userId)) return [];
    userIds = [matchedUser.userId];
  }

  const accountIds = Array.from(
    new Set([
      accountId,
      ...(matchedUser?.participants ?? [])
        .filter(
          (p) =>
            (!p.state || p.state === 'active') &&
            typeof p.accountId === 'number' &&
            p.accountId > 0
        )
        .map((p) => p.accountId!),
    ])
  );

  const query = `
    query SearchArtiaActivities($accountId: Int!, $title: String!${userIds ? ', $userIds: [Int!]' : ''}) {
      listingActivitiesV2(
        accountId: $accountId
        page: 1
        filter: { title: $title${userIds ? ', participantUserIds: $userIds' : ''} }
      ) {
        activities {
          id
          title
          folderId
          customStatus {
            statusName
          }
        }
      }
    }
  `;

  const resultadosPorConta = await Promise.all(
    accountIds.map(async (accId) => {
      try {
        const res = await callArtiaGraphQL<{
          listingActivitiesV2?: { activities?: ArtiaActivityV2Node[] };
        }>(query, { accountId: accId, title: q, ...(userIds ? { userIds } : {}) });
        return (res.listingActivitiesV2?.activities ?? []).map((a) => ({ accId, a }));
      } catch (err) {
        if (accId === accountId) throw err;
        return [];
      }
    })
  );

  const unicos = new Map<
    string,
    { artiaActivityId: string; titulo: string; statusArtia: string; linkArtia: string }
  >();
  for (const lista of resultadosPorConta) {
    for (const { accId, a } of lista) {
      const idStr = String(a.id);
      if (unicos.has(idStr)) continue;
      unicos.set(idStr, {
        artiaActivityId: idStr,
        titulo: (a.title || '').trim(),
        statusArtia: a.customStatus?.statusName?.trim() || 'Sem status',
        linkArtia: buildArtiaActivityUrl(accId, a.id, a.folderId ?? null),
      });
      if (unicos.size >= 15) break;
    }
    if (unicos.size >= 15) break;
  }

  return Array.from(unicos.values());
}

export function extrairIdsArtiaDeReferencias(
  refs: Array<string | null | undefined>
): string[] {
  const ids = new Set<string>();
  for (const raw of refs) {
    const val = (raw ?? '').trim();
    if (!val) continue;
    const urlMatch = val.match(/\/activities\/(\d+)/i);
    if (urlMatch) {
      ids.add(urlMatch[1]);
      continue;
    }
    const hashMatch = val.match(/^#(\d{5,12})\b/);
    if (hashMatch) {
      ids.add(hashMatch[1]);
    }
  }
  return Array.from(ids);
}

/**
 * Verifica no Artia (somente leitura) se todas as atividades vinculadas já estão com status "Concluído".
 */
export async function verificarAtividadesArtiaConcluidas(
  artiaIds: string[]
): Promise<{
  todasConcluidas: boolean;
  pendentes: Array<{ id: string; titulo: string; status: string }>;
}> {
  if (artiaIds.length === 0) {
    return { todasConcluidas: true, pendentes: [] };
  }

  const pendentes: Array<{ id: string; titulo: string; status: string }> = [];

  await Promise.all(
    artiaIds.map(async (id) => {
      const res = await callArtiaGraphQL<{
        showActivity?: {
          id?: string;
          title?: string | null;
          customStatus?: { statusName?: string | null } | null;
        } | null;
      }>(
        `
          query CheckArtiaActivityStatus($id: ID!) {
            showActivity(id: $id) {
              id
              title
              customStatus {
                statusName
              }
            }
          }
        `,
        { id }
      );

      const act = res.showActivity;
      const status = act?.customStatus?.statusName?.trim() || 'Sem status';
      if (!act || !/conclu/i.test(status)) {
        pendentes.push({
          id,
          titulo: act?.title?.trim() || `Atividade #${id}`,
          status: act ? status : 'Não encontrada no Artia',
        });
      }
    })
  );

  return {
    todasConcluidas: pendentes.length === 0,
    pendentes,
  };
}

async function listarEquipesArtiaRaw(forceRefresh = false): Promise<ArtiaRawTeam[]> {
  const now = Date.now();
  const stale = obterStaleSeDisponivel(cachedArtiaTeams);
  if (!forceRefresh && cachedArtiaTeams && cachedArtiaTeams.expiresAtMs > now) {
    return cachedArtiaTeams.data;
  }
  if (inFlightArtiaTeamsPromise) {
    return inFlightArtiaTeamsPromise;
  }

  const runner = (async (): Promise<ArtiaRawTeam[]> => {
    try {
      const res = await callArtiaGraphQL<{ listingTeams?: ArtiaRawTeam[] }>(`
        query ListArtiaTeams {
          listingTeams {
            id
            name
            responsible {
              id
              name
            }
            members {
              id
              name
            }
          }
        }
      `);
      const teams = res.listingTeams ?? [];
      cachedArtiaTeams = criarEntradaCache(teams, ARTIA_TEAMS_META_TTL_MS);
      return teams;
    } catch (err) {
      if (stale && isErroTransitorioArtia(err)) {
        return stale;
      }
      throw err;
    }
  })();

  inFlightArtiaTeamsPromise = runner.finally(() => {
    inFlightArtiaTeamsPromise = null;
  });
  return inFlightArtiaTeamsPromise;
}

function nomeCombina(a: string, b: string): boolean {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return false;
  return na === nb || na.startsWith(`${nb} `) || nb.startsWith(`${na} `);
}

interface ResolvedTeamScope {
  equipeAtivaId: string | null;
  equipeAtivaNome: string | null;
  equipesDisponiveis: ArtiaTeamOption[];
  membros: Array<{ nome: string; perfil: 'COLABORADOR' | 'TECH_LEAD' }>;
}

/**
 * Descobre dinamicamente no Artia (somente leitura) a equipe e o nível de cada membro
 * com base no usuário autenticado (Tech Lead vê os times que lidera/participa; TV usa ARTIA_TEAM_ID ou fallback .env).
 */
export async function resolverEquipeDoUsuarioArtia(
  solicitante: { nome: string; email?: string | null; perfil: Perfil },
  teamIdFiltro?: string,
  forceRefresh = false
): Promise<ResolvedTeamScope> {
  const accountId = getConfiguredAccountIdInt();
  const fallbackMembros = parseArtiaTeamMembers();

  try {
    const [allTeams, partsRes] = await Promise.all([
      listarEquipesArtiaRaw(forceRefresh),
      callArtiaGraphQL<{
        listingAccountParticipants?: Array<{
          name?: string | null;
          roleName?: string | null;
        }>;
      }>(
        `
          query ListAccountRoles($accountId: Int!) {
            listingAccountParticipants(accountId: $accountId) {
              name
              roleName
            }
          }
        `,
        { accountId }
      ),
    ]);

    const adminNames = (partsRes.listingAccountParticipants ?? [])
      .filter((p) => p.roleName === 'administrator_user' && p.name)
      .map((p) => p.name!.trim());

    let userTeams: ArtiaRawTeam[] = [];
    if (solicitante.perfil === Perfil.TV) {
      const configuredTeamId = env.ARTIA_TEAM_ID.trim();
      if (configuredTeamId) {
        const found = allTeams.find((t) => String(t.id) === configuredTeamId);
        if (found) userTeams = [found];
      }
    } else {
      const liderados = allTeams.filter(
        (t) => t.responsible?.name && nomeCombina(t.responsible.name, solicitante.nome)
      );
      const participados = allTeams.filter(
        (t) =>
          !liderados.some((l) => l.id === t.id) &&
          (t.members ?? []).some((m) => m.name && nomeCombina(m.name, solicitante.nome))
      );
      userTeams = [...liderados, ...participados];
    }

    if (userTeams.length === 0) {
      return {
        equipeAtivaId: null,
        equipeAtivaNome: null,
        equipesDisponiveis: [],
        membros: fallbackMembros,
      };
    }

    const equipesDisponiveis: ArtiaTeamOption[] = userTeams.map((t) => ({
      id: String(t.id),
      nome: (t.name || '').trim(),
    }));

    const equipeAlvo =
      (teamIdFiltro
        ? userTeams.find((t) => String(t.id) === teamIdFiltro)
        : undefined) ?? userTeams[0];

    const nomesUnicos = new Map<string, { nome: string; perfil: 'COLABORADOR' | 'TECH_LEAD' }>();
    const respNome = equipeAlvo.responsible?.name?.trim();
    if (respNome) {
      nomesUnicos.set(normalizeText(respNome), {
        nome: respNome,
        perfil: 'TECH_LEAD',
      });
    }

    for (const m of equipeAlvo.members ?? []) {
      const mNome = (m.name || '').trim();
      if (!mNome) continue;
      const key = normalizeText(mNome);
      if (nomesUnicos.has(key)) continue;
      const isAdmin = adminNames.some((an) => nomeCombina(an, mNome));
      nomesUnicos.set(key, {
        nome: mNome,
        perfil: isAdmin ? 'TECH_LEAD' : 'COLABORADOR',
      });
    }

    return {
      equipeAtivaId: String(equipeAlvo.id),
      equipeAtivaNome: (equipeAlvo.name || '').trim(),
      equipesDisponiveis,
      membros: Array.from(nomesUnicos.values()),
    };
  } catch {
    return {
      equipeAtivaId: null,
      equipeAtivaNome: null,
      equipesDisponiveis: [],
      membros: fallbackMembros,
    };
  }
}

/**
 * Consulta somente leitura das atividades pendentes da equipe do usuário no Artia,
 * com cache de 60s em memória e deduplicação na visão geral.
 */
export async function listarAtividadesEquipeArtia(
  solicitante: { id: string; nome: string; email?: string | null; perfil: Perfil },
  options: { teamId?: string; forceRefresh?: boolean } = {}
): Promise<ArtiaTeamListResult> {
  const { teamId, forceRefresh = false } = options;
  const cacheKey = `${solicitante.id}::${teamId ?? 'default'}`;
  const now = Date.now();
  const cached = cachedTeamResults.get(cacheKey);
  const stale = obterStaleSeDisponivel(cached);
  if (!forceRefresh && cached && cached.expiresAtMs > now) {
    return cached.data;
  }

  const inFlight = inFlightTeamPromises.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const runner = (async (): Promise<ArtiaTeamListResult> => {
    try {
    const accountId = getConfiguredAccountIdInt();
    const scope = await resolverEquipeDoUsuarioArtia(
      solicitante,
      teamId,
      forceRefresh
    );

    const membros: ArtiaTeamMember[] = [];
    for (let i = 0; i < scope.membros.length; i += 5) {
      const batch = scope.membros.slice(i, i + 5);
      const batchRes = await Promise.all(
        batch.map(async (m) => {
          const res = await listarAtividadesPendentesArtia({ nome: m.nome }, forceRefresh);
          return {
            nome: m.nome,
            perfil: m.perfil,
            artiaUserNome: res.artiaUserNome,
            atividades: res.atividades,
          };
        })
      );
      membros.push(...batchRes);
    }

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
      equipeAtivaId: scope.equipeAtivaId,
      equipeAtivaNome: scope.equipeAtivaNome,
      equipesDisponiveis: scope.equipesDisponiveis,
      membros,
      atividadesGerais: Array.from(uniqueMap.values()),
    };

    setBoundedMap(
      cachedTeamResults,
      cacheKey,
      criarEntradaCache(data, TEAM_CACHE_TTL_MS)
    );
    return data;
    } catch (err) {
      if (stale && isErroTransitorioArtia(err)) {
        return stale;
      }
      throw err;
    }
  })();

  const tracked = runner.finally(() => {
    inFlightTeamPromises.delete(cacheKey);
  });
  inFlightTeamPromises.set(cacheKey, tracked);

  return tracked;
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

// Extrai o cliente/projeto raiz do path Artia (logo após o nome da conta), mesmo fora de Sprints
export function extrairDestinoDePath(folderPath: string, fallbackName?: string | null): string {
  const parts = folderPath
    .split('>')
    .map((p) => p.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  if (parts.length >= 2) return parts[1];
  if (parts.length === 1) return parts[0];
  return (fallbackName || 'Sem pasta').trim();
}

interface ArtiaTimeEntryV2Node {
  id: string;
  dateAt?: string | null;
  duration?: number | null;
  activityId?: number | null;
  folderId?: number | null;
  userId?: number | null;
  observation?: string | null;
}

interface ArtiaMonthEntriesContext {
  allEntries: ArtiaTimeEntryV2Node[];
  userNameById: Map<number, string>;
  orgUsers: ArtiaOrgUser[];
  folderInfoMap: Map<number, { name: string; path: string; destino: string; emSprint: boolean }>;
  activityInfoMap: Map<
    string,
    { titulo: string; statusArtia: string; concluida: boolean; horasEstimadas: number }
  >;
}

const MAX_TIME_ENTRY_PAGES = 60;
const MAX_ACTIVITY_DETAILS_FETCH = 120;

async function carregarLancamentosMesArtia(
  accountId: number,
  mesAno: string
): Promise<ArtiaMonthEntriesContext> {
  const [mesStr, anoStr] = mesAno.split('/');
  const mes = Number.parseInt(mesStr, 10);
  const ano = Number.parseInt(anoStr, 10);
  const ultimoDia = new Date(ano, mes, 0).getDate();
  const from = `${anoStr}-${mesStr}-01`;
  const to = `${anoStr}-${mesStr}-${String(ultimoDia).padStart(2, '0')}`;

  const queryTimeEntries = `
    query ListAllMonthTimeEntries($accountId: Int!, $page: Int!, $from: ISO8601Date!, $to: ISO8601Date!) {
      listingTimeEntriesV2(
        accountId: $accountId
        page: $page
        filter: { dateAt: { from: $from, to: $to } }
      ) {
        totalPages
        timeEntries {
          id
          dateAt
          duration
          activityId
          folderId
          userId
          observation
        }
      }
    }
  `;

  const [usersData, firstTe] = await Promise.all([
    callArtiaGraphQL<{ listingOrganizationUsers?: ArtiaOrgUser[] }>(`
      query ListArtiaOrgUsersForTimeEntries {
        listingOrganizationUsers {
          id
          userId
          name
          email
        }
      }
    `),
    callArtiaGraphQL<{
      listingTimeEntriesV2?: { totalPages?: number; timeEntries?: ArtiaTimeEntryV2Node[] };
    }>(queryTimeEntries, { accountId, from, to, page: 1 }),
  ]);

  const orgUsers = usersData.listingOrganizationUsers ?? [];
  const userNameById = new Map<number, string>();
  for (const u of orgUsers) {
    if (Number.isInteger(u.userId)) {
      userNameById.set(u.userId, u.name.trim());
    }
  }

  const totalTePages = Math.min(
    firstTe.listingTimeEntriesV2?.totalPages ?? 1,
    MAX_TIME_ENTRY_PAGES
  );
  const allEntries: ArtiaTimeEntryV2Node[] = [
    ...(firstTe.listingTimeEntriesV2?.timeEntries ?? []),
  ];

  for (let start = 2; start <= totalTePages; start += 5) {
    const batch: number[] = [];
    for (let p = start; p < start + 5 && p <= totalTePages; p += 1) {
      batch.push(p);
    }
    const pages = await Promise.all(
      batch.map((page) =>
        callArtiaGraphQL<{
          listingTimeEntriesV2?: { timeEntries?: ArtiaTimeEntryV2Node[] };
        }>(queryTimeEntries, { accountId, from, to, page })
      )
    );
    for (const p of pages) {
      allEntries.push(...(p.listingTimeEntriesV2?.timeEntries ?? []));
    }
  }

  const folderIds = Array.from(
    new Set(
      allEntries
        .map((e) => e.folderId)
        .filter((fid): fid is number => typeof fid === 'number' && fid > 0)
    )
  );
  const folderInfoMap = new Map<
    number,
    { name: string; path: string; destino: string; emSprint: boolean }
  >();

  for (let start = 0; start < folderIds.length; start += 15) {
    const batch = folderIds.slice(start, start + 15);
    await Promise.all(
      batch.map(async (fid) => {
        const info = await obterDetalhePastaArtia(fid);
        if (info) {
          folderInfoMap.set(fid, info);
        }
      })
    );
  }

  const horasPorAtividade = new Map<string, number>();
  for (const e of allEntries) {
    const dur = typeof e.duration === 'number' && e.duration > 0 ? e.duration : 0;
    if (dur <= 0 || !e.activityId) continue;
    const id = String(e.activityId);
    horasPorAtividade.set(id, (horasPorAtividade.get(id) ?? 0) + dur);
  }
  const activityIds = Array.from(horasPorAtividade.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_ACTIVITY_DETAILS_FETCH)
    .map(([id]) => id);

  const activityInfoMap = new Map<
    string,
    { titulo: string; statusArtia: string; concluida: boolean; horasEstimadas: number }
  >();

  for (let start = 0; start < activityIds.length; start += 15) {
    const batch = activityIds.slice(start, start + 15);
    await Promise.all(
      batch.map(async (id) => {
        try {
          const res = await callArtiaGraphQL<{
            showActivity?: {
              id?: string;
              title?: string | null;
              estimatedEffort?: number | null;
              customStatus?: { statusName?: string | null } | null;
            } | null;
          }>(
            `
              query ShowActivityForMonthSummary($id: ID!, $accountId: Int) {
                showActivity(id: $id, accountId: $accountId) {
                  id
                  title
                  estimatedEffort
                  customStatus {
                    statusName
                  }
                }
              }
            `,
            { id, accountId }
          );
          const act = res.showActivity;
          if (act) {
            const statusArtia = act.customStatus?.statusName?.trim() || 'Sem status';
            activityInfoMap.set(id, {
              titulo: (act.title || '').trim() || `Atividade #${id}`,
              statusArtia,
              concluida: /conclu/i.test(statusArtia),
              horasEstimadas:
                typeof act.estimatedEffort === 'number'
                  ? Number(act.estimatedEffort.toFixed(2))
                  : 0,
            });
          }
        } catch {
          // Ignora erro individual de atividade
        }
      })
    );
  }

  return { allEntries, userNameById, orgUsers, folderInfoMap, activityInfoMap };
}

async function construirResumoFuncionariosNoMes(
  accountId: number,
  ctx: ArtiaMonthEntriesContext,
  solicitante?: { nome: string; email?: string | null; perfil: Perfil }
): Promise<ArtiaEmployeeMonthSummary[]> {
  const { allEntries, userNameById, orgUsers, folderInfoMap, activityInfoMap } = ctx;

  const teamConfigured = solicitante
    ? (await resolverEquipeDoUsuarioArtia(solicitante)).membros
    : parseArtiaTeamMembers();
  const teamUserIds = new Set<number>();
  for (const m of teamConfigured) {
    const norm = normalizeText(m.nome);
    const match =
      orgUsers.find((u) => normalizeText(u.name) === norm) ??
      orgUsers.find((u) => normalizeText(u.name).startsWith(norm)) ??
      orgUsers.find((u) => norm.startsWith(normalizeText(u.name)));
    if (match && Number.isInteger(match.userId)) {
      teamUserIds.add(match.userId);
    }
  }

  const entriesEquipe =
    teamUserIds.size > 0
      ? allEntries.filter((e) => typeof e.userId === 'number' && teamUserIds.has(e.userId))
      : allEntries;

  const byUser = new Map<
    string,
    {
      totalHoras: number;
      horasEmSprint: number;
      horasForaSprint: number;
      totalLancamentos: number;
      destinos: Map<string, { horas: number; emSprint: boolean }>;
      atividades: Map<string, ArtiaEmployeeMonthActivity>;
    }
  >();

  for (const e of entriesEquipe) {
    const dur = typeof e.duration === 'number' && e.duration > 0 ? e.duration : 0;
    if (dur <= 0) continue;

    const nome =
      (e.userId ? userNameById.get(e.userId) : undefined) ?? 'Usuário Artia';
    const fInfo = e.folderId ? folderInfoMap.get(e.folderId) : undefined;
    const destino = fInfo?.destino ?? 'Sem pasta';
    const pasta = fInfo?.name ?? null;
    const emSprint = fInfo?.emSprint ?? false;

    let u = byUser.get(nome);
    if (!u) {
      u = {
        totalHoras: 0,
        horasEmSprint: 0,
        horasForaSprint: 0,
        totalLancamentos: 0,
        destinos: new Map(),
        atividades: new Map(),
      };
      byUser.set(nome, u);
    }

    u.totalHoras += dur;
    if (emSprint) u.horasEmSprint += dur;
    else u.horasForaSprint += dur;
    u.totalLancamentos += 1;

    const destKey = `${destino}::${emSprint ? 'sprint' : 'outro'}`;
    const prevDest = u.destinos.get(destKey);
    if (prevDest) {
      prevDest.horas += dur;
    } else {
      u.destinos.set(destKey, { horas: dur, emSprint });
    }

    const actId = e.activityId ? String(e.activityId) : `folder-${e.folderId ?? '0'}`;
    const prevAct = u.atividades.get(actId);
    const dataStr = e.dateAt ? String(e.dateAt).slice(0, 10) : null;
    const actMeta = e.activityId ? activityInfoMap.get(String(e.activityId)) : undefined;
    const obs = actMeta?.titulo || e.observation?.trim() || null;

    if (prevAct) {
      prevAct.horas = Number((prevAct.horas + dur).toFixed(2));
      if (dataStr && (!prevAct.ultimaData || dataStr > prevAct.ultimaData)) {
        prevAct.ultimaData = dataStr;
        if (obs && !actMeta) prevAct.observacao = obs;
      }
    } else {
      u.atividades.set(actId, {
        artiaActivityId: actId,
        folderId: e.folderId ?? null,
        destino,
        pasta,
        emSprint,
        horas: Number(dur.toFixed(2)),
        ultimaData: dataStr,
        observacao: obs,
        linkArtia: e.activityId
          ? buildArtiaActivityUrl(accountId, e.activityId, e.folderId ?? null)
          : `https://app.artia.com/a/${accountId}`,
      });
    }
  }

  return Array.from(byUser.entries())
    .map(([nome, u]) => ({
      nome,
      totalHoras: Number(u.totalHoras.toFixed(2)),
      horasEmSprint: Number(u.horasEmSprint.toFixed(2)),
      horasForaSprint: Number(u.horasForaSprint.toFixed(2)),
      totalLancamentos: u.totalLancamentos,
      porDestino: Array.from(u.destinos.entries())
        .map(([key, d]) => ({
          destino: key.split('::')[0],
          horas: Number(d.horas.toFixed(2)),
          emSprint: d.emSprint,
        }))
        .sort((a, b) => b.horas - a.horas),
      atividades: Array.from(u.atividades.values()).sort(
        (a, b) => b.horas - a.horas
      ),
    }))
    .sort((a, b) => b.totalHoras - a.totalHoras || a.nome.localeCompare(b.nome));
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
 * Contabiliza o apontamento geral do mês por cliente (Sprint + fora de Sprint)
 * e por funcionário dentro de ARTIA_ACCOUNT_ID (somente leitura).
 */
export async function listarHorasSprintsArtia(
  mesAno: string,
  forceRefresh = false,
  solicitante?: { id: string; nome: string; email?: string | null; perfil: Perfil }
): Promise<ArtiaSprintHoursResult> {
  const cacheKey = `${mesAno}::${solicitante?.id ?? 'default'}`;
  const now = Date.now();
  const cached = cachedSprintResults.get(cacheKey);
  const stale = obterStaleSeDisponivel(cached);
  if (!forceRefresh && cached && cached.expiresAtMs > now) {
    return cached.data;
  }

  // Dois pedidos ao mesmo tempo para o mesmo mês/usuário dividem uma única varredura no Artia
  const emAndamento = inFlightSprintPromises.get(cacheKey);
  if (emAndamento) return emAndamento;

  const varredura = varrerHorasSprintsArtia(mesAno, cacheKey, solicitante)
    .catch((err) => {
      if (stale && isErroTransitorioArtia(err)) {
        return stale;
      }
      throw err;
    })
    .finally(() => {
      inFlightSprintPromises.delete(cacheKey);
    });
  inFlightSprintPromises.set(cacheKey, varredura);
  return varredura;
}

async function varrerHorasSprintsArtia(
  mesAno: string,
  cacheKey: string,
  solicitante?: { id: string; nome: string; email?: string | null; perfil: Perfil }
): Promise<ArtiaSprintHoursResult> {
  const accountId = getConfiguredAccountIdInt();
  const cotasPorCliente = parseClientMonthlyHours();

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

  const [firstFolders, monthCtx] = await Promise.all([
    callArtiaGraphQL<{
      listingFoldersV2?: { totalPages?: number; folders?: ArtiaFolderNode[] };
    }>(queryFolders, { accountId, page: 1, name: mesAno }),
    carregarLancamentosMesArtia(accountId, mesAno),
  ]);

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

  const clientesMap = new Map<
    string,
    {
      cliente: string;
      folderId: number;
      sprintNome: string;
      caminho: string;
      horasRealizadas: number;
      horasEmSprint: number;
      horasForaSprint: number;
      atividades: Map<string, ArtiaSprintActivitySummary>;
    }
  >();

  for (const sf of sprintFolders) {
    const key = normalizeText(sf.cliente);
    if (!clientesMap.has(key)) {
      clientesMap.set(key, {
        cliente: sf.cliente,
        folderId: sf.folderId,
        sprintNome: sf.sprintNome,
        caminho: sf.caminho,
        horasRealizadas: 0,
        horasEmSprint: 0,
        horasForaSprint: 0,
        atividades: new Map(),
      });
    }
  }

  const { allEntries, userNameById, folderInfoMap, activityInfoMap } = monthCtx;

  for (const e of allEntries) {
    const dur = typeof e.duration === 'number' && e.duration > 0 ? e.duration : 0;
    if (dur <= 0) continue;

    const fInfo = e.folderId ? folderInfoMap.get(e.folderId) : undefined;
    const clienteNome = fInfo?.destino ?? 'Sem pasta';
    const key = normalizeText(clienteNome);
    const emSprint = fInfo?.emSprint ?? false;

    let bucket = clientesMap.get(key);
    if (!bucket) {
      bucket = {
        cliente: clienteNome,
        folderId: e.folderId ?? 0,
        sprintNome: emSprint ? fInfo?.name || `Sprint ${mesAno}` : 'Apontamento geral',
        caminho: fInfo?.path || clienteNome,
        horasRealizadas: 0,
        horasEmSprint: 0,
        horasForaSprint: 0,
        atividades: new Map(),
      };
      clientesMap.set(key, bucket);
    }

    bucket.horasRealizadas += dur;
    if (emSprint) bucket.horasEmSprint += dur;
    else bucket.horasForaSprint += dur;

    const userNome =
      (e.userId ? userNameById.get(e.userId) : undefined) ?? 'Usuário Artia';
    const actId = e.activityId ? String(e.activityId) : `folder-${e.folderId ?? '0'}`;
    const actKey = `${actId}::${userNome}::${emSprint ? 'sprint' : 'outro'}`;
    const prevAct = bucket.atividades.get(actKey);

    if (prevAct) {
      prevAct.horasRealizadas = Number((prevAct.horasRealizadas + dur).toFixed(2));
    } else {
      const actMeta = e.activityId ? activityInfoMap.get(String(e.activityId)) : undefined;
      const titulo =
        actMeta?.titulo ||
        e.observation?.trim() ||
        (e.activityId ? `Atividade #${e.activityId}` : fInfo?.name || 'Apontamento sem atividade');
      const glpiId = extrairGlpiTicketId(titulo);
      const linkGlpi = glpiId ? buildGlpiTicketUrl(glpiId) : null;

      bucket.atividades.set(actKey, {
        artiaActivityId: actId,
        titulo,
        statusArtia: actMeta?.statusArtia ?? 'Sem status',
        concluida: actMeta?.concluida ?? false,
        responsavelArtia: userNome,
        horasEstimadas: actMeta?.horasEstimadas ?? 0,
        horasRealizadas: Number(dur.toFixed(2)),
        emSprint,
        pasta: fInfo?.name ?? null,
        linkArtia: e.activityId
          ? buildArtiaActivityUrl(accountId, e.activityId, e.folderId ?? null)
          : `https://app.artia.com/a/${accountId}`,
        linkGlpi,
      });
    }
  }

  const clientes: ArtiaClientSprintSummary[] = Array.from(clientesMap.values())
    .map((c) => {
      const atividades = Array.from(c.atividades.values()).sort(
        (a, b) => b.horasRealizadas - a.horasRealizadas
      );
      const horasRealRounded = Number(c.horasRealizadas.toFixed(2));
      const horasEmSprintRounded = Number(c.horasEmSprint.toFixed(2));
      const horasForaSprintRounded = Number(c.horasForaSprint.toFixed(2));
      const horasEstRounded = Number(
        atividades.reduce((acc, a) => acc + a.horasEstimadas, 0).toFixed(2)
      );
      const atividadesConcluidas = atividades.filter((a) => a.concluida).length;
      const horasContratadas = buscarCotaMensalCliente(c.cliente, cotasPorCliente);
      const horasDisponiveis =
        horasContratadas !== null
          ? Number((horasContratadas - horasRealRounded).toFixed(2))
          : null;

      return {
        cliente: c.cliente,
        folderId: c.folderId,
        sprintNome: c.sprintNome,
        caminho: c.caminho,
        totalAtividades: atividades.length,
        atividadesConcluidas,
        atividadesPendentes: atividades.length - atividadesConcluidas,
        horasEstimadas: horasEstRounded,
        horasRealizadas: horasRealRounded,
        horasEmSprint: horasEmSprintRounded,
        horasForaSprint: horasForaSprintRounded,
        horasContratadas,
        horasDisponiveis,
        atividades,
      };
    })
    .sort((a, b) => b.horasRealizadas - a.horasRealizadas || a.cliente.localeCompare(b.cliente));

  const funcionarios = await construirResumoFuncionariosNoMes(accountId, monthCtx, solicitante);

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
    funcionarios,
  };

  setBoundedMap(
    cachedSprintResults,
    cacheKey,
    criarEntradaCache(data, TEAM_CACHE_TTL_MS)
  );
  return data;
}

/**
 * A conta de serviço escreve no Artia em nome de quem vincula o link. COLABORADOR só pode
 * atuar em atividades do Artia em que participa. Retorna a mensagem de erro, ou null se permitido.
 */
export async function verificarAcessoAtividadeArtia(
  user: { perfil: Perfil; nome: string; email: string },
  linkArtia: string,
  options: { permitirConcluidas?: boolean } = {}
): Promise<string | null> {
  if (user.perfil !== Perfil.COLABORADOR) return null;

  const artiaActivityId = extrairIdAtividadeArtia(linkArtia);
  if (!artiaActivityId) {
    return 'Não foi possível identificar o ID da atividade no Link do Artia.';
  }

  try {
    const { atividades, artiaUser } = await listarAtividadesPendentesArtia({
      email: user.email,
      nome: user.nome,
    });
    if (atividades.some((a) => a.artiaActivityId === artiaActivityId)) {
      return null;
    }

    if (options.permitirConcluidas && artiaUser) {
      const show = await callArtiaGraphQL<{
        showActivity?: {
          id?: string;
          responsible?: { id?: string | number | null } | null;
          participants?: Array<{
            id?: string | number | null;
            email?: string | null;
          }> | null;
        } | null;
      }>(
        `
          query VerifyArtiaActivityParticipant($id: ID!) {
            showActivity(id: $id) {
              id
              responsible {
                id
              }
              participants {
                id
                email
              }
            }
          }
        `,
        { id: artiaActivityId }
      );
      const act = show.showActivity;
      if (act) {
        const userIdStr = String(artiaUser.userId);
        const userEmailNorm = (artiaUser.email ?? user.email ?? '').trim().toLowerCase();
        const ehResp =
          act.responsible?.id !== undefined &&
          act.responsible?.id !== null &&
          String(act.responsible.id) === userIdStr;
        const ehPart = (act.participants ?? []).some(
          (p) =>
            (p.id !== undefined && p.id !== null && String(p.id) === userIdStr) ||
            (Boolean(userEmailNorm) &&
              (p.email ?? '').trim().toLowerCase() === userEmailNorm)
        );
        if (ehResp || ehPart) {
          return null;
        }
      }
      return 'Você só pode acessar ou modificar atividades do Artia em que participa.';
    }

    return 'Você só pode vincular atividades do Artia em que participa e que não estejam concluídas.';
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
  incluirJustificativaVazia?: boolean;
}): Promise<{
  customFields: Array<{ hashField: string; value: string }>;
  kindOfHours: 'normal' | 'extra';
  autorizadoFieldHash: string | null;
  autorizadoValorEsperado: string;
}> {
  const meta = await obterMetadadosArtia();
  const resultado = montarCamposPersonalizadosApontamento(meta.timeEntryFields, input);
  const { autorizadoHash } = extrairHashesCustomFields(meta.timeEntryFields);
  const autorizadoValorEsperado = autorizadoHash
    ? (resultado.customFields.find((c) => c.hashField === autorizadoHash)?.value ?? '')
    : '';
  return {
    ...resultado,
    autorizadoFieldHash: autorizadoHash ?? null,
    autorizadoValorEsperado,
  };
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
}): Promise<{ artiaTimeEntryId: string | null; avisoAutorizador?: string | null }> {
  const { customFields, kindOfHours, autorizadoFieldHash, autorizadoValorEsperado } =
    await validarCamposApontamentoArtia({
      tipoApontamento: params.tipoApontamento,
      autorizadoPor: params.autorizadoPor,
      justificativa: params.justificativa,
    });

  if (!params.ator) {
    const err = new Error(
      'Usuário autenticado não informado para atribuir o apontamento no Artia.'
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }
  const artiaAtor = await resolverUsuarioArtia(params.ator);
  if (!artiaAtor?.email) {
    const err = new Error(
      'Não foi possível localizar seu cadastro ativo (com e-mail) no Artia para atribuir o apontamento em seu nome.'
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }
  const createdBy = artiaAtor.email;

  try {
    const result = await callArtiaGraphQL<{
      createTimeEntry?: {
        id?: string;
        customField?: Array<{ hashField?: string | null; value?: string | null }> | null;
      };
    }>(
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
            customField {
              hashField
              value
            }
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

    const artiaTimeEntryId = result.createTimeEntry?.id
      ? String(result.createTimeEntry.id)
      : null;

    // A mutação createTimeEntry do Artia ignora "" em campos select e preenche a 1ª opção da lista;
    // updateTimeEntry respeita "" e garante Autorizado_por vazio fora de Hora Extra (ou o valor exato escolhido).
    let avisoAutorizador: string | null = null;
    if (artiaTimeEntryId && autorizadoFieldHash) {
      const gravadoAut = result.createTimeEntry?.customField?.find(
        (c) => c.hashField === autorizadoFieldHash
      )?.value;
      const precisaAjustarAutorizador =
        typeof gravadoAut !== 'string' || gravadoAut.trim() !== autorizadoValorEsperado;

      if (precisaAjustarAutorizador) {
        try {
          const upd = await callArtiaGraphQL<{
            updateTimeEntry?: {
              id?: string;
              customField?: Array<{ hashField?: string | null; value?: string | null }> | null;
            };
          }>(
            `
              mutation SyncArtiaTimeEntryAuthorizer(
                $id: ID!
                $accountId: Int!
                $updateBy: String
                $customField: [OrganizationCustomFieldsInput!]
              ) {
                updateTimeEntry(
                  id: $id
                  accountId: $accountId
                  updateBy: $updateBy
                  customField: $customField
                ) {
                  id
                  customField {
                    hashField
                    value
                  }
                }
              }
            `,
            {
              id: artiaTimeEntryId,
              accountId: params.accountId,
              updateBy: createdBy,
              customField: customFields,
            }
          );

          const valorFinal = upd.updateTimeEntry?.customField?.find(
            (c) => c.hashField === autorizadoFieldHash
          )?.value;
          if (typeof valorFinal !== 'string' || valorFinal.trim() !== autorizadoValorEsperado) {
            avisoAutorizador =
              'O Artia manteve um valor inesperado no campo "Autorizado_por". Edite o apontamento para revalidar.';
          }
        } catch (err) {
          avisoAutorizador = `Horas registradas (#${artiaTimeEntryId}), mas não foi possível ajustar o campo "Autorizado_por" no Artia: ${sanitizeString(
            err instanceof Error ? err.message : 'erro desconhecido'
          )}`;
        }
      }
    }

    invalidarCacheArtia();
    return { artiaTimeEntryId, avisoAutorizador };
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
): Promise<
  ArtiaSyncResult & { artiaTimeEntryId?: string | null; avisoAutorizador?: string | null }
> {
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

    const { artiaTimeEntryId, avisoAutorizador } = await enviarTimeEntryArtia({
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
      avisoAutorizador,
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

interface RawArtiaTimeEntryNode {
  id: string | number;
  activityId?: number | null;
  folderId?: number | null;
  userId?: number | null;
  dateAt?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  duration?: number | null;
  observation?: string | null;
  status?: string | number | null;
  registeredBy?: { name?: string | null } | null;
  customField?: Array<{ hashField?: string | null; value?: string | null }> | null;
}

function extrairHashesCustomFields(fields: ArtiaCustomFieldDef[] | undefined): {
  tipoHash?: string;
  autorizadoHash?: string;
  justificativaHash?: string;
} {
  const list = fields ?? [];
  return {
    tipoHash: list.find((f) => {
      const label = normalizeText(f.tableLabel);
      return (label.includes('tipo') && label.includes('apontamento')) || label.includes('periodo');
    })?.hash,
    autorizadoHash: list.find((f) => normalizeText(f.tableLabel).includes('autorizado'))?.hash,
    justificativaHash: list.find((f) => normalizeText(f.tableLabel).includes('justificativa'))
      ?.hash,
  };
}

function mapRawArtiaTimeEntry(
  e: RawArtiaTimeEntryNode,
  ctx: {
    accountId: number;
    fallbackActivityId?: number;
    userMap: ReadonlyMap<number, string>;
    hashes: { tipoHash?: string; autorizadoHash?: string; justificativaHash?: string };
    activityInfo?: { title: string; folderId: number | null } | null;
  }
): ArtiaLiveTimeEntry {
  const cfList = e.customField ?? [];
  const tipoVal = ctx.hashes.tipoHash
    ? cfList.find((c) => c.hashField === ctx.hashes.tipoHash)?.value?.trim() || null
    : null;
  const autVal = ctx.hashes.autorizadoHash
    ? cfList.find((c) => c.hashField === ctx.hashes.autorizadoHash)?.value?.trim() || null
    : null;
  const justVal = ctx.hashes.justificativaHash
    ? cfList.find((c) => c.hashField === ctx.hashes.justificativaHash)?.value?.trim() || null
    : null;
  const actId = e.activityId ?? ctx.fallbackActivityId ?? 0;
  const folderId = e.folderId ?? ctx.activityInfo?.folderId ?? null;

  return {
    id: String(e.id),
    activityId: actId,
    activityTitle: ctx.activityInfo?.title ?? null,
    linkArtia: actId > 0 ? buildArtiaActivityUrl(ctx.accountId, actId, folderId) : null,
    userId: typeof e.userId === 'number' ? e.userId : null,
    dateAt: e.dateAt ? String(e.dateAt).slice(0, 10) : '',
    startTime: e.startTime || null,
    endTime: e.endTime || null,
    duration: typeof e.duration === 'number' ? Number(e.duration.toFixed(2)) : 0,
    observation: (e.observation || '').trim(),
    registeredByName: resolverNomeAutorApontamentoArtia(e, ctx.userMap),
    tipoApontamento: tipoVal,
    autorizadoPor: autVal,
    justificativa: justVal,
    status: e.status !== undefined && e.status !== null ? String(e.status) : null,
  };
}

async function resolverTitulosAtividadesArtia(
  accountId: number,
  activityIds: number[]
): Promise<Map<number, { title: string; folderId: number | null }>> {
  const now = Date.now();
  const result = new Map<number, { title: string; folderId: number | null }>();
  const missing: number[] = [];

  for (const id of Array.from(new Set(activityIds)).filter((n) => n > 0)) {
    const cached = cachedActivityTitles.get(id);
    if (cached && cached.expiresAtMs > now) {
      result.set(id, cached.data);
    } else {
      missing.push(id);
    }
  }

  // Busca em lotes pequenos para não sobrecarregar a API do Artia
  for (let i = 0; i < missing.length; i += 6) {
    const batch = missing.slice(i, i + 6);
    await Promise.all(
      batch.map(async (id) => {
        try {
          const res = await callArtiaGraphQL<{
            showActivity?: { title?: string | null; folderId?: number | null };
          }>(
            `
              query ShowArtiaActivityTitle($accountId: Int!, $id: ID!) {
                showActivity(accountId: $accountId, id: $id) {
                  title
                  folderId
                }
              }
            `,
            { accountId, id: String(id) }
          );
          const title = res.showActivity?.title?.trim();
          const folderId = res.showActivity?.folderId ?? null;
          if (title) {
            const info = { title, folderId };
            setBoundedMap(
              cachedActivityTitles,
              id,
              criarEntradaCache(info, METADATA_CACHE_TTL_MS),
              MAX_DETAIL_CACHE_ENTRIES
            );
            result.set(id, info);
          }
        } catch {
          const stale = obterStaleSeDisponivel(cachedActivityTitles.get(id));
          if (stale) {
            result.set(id, stale);
          }
        }
      })
    );
  }

  return result;
}

/**
 * Consulta somente leitura dos apontamentos já registrados diretamente no Artia para uma atividade.
 */
export async function listarApontamentosAtividadeArtia(
  artiaActivityId: string,
  options?: { filterArtiaUserId?: number | null; accountId?: number | null }
): Promise<ArtiaLiveTimeEntry[]> {
  const accountId =
    typeof options?.accountId === 'number' && options.accountId > 0
      ? options.accountId
      : await resolverAccountIdAtividadeArtia(artiaActivityId);
  const activityId = Number.parseInt(artiaActivityId, 10);
  if (!Number.isInteger(activityId) || activityId <= 0) {
    throw new Error('ID numérico da atividade Artia inválido.');
  }

  const [res, orgUsers, meta] = await Promise.all([
    callArtiaGraphQL<{ listingTimeEntries?: RawArtiaTimeEntryNode[] }>(
      `
        query ListActivityTimeEntries($accountId: Int!, $activityId: Int!) {
          listingTimeEntries(accountId: $accountId, activityId: $activityId) {
            id
            activityId
            folderId
            userId
            dateAt
            startTime
            endTime
            duration
            observation
            status
            registeredBy {
              name
            }
            customField {
              hashField
              value
            }
          }
        }
      `,
      { accountId, activityId }
    ),
    listarUsuariosOrganizacaoArtia().catch(() => [] as ArtiaOrgUser[]),
    obterMetadadosArtia().catch(() => null),
  ]);

  const userMap = new Map<number, string>();
  for (const u of orgUsers) {
    if (Number.isInteger(u.userId) && u.name?.trim()) {
      userMap.set(u.userId, u.name.trim());
    }
  }
  const hashes = extrairHashesCustomFields(meta?.timeEntryFields);

  const filterUserId = options?.filterArtiaUserId ?? null;
  const rawEntries = (res.listingTimeEntries ?? []).filter((e) =>
    typeof filterUserId === 'number' && filterUserId > 0
      ? e.userId === filterUserId
      : true
  );

  return rawEntries
    .map((e) =>
      mapRawArtiaTimeEntry(e, {
        accountId,
        fallbackActivityId: activityId,
        userMap,
        hashes,
      })
    )
    .sort((a, b) => b.dateAt.localeCompare(a.dateAt) || b.id.localeCompare(a.id));
}

/**
 * Listagem paginada de apontamentos no Artia (listingTimeEntriesV2), com filtros de período,
 * atividade e usuário, resolvendo nomes reais por userId e títulos das atividades.
 */
export async function listarApontamentosContaArtia(params: {
  page?: number;
  dataInicio?: string | null;
  dataFim?: string | null;
  activityId?: number | null;
  filterArtiaUserId?: number | null;
}): Promise<ArtiaTimeEntriesPageResult> {
  const accountId = getConfiguredAccountIdInt();
  const page = Math.max(1, Math.min(100, params.page ?? 1));

  const filter: Record<string, unknown> = {};
  if (params.dataInicio && params.dataFim) {
    filter.dateAt = { from: params.dataInicio, to: params.dataFim };
  }
  if (typeof params.activityId === 'number' && params.activityId > 0) {
    filter.activityId = params.activityId;
  }
  if (typeof params.filterArtiaUserId === 'number' && params.filterArtiaUserId > 0) {
    filter.ownerUserIds = [params.filterArtiaUserId];
  }

  const [res, orgUsers, meta] = await Promise.all([
    callArtiaGraphQL<{
      listingTimeEntriesV2?: {
        currentPage?: number;
        totalCount?: number;
        totalPages?: number;
        timeEntries?: RawArtiaTimeEntryNode[];
      };
    }>(
      `
        query ListAccountTimeEntries(
          $accountId: Int!
          $page: Int!
          $filter: TimeEntriesFilterInput
        ) {
          listingTimeEntriesV2(
            accountId: $accountId
            page: $page
            sortBy: DATE_AT
            sortType: DESC
            filter: $filter
          ) {
            currentPage
            totalCount
            totalPages
            timeEntries {
              id
              activityId
              folderId
              userId
              dateAt
              startTime
              endTime
              duration
              observation
              registeredBy {
                name
              }
              customField {
                hashField
                value
              }
            }
          }
        }
      `,
      {
        accountId,
        page,
        filter: Object.keys(filter).length > 0 ? filter : undefined,
      }
    ),
    listarUsuariosOrganizacaoArtia().catch(() => [] as ArtiaOrgUser[]),
    obterMetadadosArtia().catch(() => null),
  ]);

  const userMap = new Map<number, string>();
  for (const u of orgUsers) {
    if (Number.isInteger(u.userId) && u.name?.trim()) {
      userMap.set(u.userId, u.name.trim());
    }
  }
  const hashes = extrairHashesCustomFields(meta?.timeEntryFields);
  const rawEntries = res.listingTimeEntriesV2?.timeEntries ?? [];

  const activityIds = rawEntries
    .map((e) => e.activityId)
    .filter((id): id is number => typeof id === 'number' && id > 0);
  const activityTitles = await resolverTitulosAtividadesArtia(accountId, activityIds);

  const apontamentos = rawEntries.map((e) =>
    mapRawArtiaTimeEntry(e, {
      accountId,
      userMap,
      hashes,
      activityInfo: e.activityId ? activityTitles.get(e.activityId) ?? null : null,
    })
  );

  const totalHorasPagina = Number(
    apontamentos.reduce((acc, a) => acc + a.duration, 0).toFixed(2)
  );

  return {
    apontamentos,
    totalCount: res.listingTimeEntriesV2?.totalCount ?? apontamentos.length,
    page: res.listingTimeEntriesV2?.currentPage ?? page,
    totalPages: Math.max(1, res.listingTimeEntriesV2?.totalPages ?? 1),
    totalHorasPagina,
  };
}

/**
 * Lista todos os apontamentos de um mês no Artia (com cache 60s + single-flight + stale-on-error)
 * para alimentar a barra de progresso mensal, o calendário de apontamentos e a visão do Tech Lead.
 */
export async function listarApontamentosMesArtia(params: {
  dataInicio: string;
  dataFim: string;
  filterArtiaUserId?: number | null;
  accountIdsExtras?: number[];
  forceRefresh?: boolean;
}): Promise<ArtiaMonthTimeEntriesResult> {
  const accountId = getConfiguredAccountIdInt();
  const userKey =
    typeof params.filterArtiaUserId === 'number' && params.filterArtiaUserId > 0
      ? String(params.filterArtiaUserId)
      : 'all';
  const extrasKey = (params.accountIdsExtras ?? [])
    .filter((n) => Number.isInteger(n) && n > 0)
    .sort((a, b) => a - b)
    .join(',');
  const cacheKey = `${params.dataInicio}..${params.dataFim}::u=${userKey}::a=${extrasKey}`;

  const now = Date.now();
  const cached = cachedMonthEntries.get(cacheKey);
  const stale = obterStaleSeDisponivel(cached);
  if (!params.forceRefresh && cached && cached.expiresAtMs > now) {
    return cached.data;
  }

  const emVoo = inFlightMonthEntries.get(cacheKey);
  if (emVoo) return emVoo;

  const runner = (async (): Promise<ArtiaMonthTimeEntriesResult> => {
    try {
      const [orgUsers, meta] = await Promise.all([
        listarUsuariosOrganizacaoArtia(params.forceRefresh).catch(() => [] as ArtiaOrgUser[]),
        obterMetadadosArtia(params.forceRefresh).catch(() => null),
      ]);

      const userMap = new Map<number, string>();
      for (const u of orgUsers) {
        if (Number.isInteger(u.userId) && u.name?.trim()) {
          userMap.set(u.userId, u.name.trim());
        }
      }
      const hashes = extrairHashesCustomFields(meta?.timeEntryFields);

      // Descobre contas/grupos ativos do usuário (ou extras informados) para não perder horas em outros grupos
      const accountsSet = new Set<number>([accountId]);
      for (const extra of params.accountIdsExtras ?? []) {
        if (Number.isInteger(extra) && extra > 0) accountsSet.add(extra);
      }
      if (typeof params.filterArtiaUserId === 'number' && params.filterArtiaUserId > 0) {
        const matched = orgUsers.find((u) => u.userId === params.filterArtiaUserId);
        for (const p of matched?.participants ?? []) {
          if ((!p.state || p.state === 'active') && typeof p.accountId === 'number' && p.accountId > 0) {
            accountsSet.add(p.accountId);
          }
        }
      }
      const accountIds = Array.from(accountsSet).slice(0, 6);

      const queryPage = `
        query ListMonthCalendarTimeEntries(
          $accountId: Int!
          $page: Int!
          $filter: TimeEntriesFilterInput
        ) {
          listingTimeEntriesV2(
            accountId: $accountId
            page: $page
            sortBy: DATE_AT
            sortType: ASC
            filter: $filter
          ) {
            totalPages
            timeEntries {
              id
              activityId
              folderId
              userId
              dateAt
              startTime
              endTime
              duration
              observation
              registeredBy {
                name
              }
              customField {
                hashField
                value
              }
            }
          }
        }
      `;

      const filter: Record<string, unknown> = {
        dateAt: { from: params.dataInicio, to: params.dataFim },
      };
      if (typeof params.filterArtiaUserId === 'number' && params.filterArtiaUserId > 0) {
        filter.ownerUserIds = [params.filterArtiaUserId];
      }

      const dedup = new Map<string, { accId: number; node: RawArtiaTimeEntryNode }>();

      const listarConta = async (accId: number) => {
        try {
          const first = await callArtiaGraphQL<{
            listingTimeEntriesV2?: {
              totalPages?: number;
              timeEntries?: RawArtiaTimeEntryNode[];
            };
          }>(queryPage, { accountId: accId, page: 1, filter });

          for (const node of first.listingTimeEntriesV2?.timeEntries ?? []) {
            if (node.id && !dedup.has(String(node.id))) {
              dedup.set(String(node.id), { accId, node });
            }
          }

          const totalPages = Math.min(first.listingTimeEntriesV2?.totalPages ?? 1, MAX_ARTIA_PAGES);
          for (let page = 2; page <= totalPages; page += 1) {
            const res = await callArtiaGraphQL<{
              listingTimeEntriesV2?: { timeEntries?: RawArtiaTimeEntryNode[] };
            }>(queryPage, { accountId: accId, page, filter });
            for (const node of res.listingTimeEntriesV2?.timeEntries ?? []) {
              if (node.id && !dedup.has(String(node.id))) {
                dedup.set(String(node.id), { accId, node });
              }
            }
          }
        } catch (err) {
          if (accId === accountId) throw err;
        }
      };

      await Promise.all(accountIds.map((accId) => listarConta(accId)));

      const entriesList = Array.from(dedup.values());
      const folderIds = Array.from(
        new Set(
          entriesList
            .map((item) => item.node.folderId)
            .filter((fid): fid is number => typeof fid === 'number' && fid > 0)
        )
      );
      const folderMap = new Map<
        number,
        { name: string; path: string; destino: string; emSprint: boolean }
      >();
      for (let i = 0; i < folderIds.length; i += 6) {
        const batch = folderIds.slice(i, i + 6);
        const infos = await Promise.all(batch.map((fid) => obterDetalhePastaArtia(fid)));
        batch.forEach((fid, idx) => {
          const info = infos[idx];
          if (info) folderMap.set(fid, info);
        });
      }

      // Resolve títulos de atividades apenas quando o conjunto é compacto (ex.: visão individual)
      const activityIds = Array.from(
        new Set(
          entriesList
            .map((item) => item.node.activityId)
            .filter((id): id is number => typeof id === 'number' && id > 0)
        )
      );
      const activityTitles =
        activityIds.length > 0 && activityIds.length <= 45
          ? await resolverTitulosAtividadesArtia(accountId, activityIds)
          : new Map<number, { title: string; folderId: number | null }>();

      const apontamentos: ArtiaMonthCalendarEntry[] = entriesList
        .map(({ accId, node }) => {
          const base = mapRawArtiaTimeEntry(node, {
            accountId: accId,
            userMap,
            hashes,
            activityInfo: node.activityId ? activityTitles.get(node.activityId) ?? null : null,
          });
          const fInfo = node.folderId ? folderMap.get(node.folderId) : undefined;
          return {
            ...base,
            folderId: node.folderId ?? null,
            destino: fInfo?.destino ?? 'Sem pasta',
            emSprint: fInfo?.emSprint ?? false,
          };
        })
        .sort(
          (a, b) =>
            a.dateAt.localeCompare(b.dateAt) ||
            (a.startTime ?? '').localeCompare(b.startTime ?? '') ||
            a.id.localeCompare(b.id)
        );

      const resultado: ArtiaMonthTimeEntriesResult = {
        accountId,
        dataInicio: params.dataInicio,
        dataFim: params.dataFim,
        apontamentos,
      };
      setBoundedMap(
        cachedMonthEntries,
        cacheKey,
        criarEntradaCache(resultado, TEAM_CACHE_TTL_MS)
      );
      return resultado;
    } catch (err) {
      if (stale && isErroTransitorioArtia(err)) {
        return stale;
      }
      throw err;
    }
  })();

  inFlightMonthEntries.set(cacheKey, runner);
  try {
    return await runner;
  } finally {
    inFlightMonthEntries.delete(cacheKey);
  }
}

export async function listarMembrosEquipeArtiaResumo(
  solicitante: { nome: string; email?: string | null; perfil: Perfil },
  forceRefresh = false
): Promise<
  Array<{
    artiaUserId: number;
    nome: string;
    email: string | null;
    accountIds: number[];
  }>
> {
  const [scope, orgUsers] = await Promise.all([
    resolverEquipeDoUsuarioArtia(solicitante, undefined, forceRefresh).catch(() => null),
    listarUsuariosOrganizacaoArtia(forceRefresh),
  ]);

  const ativos = orgUsers.filter((u) => !u.suspended && Number.isInteger(u.userId));
  const membersOut: Array<{
    artiaUserId: number;
    nome: string;
    email: string | null;
    accountIds: number[];
  }> = [];
  const seen = new Set<number>();

  const adicionar = (u: ArtiaOrgUser) => {
    if (seen.has(u.userId)) return;
    seen.add(u.userId);
    const accountIds = (u.participants ?? [])
      .filter((p) => (!p.state || p.state === 'active') && typeof p.accountId === 'number' && p.accountId > 0)
      .map((p) => p.accountId!);
    membersOut.push({
      artiaUserId: u.userId,
      nome: u.name.trim(),
      email: u.email?.trim() || null,
      accountIds,
    });
  };

  if (scope && scope.membros.length > 0) {
    for (const m of scope.membros) {
      const match = encontrarUsuarioArtiaNaLista(ativos, { nome: m.nome });
      if (match) adicionar(match);
    }
  }

  // Garante que o próprio solicitante esteja incluído
  const selfMatch = encontrarUsuarioArtiaNaLista(ativos, {
    email: solicitante.email,
    nome: solicitante.nome,
  });
  if (selfMatch) adicionar(selfMatch);

  return membersOut;
}

/**
 * Busca um único apontamento no Artia por ID (usado para verificar propriedade/anti-IDOR antes de editar/apagar).
 */
export async function buscarApontamentoArtiaPorId(
  timeEntryId: string
): Promise<ArtiaLiveTimeEntry | null> {
  if (!/^\d+$/.test(timeEntryId)) return null;
  const accountId = getConfiguredAccountIdInt();

  const [res, orgUsers, meta] = await Promise.all([
    callArtiaGraphQL<{ showTimeEntry?: RawArtiaTimeEntryNode | null }>(
      `
        query ShowArtiaTimeEntry($accountId: Int!, $id: ID!) {
          showTimeEntry(accountId: $accountId, id: $id) {
            id
            activityId
            folderId
            userId
            dateAt
            startTime
            endTime
            duration
            observation
            status
            registeredBy {
              name
            }
            customField {
              hashField
              value
            }
          }
        }
      `,
      { accountId, id: timeEntryId }
    ).catch((err) => {
      if (err instanceof Error && /not found|não encontrad/i.test(err.message)) {
        return { showTimeEntry: null };
      }
      throw err;
    }),
    listarUsuariosOrganizacaoArtia().catch(() => [] as ArtiaOrgUser[]),
    obterMetadadosArtia().catch(() => null),
  ]);

  const entry = res.showTimeEntry;
  if (!entry) return null;

  const userMap = new Map<number, string>();
  for (const u of orgUsers) {
    if (Number.isInteger(u.userId) && u.name?.trim()) {
      userMap.set(u.userId, u.name.trim());
    }
  }
  const hashes = extrairHashesCustomFields(meta?.timeEntryFields);

  return mapRawArtiaTimeEntry(entry, { accountId, userMap, hashes });
}

/**
 * Atualiza um apontamento existente no Artia (updateTimeEntry).
 * Atenção: o Artia não permite enviar endTime e duration juntos — enviamos startTime + duration.
 * Sempre envia valor vazio explícito em Autorizado_por fora de Hora Extra para limpar autorizadores indevidos.
 */
export async function atualizarApontamentoNoArtia(params: {
  timeEntryId: string;
  ator: { nome: string; email: string };
  dataApontamento: string;
  horaInicio: string | null;
  horas: number;
  descricao: string;
  tipoApontamento: string;
  autorizadoPor: string | null;
  justificativa: string | null;
}): Promise<ArtiaLiveTimeEntry> {
  if (env.ARTIA_READ_ONLY) {
    const err = new Error(ARTIA_READ_ONLY_MSG) as Error & { statusCode?: number };
    err.statusCode = 409;
    throw err;
  }
  if (!/^\d+$/.test(params.timeEntryId)) {
    const err = new Error('ID do apontamento no Artia deve ser numérico.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const accountId = getConfiguredAccountIdInt();
  const { customFields, kindOfHours } = await validarCamposApontamentoArtia({
    tipoApontamento: params.tipoApontamento,
    autorizadoPor: params.autorizadoPor,
    justificativa: params.justificativa,
    incluirJustificativaVazia: true,
  });

  const artiaAtor = await resolverUsuarioArtia(params.ator);
  if (!artiaAtor?.email) {
    const err = new Error(
      'Não foi possível localizar seu cadastro ativo (com e-mail) no Artia para atualizar o apontamento.'
    ) as Error & { statusCode?: number };
    err.statusCode = 400;
    throw err;
  }

  const [res, orgUsers, meta] = await Promise.all([
    callArtiaGraphQL<{ updateTimeEntry?: RawArtiaTimeEntryNode }>(
      `
        mutation UpdateFlowSyncTimeEntry(
          $id: ID!
          $accountId: Int!
          $updateBy: String
          $dateAt: DateTime
          $startTime: HoursTime
          $duration: Float
          $observation: String
          $kindOfHours: String
          $customField: [OrganizationCustomFieldsInput!]
        ) {
          updateTimeEntry(
            id: $id
            accountId: $accountId
            updateBy: $updateBy
            dateAt: $dateAt
            startTime: $startTime
            duration: $duration
            observation: $observation
            kindOfHours: $kindOfHours
            customField: $customField
          ) {
            id
            activityId
            folderId
            userId
            dateAt
            startTime
            endTime
            duration
            observation
            registeredBy {
              name
            }
            customField {
              hashField
              value
            }
          }
        }
      `,
      {
        id: params.timeEntryId,
        accountId,
        updateBy: artiaAtor.email,
        dateAt: `${params.dataApontamento}T12:00:00Z`,
        startTime: params.horaInicio ?? undefined,
        duration: params.horas,
        observation: params.descricao,
        kindOfHours,
        customField: customFields.length > 0 ? customFields : undefined,
      }
    ),
    listarUsuariosOrganizacaoArtia().catch(() => [] as ArtiaOrgUser[]),
    obterMetadadosArtia().catch(() => null),
  ]);

  invalidarCacheArtia();
  const updated = res.updateTimeEntry;
  if (!updated) {
    throw new Error('API do Artia não retornou o apontamento atualizado.');
  }

  const userMap = new Map<number, string>();
  for (const u of orgUsers) {
    if (Number.isInteger(u.userId) && u.name?.trim()) {
      userMap.set(u.userId, u.name.trim());
    }
  }
  const hashes = extrairHashesCustomFields(meta?.timeEntryFields);

  return mapRawArtiaTimeEntry(updated, { accountId, userMap, hashes });
}

/**
 * Exclui permanentemente um apontamento no Artia (destroyTimeEntry).
 */
export async function apagarApontamentoNoArtia(params: {
  timeEntryId: string;
}): Promise<{ deletedId: string; activityId: number | null }> {
  if (env.ARTIA_READ_ONLY) {
    const err = new Error(ARTIA_READ_ONLY_MSG) as Error & { statusCode?: number };
    err.statusCode = 409;
    throw err;
  }
  if (!/^\d+$/.test(params.timeEntryId)) {
    const err = new Error('ID do apontamento no Artia deve ser numérico.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const accountId = getConfiguredAccountIdInt();
  const res = await callArtiaGraphQL<{
    destroyTimeEntry?: { id?: string | number; activityId?: number | null };
  }>(
    `
      mutation DestroyFlowSyncTimeEntry($accountId: Int!, $id: ID!) {
        destroyTimeEntry(accountId: $accountId, id: $id) {
          id
          activityId
        }
      }
    `,
    { accountId, id: params.timeEntryId }
  );

  invalidarCacheArtia();
  return {
    deletedId: String(res.destroyTimeEntry?.id ?? params.timeEntryId),
    activityId: res.destroyTimeEntry?.activityId ?? null,
  };
}

export function limparHtmlComentarioArtia(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function listarComentariosAtividadeArtia(
  artiaActivityId: string,
  options?: { currentArtiaUserId?: number | null }
): Promise<{ comentarios: ArtiaActivityComment[]; totalCount: number }> {
  const activityId = Number.parseInt(artiaActivityId, 10);
  if (!Number.isInteger(activityId) || activityId <= 0) {
    throw new Error('ID numérico da atividade Artia inválido.');
  }

  const res = await callArtiaGraphQL<{
    listingComments?: {
      totalCount?: number | null;
      items?: Array<{
        id?: string | number;
        content?: string | null;
        createdAt?: string | null;
        author?: { id?: string | number | null; name?: string | null } | null;
        mentionedUsers?: Array<{ id?: string | number | null; name?: string | null }> | null;
      }> | null;
    } | null;
  }>(
    `
      query ListArtiaActivityComments($activityId: Int!) {
        listingComments(
          page: 1
          sortType: DESC
          filter: { activityIds: [$activityId] }
        ) {
          totalCount
          items {
            id
            content
            createdAt
            author {
              id
              name
            }
            mentionedUsers {
              id
              name
            }
          }
        }
      }
    `,
    { activityId }
  );

  const currentUserId = options?.currentArtiaUserId ?? null;
  const items = res.listingComments?.items ?? [];
  const comentarios: ArtiaActivityComment[] = items.map((item) => {
    const authorIdRaw =
      item.author?.id !== undefined && item.author?.id !== null
        ? Number.parseInt(String(item.author.id), 10)
        : Number.NaN;
    const authorId = Number.isInteger(authorIdRaw) && authorIdRaw > 0 ? authorIdRaw : null;
    const mentionedUsers = (item.mentionedUsers ?? [])
      .map((u) => u.name?.trim() || '')
      .filter(Boolean);

    return {
      id: String(item.id ?? ''),
      content: limparHtmlComentarioArtia(item.content),
      createdAt: item.createdAt ?? null,
      authorId,
      authorName: item.author?.name?.trim() || null,
      mentionedUsers,
      canDelete: Boolean(currentUserId && authorId === currentUserId),
    };
  });

  return {
    comentarios,
    totalCount:
      typeof res.listingComments?.totalCount === 'number'
        ? res.listingComments.totalCount
        : comentarios.length,
  };
}

/**
 * Lista usuários ativos que podem ser notificados em comentários da atividade (sem expor e-mails ao cliente).
 * Participantes/responsável da atividade aparecem primeiro marcados com `naAtividade: true`.
 */
export async function listarUsuariosNotificaveisAtividadeArtia(
  artiaActivityId: string,
  currentArtiaUserId?: number | null
): Promise<ArtiaCommentNotifiableUser[]> {
  const [orgUsers, showRes] = await Promise.all([
    listarUsuariosOrganizacaoArtia().catch(() => [] as ArtiaOrgUser[]),
    callArtiaGraphQL<{
      showActivity?: {
        communityId?: number | null;
        responsible?: { id?: string | number | null } | null;
        participants?: Array<{ id?: string | number | null }> | null;
      } | null;
    }>(
      `
        query ListActivityParticipantsForNotify($id: ID!) {
          showActivity(id: $id) {
            communityId
            responsible {
              id
            }
            participants {
              id
            }
          }
        }
      `,
      { id: artiaActivityId }
    ).catch(() => ({ showActivity: null })),
  ]);

  const act = showRes.showActivity;
  const activityAccountId =
    typeof act?.communityId === 'number' && act.communityId > 0
      ? act.communityId
      : getConfiguredAccountIdInt();

  const memberIds = new Set<number>();
  const addId = (raw: string | number | null | undefined) => {
    if (raw === undefined || raw === null) return;
    const n = Number.parseInt(String(raw), 10);
    if (Number.isInteger(n) && n > 0) memberIds.add(n);
  };
  addId(act?.responsible?.id);
  for (const p of act?.participants ?? []) {
    addId(p.id);
  }

  const ativos = orgUsers.filter(
    (u) =>
      !u.suspended &&
      Number.isInteger(u.userId) &&
      u.userId > 0 &&
      Boolean(u.name?.trim()) &&
      u.userId !== currentArtiaUserId
  );

  const temParticipantsInfo = ativos.some(
    (u) => Array.isArray(u.participants) && u.participants.length > 0
  );

  const elegiveis = ativos.filter((u) => {
    if (memberIds.has(u.userId)) return true;
    if (!temParticipantsInfo) return true;
    return (u.participants ?? []).some(
      (p) => p.accountId === activityAccountId && (!p.state || p.state === 'active')
    );
  });

  const dedup = new Map<number, ArtiaCommentNotifiableUser>();
  for (const u of elegiveis) {
    if (!dedup.has(u.userId)) {
      dedup.set(u.userId, {
        userId: u.userId,
        name: u.name.trim(),
        naAtividade: memberIds.has(u.userId),
      });
    }
  }

  return Array.from(dedup.values()).sort((a, b) => {
    if (a.naAtividade !== b.naAtividade) return a.naAtividade ? -1 : 1;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

export async function resolverAccountIdAtividadeArtia(
  artiaActivityId: string,
  alvo?: { email?: string | null; nome: string }
): Promise<number> {
  const fallback = getConfiguredAccountIdInt();
  if (alvo) {
    const pendentes = await listarAtividadesPendentesArtia(alvo).catch(() => null);
    const match = pendentes?.atividades.find((a) => a.artiaActivityId === artiaActivityId);
    if (match && Number.isInteger(match.accountId) && match.accountId > 0) {
      return match.accountId;
    }
  }
  try {
    const show = await callArtiaGraphQL<{
      showActivity?: { communityId?: number | null } | null;
    }>(
      `
        query ResolveArtiaActivityAccount($id: ID!) {
          showActivity(id: $id) {
            communityId
          }
        }
      `,
      { id: artiaActivityId }
    );
    const commId = show.showActivity?.communityId;
    if (typeof commId === 'number' && Number.isInteger(commId) && commId > 0) {
      return commId;
    }
  } catch {
    // fallback para ARTIA_ACCOUNT_ID configurado
  }
  return fallback;
}

export async function comentarAtividadeArtia(params: {
  artiaActivityId: string;
  comentario: string;
  ator: { nome: string; email: string };
  accountId?: number | null;
  notificarUserIds?: number[];
}): Promise<{ commentId: string | null }> {
  if (env.ARTIA_READ_ONLY) {
    throw new Error(ARTIA_READ_ONLY_MSG);
  }
  const accountId =
    typeof params.accountId === 'number' && Number.isInteger(params.accountId) && params.accountId > 0
      ? params.accountId
      : await resolverAccountIdAtividadeArtia(params.artiaActivityId, params.ator);
  const activityId = Number.parseInt(params.artiaActivityId, 10);
  if (!Number.isInteger(activityId) || activityId <= 0) {
    throw new Error('ID numérico da atividade Artia inválido.');
  }

  const orgUsers = await listarUsuariosOrganizacaoArtia();
  const artiaAtor = encontrarUsuarioArtiaNaLista(orgUsers, params.ator);
  if (!artiaAtor?.email) {
    throw new Error(
      'Não foi possível localizar seu cadastro ativo (com e-mail) no Artia para publicar o comentário em seu nome.'
    );
  }

  const uniqueNotifyIds = Array.from(
    new Set(
      (params.notificarUserIds ?? []).filter((id) => Number.isInteger(id) && id > 0)
    )
  ).slice(0, 30);

  const usersToNotify: string[] = [];
  for (const uid of uniqueNotifyIds) {
    const target = orgUsers.find((u) => !u.suspended && u.userId === uid);
    if (!target) {
      const err = new Error(
        `Usuário selecionado para notificação (#${uid}) não encontrado ou inativo no Artia.`
      ) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
    usersToNotify.push(target.email?.trim() || String(target.userId));
  }

  const res = await callArtiaGraphQL<{ createComment?: { id?: string } }>(
    `
      mutation CreateArtiaActivityComment(
        $accountId: Int!
        $id: Int!
        $object: String!
        $content: String!
        $createdBy: String
        $users: [String!]
      ) {
        createComment(
          accountId: $accountId
          id: $id
          object: $object
          content: $content
          createdBy: $createdBy
          users: $users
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
      createdBy: artiaAtor.email.trim(),
      users: usersToNotify.length > 0 ? usersToNotify : undefined,
    }
  );

  invalidarCacheArtia();
  return { commentId: res.createComment?.id ? String(res.createComment.id) : null };
}

/**
 * Exclui permanentemente um comentário de uma atividade no Artia (destroyComment).
 * Verifica propriedade: o Artia permite exclusão apenas pelo próprio autor do comentário.
 */
export async function apagarComentarioAtividadeArtia(params: {
  artiaActivityId: string;
  commentId: string;
  ator: { nome: string; email: string };
}): Promise<{ deletedId: string }> {
  if (env.ARTIA_READ_ONLY) {
    const err = new Error(ARTIA_READ_ONLY_MSG) as Error & { statusCode?: number };
    err.statusCode = 409;
    throw err;
  }
  if (!/^\d+$/.test(params.commentId)) {
    const err = new Error('ID do comentário no Artia deve ser numérico.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const artiaAtor = await resolverUsuarioArtia(params.ator);
  if (!artiaAtor) {
    const err = new Error(
      'Não foi possível localizar seu cadastro ativo no Artia para confirmar a autoria do comentário.'
    ) as Error & { statusCode?: number };
    err.statusCode = 403;
    throw err;
  }

  const { comentarios } = await listarComentariosAtividadeArtia(params.artiaActivityId, {
    currentArtiaUserId: artiaAtor.userId,
  });
  const alvo = comentarios.find((c) => c.id === params.commentId);
  if (!alvo) {
    const err = new Error('Comentário não encontrado nesta atividade no Artia.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 404;
    throw err;
  }
  if (alvo.authorId !== artiaAtor.userId) {
    const err = new Error(
      'Você só pode excluir os seus próprios comentários.'
    ) as Error & { statusCode?: number };
    err.statusCode = 403;
    throw err;
  }

  const commentIdInt = Number.parseInt(params.commentId, 10);
  const res = await callArtiaGraphQL<{ destroyComment?: { id?: string | number } }>(
    `
      mutation DestroyArtiaActivityComment($id: Int!) {
        destroyComment(id: $id) {
          id
        }
      }
    `,
    { id: commentIdInt }
  );

  invalidarCacheArtia();
  return { deletedId: String(res.destroyComment?.id ?? params.commentId) };
}

export async function alterarStatusAtividadeArtia(params: {
  artiaActivityId: string;
  customStatusId: number;
  folderId?: number | null;
  accountId?: number | null;
}): Promise<{ statusName: string; closesActivity: boolean }> {
  if (env.ARTIA_READ_ONLY) {
    throw new Error(ARTIA_READ_ONLY_MSG);
  }
  const meta = await obterMetadadosArtia();
  const statusDef = meta.customStatuses.find((s) => s.id === params.customStatusId);
  if (!statusDef) {
    throw new Error('Status informado não encontrado nos status ativos de atividade do Artia.');
  }

  let accountId =
    typeof params.accountId === 'number' && Number.isInteger(params.accountId) && params.accountId > 0
      ? params.accountId
      : getConfiguredAccountIdInt();
  let folderId = params.folderId ?? null;
  if (!folderId || !params.accountId) {
    try {
      const show = await callArtiaGraphQL<{
        showActivity?: { folderId?: number | null; communityId?: number | null };
      }>(
        `
          query ShowArtiaActivityFolder($id: ID!) {
            showActivity(id: $id) {
              folderId
              communityId
            }
          }
        `,
        { id: params.artiaActivityId }
      );
      if (!folderId) {
        folderId = show.showActivity?.folderId ?? null;
      }
      const commId = show.showActivity?.communityId;
      if (!params.accountId && typeof commId === 'number' && Number.isInteger(commId) && commId > 0) {
        accountId = commId;
      }
    } catch (err) {
      if (!folderId) throw err;
    }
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

  const activityId = Number.parseInt(params.artiaActivityId, 10);
  if (!Number.isInteger(activityId) || activityId <= 0) {
    throw new Error('ID numérico da atividade Artia inválido.');
  }
  const accountId = await resolverAccountIdAtividadeArtia(params.artiaActivityId, params.usuario);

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
    const { artiaTimeEntryId, avisoAutorizador } = await enviarTimeEntryArtia({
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
    if (avisoAutorizador) {
      avisos.push(avisoAutorizador);
    }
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
