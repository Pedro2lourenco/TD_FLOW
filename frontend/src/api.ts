import {
  ApontamentoHoras,
  ArtiaContextResult,
  ArtiaFolderSummary,
  ArtiaLiveTimeEntry,
  ArtiaPendingActivity,
  ArtiaSprintHoursResult,
  ArtiaTeamListResult,
  ArtiaTimeEntriesPageResult,
  Atividade,
  AtividadeLog,
  ConectividadeIntegracoesResumo,
  Painel,
  Usuario,
} from './types';

export interface ApontamentoPayload {
  dataApontamento: string;
  horaInicio?: string | null;
  horaFim?: string | null;
  horas?: number;
  descricao: string;
  tipoApontamento: string;
  autorizadoPor?: string | null;
  justificativa?: string | null;
  comentarioAtividade?: string | null;
  customStatusId?: number | null;
  folderId?: number | null;
}

export class ApiError extends Error {
  status: number;
  details?: Record<string, string[]>;

  constructor(message: string, status: number, details?: Record<string, string[]>) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new ApiError(
      data.error || `Erro na requisição (${res.status})`,
      res.status,
      data.details
    );
  }

  return data as T;
}

export const api = {
  login: (email: string, senha: string) =>
    request<{ usuario: Usuario }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, senha }),
    }),

  logout: () =>
    request<{ message: string }>('/api/auth/logout', { method: 'POST' }),

  me: () => request<{ usuario: Usuario }>('/api/auth/me'),

  solicitarTokenCadastro: (payload: {
    nome: string;
    email: string;
    perfil: 'COLABORADOR' | 'TECH_LEAD';
    techLeadInviteCode?: string;
  }) =>
    request<{
      message: string;
      expiraEm: string;
      destinoMascarado: string;
      enviadoPorSmtp: boolean;
    }>('/api/auth/register/request-token', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  confirmarCadastro: (payload: {
    email: string;
    token: string;
    senha: string;
  }) =>
    request<{ usuario: Usuario }>('/api/auth/register/confirm', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  atualizarFotoPerfil: (fotoPerfilUrl: string | null) =>
    request<{ usuario: Usuario }>('/api/auth/me/foto', {
      method: 'PATCH',
      body: JSON.stringify({ fotoPerfilUrl }),
    }),

  listarApontamentos: (atividadeId: string) =>
    request<{ apontamentos: ApontamentoHoras[] }>(
      `/api/atividades/${atividadeId}/apontamentos`
    ),

  criarApontamentoHoras: (atividadeId: string, payload: ApontamentoPayload) =>
    request<{
      sucessoArtia: boolean;
      erroArtia?: string;
      avisos?: string[];
      apontamento: ApontamentoHoras;
    }>(`/api/atividades/${atividadeId}/apontamentos`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reenviarApontamentoArtia: (atividadeId: string, apontamentoId: string) =>
    request<{
      sucessoArtia: boolean;
      erroArtia?: string;
      apontamento: ApontamentoHoras;
    }>(`/api/atividades/${atividadeId}/apontamentos/${apontamentoId}/sync-artia`, {
      method: 'POST',
    }),

  apagarApontamentoLocal: (atividadeId: string, apontamentoId: string) =>
    request<{ sucesso: boolean; deletedId: string }>(
      `/api/atividades/${atividadeId}/apontamentos/${apontamentoId}`,
      { method: 'DELETE' }
    ),

  listarAtividades: (filters: Record<string, string> = {}) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v) params.set(k, v);
    }
    const qs = params.toString();
    return request<{ atividades: Atividade[] }>(
      `/api/atividades${qs ? `?${qs}` : ''}`
    );
  },

  criarAtividade: (payload: Record<string, unknown>) =>
    request<{ atividade: Atividade }>('/api/atividades', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  atualizarAtividade: (id: string, payload: Record<string, unknown>) =>
    request<{
      atividade: Atividade;
      artiaStatusAtualizado?: string | null;
      avisoArtia?: string | null;
    }>(`/api/atividades/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  sincronizarArtia: (id: string) =>
    request<{ sucesso: boolean; erro?: string; atividade: Atividade }>(
      `/api/atividades/${id}/sync-artia`,
      { method: 'POST' }
    ),

  listarLogsAtividade: (id: string) =>
    request<{ logs: AtividadeLog[] }>(`/api/atividades/${id}/logs`),

  listarLogsEquipe: (filters: Record<string, string> = {}) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v) params.set(k, v);
    }
    const qs = params.toString();
    return request<{ logs: AtividadeLog[] }>(`/api/logs${qs ? `?${qs}` : ''}`);
  },

  listarUsuarios: () => request<{ usuarios: Usuario[] }>('/api/usuarios'),

  obterConectividadeIntegracoes: (forceRefresh = false) =>
    request<ConectividadeIntegracoesResumo>(
      `/api/integracoes/conectividade${forceRefresh ? '?refresh=1' : ''}`
    ),

  obterContextoArtia: (forceRefresh = false) =>
    request<ArtiaContextResult>(
      `/api/artia/contexto${forceRefresh ? '?refresh=1' : ''}`
    ),

  listarPastasArtia: (busca = '') => {
    const qs = busca.trim() ? `?busca=${encodeURIComponent(busca.trim())}` : '';
    return request<{ pastas: ArtiaFolderSummary[] }>(`/api/artia/pastas${qs}`);
  },

  listarApontamentosContaArtia: (
    filters: {
      page?: number;
      dataInicio?: string;
      dataFim?: string;
      activityId?: string;
      usuarioId?: string;
    } = {}
  ) => {
    const params = new URLSearchParams();
    if (filters.page && filters.page > 1) params.set('page', String(filters.page));
    if (filters.dataInicio) params.set('dataInicio', filters.dataInicio);
    if (filters.dataFim) params.set('dataFim', filters.dataFim);
    if (filters.activityId) params.set('activityId', filters.activityId);
    if (filters.usuarioId) params.set('usuarioId', filters.usuarioId);
    const qs = params.toString();
    return request<ArtiaTimeEntriesPageResult>(
      `/api/artia/apontamentos${qs ? `?${qs}` : ''}`
    );
  },

  atualizarApontamentoArtia: (
    timeEntryId: string,
    payload: ApontamentoPayload
  ) =>
    request<{ sucesso: boolean; apontamento: ArtiaLiveTimeEntry }>(
      `/api/artia/apontamentos/${encodeURIComponent(timeEntryId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  apagarApontamentoArtia: (timeEntryId: string) =>
    request<{ sucesso: boolean; deletedId: string }>(
      `/api/artia/apontamentos/${encodeURIComponent(timeEntryId)}`,
      { method: 'DELETE' }
    ),

  listarApontamentosArtia: (artiaActivityId: string) =>
    request<{ apontamentos: ArtiaLiveTimeEntry[] }>(
      `/api/artia/atividades/${encodeURIComponent(artiaActivityId)}/apontamentos`
    ),

  apontarHorasDiretoArtia: (
    artiaActivityId: string,
    payload: ApontamentoPayload
  ) =>
    request<{
      sucessoArtia: boolean;
      artiaTimeEntryId: string | null;
      commentId: string | null;
      statusAtualizado: string | null;
      avisos: string[];
    }>(`/api/artia/atividades/${encodeURIComponent(artiaActivityId)}/apontamentos`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  comentarAtividadeArtia: (artiaActivityId: string, comentario: string) =>
    request<{ sucesso: boolean; commentId: string | null }>(
      `/api/artia/atividades/${encodeURIComponent(artiaActivityId)}/comentarios`,
      {
        method: 'POST',
        body: JSON.stringify({ comentario }),
      }
    ),

  alterarStatusAtividadeArtia: (
    artiaActivityId: string,
    payload: { customStatusId: number; folderId?: number | null }
  ) =>
    request<{
      sucesso: boolean;
      statusName: string;
      closesActivity: boolean;
      atividadeLocalId?: string | null;
      atividadeLocalStatus?: string | null;
      aviso?: string | null;
    }>(
      `/api/artia/atividades/${encodeURIComponent(artiaActivityId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  listarPendentesArtia: (usuarioId?: string) => {
    const qs = usuarioId ? `?usuarioId=${encodeURIComponent(usuarioId)}` : '';
    return request<{
      artiaUserNome: string | null;
      accountId: number;
      alvoUsuarioId: string;
      atividades: ArtiaPendingActivity[];
    }>(`/api/artia/pendentes${qs}`);
  },

  listarEquipeArtia: (forceRefresh = false, teamId?: string) => {
    const params = new URLSearchParams();
    if (forceRefresh) params.set('refresh', '1');
    if (teamId) params.set('teamId', teamId);
    const qs = params.toString();
    return request<ArtiaTeamListResult>(
      `/api/artia/equipe${qs ? `?${qs}` : ''}`
    );
  },

  buscarAtividadesArtia: (q: string) =>
    request<{
      atividades: Array<{
        artiaActivityId: string;
        titulo: string;
        statusArtia: string;
        linkArtia: string;
      }>;
    }>(`/api/artia/buscar?q=${encodeURIComponent(q)}`),

  listarHorasSprintsArtia: (mesAno?: string, forceRefresh = false) => {
    const params = new URLSearchParams();
    if (mesAno) params.set('mesAno', mesAno);
    if (forceRefresh) params.set('refresh', '1');
    const qs = params.toString();
    return request<ArtiaSprintHoursResult>(
      `/api/artia/sprints-horas${qs ? `?${qs}` : ''}`
    );
  },

  importarAtividadeArtia: (payload: {
    artiaActivityId: string;
    folderId?: number | null;
    titulo: string;
    descricao?: string | null;
    tipo: string;
    status: string;
    ambiente?: string | null;
    responsavelId?: string;
  }) =>
    request<{ atividade: Atividade }>('/api/artia/importar', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listarPaineis: (filters: { projeto?: string; estado?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.projeto) params.set('projeto', filters.projeto);
    if (filters.estado) params.set('estado', filters.estado);
    const qs = params.toString();
    return request<{ paineis: Painel[]; artiaBaseUrl?: string | null }>(
      `/api/paineis${qs ? `?${qs}` : ''}`
    );
  },

  atualizarPainel: (
    id: string,
    payload: {
      estado: 'VALIDACAO' | 'PRODUCAO';
      observacao?: string | null;
    }
  ) =>
    request<{ painel: Painel }>(`/api/paineis/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  adicionarPendenciaPainel: (
    painelId: string,
    payload: {
      chamadoMudanca: string;
      linkCommit?: string | null;
      linkValidacao?: string | null;
      atividadeId?: string | null;
      atividadeRef?: string | null;
      observacao?: string | null;
    }
  ) =>
    request<{ painel: Painel }>(`/api/paineis/${painelId}/pendencias`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  atualizarPendenciaPainel: (
    painelId: string,
    pendenciaId: string,
    payload: {
      pendente?: boolean;
      chamadoMudanca?: string;
      linkCommit?: string | null;
      linkValidacao?: string | null;
      atividadeId?: string | null;
      atividadeRef?: string | null;
      observacao?: string | null;
    }
  ) =>
    request<{ painel: Painel }>(
      `/api/paineis/${painelId}/pendencias/${pendenciaId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),
};
