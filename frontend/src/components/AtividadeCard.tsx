import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Clock,
  Edit3,
  ExternalLink,
  GitCommit,
  MessageSquare,
  RefreshCw,
  Users,
} from 'lucide-react';
import {
  ArtiaCustomStatusDef,
  Atividade,
  avaliarPrazoAtividade,
  Perfil,
  STATUS_LABELS,
  StatusAtividade,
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
  readonly onComment?: (atividade: Atividade) => void;
  readonly onLogHours?: (atividade: Atividade) => void;
  readonly onViewLogs?: (atividade: Atividade) => void;
}

export const ATIVIDADES_GRID_COLS = 'flex items-center justify-between';
export const ATIVIDADES_GRID_COLS_TV = 'flex items-center justify-between';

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
    pillBg: 'bg-surface-container dark:bg-[#203342]',
    pillText: 'text-primary dark:text-inverse-primary',
    ringColor: 'border-primary dark:border-inverse-primary',
    dotColor: 'bg-primary dark:bg-inverse-primary',
  },
  ANDAMENTO: {
    pillBg: 'bg-emerald-500/12 dark:bg-emerald-500/15',
    pillText: 'text-emerald-700 dark:text-emerald-300',
    ringColor: 'border-emerald-600 dark:border-emerald-400',
    dotColor: 'bg-emerald-600 dark:bg-emerald-400',
  },
  ESPERA: {
    pillBg: 'bg-amber-500/14 dark:bg-amber-500/15',
    pillText: 'text-amber-800 dark:text-amber-300',
    ringColor: 'border-amber-600 dark:border-amber-400',
    dotColor: 'bg-amber-500 dark:bg-amber-400',
  },
  CONCLUIDO: {
    pillBg: 'bg-surface-container-highest dark:bg-[#203342]',
    pillText: 'text-on-surface-variant dark:text-[#9AB3C4]',
    ringColor: 'border-secondary dark:border-[#9AB3C4]',
    dotColor: 'bg-secondary dark:bg-[#9AB3C4]',
  },
};

