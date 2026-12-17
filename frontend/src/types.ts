export type Perfil = 'COLABORADOR' | 'TECH_LEAD' | 'TV';

export type TipoAtividade =
  | 'PROJETO'
  | 'PAINEL'
  | 'TRANSFORMACAO_DIGITAL'
  | 'CONTATO_GLPI';

export type StatusAtividade =
  | 'PROCESSO_VALIDACAO'
  | 'ANDAMENTO'
  | 'ESPERA'
  | 'CONCLUIDO';

export type Ambiente = 'VALIDACAO' | 'PRODUCAO';

export type EscopoAtividade = 'INDIVIDUAL' | 'EQUIPE';

export type StatusSyncArtia =
  | 'NAO_APLICAVEL'
  | 'PENDENTE'
  | 'SINCRONIZADO'
  | 'ERRO';

export type AcaoLog =
  | 'CRIACAO'
  | 'ATUALIZACAO'
  | 'MUDANCA_STATUS'
  | 'MUDANCA_AMBIENTE'
  | 'VINCULO_COMMIT'
  | 'SYNC_DUPLA_PAINEL'
  | 'SYNC_ARTIA_SUCESSO'
  | 'SYNC_ARTIA_ERRO'
  | 'APONTAMENTO_HORAS_ARTIA';

export interface Usuario {
  id: string;
  nome: string;
  email?: string;
  perfil: Perfil;
  fotoPerfilUrl?: string | null;
}

export interface ApontamentoHoras {
  id: string;
  atividadeId: string;
  usuarioId: string;
  horas: number;
  dataApontamento: string;
  horaInicio?: string | null;
  horaFim?: string | null;
  tipoApontamento?: string;
  autorizadoPor?: string | null;
  justificativa?: string | null;
  descricao: string;
  artiaTimeEntryId?: string | null;
  artiaSyncStatus: StatusSyncArtia;
  artiaLastSyncAt: string | null;
  artiaSyncError: string | null;
  criadoEm: string;
  usuario: Pick<Usuario, 'id' | 'nome' | 'perfil' | 'fotoPerfilUrl'>;
}

export interface AtividadeParticipante {
  usuarioId: string;
  usuario: Usuario;
}

export interface Atividade {
  id: string;
  titulo: string;
  descricao: string | null;
  tipo: TipoAtividade;
  status: StatusAtividade;
  escopo?: EscopoAtividade;
  ambiente: Ambiente | null;
  linkArtia: string | null;
  linkGlpi: string | null;
  linkCommit: string | null;
  syncArtiaAtualizado: boolean;
  syncGlpiAtualizado: boolean;
  artiaSyncStatus: StatusSyncArtia;
  artiaLastSyncAt: string | null;
  artiaSyncError: string | null;
  artiaFolderId?: number | null;
  artiaCustomStatusId?: number | null;
  artiaStatusName?: string | null;
  responsavelId: string;
  ultimaAtualizacaoPorId: string;
  ultimaAtualizacaoEm: string;
  criadoEm: string;
  atualizadoEm: string;
  responsavel: Usuario;
  ultimaAtualizacaoPor: Usuario;
  participantes?: AtividadeParticipante[];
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

export interface ArtiaContextResult {
  accountId: number;
  readOnly: boolean;
  artiaUser: ArtiaUserMatch | null;
  customStatuses: ArtiaCustomStatusDef[];
  timeEntryFields: ArtiaCustomFieldDef[];
  atividades: ArtiaPendingActivity[];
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

export interface ArtiaPendingActivity {
  artiaActivityId: string;
  accountId: number;
  folderId: number | null;
  pasta: string | null;
  titulo: string;
  statusArtia: string;
  customStatusId?: number | null;
  percentualConcluido: number;
  esforcoEstimado: number | null;
  esforcoReal: number | null;
  prazoEstimado: string | null;
  responsavelArtia: string | null;
  ehResponsavel: boolean;
  glpiTicketId: string | null;
  linkGlpi: string | null;
  linkArtia: string;
  jaImportada: boolean;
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

export interface AtividadeLog {
  id: string;
  atividadeId: string;
  usuarioId: string;
  acao: AcaoLog;
  valorAnterior: Record<string, unknown> | null;
  valorNovo: Record<string, unknown> | null;
  criadoEm: string;
  usuario: Usuario;
  atividade?: {
    id: string;
    titulo: string;
    tipo: TipoAtividade;
    status: StatusAtividade;
  };
}

export const TIPO_LABELS: Record<TipoAtividade, string> = {
  PROJETO: 'Projeto',
  PAINEL: 'Painel',
  TRANSFORMACAO_DIGITAL: 'Transformação Digital',
  CONTATO_GLPI: 'Contato / Demanda Simples',
};

export const STATUS_LABELS: Record<StatusAtividade, string> = {
  PROCESSO_VALIDACAO: 'Processo de Validação',
  ANDAMENTO: 'Andamento',
  ESPERA: 'Espera',
  CONCLUIDO: 'Concluído',
};

export const AMBIENTE_LABELS: Record<Ambiente, string> = {
  VALIDACAO: 'Validação',
  PRODUCAO: 'Produção',
};

export const ESCOPO_LABELS: Record<EscopoAtividade, string> = {
  INDIVIDUAL: 'Individual',
  EQUIPE: 'Equipe / Alocada',
};

export const ACAO_LOG_LABELS: Record<AcaoLog, string> = {
  CRIACAO: 'Criação',
  ATUALIZACAO: 'Atualização',
  MUDANCA_STATUS: 'Mudança de Status',
  MUDANCA_AMBIENTE: 'Mudança de Ambiente',
  VINCULO_COMMIT: 'Vínculo de Commit',
  SYNC_DUPLA_PAINEL: 'Sync Dupla (Painel)',
  SYNC_ARTIA_SUCESSO: 'Artia Sincronizado',
  SYNC_ARTIA_ERRO: 'Erro Sync Artia',
  APONTAMENTO_HORAS_ARTIA: 'Apontamento de Horas (Artia)',
};

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}
