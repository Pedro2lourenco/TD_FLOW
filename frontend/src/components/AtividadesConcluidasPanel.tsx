import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Folder,
  MessageSquare,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  ArtiaCompletedActivity,
  ArtiaContextResult,
  Atividade,
  Usuario,
} from '../types';
import { UserAvatar } from './UserAvatar';

export interface AtividadesConcluidasPanelProps {
  readonly usuarioAtual: Usuario;
  readonly artiaContexto: ArtiaContextResult | null;
  readonly buscaExterna?: string;
  readonly filtroResponsavelId?: string;
  readonly realtimeVersion: number;
  readonly updatingStatusId: string | null;
  readonly onTotalCountChange?: (total: number) => void;
  readonly onChangeArtiaStatus: (atividade: Atividade, customStatusId: number) => void;
  readonly onOpenApontamentos: (atividade: Atividade) => void;
  readonly onOpenComentarios: (atividade: Atividade) => void;
}

const PAGE_SIZE = 10;

function formatDataBr(iso: string | null): string | null {
  if (!iso) return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function completedParaAtividade(
  item: ArtiaCompletedActivity,
  fallbackNome: string,
  fallbackPerfil: Usuario['perfil']
): Atividade {
  const respNome = item.responsavelArtia || fallbackNome;
  const resp: Usuario = {
    id: `artia-user:${respNome}`,
    nome: respNome,
    perfil: fallbackPerfil,
    fotoPerfilUrl: null,
  };
  const agora = item.dataConclusao ? `${item.dataConclusao}T12:00:00.000Z` : new Date().toISOString();
  const descParts = [
    item.pasta ? `Pasta: ${item.pasta}` : null,
    `Artia: ${item.statusArtia}`,
    item.dataConclusao ? `Concluída em: ${formatDataBr(item.dataConclusao)}` : null,
    item.esforcoReal ? `${item.esforcoReal.toFixed(1)}h` : null,
  ].filter(Boolean);

  return {
    id: `artia:${item.artiaActivityId}`,
    titulo: item.titulo,
    descricao: descParts.join(' • '),
    tipo: 'TRANSFORMACAO_DIGITAL',
    status: 'CONCLUIDO',
    ambiente: null,
    linkArtia: item.linkArtia,
    linkGlpi: item.linkGlpi,
    linkCommit: null,
    syncArtiaAtualizado: true,
    syncGlpiAtualizado: Boolean(item.linkGlpi),
    artiaSyncStatus: 'SINCRONIZADO',
    artiaLastSyncAt: agora,
    artiaSyncError: null,
    artiaFolderId: item.folderId,
    artiaCustomStatusId: item.customStatusId ?? null,
    artiaStatusName: item.statusArtia,
    prazoEstimado: item.prazoEstimado ?? null,
    responsavelId: resp.id,
    ultimaAtualizacaoPorId: resp.id,
    ultimaAtualizacaoEm: agora,
    criadoEm: agora,
    atualizadoEm: agora,
    responsavel: resp,
    ultimaAtualizacaoPor: resp,
  };
}

export const AtividadesConcluidasPanel: React.FC<AtividadesConcluidasPanelProps> = ({
  usuarioAtual,
  artiaContexto,
  buscaExterna = '',
  filtroResponsavelId = '',
  realtimeVersion,
  updatingStatusId,
  onTotalCountChange,
  onChangeArtiaStatus,
  onOpenApontamentos,
  onOpenComentarios,
}) => {
  const isTechLead = usuarioAtual.perfil === 'TECH_LEAD';
  const artiaStatuses = artiaContexto?.customStatuses ?? [];
  const artiaReadOnly = Boolean(artiaContexto?.readOnly);

  const [itens, setItens] = useState<ArtiaCompletedActivity[]>([]);
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [buscaLocal, setBuscaLocal] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');

  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const termoCombinado = (buscaLocal || buscaExterna).trim();
  const usuarioIdFiltro =
    isTechLead && filtroResponsavelId && !filtroResponsavelId.startsWith('artia-user:')
      ? filtroResponsavelId
      : '';

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setBuscaAplicada(termoCombinado);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [termoCombinado]);

  useEffect(() => {
    setPage(1);
  }, [usuarioIdFiltro]);

  const carregar = useCallback(
    async (paginaAlvo: number, forceRefresh = false) => {
      setLoading(true);
      setErro(null);
      try {
        const res = await api.listarConcluidasArtia({
          page: paginaAlvo,
          pageSize: PAGE_SIZE,
          busca: buscaAplicada || undefined,
          usuarioId: usuarioIdFiltro || undefined,
          forceRefresh,
        });
        setItens(res.atividades);
        setPage(res.page);
        setTotalCount(res.totalCount);
        setTotalPages(res.totalPages);
        if (!buscaAplicada && !usuarioIdFiltro) {
          onTotalCountChange?.(res.totalCount);
        }
      } catch (err) {
        setErro(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível carregar as atividades concluídas do Artia.'
        );
      } finally {
        setLoading(false);
      }
    },
    [buscaAplicada, usuarioIdFiltro, onTotalCountChange]
  );

  useEffect(() => {
    void carregar(page, realtimeVersion > 0);
  }, [carregar, page, realtimeVersion]);

  const inicioIntervalo = totalCount === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const fimIntervalo = Math.min(page * PAGE_SIZE, totalCount);

  return (
    <section className="space-y-3">
      {/* Cabeçalho compacto da seção Concluído */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-2 rounded-full font-bold bg-surface-container-highest dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4] px-2.5 py-1 text-xs">
            <span className="h-1.5 w-1.5 rounded-full bg-secondary dark:bg-[#9AB3C4]" />
            Concluído
          </span>
          <span className="text-xs text-outline font-medium tabular-nums">
            {totalCount > 0
              ? `Exibindo ${inicioIntervalo}–${fimIntervalo} de ${totalCount} (por data de conclusão)`
              : loading
                ? 'Consultando no Artia...'
                : '0 atividades concluídas'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-56 sm:w-64">
            <Search className="h-3.5 w-3.5 text-outline absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              maxLength={120}
              value={buscaLocal}
              onChange={(e) => setBuscaLocal(e.target.value)}
              placeholder="Buscar concluídas..."
              className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-surface-container dark:bg-[#203342] text-xs text-on-surface dark:text-[#F0F5F8] placeholder:text-outline border-none focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            {buscaLocal && (
              <button
                type="button"
                onClick={() => setBuscaLocal('')}
                aria-label="Limpar busca"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-outline hover:text-on-surface dark:hover:text-[#F0F5F8] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void carregar(page, true)}
            title="Atualizar atividades concluídas"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] text-xs font-medium transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Atualizar</span>
          </button>
        </div>
      </div>

      {erro && (
        <div className="flex items-start justify-between gap-2 rounded-xl bg-error-container dark:bg-[#6E1C07]/35 border border-error/30 p-3.5 text-xs font-medium text-on-error-container dark:text-[#FAD4C8]">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{erro}</span>
          </div>
          <button
            type="button"
            onClick={() => setErro(null)}
            className="cursor-pointer hover:opacity-75"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Lista 10 em 10 */}
      {loading && itens.length === 0 ? (
        <div className="py-14 text-center text-sm text-outline">
          Consultando atividades concluídas no Artia...
        </div>
      ) : itens.length === 0 ? (
        <div className="bg-surface-container-lowest dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 py-14 text-center space-y-1.5">
          <p className="text-sm font-semibold text-on-surface dark:text-[#F0F5F8]">
            Nenhuma atividade concluída encontrada.
          </p>
          <p className="text-xs text-outline">
            Ajuste a busca ou tente atualizar a consulta ao Artia.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {itens.map((item) => {
            const atividade = completedParaAtividade(
              item,
              usuarioAtual.nome,
              usuarioAtual.perfil
            );
            const isUpdating = updatingStatusId === atividade.id;
            const statusPresente = Boolean(
              item.customStatusId && artiaStatuses.some((s) => s.id === item.customStatusId)
            );
            const dataConclusaoBr = formatDataBr(item.dataConclusao);

            return (
              <div
                key={item.artiaActivityId}
                className="flex flex-wrap md:flex-nowrap items-center justify-between gap-3 rounded-xl bg-white dark:bg-[#15232F] border border-outline-variant/40 dark:border-[#2C4457]/60 hover:border-outline-variant dark:hover:border-[#5A778E]/70 px-4 py-3.5 transition-all"
              >
                {/* Esquerda: Avatar + Título + Data de conclusão + Pasta + Responsável + Horas */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <UserAvatar
                    nome={atividade.responsavel.nome}
                    className="h-9 w-9 text-xs shrink-0"
                  />

                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm font-bold text-on-surface dark:text-[#F0F5F8] leading-snug">
                      {item.titulo}
                    </h3>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[11px] font-semibold">
                        <Calendar className="h-3 w-3 shrink-0" />
                        {dataConclusaoBr
                          ? `Concluída em ${dataConclusaoBr}`
                          : 'Sem data de conclusão'}
                      </span>

                      <span className="text-on-surface-variant dark:text-[#9AB3C4] truncate">
                        {atividade.responsavel.nome}
                      </span>

                      {item.pasta && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-surface-container dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4] px-2 py-0.5 text-[11px] font-medium max-w-[220px] truncate">
                          <Folder className="h-3 w-3 shrink-0" />
                          <span className="truncate">{item.pasta}</span>
                        </span>
                      )}

                      {typeof item.esforcoReal === 'number' && item.esforcoReal > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary dark:text-inverse-primary tabular-nums">
                          <Clock className="h-3 w-3 shrink-0" />
                          {item.esforcoReal.toFixed(2)}h
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Direita: Links + Alterar status + Comentar + Apontamentos */}
                <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                  <div className="flex items-center gap-2.5 text-primary dark:text-inverse-primary font-semibold">
                    <a
                      href={item.linkArtia}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={item.linkArtia}
                      className="inline-flex items-center gap-1 hover:underline underline-offset-2"
                    >
                      <span>Artia</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    {item.linkGlpi && (
                      <a
                        href={item.linkGlpi}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={item.linkGlpi}
                        className="inline-flex items-center gap-1 hover:underline underline-offset-2"
                      >
                        <span>GLPI</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>

                  {/* Alterar status da atividade no Artia */}
                  {artiaStatuses.length > 0 ? (
                    <label
                      title={
                        artiaReadOnly
                          ? 'Modo somente leitura ativo (ARTIA_READ_ONLY=true)'
                          : 'Alterar status desta atividade no Artia'
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full font-semibold bg-surface-container-highest dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4] px-2.5 py-1 text-xs transition ${
                        artiaReadOnly || isUpdating ? 'opacity-75' : 'hover:opacity-90'
                      }`}
                    >
                      {isUpdating && <RefreshCw className="h-3 w-3 animate-spin shrink-0" />}
                      <select
                        aria-label={`Alterar status no Artia de ${item.titulo}`}
                        value={statusPresente ? String(item.customStatusId) : ''}
                        disabled={isUpdating || artiaReadOnly}
                        onChange={(e) => {
                          const id = Number(e.target.value);
                          if (Number.isInteger(id) && id > 0) {
                            onChangeArtiaStatus(atividade, id);
                          }
                        }}
                        className="bg-transparent font-semibold text-current focus:outline-none cursor-pointer disabled:cursor-not-allowed max-w-[155px] truncate [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#15232F] dark:[&>option]:text-[#F0F5F8]"
                      >
                        {!statusPresente && (
                          <option value="" disabled>
                            {item.statusArtia}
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
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-surface-container-highest dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4] px-2.5 py-1 text-xs font-semibold">
                      {item.statusArtia}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenComentarios(atividade)}
                    title="Ver e adicionar comentários nesta atividade"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] font-medium transition cursor-pointer"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
                    <span>Comentar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenApontamentos(atividade)}
                    title="Ver, editar ou lançar apontamentos de horas desta atividade"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] font-medium transition cursor-pointer"
                  >
                    <Clock className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
                    <span>Apontamentos</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Paginação 10 em 10 */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs text-outline tabular-nums">
            Exibindo {inicioIntervalo}–{fimIntervalo} de {totalCount} atividades concluídas
            (página {page} de {totalPages})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] disabled:opacity-45 cursor-pointer transition"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Anterior
            </button>
            <span className="text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] px-2 tabular-nums">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] disabled:opacity-45 cursor-pointer transition"
            >
              Próxima
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
