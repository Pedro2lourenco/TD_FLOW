import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  ArtiaContextResult,
  ArtiaLiveTimeEntry,
  Usuario,
} from '../types';

export interface MeusApontamentosPanelProps {
  readonly usuarioAtual: Usuario;
  readonly equipe: Usuario[];
  readonly artiaContexto: ArtiaContextResult | null;
  readonly realtimeVersion: number;
  readonly onOpenNovoApontamento: () => void;
  readonly onMutated?: () => void;
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function calcularHoras(inicio: string, fim: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(inicio) || !/^\d{2}:\d{2}$/.test(fim)) return null;
  const [h1, m1] = inicio.split(':').map(Number);
  const [h2, m2] = fim.split(':').map(Number);
  const diff = h2 * 60 + m2 - (h1 * 60 + m1);
  if (diff <= 0 || diff > 24 * 60) return null;
  return Number((diff / 60).toFixed(2));
}

function derivarHoraFim(inicio: string, duration: number): string {
  if (!/^\d{2}:\d{2}$/.test(inicio)) return '10:00';
  const [h, m] = inicio.split(':').map(Number);
  const totalMin = Math.min(23 * 60 + 59, h * 60 + m + Math.round(duration * 60));
  const fh = String(Math.floor(totalMin / 60)).padStart(2, '0');
  const fm = String(totalMin % 60).padStart(2, '0');
  return `${fh}:${fm}`;
}

