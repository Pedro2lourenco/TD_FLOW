import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  GitCommit,
  History,
  Link2,
  RefreshCw,
  Users,
} from 'lucide-react';
import {
  AMBIENTE_LABELS,
  ArtiaCustomStatusDef,
  Atividade,
  formatDateTime,
  Perfil,
  STATUS_LABELS,
  StatusAtividade,
  TIPO_LABELS,
} from '../types';
import { UserAvatar } from './UserAvatar';

export interface AtividadeCardProps {
  readonly atividade: Atividade;
  readonly perfil: Perfil;
  readonly readOnly?: boolean;
  readonly tvLarge?: boolean;
  readonly syncingId: string | null;
  readonly updatingStatusId?: string | null;
  readonly artiaStatuses?: ArtiaCustomStatusDef[];
  readonly artiaReadOnly?: boolean;
  readonly onEdit: (atividade: Atividade) => void;
  readonly onSyncArtia: (atividade: Atividade) => void;
  readonly onChangeArtiaStatus?: (atividade: Atividade, customStatusId: number) => void;
  readonly onChangeLocalStatus?: (atividade: Atividade, novoStatus: StatusAtividade) => void;
  readonly onLogHours?: (atividade: Atividade) => void;
  readonly onViewLogs?: (atividade: Atividade) => void;
}

export const ATIVIDADES_GRID_COLS =
  'grid-cols-1 lg:grid-cols-[minmax(0,2.3fr)_minmax(0,1.4fr)_minmax(0,1.4fr)_minmax(0,1.2fr)]';

export const ATIVIDADES_GRID_COLS_TV =
  'grid-cols-1 lg:grid-cols-[minmax(0,2.8fr)_minmax(0,1.5fr)_minmax(0,1.1fr)]';

export const STATUS_VISUAL: Record<
  StatusAtividade,
  {
    pillBg: string;
    pillText: string;
    ringColor: string;
    dotColor: string;
  }
> = {
  PROCESSO_VALIDACAO: {
    pillBg: 'bg-secondary-fixed dark:bg-primary/35',
    pillText: 'text-on-secondary-fixed dark:text-inverse-primary',
    ringColor: 'border-primary dark:border-inverse-primary',
    dotColor: 'bg-primary dark:bg-inverse-primary',
  },
  ANDAMENTO: {
    pillBg: 'bg-primary-fixed dark:bg-primary-container/40',
    pillText: 'text-on-primary-fixed dark:text-primary-fixed',
    ringColor: 'border-primary-container dark:border-primary-fixed',
    dotColor: 'bg-primary-container dark:bg-primary-fixed',
  },
  ESPERA: {
    pillBg: 'bg-error-container dark:bg-[#93000a]/45',
    pillText: 'text-on-error-container dark:text-[#ffdad6]',
    ringColor: 'border-error dark:border-[#ffb4ab]',
    dotColor: 'bg-error dark:bg-[#ffb4ab]',
  },
  CONCLUIDO: {
    pillBg: 'bg-surface-container-highest dark:bg-[#2b2930]',
    pillText: 'text-on-surface dark:text-[#e6e0e9]',
    ringColor: 'border-secondary dark:border-[#cbc4d2]',
    dotColor: 'bg-secondary dark:bg-[#cbc4d2]',
  },
};

const TIPO_PILL: Record<Atividade['tipo'], string> = {
  PROJETO:
    'bg-primary-container/15 text-primary dark:bg-primary-container/35 dark:text-inverse-primary',
  PAINEL:
    'bg-secondary-container text-on-secondary-container dark:bg-secondary/35 dark:text-secondary-fixed',
  TRANSFORMACAO_DIGITAL:
    'bg-tertiary-fixed text-on-tertiary-fixed dark:bg-tertiary/35 dark:text-tertiary-fixed',
  CONTATO_GLPI:
    'bg-error-container text-on-error-container dark:bg-[#93000a]/40 dark:text-[#ffdad6]',
};

