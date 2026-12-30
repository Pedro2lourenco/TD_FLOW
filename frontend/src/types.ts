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
  usuario: Pick<Usuario, 'id' | 'nome' | 'perfil'>;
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
  prazoEstimado?: string | null;
  responsavelId: string;
  ultimaAtualizacaoPorId: string;
  ultimaAtualizacaoEm: string;
  criadoEm: string;
  atualizadoEm: string;
  responsavel: Usuario;
  ultimaAtualizacaoPor: Usuario;
  participantes?: AtividadeParticipante[];
}

export interface PrazoAtividadeInfo {
  situacao: 'ATRASADA' | 'VENCE_HOJE' | 'NO_PRAZO' | 'SEM_PRAZO';
  diasAtraso: number;
  dataFormatada: string | null;
}

export function avaliarPrazoAtividade(
  prazoEstimado: string | null | undefined,
  status: StatusAtividade
): PrazoAtividadeInfo {
  if (!prazoEstimado) {
    return { situacao: 'SEM_PRAZO', diasAtraso: 0, dataFormatada: null };
  }
  const raw = prazoEstimado.trim();
  let year = 0;
  let month = 0;
  let day = 0;

  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const brMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (brMatch) {
    day = Number(brMatch[1]);
    month = Number(brMatch[2]);
    year = Number(brMatch[3]);
  } else {
    return { situacao: 'SEM_PRAZO', diasAtraso: 0, dataFormatada: null };
  }

  const dueUtc = Date.UTC(year, month - 1, day);
  if (Number.isNaN(dueUtc)) {
    return { situacao: 'SEM_PRAZO', diasAtraso: 0, dataFormatada: null };
  }

  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.floor((todayUtc - dueUtc) / 86_400_000);
  const dataFormatada = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;

  if (status === 'CONCLUIDO') {
    return { situacao: 'NO_PRAZO', diasAtraso: 0, dataFormatada };
  }
  if (diffDays > 0) {
    return { situacao: 'ATRASADA', diasAtraso: diffDays, dataFormatada };
  }
  if (diffDays === 0) {
    return { situacao: 'VENCE_HOJE', diasAtraso: 0, dataFormatada };
  }
  return { situacao: 'NO_PRAZO', diasAtraso: 0, dataFormatada };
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
  glpiWebUrl?: string | null;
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

export interface ArtiaCompletedActivity extends Omit<ArtiaPendingActivity, 'jaImportada'> {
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

export interface PainelPendencia {
  id: string;
  painelId: string;
  chamadoMudanca: string;
  linkCommit: string | null;
  linkValidacao: string | null;
  atividadeId: string | null;
  atividadeRef: string | null;
  observacao: string | null;
  pendente: boolean;
  criadoEm: string;
  resolvidoEm: string | null;
  atividade: Pick<Atividade, 'id' | 'titulo' | 'tipo' | 'status'> | null;
  criadoPor: Pick<Usuario, 'id' | 'nome' | 'perfil'>;
}

export interface Painel {
  id: string;
  projeto: string;
  categoria: string;
  nome: string;
  estado: Ambiente;
  chamadoMudanca: string | null;
  linkCommit: string | null;
  linkValidacao: string | null;
  atividadeId: string | null;
  atividadeRef: string | null;
  observacao: string | null;
  ultimaAtualizacaoPorId: string | null;
  ultimaAtualizacaoEm: string;
  atividade: Pick<Atividade, 'id' | 'titulo' | 'tipo' | 'status'> | null;
  ultimaAtualizacaoPor: Pick<Usuario, 'id' | 'nome' | 'perfil'> | null;
  pendencias: PainelPendencia[];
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

export type StatusConectividade =
  | 'OK'
  | 'INDISPONIVEL'
  | 'TIMEOUT'
  | 'ERRO_AUTENTICACAO'
  | 'ERRO'
  | 'NAO_CONFIGURADO';

export interface ServicoConectividadeResumo {
  servico: 'ARTIA' | 'GLPI';
  nome: string;
  configurado: boolean;
  modo: 'api' | 'web_only' | 'nao_configurado';
  status: StatusConectividade;
  conectado: boolean;
  httpStatus: number | null;
  latenciaMs: number | null;
  requestId: string | null;
  mensagem: string;
  verificadoEm: string;
}

export interface ConectividadeEventoResumo {
  id: string;
  servico: 'ARTIA_AUTH' | 'ARTIA_GRAPHQL' | 'GLPI' | 'NEON_DB' | 'SMTP';
  status: Exclude<StatusConectividade, 'NAO_CONFIGURADO'>;
  operacao: string;
  httpStatus: number | null;
  latenciaMs: number | null;
  requestId: string | null;
  mensagem: string | null;
  criadoEm: string;
}

export interface ConectividadeIntegracoesResumo {
  atualizadoEm: string;
  emCache: boolean;
  artia: ServicoConectividadeResumo;
  glpi: ServicoConectividadeResumo;
  ultimosEventos: ConectividadeEventoResumo[];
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

export type TipoDiaCalendario =
  | 'DIA_UTIL'
  | 'MEIO_EXPEDIENTE'
  | 'FERIADO'
  | 'FIM_DE_SEMANA';

export type TipoExcecaoCalendario =
  | 'FERIADO'
  | 'MEIO_EXPEDIENTE'
  | 'DIA_UTIL_NORMAL';

export type OrigemRegraDia = 'PADRAO' | 'AUTOMATICO' | 'MANUAL';

export interface CalendarioApontamentoDia extends ArtiaLiveTimeEntry {
  folderId: number | null;
  destino: string;
  emSprint: boolean;
}

export interface CalendarioDiaCalculado {
  data: string; // AAAA-MM-DD
  dia: number;
  diaSemana: number; // 0=Dom..6=Sab
  tipoDia: TipoDiaCalendario;
  horasEsperadas: number;
  descricao: string | null;
  origemRegra: OrigemRegraDia;
  ehHoje: boolean;
  excecaoId: string | null;
  horasApontadas: number;
  apontamentos: CalendarioApontamentoDia[];
}

export interface CalendarioDivisaoTipo {
  trabalho: number;
  horaExtra: number;
  ausencia: number;
  outros: number;
}

export interface CalendarioDivisaoDestino {
  destino: string;
  horas: number;
  emSprint: boolean;
}

export interface CalendarioResumoHoras {
  totalHoras: number;
  totalLancamentos: number;
  porTipo: CalendarioDivisaoTipo;
  porDestino: CalendarioDivisaoDestino[];
  horasEsperadasMes: number;
  horasEsperadasAteHoje: number;
  percentualMes: number;
  percentualAteHoje: number;
  saldoMes: number;
  saldoAteHoje: number;
}

export interface CalendarioMembroEquipeResumo extends CalendarioResumoHoras {
  usuarioId: string | null;
  artiaUserId: number;
  nome: string;
}

export interface CalendarioMensalResponse {
  calendario: {
    mesAno: string;
    ano: number;
    mes: number;
    dataInicio: string;
    dataFim: string;
    hojeIso: string;
    horasDiaUtilPadrao: number;
    horasMeioExpedientePadrao: number;
    horasEsperadasMes: number;
    horasEsperadasAteHoje: number;
    diasUteis: number;
    diasMeioExpediente: number;
    diasFeriado: number;
    diasFimDeSemana: number;
    dias: CalendarioDiaCalculado[];
  };
  usuarioAlvo: {
    usuarioId: string | null;
    artiaUserId: number | null;
    nome: string;
    ehProprioUsuario: boolean;
  };
  resumo: CalendarioResumoHoras;
  equipeResumo: CalendarioMembroEquipeResumo[] | null;
}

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