export const MeusApontamentosPanel: React.FC<MeusApontamentosPanelProps> = ({
  usuarioAtual,
  equipe,
  artiaContexto,
  realtimeVersion,
  onOpenNovoApontamento,
  onMutated,
}) => {
  const isTechLead = usuarioAtual.perfil === 'TECH_LEAD';
  const artiaReadOnly = Boolean(artiaContexto?.readOnly);

  const [apontamentos, setApontamentos] = useState<ArtiaLiveTimeEntry[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalHorasPagina, setTotalHorasPagina] = useState(0);

  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [filtroUsuarioId, setFiltroUsuarioId] = useState('');
  const [buscaTexto, setBuscaTexto] = useState('');

  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Estado de edição inline
  const [editId, setEditId] = useState<string | null>(null);
  const [editData, setEditData] = useState('');
  const [editInicio, setEditInicio] = useState('09:00');
  const [editFim, setEditFim] = useState('10:00');
  const [editTipo, setEditTipo] = useState('Período de Trabalho');
  const [editAutorizadoPor, setEditAutorizadoPor] = useState('');
  const [editJustificativa, setEditJustificativa] = useState('');
  const [editDescricao, setEditDescricao] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Estado de exclusão inline
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const tipoOptions = useMemo(() => {
    const field = artiaContexto?.timeEntryFields.find((f) => {
      const label = normalizeText(f.tableLabel);
      return (label.includes('tipo') && label.includes('apontamento')) || label.includes('periodo');
    });
    return field?.options && field.options.length > 0
      ? field.options
      : ['Período de Trabalho', 'Hora Extra', 'Ausência'];
  }, [artiaContexto]);

  const autorizadorOptions = useMemo(() => {
    const field = artiaContexto?.timeEntryFields.find((f) =>
      normalizeText(f.tableLabel).includes('autorizado')
    );
    return field?.options ?? [];
  }, [artiaContexto]);

  const editEhHoraExtra = /extra/i.test(editTipo);
  const editDuracao = useMemo(
    () => calcularHoras(editInicio, editFim),
    [editInicio, editFim]
  );

  useEffect(() => {
    if (!editEhHoraExtra && editAutorizadoPor) {
      setEditAutorizadoPor('');
    }
  }, [editEhHoraExtra, editAutorizadoPor]);

  const carregar = useCallback(
    async (paginaAlvo: number, silencioso = false) => {
      if ((dataInicio && !dataFim) || (!dataInicio && dataFim)) {
        if (!silencioso) {
          setErro('Informe tanto a data inicial quanto a data final para filtrar por período.');
        }
        return;
      }
      if (!silencioso) {
        setLoading(true);
        setErro(null);
      }
      try {
        const res = await api.listarApontamentosContaArtia({
          page: paginaAlvo,
          dataInicio: dataInicio || undefined,
          dataFim: dataFim || undefined,
          usuarioId: isTechLead && filtroUsuarioId ? filtroUsuarioId : undefined,
        });
        setApontamentos(res.apontamentos);
        setTotalCount(res.totalCount);
        setPage(res.page);
        setTotalPages(res.totalPages);
        setTotalHorasPagina(res.totalHorasPagina);
        if (silencioso) setErro(null);
      } catch (err) {
        if (!silencioso) {
          setErro(
            err instanceof ApiError
              ? err.message
              : 'Não foi possível carregar os apontamentos do Artia.'
          );
        }
      } finally {
        if (!silencioso) setLoading(false);
      }
    },
    [dataInicio, dataFim, isTechLead, filtroUsuarioId]
  );

  useEffect(() => {
    carregar(1, false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        carregar(1, true);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [carregar, realtimeVersion]);

  function iniciarEdicao(entry: ArtiaLiveTimeEntry) {
    setErro(null);
    setAviso(null);
    setConfirmDeleteId(null);
    setEditId(entry.id);
    const ini = entry.startTime && /^\d{2}:\d{2}$/.test(entry.startTime) ? entry.startTime : '09:00';
    const fim =
      entry.endTime && /^\d{2}:\d{2}$/.test(entry.endTime)
        ? entry.endTime
        : derivarHoraFim(ini, entry.duration || 1);
    const tipo = entry.tipoApontamento || tipoOptions[0] || 'Período de Trabalho';
    const ehExtra = /extra/i.test(tipo);

    setEditData(entry.dateAt.slice(0, 10));
    setEditInicio(ini);
    setEditFim(fim);
    setEditTipo(tipo);
    setEditAutorizadoPor(ehExtra ? entry.autorizadoPor ?? '' : '');
    setEditJustificativa(entry.justificativa ?? '');
    setEditDescricao(entry.observation || '');
  }

  async function handleSalvarEdicao(e: React.FormEvent) {
    e.preventDefault();
    if (!editId) return;
    if (editDuracao === null) {
      setErro('A hora de fim deve ser maior que a hora de início.');
      return;
    }

    setSavingEdit(true);
    setErro(null);
    setAviso(null);
    try {
      await api.atualizarApontamentoArtia(editId, {
        dataApontamento: editData,
        horaInicio: editInicio,
        horaFim: editFim,
        horas: editDuracao,
        descricao: editDescricao.trim(),
        tipoApontamento: editTipo,
        autorizadoPor: editEhHoraExtra ? editAutorizadoPor.trim() || null : null,
        justificativa: editJustificativa.trim() || null,
      });
      const atualizadoId = editId;
      setEditId(null);
      await carregar(page);
      onMutated?.();
      setAviso(
        `Apontamento #${atualizadoId} atualizado diretamente no Artia (${editInicio}–${editFim} • ${editDuracao.toFixed(2)}h).`
      );
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar as alterações no Artia.'
      );
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmarExclusao(timeEntryId: string) {
    setDeletingId(timeEntryId);
    setErro(null);
    setAviso(null);
    try {
      await api.apagarApontamentoArtia(timeEntryId);
      if (editId === timeEntryId) setEditId(null);
      setConfirmDeleteId(null);
      await carregar(page);
      onMutated?.();
      setAviso(`Apontamento #${timeEntryId} apagado do Artia com sucesso.`);
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível apagar o apontamento no Artia.'
      );
    } finally {
      setDeletingId(null);
    }
  }

  const filtrados = useMemo(() => {
    const q = buscaTexto.trim().toLowerCase();
    if (!q) return apontamentos;
    return apontamentos.filter(
      (a) =>
        (a.activityTitle ?? '').toLowerCase().includes(q) ||
        a.observation.toLowerCase().includes(q) ||
        (a.registeredByName ?? '').toLowerCase().includes(q) ||
        String(a.activityId).includes(q)
    );
  }, [apontamentos, buscaTexto]);

  const inputClass =
    'w-full px-3 py-2 rounded-lg border border-outline-variant/50 dark:border-[#2C4457] bg-surface-container-low dark:bg-[#1C2D3B] text-xs text-on-surface dark:text-[#F0F5F8] placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/30';

  return (
    <div className="space-y-5">
      {/* Cabeçalho + resumo */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-surface-container-lowest dark:bg-[#15232F] p-5 rounded-2xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-primary dark:text-inverse-primary" />
            <h1 className="text-base font-bold text-on-surface dark:text-[#F0F5F8]">
              {isTechLead ? 'Apontamentos de Horas — Equipe (Artia)' : 'Meus Apontamentos de Horas (Artia)'}
            </h1>
          </div>
          <p className="text-xs text-on-surface-variant dark:text-[#9AB3C4]">
            {totalCount} apontamento{totalCount === 1 ? '' : 's'} encontrado{totalCount === 1 ? '' : 's'} •{' '}
            <strong className="text-primary dark:text-inverse-primary">
              {totalHorasPagina.toFixed(2)}h
            </strong>{' '}
            nesta página (página {page} de {totalPages}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenNovoApontamento}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold shadow-xs transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo Apontamento
          </button>
        </div>
      </div>

      {artiaReadOnly && (
        <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/12 border border-amber-500/35 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
          <span>
            <strong>Modo somente leitura ativo (ARTIA_READ_ONLY=true):</strong> você pode listar seus apontamentos, mas editar e apagar ficam bloqueados até configurar <code>ARTIA_READ_ONLY=false</code>.
          </span>
        </div>
      )}

      {erro && (
        <div className="flex items-start justify-between gap-2 rounded-xl bg-error-container dark:bg-[#6E1C07]/35 border border-error/30 p-3.5 text-xs font-medium text-on-error-container dark:text-[#FAD4C8]">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{erro}</span>
          </div>
          <button onClick={() => setErro(null)} className="cursor-pointer hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {aviso && (
        <div className="flex items-start justify-between gap-2 rounded-xl bg-secondary-container/60 dark:bg-primary/25 border border-primary/25 p-3.5 text-xs font-medium text-on-secondary-fixed dark:text-inverse-primary">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{aviso}</span>
          </div>
          <button onClick={() => setAviso(null)} className="cursor-pointer hover:opacity-75">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Barra de filtros */}
      <div className="bg-surface-container-lowest dark:bg-[#15232F] p-4 rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[180px]">
          <label className="block text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
            Buscar na página (atividade ou descrição)
          </label>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-outline absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={buscaTexto}
              onChange={(e) => setBuscaTexto(e.target.value)}
              placeholder="Filtrar atividade, observação..."
              className={`${inputClass} pl-8`}
            />
          </div>
        </div>

        <div className="w-40">
          <label className="flex items-center gap-1 text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
            <Calendar className="h-3 w-3" />
            Data início
          </label>
          <input
            type="date"
            value={dataInicio}
            onChange={(e) => setDataInicio(e.target.value)}
            className={inputClass}
          />
        </div>

        <div className="w-40">
          <label className="flex items-center gap-1 text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
            <Calendar className="h-3 w-3" />
            Data fim
          </label>
          <input
            type="date"
            value={dataFim}
            onChange={(e) => setDataFim(e.target.value)}
            className={inputClass}
          />
        </div>

        {isTechLead && equipe.length > 0 && (
          <div className="w-52">
            <label className="block text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
              Colaborador
            </label>
            <select
              value={filtroUsuarioId}
              onChange={(e) => setFiltroUsuarioId(e.target.value)}
              className={inputClass}
            >
              <option value="">Toda a conta Artia</option>
              {equipe
                .filter((u) => u.perfil !== 'TV')
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nome}
                  </option>
                ))}
            </select>
          </div>
        )}

        {(dataInicio || dataFim || filtroUsuarioId || buscaTexto) && (
          <button
            type="button"
            onClick={() => {
              setDataInicio('');
              setDataFim('');
              setFiltroUsuarioId('');
              setBuscaTexto('');
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs text-outline hover:text-on-surface dark:hover:text-[#F0F5F8] bg-surface-container dark:bg-[#203342] transition cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            Limpar
          </button>
        )}
      </div>

      {/* Lista de apontamentos */}
      {loading ? (
        <div className="py-14 text-center text-sm text-outline">
          Consultando apontamentos no Artia...
        </div>
      ) : filtrados.length === 0 ? (
        <div className="bg-surface-container-lowest dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 py-14 text-center space-y-1.5">
          <p className="text-sm font-semibold text-on-surface dark:text-[#F0F5F8]">
            Nenhum apontamento encontrado.
          </p>
          <p className="text-xs text-outline">
            Ajuste o período/filtros ou registre um novo apontamento de horas.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtrados.map((entry) => {
            const isEditingThis = editId === entry.id;
            const autIndevido = Boolean(
              entry.autorizadoPor && !/extra/i.test(entry.tipoApontamento ?? '')
            );

            return (
              <div
                key={entry.id}
                className={`rounded-xl bg-surface-container-lowest dark:bg-[#15232F] border p-4 space-y-3 transition ${
                  isEditingThis
                    ? 'border-primary dark:border-inverse-primary shadow-md'
                    : 'border-outline-variant/40 dark:border-[#2C4457]/60'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-on-surface dark:text-[#F0F5F8]">
                        {entry.activityTitle || `Atividade #${entry.activityId}`}
                      </span>
                      {entry.linkArtia && (
                        <a
                          href={entry.linkArtia}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary dark:text-inverse-primary hover:underline"
                        >
                          Artia #{entry.activityId}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-primary dark:text-inverse-primary tabular-nums">
                        {entry.duration.toFixed(2)}h
                      </span>
                      {entry.startTime && (
                        <span className="font-mono text-[11px] text-outline">
                          ({entry.startTime}
                          {entry.endTime ? `–${entry.endTime}` : ''})
                        </span>
                      )}
                      <span className="text-outline">•</span>
                      <span className="font-medium text-on-surface dark:text-[#F0F5F8]">
                        {entry.dateAt}
                      </span>
                      {entry.registeredByName && (
                        <>
                          <span className="text-outline">•</span>
                          <span className="text-on-surface-variant dark:text-[#9AB3C4]">
                            {entry.registeredByName}
                          </span>
                        </>
                      )}
                      {entry.tipoApontamento && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4]">
                          {entry.tipoApontamento}
                        </span>
                      )}
                      {entry.autorizadoPor && (
                        <span
                          title={
                            autIndevido
                              ? 'Autorizador preenchido fora de Hora Extra — clique em Editar e salve para limpar para vazio no Artia.'
                              : undefined
                          }
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            autIndevido
                              ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                              : 'bg-primary/10 text-primary dark:text-inverse-primary'
                          }`}
                        >
                          Aut.: {entry.autorizadoPor}
                        </span>
                      )}
                    </div>

                    {entry.observation && (
                      <p className="text-xs text-on-surface-variant dark:text-[#9AB3C4]">
                        {entry.observation}
                      </p>
                    )}
                    {entry.justificativa && (
                      <p className="text-[11px] text-outline">
                        Justificativa: {entry.justificativa}
                      </p>
                    )}
                  </div>

                  {!artiaReadOnly && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => (isEditingThis ? setEditId(null) : iniciarEdicao(entry))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        {isEditingThis ? 'Fechar' : 'Editar'}
                      </button>

                      {confirmDeleteId === entry.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingId === entry.id}
                            onClick={() => handleConfirmarExclusao(entry.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-error text-on-error text-xs font-bold hover:opacity-90 transition cursor-pointer disabled:opacity-50"
                          >
                            {deletingId === entry.id ? 'Apagando...' : 'Confirmar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1.5 rounded-lg bg-surface-container dark:bg-[#203342] text-xs font-medium text-on-surface dark:text-[#F0F5F8] cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(entry.id)}
                          title="Apagar apontamento do Artia"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] hover:text-error text-on-surface-variant dark:text-[#9AB3C4] transition cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Apagar
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Formulário de edição inline */}
                {isEditingThis && (
                  <form
                    onSubmit={handleSalvarEdicao}
                    autoComplete="off"
                    className="pt-3 border-t border-outline-variant/30 dark:border-[#2C4457]/60 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                      <div>
                        <label className="block text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
                          Data *
                        </label>
                        <input
                          type="date"
                          required
                          value={editData}
                          onChange={(e) => setEditData(e.target.value)}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
                          Hora início *
                        </label>
                        <input
                          type="time"
                          required
                          value={editInicio}
                          onChange={(e) => setEditInicio(e.target.value)}
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
                          Hora fim *
                        </label>
                        <input
                          type="time"
                          required
                          value={editFim}
                          onChange={(e) => setEditFim(e.target.value)}
                          className={inputClass}
                        />
                      </div>
                      <div className="rounded-lg border border-outline-variant/40 dark:border-[#2C4457] bg-surface-container dark:bg-[#203342] px-3 py-1.5 text-center">
                        <div className="text-[10px] font-bold uppercase text-outline">Total</div>
                        <div
                          className={`text-xs font-extrabold tabular-nums ${
                            editDuracao === null
                              ? 'text-error'
                              : 'text-primary dark:text-inverse-primary'
                          }`}
                        >
                          {editDuracao !== null ? `${editDuracao.toFixed(2)}h` : 'Inválido'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
                          Tipo de Apontamento *
                        </label>
                        <select
                          value={editTipo}
                          onChange={(e) => setEditTipo(e.target.value)}
                          className={inputClass}
                        >
                          {tipoOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="flex items-center gap-1 text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
                          <UserCheck className="h-3 w-3 text-primary dark:text-inverse-primary" />
                          Autorizado por {editEhHoraExtra ? '(Hora Extra)' : '(vazio)'}
                        </label>
                        {!editEhHoraExtra ? (
                          <select
                            value=""
                            disabled
                            className={`${inputClass} opacity-65 cursor-not-allowed`}
                          >
                            <option value="">— (Vazio — não se aplica)</option>
                          </select>
                        ) : (
                          <select
                            value={editAutorizadoPor}
                            onChange={(e) => setEditAutorizadoPor(e.target.value)}
                            className={inputClass}
                          >
                            <option value="">— (Vazio / Sem autorizador)</option>
                            {autorizadorOptions.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
                          Justificativa
                        </label>
                        <input
                          type="text"
                          maxLength={500}
                          value={editJustificativa}
                          onChange={(e) => setEditJustificativa(e.target.value)}
                          placeholder="Opcional"
                          className={inputClass}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
                        Descrição do trabalho realizado *
                      </label>
                      <textarea
                        rows={2}
                        required
                        minLength={3}
                        maxLength={500}
                        value={editDescricao}
                        onChange={(e) => setEditDescricao(e.target.value)}
                        className={inputClass}
                      />
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditId(null)}
                        className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={savingEdit || editDuracao === null}
                        className="px-4 py-1.5 rounded-lg bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                      >
                        {savingEdit ? 'Salvando no Artia...' : 'Salvar alterações'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Paginação */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-outline">
            Página {page} de {totalPages} ({totalCount} registros)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => carregar(page - 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] disabled:opacity-45 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Anterior
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => carregar(page + 1)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] disabled:opacity-45 cursor-pointer"
            >
              Próxima
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