export const AtividadeCard: React.FC<AtividadeCardProps> = ({
  atividade,
  perfil,
  readOnly = false,
  tvLarge = false,
  syncingId,
  updatingStatusId = null,
  artiaStatuses = [],
  artiaReadOnly = false,
  onEdit,
  onSyncArtia,
  onChangeArtiaStatus,
  onChangeLocalStatus,
  onLogHours,
  onViewLogs,
}) => {
  const isArtiaOnly = atividade.id.startsWith('artia:');
  const isReadOnly = readOnly || perfil === 'TV';
  const canLogHours = Boolean(
    perfil !== 'TV' && atividade.linkArtia && onLogHours
  );
  const canChangeArtiaStatus = Boolean(
    !tvLarge &&
      perfil !== 'TV' &&
      atividade.linkArtia &&
      artiaStatuses.length > 0 &&
      onChangeArtiaStatus
  );
  const canChangeLocalStatus = Boolean(
    !tvLarge && !isReadOnly && !isArtiaOnly && onChangeLocalStatus
  );
  const isUpdatingStatus = updatingStatusId === atividade.id;
  const artiaStatusPresente = Boolean(
    atividade.artiaCustomStatusId &&
      artiaStatuses.some((s) => s.id === atividade.artiaCustomStatusId)
  );
  const showResponsavel = perfil === 'TECH_LEAD' || perfil === 'TV';
  const participantes = atividade.participantes ?? [];
  const isSyncing = syncingId === atividade.id;
  const isArtiaError = atividade.artiaSyncStatus === 'ERRO';
  const painelDuplaOk =
    atividade.syncArtiaAtualizado && atividade.syncGlpiAtualizado;

  const aplicaArtia = atividade.tipo !== 'CONTATO_GLPI';
  const aplicaCommit = atividade.tipo === 'PROJETO';
  const statusTheme = STATUS_VISUAL[atividade.status];

  const gridCols = tvLarge ? ATIVIDADES_GRID_COLS_TV : ATIVIDADES_GRID_COLS;
  const cardPadding = tvLarge ? 'px-6 py-5 gap-6' : 'px-5 py-4 gap-4';

  return (
    <div
      className={`group grid ${gridCols} ${cardPadding} rounded-xl bg-surface-container-lowest dark:bg-[#1d1b20] border transition-all items-center ${
        isArtiaError
          ? 'border-error/50 dark:border-error/60 shadow-[0_0_0_1px_rgba(186,26,26,0.08)]'
          : 'border-outline-variant/40 dark:border-[#494551]/60 hover:border-outline-variant dark:hover:border-[#7a7582]/70 hover:shadow-md'
      }`}
    >
      {/* COLUNA 1 — NOME DA ATIVIDADE, TIPO E RESPONSÁVEL */}
      <div className="flex items-start justify-between gap-3 min-w-0">
        <div className={`flex items-start min-w-0 ${tvLarge ? 'gap-4' : 'gap-3'}`}>
          <UserAvatar
            nome={atividade.responsavel.nome}
            fotoPerfilUrl={atividade.responsavel.fotoPerfilUrl}
            className={tvLarge ? 'h-12 w-12 text-sm' : 'h-10 w-10 text-xs'}
          />

          <div className="min-w-0 space-y-1">
            <h3
              className={`font-bold text-on-surface dark:text-[#e6e0e9] leading-snug ${
                tvLarge ? 'text-lg xl:text-xl' : 'text-sm'
              }`}
            >
              {atividade.titulo}
            </h3>

            {atividade.descricao && (
              <p
                className={`text-on-surface-variant dark:text-[#cbc4d2] line-clamp-1 ${
                  tvLarge ? 'text-sm xl:text-base' : 'text-xs'
                }`}
              >
                {atividade.descricao}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span
                className={`inline-flex items-center rounded font-bold ${TIPO_PILL[atividade.tipo]} ${
                  tvLarge ? 'px-2.5 py-0.5 text-xs xl:text-sm' : 'px-2 py-0.5 text-[10px]'
                }`}
              >
                {TIPO_LABELS[atividade.tipo]}
              </span>

              {showResponsavel && (
                <span
                  className={`text-outline dark:text-[#cbc4d2]/80 truncate ${
                    tvLarge ? 'text-xs xl:text-sm' : 'text-[11px]'
                  }`}
                >
                  {atividade.responsavel.nome}
                </span>
              )}

              {(atividade.escopo === 'EQUIPE' || participantes.length > 0) && (
                <span
                  title={
                    participantes.length > 0
                      ? `Alocados: ${participantes.map((p) => p.usuario.nome).join(', ')}`
                      : 'Atividade de Equipe'
                  }
                  className={`inline-flex items-center gap-1 rounded bg-surface-container dark:bg-[#2b2930] text-on-surface-variant dark:text-[#cbc4d2] font-medium ${
                    tvLarge ? 'px-2 py-0.5 text-xs' : 'px-1.5 py-0.5 text-[10px]'
                  }`}
                >
                  <Users className="h-3 w-3 shrink-0" />
                  {participantes.length > 0
                    ? `+${participantes.length} alocado${participantes.length > 1 ? 's' : ''}`
                    : 'Equipe'}
                </span>
              )}
            </div>
          </div>
        </div>

        {!isReadOnly && (
          <button
            onClick={() => onEdit(atividade)}
            title="Editar atividade"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-on-surface-variant dark:text-[#cbc4d2] hover:text-primary dark:hover:text-inverse-primary hover:bg-surface-container dark:hover:bg-[#2b2930] transition shrink-0 cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* COLUNA 2 — LINKS (oculta no Modo TV / Telão, pois não há interação com links na TV) */}
      {!tvLarge && (
        <div className="flex flex-col justify-center gap-1.5">
          <span className="lg:hidden text-[10px] font-bold uppercase tracking-wider text-outline">
            Links
          </span>

          {isArtiaError ? (
            <div
              title={atividade.artiaSyncError ?? undefined}
              className="inline-flex items-center gap-1.5 font-semibold text-error dark:text-[#ffb4ab] text-xs"
            >
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>Falha na sincronia Artia</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 font-medium text-primary dark:text-inverse-primary text-xs">
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              {atividade.linkGlpi ? (
                <a
                  href={atividade.linkGlpi}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={atividade.linkGlpi}
                  className="inline-flex items-center gap-1 hover:underline underline-offset-2"
                >
                  <span>GLPI</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : (
                <span className="text-outline font-normal">GLPI —</span>
              )}

              {aplicaArtia && (
                <>
                  <span className="text-outline-variant dark:text-[#494551]">•</span>
                  {atividade.linkArtia ? (
                    <a
                      href={atividade.linkArtia}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={atividade.linkArtia}
                      className="inline-flex items-center gap-1 hover:underline underline-offset-2"
                    >
                      <span>Artia</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : (
                    <span className="text-outline font-normal">Artia —</span>
                  )}
                </>
              )}
            </div>
          )}

          {/* Linha inferior da coluna de links: Commit (PROJETO) ou GLPI/Artia em caso de erro */}
          <div className="flex flex-wrap items-center gap-2">
            {aplicaCommit &&
              (atividade.linkCommit ? (
                <a
                  href={atividade.linkCommit}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={atividade.linkCommit}
                  className="inline-flex items-center gap-1 font-mono text-outline dark:text-[#cbc4d2] hover:text-primary dark:hover:text-inverse-primary transition text-[11px]"
                >
                  <GitCommit className="h-3.5 w-3.5" />
                  <span>Commit vinculado</span>
                </a>
              ) : (
                <span className="inline-flex items-center gap-1 rounded font-bold bg-tertiary-container/30 dark:bg-tertiary/30 text-tertiary dark:text-tertiary-fixed px-2 py-0.5 text-[10px]">
                  <Clock className="h-3 w-3" />
                  Commit Pendente
                </span>
              ))}

            {isArtiaError && atividade.linkGlpi && (
              <a
                href={atividade.linkGlpi}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-medium text-primary dark:text-inverse-primary hover:underline"
              >
                GLPI
              </a>
            )}
            {isArtiaError && atividade.linkArtia && (
              <a
                href={atividade.linkArtia}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-medium text-primary dark:text-inverse-primary hover:underline"
              >
                Artia
              </a>
            )}
          </div>
        </div>
      )}

      {/* COLUNA 3 — STATUS, AMBIENTE E SINCRONIA */}
      <div className={`flex flex-col justify-center ${tvLarge ? 'gap-2' : 'gap-1.5'}`}>
        <span className="lg:hidden text-[10px] font-bold uppercase tracking-wider text-outline">
          Status
        </span>

        <div className="flex flex-wrap items-center gap-2">
          {isArtiaOnly && canChangeArtiaStatus ? (
            <label
              title={
                artiaReadOnly
                  ? 'Modo somente leitura ativo (ARTIA_READ_ONLY=true)'
                  : 'Alterar status desta atividade diretamente no Artia'
              }
              className={`inline-flex items-center gap-1.5 rounded-full font-bold ${statusTheme.pillBg} ${statusTheme.pillText} px-2.5 py-1 text-xs transition ${
                artiaReadOnly || isUpdatingStatus ? 'opacity-70' : 'hover:opacity-90'
              }`}
            >
              {isUpdatingStatus ? (
                <RefreshCw className="h-3 w-3 animate-spin shrink-0" />
              ) : (
                <span className={`rounded-full shrink-0 ${statusTheme.dotColor} h-1.5 w-1.5`} />
              )}
              <select
                aria-label={`Alterar status no Artia de ${atividade.titulo}`}
                value={artiaStatusPresente ? String(atividade.artiaCustomStatusId) : ''}
                disabled={isUpdatingStatus || artiaReadOnly}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  if (Number.isInteger(id) && id > 0) {
                    onChangeArtiaStatus?.(atividade, id);
                  }
                }}
                className="bg-transparent font-bold text-current focus:outline-none cursor-pointer disabled:cursor-not-allowed max-w-[185px] truncate [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#1d1b20] dark:[&>option]:text-[#e6e0e9]"
              >
                {!artiaStatusPresente && (
                  <option value="" disabled>
                    {atividade.artiaStatusName || STATUS_LABELS[atividade.status]}
                  </option>
                )}
                {artiaStatuses.map((st) => (
                  <option key={st.id} value={String(st.id)}>
                    {st.statusName}
                    {st.closesActivity ? ' (encerra)' : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : canChangeLocalStatus ? (
            <label
              title={
                atividade.linkArtia
                  ? 'Alterar status (reflete automaticamente no Artia)'
                  : 'Alterar status da atividade'
              }
              className={`inline-flex items-center gap-1.5 rounded-full font-bold ${statusTheme.pillBg} ${statusTheme.pillText} px-2.5 py-1 text-xs transition ${
                isUpdatingStatus ? 'opacity-70' : 'hover:opacity-90'
              }`}
            >
              {isUpdatingStatus ? (
                <RefreshCw className="h-3 w-3 animate-spin shrink-0" />
              ) : (
                <span className={`rounded-full shrink-0 ${statusTheme.dotColor} h-1.5 w-1.5`} />
              )}
              <select
                aria-label={`Alterar status de ${atividade.titulo}`}
                value={atividade.status}
                disabled={isUpdatingStatus}
                onChange={(e) =>
                  onChangeLocalStatus?.(atividade, e.target.value as StatusAtividade)
                }
                className="bg-transparent font-bold text-current focus:outline-none cursor-pointer disabled:cursor-not-allowed max-w-[185px] truncate [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#1d1b20] dark:[&>option]:text-[#e6e0e9]"
              >
                {(Object.keys(STATUS_LABELS) as StatusAtividade[]).map((key) => (
                  <option key={key} value={key}>
                    {STATUS_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full font-bold ${statusTheme.pillBg} ${statusTheme.pillText} ${
                tvLarge ? 'px-3.5 py-1 text-sm xl:text-base' : 'px-2.5 py-1 text-xs'
              }`}
            >
              <span
                className={`rounded-full ${statusTheme.dotColor} ${
                  tvLarge ? 'h-2 w-2' : 'h-1.5 w-1.5'
                }`}
              />
              {STATUS_LABELS[atividade.status]}
            </span>
          )}

          {atividade.ambiente && (
            <span
              className={`inline-flex items-center rounded font-medium ${
                atividade.ambiente === 'PRODUCAO'
                  ? 'bg-primary/15 dark:bg-primary/35 text-primary dark:text-inverse-primary'
                  : 'bg-surface-container-highest dark:bg-[#2b2930] text-on-surface-variant dark:text-[#cbc4d2]'
              } ${tvLarge ? 'px-2.5 py-1 text-xs xl:text-sm' : 'px-2 py-0.5 text-[10px]'}`}
            >
              {AMBIENTE_LABELS[atividade.ambiente]}
            </span>
          )}

          {!isReadOnly && isArtiaError && atividade.linkArtia && (
            <button
              onClick={() => onSyncArtia(atividade)}
              disabled={isSyncing}
              title="Sincronizar novamente com o Artia"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-primary text-on-primary hover:opacity-90 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
              Sincronizar
            </button>
          )}
        </div>

        {/* Indicadores discretos de sincronia dupla (Painel), commit pendente (TV) e estado Artia */}
        <div
          className={`flex flex-wrap items-center gap-2 ${
            tvLarge ? 'text-xs xl:text-sm' : 'text-[11px]'
          }`}
        >
          {tvLarge && aplicaCommit && !atividade.linkCommit && (
            <span className="inline-flex items-center gap-1 rounded font-bold bg-tertiary-container/30 dark:bg-tertiary/30 text-tertiary dark:text-tertiary-fixed px-2.5 py-0.5 text-xs xl:text-sm">
              <Clock className="h-3.5 w-3.5" />
              Commit Pendente
            </span>
          )}

          {tvLarge && isArtiaError && (
            <span className="inline-flex items-center gap-1 font-semibold text-error dark:text-[#ffb4ab]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              Falha Artia
            </span>
          )}

          {atividade.tipo === 'PAINEL' && (
            <span
              className={`inline-flex items-center gap-1 font-medium ${
                painelDuplaOk
                  ? 'text-primary dark:text-inverse-primary'
                  : 'text-tertiary dark:text-tertiary-fixed'
              }`}
            >
              {painelDuplaOk ? (
                <CheckCircle2 className={tvLarge ? 'h-4 w-4' : 'h-3 w-3'} />
              ) : (
                <AlertCircle className={tvLarge ? 'h-4 w-4' : 'h-3 w-3'} />
              )}
              <span>
                Artia {atividade.syncArtiaAtualizado ? 'OK' : 'Pend.'} • GLPI{' '}
                {atividade.syncGlpiAtualizado ? 'OK' : 'Pend.'}
              </span>
            </span>
          )}

          {!isArtiaOnly && canChangeArtiaStatus && (
            <label
              title={
                artiaReadOnly
                  ? 'Modo somente leitura ativo (ARTIA_READ_ONLY=true)'
                  : 'Definir status exato no Artia'
              }
              className="inline-flex items-center gap-1 text-[11px] text-on-surface-variant dark:text-[#cbc4d2]"
            >
              <span className="text-outline">Artia:</span>
              <select
                aria-label={`Status exato no Artia de ${atividade.titulo}`}
                value={artiaStatusPresente ? String(atividade.artiaCustomStatusId) : ''}
                disabled={isUpdatingStatus || artiaReadOnly}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  if (Number.isInteger(id) && id > 0) {
                    onChangeArtiaStatus?.(atividade, id);
                  }
                }}
                className="bg-surface-container dark:bg-[#2b2930] text-on-surface dark:text-[#e6e0e9] rounded px-1.5 py-0.5 text-[11px] font-medium focus:outline-none focus:ring-1 focus:ring-primary/40 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed max-w-[160px] truncate"
              >
                {!artiaStatusPresente && (
                  <option value="" disabled>
                    {atividade.artiaStatusName || 'Alterar no Artia...'}
                  </option>
                )}
                {artiaStatuses.map((st) => (
                  <option key={st.id} value={String(st.id)}>
                    {st.statusName}
                    {st.closesActivity ? ' (encerra)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          {!isArtiaError &&
            atividade.artiaSyncStatus !== 'NAO_APLICAVEL' && (
              <div className="inline-flex items-center gap-1.5 text-outline dark:text-[#cbc4d2]/75">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <span>Artia {atividade.artiaSyncStatus.toLowerCase()}</span>
                {!isReadOnly && atividade.linkArtia && (
                  <button
                    onClick={() => onSyncArtia(atividade)}
                    disabled={isSyncing}
                    title="Reenviar atualização para o Artia"
                    className="p-0.5 rounded hover:bg-surface-container dark:hover:bg-[#2b2930] hover:text-primary transition cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`}
                    />
                  </button>
                )}
              </div>
            )}
        </div>
      </div>

      {/* COLUNA 4 — ÚLTIMA ALTERAÇÃO, APONTAMENTO DE HORAS E LOGS */}
      <div className="flex items-center justify-between lg:justify-end gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <UserAvatar
            nome={atividade.ultimaAtualizacaoPor.nome}
            fotoPerfilUrl={atividade.ultimaAtualizacaoPor.fotoPerfilUrl}
            className={tvLarge ? 'h-9 w-9 text-xs' : 'h-7 w-7 text-[10px]'}
          />
          <div className="lg:text-right min-w-0">
            <span className="lg:hidden block text-[10px] font-bold uppercase tracking-wider text-outline mb-0.5">
              Última Alteração
            </span>
            <div
              className={`font-semibold text-on-surface dark:text-[#e6e0e9] truncate ${
                tvLarge ? 'text-sm xl:text-base' : 'text-xs'
              }`}
            >
              {atividade.ultimaAtualizacaoPor.nome}
            </div>
            <div
              className={`text-outline dark:text-[#cbc4d2]/80 tabular-nums ${
                tvLarge ? 'text-xs xl:text-sm' : 'text-[10px]'
              }`}
            >
              {formatDateTime(atividade.ultimaAtualizacaoEm)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {canLogHours && onLogHours && (
            <button
              onClick={() => onLogHours(atividade)}
              title="Apontar horas, comentar ou alterar status no Artia"
              className="p-2 rounded-lg hover:bg-surface-container dark:hover:bg-[#2b2930] text-on-surface-variant dark:text-[#cbc4d2] hover:text-primary dark:hover:text-inverse-primary transition cursor-pointer"
            >
              <Clock className="h-4 w-4" />
            </button>
          )}

          {!isReadOnly && perfil === 'TECH_LEAD' && onViewLogs && (
            <button
              onClick={() => onViewLogs(atividade)}
              title="Ver Logs de Auditoria"
              className="p-2 rounded-lg hover:bg-surface-container dark:hover:bg-[#2b2930] text-on-surface-variant dark:text-[#cbc4d2] hover:text-primary dark:hover:text-inverse-primary transition cursor-pointer"
            >
              <History className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