const STATUS_SHORT: Record<StatusAtividade, string> = {
  PROCESSO_VALIDACAO: 'Validação',
  ANDAMENTO: 'Andamento',
  ESPERA: 'Espera',
  CONCLUIDO: 'Concluído',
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
  onComment,
  onLogHours,
}) => {
  const isArtiaOnly = atividade.id.startsWith('artia:');
  const isReadOnly = readOnly || perfil === 'TV';
  const canComment = Boolean(
    perfil !== 'TV' && atividade.linkArtia && onComment
  );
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
  const participantes = atividade.participantes ?? [];
  const isSyncing = syncingId === atividade.id;
  const isArtiaError = atividade.artiaSyncStatus === 'ERRO';
  const statusTheme = STATUS_VISUAL[atividade.status];
  const prazo = avaliarPrazoAtividade(atividade.prazoEstimado, atividade.status);
  const emAtraso = prazo.situacao === 'ATRASADA';
  const venceHoje = prazo.situacao === 'VENCE_HOJE';

  return (
    <div
      className={`group flex flex-wrap md:flex-nowrap items-center justify-between gap-3 rounded-xl bg-white dark:bg-[#15232F] border transition-all ${
        tvLarge ? 'px-6 py-4' : 'px-4 py-3.5'
      } ${
        emAtraso
          ? 'border-outline-variant/40 dark:border-[#2C4457]/60 border-l-[3px] border-l-rose-400/65 dark:border-l-rose-300/55 hover:border-outline-variant dark:hover:border-[#5A778E]/70'
          : isArtiaError
          ? 'border-error/50 dark:border-error/60'
          : 'border-outline-variant/40 dark:border-[#2C4457]/60 hover:border-outline-variant dark:hover:border-[#5A778E]/70'
      }`}
    >
      {/* Esquerda: Avatar + Título + Prazo + Dono da atividade */}
      <div className={`flex items-center min-w-0 flex-1 ${tvLarge ? 'gap-4' : 'gap-3'}`}>
        <UserAvatar
          nome={atividade.responsavel.nome}
          fotoPerfilUrl={atividade.responsavel.fotoPerfilUrl}
          className={tvLarge ? 'h-11 w-11 text-sm shrink-0' : 'h-9 w-9 text-xs shrink-0'}
        />

        <div className="min-w-0 space-y-1">
          <h3
            className={`font-bold text-on-surface dark:text-[#F0F5F8] leading-snug ${
              tvLarge ? 'text-lg xl:text-xl' : 'text-sm'
            }`}
          >
            {atividade.titulo}
          </h3>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {emAtraso && (
              <span
                className={`inline-flex items-center gap-1 rounded-full bg-rose-500/[0.09] dark:bg-rose-400/12 text-rose-700/90 dark:text-rose-200/90 font-medium ${
                  tvLarge ? 'px-2.5 py-0.5 text-xs xl:text-sm' : 'px-2 py-0.5 text-[11px]'
                }`}
              >
                <AlertTriangle className={tvLarge ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
                Em atraso ({prazo.diasAtraso} {prazo.diasAtraso === 1 ? 'dia' : 'dias'})
                {prazo.dataFormatada ? ` • ${prazo.dataFormatada}` : ''}
              </span>
            )}

            {venceHoje && (
              <span
                className={`inline-flex items-center gap-1 rounded-full bg-amber-500/14 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 font-medium ${
                  tvLarge ? 'px-2.5 py-0.5 text-xs xl:text-sm' : 'px-2 py-0.5 text-[11px]'
                }`}
              >
                <Calendar className={tvLarge ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
                Vence hoje • {prazo.dataFormatada}
              </span>
            )}

            {prazo.situacao === 'NO_PRAZO' && prazo.dataFormatada && (
              <span
                className={`inline-flex items-center gap-1 rounded-full bg-emerald-500/12 dark:bg-emerald-500/14 text-emerald-700 dark:text-emerald-300 font-medium ${
                  tvLarge ? 'px-2.5 py-0.5 text-xs xl:text-sm' : 'px-2 py-0.5 text-[11px]'
                }`}
              >
                <Calendar className={tvLarge ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
                Prazo: {prazo.dataFormatada}
              </span>
            )}

            <span
              className={`text-on-surface-variant dark:text-[#9AB3C4] truncate ${
                tvLarge ? 'text-xs xl:text-sm' : 'text-xs'
              }`}
            >
              {atividade.responsavel.nome}
            </span>

            {(atividade.escopo === 'EQUIPE' || participantes.length > 0) && (
              <span
                title={
                  participantes.length > 0
                    ? `Alocados: ${participantes.map((p) => p.usuario.nome).join(', ')}`
                    : 'Atividade de Equipe'
                }
                className="inline-flex items-center gap-1 rounded-full bg-surface-container dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4] px-2 py-0.5 text-[11px] font-medium"
              >
                <Users className="h-3 w-3 shrink-0" />
                {participantes.length > 0 ? `+${participantes.length}` : 'Equipe'}
              </span>
            )}

            {isArtiaError && (
              <span
                title={atividade.artiaSyncError ?? undefined}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-error dark:text-[#F28D6E]"
              >
                <AlertCircle className="h-3 w-3 shrink-0" />
                Falha Artia
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Direita: Links diretos + Status + Apontar horas + Editar */}
      <div className="flex flex-wrap items-center gap-2.5 shrink-0 text-xs">
        {!tvLarge && (
          <div className="flex items-center gap-2.5 text-primary dark:text-inverse-primary font-semibold">
            {atividade.linkArtia && (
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
            )}

            {atividade.linkGlpi && (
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
            )}

            {atividade.linkCommit && (
              <a
                href={atividade.linkCommit}
                target="_blank"
                rel="noopener noreferrer"
                title={atividade.linkCommit}
                className="inline-flex items-center gap-1 text-on-surface-variant dark:text-[#9AB3C4] hover:text-primary dark:hover:text-inverse-primary"
              >
                <GitCommit className="h-3.5 w-3.5" />
                <span>Commit</span>
              </a>
            )}
          </div>
        )}

        {/* Status (editável inline quando permitido) */}
        {isArtiaOnly && canChangeArtiaStatus ? (
          <label
            title={
              artiaReadOnly
                ? 'Modo somente leitura ativo (ARTIA_READ_ONLY=true)'
                : 'Alterar status desta atividade no Artia'
            }
            className={`inline-flex items-center gap-1.5 rounded-full font-semibold ${statusTheme.pillBg} ${statusTheme.pillText} px-2.5 py-1 text-xs transition ${
              artiaReadOnly || isUpdatingStatus ? 'opacity-75' : 'hover:opacity-90'
            }`}
          >
            {isUpdatingStatus && <RefreshCw className="h-3 w-3 animate-spin shrink-0" />}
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
              className="bg-transparent font-semibold text-current focus:outline-none cursor-pointer disabled:cursor-not-allowed max-w-[155px] truncate [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#15232F] dark:[&>option]:text-[#F0F5F8]"
            >
              {!artiaStatusPresente && (
                <option value="" disabled>
                  {atividade.artiaStatusName || STATUS_SHORT[atividade.status]}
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
            title="Alterar status da atividade"
            className={`inline-flex items-center gap-1.5 rounded-full font-semibold ${statusTheme.pillBg} ${statusTheme.pillText} px-2.5 py-1 text-xs transition ${
              isUpdatingStatus ? 'opacity-75' : 'hover:opacity-90'
            }`}
          >
            {isUpdatingStatus && <RefreshCw className="h-3 w-3 animate-spin shrink-0" />}
            <select
              aria-label={`Alterar status de ${atividade.titulo}`}
              value={atividade.status}
              disabled={isUpdatingStatus}
              onChange={(e) =>
                onChangeLocalStatus?.(atividade, e.target.value as StatusAtividade)
              }
              className="bg-transparent font-semibold text-current focus:outline-none cursor-pointer disabled:cursor-not-allowed max-w-[155px] truncate [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#15232F] dark:[&>option]:text-[#F0F5F8]"
            >
              {(Object.keys(STATUS_LABELS) as StatusAtividade[]).map((key) => (
                <option key={key} value={key}>
                  {STATUS_SHORT[key]}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full font-semibold ${statusTheme.pillBg} ${statusTheme.pillText} ${
              tvLarge ? 'px-3.5 py-1 text-sm xl:text-base' : 'px-2.5 py-1 text-xs'
            }`}
          >
            {STATUS_SHORT[atividade.status]}
          </span>
        )}

        {/* Ação direta para comentários na atividade (sem apontar horas) */}
        {canComment && onComment && !tvLarge && (
          <button
            type="button"
            onClick={() => onComment(atividade)}
            title="Ver e adicionar comentários nesta atividade no Artia"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] font-medium transition cursor-pointer"
          >
            <MessageSquare className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
            <span>Comentar</span>
          </button>
        )}

        {/* Ação direta para apontamento de horas */}
        {canLogHours && onLogHours && !tvLarge && (
          <button
            type="button"
            onClick={() => onLogHours(atividade)}
            title="Apontar horas nesta atividade"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] font-medium transition cursor-pointer"
          >
            <Clock className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
            <span>Apontar</span>
          </button>
        )}

        {!isReadOnly && isArtiaError && atividade.linkArtia && (
          <button
            type="button"
            onClick={() => onSyncArtia(atividade)}
            disabled={isSyncing}
            title="Sincronizar novamente com o Artia"
            className="p-1.5 rounded-lg bg-surface-container dark:bg-[#203342] hover:text-primary transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          </button>
        )}

        {!isReadOnly && (
          <button
            type="button"
            onClick={() => onEdit(atividade)}
            title="Editar atividade"
            className="p-1.5 rounded-lg text-on-surface-variant dark:text-[#9AB3C4] hover:text-primary dark:hover:text-inverse-primary hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer"
          >
            <Edit3 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
