import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  Tag,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  ApontamentoHoras,
  ArtiaContextResult,
  ArtiaLiveTimeEntry,
  Atividade,
  formatDateTime,
} from '../types';

export interface ApontamentoHorasModalProps {
  readonly atividadesComArtia: Atividade[];
  readonly atividadeInicial?: Atividade | null;
  readonly dataInicial?: string | null;
  readonly artiaContexto: ArtiaContextResult | null;
  readonly onUpdated?: () => void;
  readonly onClose: () => void;
}

function extrairArtiaId(atividade: Atividade | undefined): string | null {
  if (!atividade) return null;
  if (atividade.id.startsWith('artia:')) {
    return atividade.id.replace(/^artia:/, '');
  }
  if (!atividade.linkArtia) return null;
  const m = atividade.linkArtia.match(/(\d+)(?:\/?$|\?)/);
  return m ? m[1] : null;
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

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function hojeSaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
  }).format(new Date());
}

export const ApontamentoHorasModal: React.FC<ApontamentoHorasModalProps> = ({
  atividadesComArtia,
  atividadeInicial,
  dataInicial,
  artiaContexto,
  onUpdated,
  onClose,
}) => {
  const [atividadeId, setAtividadeId] = useState(
    atividadeInicial?.id ?? atividadesComArtia[0]?.id ?? ''
  );
  const [dataApontamento, setDataApontamento] = useState(
    () => (dataInicial && /^\d{4}-\d{2}-\d{2}$/.test(dataInicial) ? dataInicial : hojeSaoPaulo())
  );
  const [horaInicio, setHoraInicio] = useState('09:00');
  const [horaFim, setHoraFim] = useState('10:00');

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

  const [tipoApontamento, setTipoApontamento] = useState(
    tipoOptions[0] ?? 'Período de Trabalho'
  );
  const [autorizadoPor, setAutorizadoPor] = useState('');
  const [justificativa, setJustificativa] = useState('');
  const [descricao, setDescricao] = useState('');
  const [comentarioAtividade, setComentarioAtividade] = useState('');
  const [customStatusId, setCustomStatusId] = useState<string>('');

  const [apontamentosLocais, setApontamentosLocais] = useState<ApontamentoHoras[]>([]);
  const [apontamentosArtia, setApontamentosArtia] = useState<ArtiaLiveTimeEntry[]>([]);
  const [loadingLista, setLoadingLista] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingComment, setSendingComment] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [editandoArtiaId, setEditandoArtiaId] = useState<string | null>(null);
  const [confirmandoExclusaoKey, setConfirmandoExclusaoKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const atividadeSelecionada = useMemo(
    () => atividadesComArtia.find((a) => a.id === atividadeId),
    [atividadesComArtia, atividadeId]
  );

  const isDiretoArtia = Boolean(atividadeSelecionada?.id.startsWith('artia:'));
  const artiaActivityId = useMemo(
    () => extrairArtiaId(atividadeSelecionada),
    [atividadeSelecionada]
  );

  const duracaoCalculada = useMemo(
    () => calcularHoras(horaInicio, horaFim),
    [horaInicio, horaFim]
  );

  const ehHoraExtra = /extra/i.test(tipoApontamento);
  const artiaReadOnly = Boolean(artiaContexto?.readOnly);

  useEffect(() => {
    if (!ehHoraExtra && autorizadoPor) {
      setAutorizadoPor('');
    }
  }, [ehHoraExtra, autorizadoPor]);

  const statusAtualArtiaNome = useMemo(() => {
    if (atividadeSelecionada?.artiaStatusName) {
      return atividadeSelecionada.artiaStatusName;
    }
    if (atividadeSelecionada?.artiaCustomStatusId && artiaContexto?.customStatuses) {
      return (
        artiaContexto.customStatuses.find(
          (s) => s.id === atividadeSelecionada.artiaCustomStatusId
        )?.statusName ?? null
      );
    }
    return null;
  }, [
    atividadeSelecionada?.artiaStatusName,
    atividadeSelecionada?.artiaCustomStatusId,
    artiaContexto?.customStatuses,
  ]);

  // Mantém "Manter status atual" por padrão e cancela edição ao trocar de atividade
  useEffect(() => {
    setCustomStatusId('');
    setEditandoArtiaId(null);
    setConfirmandoExclusaoKey(null);
  }, [atividadeSelecionada?.id]);

  function iniciarEdicaoArtia(entry: {
    artiaTimeEntryId: string;
    dateAt: string;
    startTime: string | null;
    endTime: string | null;
    duration: number;
    observation: string;
    tipoApontamento?: string | null;
    autorizadoPor?: string | null;
    justificativa?: string | null;
  }) {
    setErro(null);
    setAviso(null);
    setConfirmandoExclusaoKey(null);
    setEditandoArtiaId(entry.artiaTimeEntryId);
    const ini = entry.startTime && /^\d{2}:\d{2}$/.test(entry.startTime) ? entry.startTime : '09:00';
    const fim =
      entry.endTime && /^\d{2}:\d{2}$/.test(entry.endTime)
        ? entry.endTime
        : derivarHoraFim(ini, entry.duration || 1);
    const tipo = entry.tipoApontamento || tipoOptions[0] || 'Período de Trabalho';
    const ehExtra = /extra/i.test(tipo);

    setDataApontamento(entry.dateAt.slice(0, 10) || hojeSaoPaulo());
    setHoraInicio(ini);
    setHoraFim(fim);
    setTipoApontamento(tipo);
    setAutorizadoPor(ehExtra ? entry.autorizadoPor ?? '' : '');
    setJustificativa(entry.justificativa ?? '');
    setDescricao(entry.observation || '');
  }

  function cancelarEdicao() {
    setEditandoArtiaId(null);
    setDataApontamento(hojeSaoPaulo());
    setHoraInicio('09:00');
    setHoraFim('10:00');
    setTipoApontamento(tipoOptions[0] ?? 'Período de Trabalho');
    setAutorizadoPor('');
    setJustificativa('');
    setDescricao('');
  }

  async function handleExcluirArtia(artiaTimeEntryId: string) {
    const key = `artia:${artiaTimeEntryId}`;
    setDeletingKey(key);
    setErro(null);
    setAviso(null);
    try {
      await api.apagarApontamentoArtia(artiaTimeEntryId);
      if (editandoArtiaId === artiaTimeEntryId) {
        cancelarEdicao();
      }
      setConfirmandoExclusaoKey(null);
      await carregarHistorico(atividadeSelecionada);
      onUpdated?.();
      setAviso(`Apontamento #${artiaTimeEntryId} apagado do Artia com sucesso.`);
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível apagar o apontamento no Artia.'
      );
    } finally {
      setDeletingKey(null);
    }
  }

  async function handleExcluirLocal(apontamentoId: string) {
    if (!atividadeSelecionada || isDiretoArtia) return;
    const key = `local:${apontamentoId}`;
    setDeletingKey(key);
    setErro(null);
    setAviso(null);
    try {
      await api.apagarApontamentoLocal(atividadeSelecionada.id, apontamentoId);
      setConfirmandoExclusaoKey(null);
      await carregarHistorico(atividadeSelecionada);
      onUpdated?.();
      setAviso('Apontamento local apagado com sucesso.');
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível apagar o apontamento local.'
      );
    } finally {
      setDeletingKey(null);
    }
  }

  async function carregarHistorico(alvo: Atividade | undefined) {
    if (!alvo) {
      setApontamentosLocais([]);
      setApontamentosArtia([]);
      return;
    }
    setLoadingLista(true);
    try {
      const artiaId = extrairArtiaId(alvo);
      const [locaisRes, artiaRes] = await Promise.all([
        !alvo.id.startsWith('artia:')
          ? api.listarApontamentos(alvo.id).catch(() => ({ apontamentos: [] }))
          : Promise.resolve({ apontamentos: [] as ApontamentoHoras[] }),
        artiaId
          ? api.listarApontamentosArtia(artiaId).catch(() => ({ apontamentos: [] }))
          : Promise.resolve({ apontamentos: [] as ArtiaLiveTimeEntry[] }),
      ]);
      setApontamentosLocais(locaisRes.apontamentos);
      setApontamentosArtia(artiaRes.apontamentos);
    } finally {
      setLoadingLista(false);
    }
  }

  useEffect(() => {
    carregarHistorico(atividadeSelecionada);
  }, [atividadeSelecionada]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!atividadeSelecionada) return;
    if (duracaoCalculada === null) {
      setErro('A hora de fim deve ser maior que a hora de início.');
      return;
    }

    setErro(null);
    setAviso(null);
    setSaving(true);
    try {
      const payload = {
        dataApontamento,
        horaInicio,
        horaFim,
        horas: duracaoCalculada,
        descricao: descricao.trim(),
        tipoApontamento,
        autorizadoPor: ehHoraExtra ? autorizadoPor.trim() || null : null,
        justificativa: justificativa.trim() || null,
        comentarioAtividade: comentarioAtividade.trim() || null,
        customStatusId: customStatusId ? Number(customStatusId) : null,
        folderId: atividadeSelecionada.artiaFolderId ?? null,
      };

      if (editandoArtiaId) {
        await api.atualizarApontamentoArtia(editandoArtiaId, {
          dataApontamento,
          horaInicio,
          horaFim,
          horas: duracaoCalculada,
          descricao: descricao.trim(),
          tipoApontamento,
          autorizadoPor: ehHoraExtra ? autorizadoPor.trim() || null : null,
          justificativa: justificativa.trim() || null,
        });
        const idEditado = editandoArtiaId;
        cancelarEdicao();
        await carregarHistorico(atividadeSelecionada);
        onUpdated?.();
        setAviso(
          `Apontamento #${idEditado} atualizado no Artia (${horaInicio}–${horaFim} • ${duracaoCalculada.toFixed(2)}h).`
        );
      } else if (isDiretoArtia && artiaActivityId) {
        const res = await api.apontarHorasDiretoArtia(artiaActivityId, payload);
        setDescricao('');
        setComentarioAtividade('');
        setAutorizadoPor('');
        setJustificativa('');
        await carregarHistorico(atividadeSelecionada);
        onUpdated?.();

        if (res.avisos && res.avisos.length > 0) {
          setAviso(
            `Horas apontadas no Artia (${duracaoCalculada.toFixed(2)}h), com avisos: ${res.avisos.join(' ')}`
          );
        } else {
          const extras = [
            res.commentId ? 'comentário enviado' : null,
            res.statusAtualizado ? `status atualizado para "${res.statusAtualizado}"` : null,
          ].filter(Boolean);
          setAviso(
            `Horas apontadas diretamente no Artia (${horaInicio}–${horaFim} • ${duracaoCalculada.toFixed(2)}h)${
              extras.length > 0 ? ` — ${extras.join(' e ')}` : ''
            }.`
          );
        }
      } else {
        const res = await api.criarApontamentoHoras(atividadeSelecionada.id, payload);
        setDescricao('');
        setComentarioAtividade('');
        setAutorizadoPor('');
        setJustificativa('');
        await carregarHistorico(atividadeSelecionada);
        onUpdated?.();

        if (res.sucessoArtia) {
          setAviso(
            res.avisos && res.avisos.length > 0
              ? `Horas apontadas no Artia, com avisos: ${res.avisos.join(' ')}`
              : `Horas apontadas e sincronizadas com o Artia (${horaInicio}–${horaFim} • ${duracaoCalculada.toFixed(2)}h).`
          );
        } else {
          setErro(
            `Apontamento salvo localmente, mas o envio ao Artia falhou: ${
              res.erroArtia ?? 'verifique as credenciais do Artia no backend.'
            }`
          );
        }
      }
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Erro ao registrar apontamento de horas.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleEnviarComentarioAvulso() {
    if (!artiaActivityId || !comentarioAtividade.trim()) return;
    setErro(null);
    setAviso(null);
    setSendingComment(true);
    try {
      await api.comentarAtividadeArtia(artiaActivityId, comentarioAtividade.trim());
      setComentarioAtividade('');
      setAviso('Comentário adicionado diretamente na atividade do Artia.');
      onUpdated?.();
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível enviar o comentário ao Artia.'
      );
    } finally {
      setSendingComment(false);
    }
  }

  async function handleAtualizarStatusAvulso() {
    if (!artiaActivityId || !customStatusId) return;
    setErro(null);
    setAviso(null);
    setUpdatingStatus(true);
    try {
      const res = await api.alterarStatusAtividadeArtia(artiaActivityId, {
        customStatusId: Number(customStatusId),
        folderId: atividadeSelecionada?.artiaFolderId ?? null,
      });
      setCustomStatusId('');
      setAviso(
        res.aviso
          ? `Status da atividade atualizado no Artia para "${res.statusName}". ${res.aviso}`
          : `Status da atividade atualizado no Artia para "${res.statusName}".`
      );
      onUpdated?.();
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível atualizar o status no Artia.'
      );
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleReenviar(apontamentoId: string) {
    if (!atividadeSelecionada || isDiretoArtia) return;
    setRetryingId(apontamentoId);
    setErro(null);
    setAviso(null);
    try {
      const res = await api.reenviarApontamentoArtia(
        atividadeSelecionada.id,
        apontamentoId
      );
      await carregarHistorico(atividadeSelecionada);
      onUpdated?.();
      if (res.sucessoArtia) {
        setAviso('Apontamento reenviado ao Artia com sucesso.');
      }
    } catch (err) {
      await carregarHistorico(atividadeSelecionada);
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Falha ao reenviar apontamento ao Artia.'
      );
    } finally {
      setRetryingId(null);
    }
  }

  const inputClass =
    'w-full px-3 py-2 rounded-lg border border-outline-variant/50 dark:border-[#2C4457] bg-surface-container-low dark:bg-[#1C2D3B] text-sm text-on-surface dark:text-[#F0F5F8] placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/30 dark:focus:ring-inverse-primary/30';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0E1922]/65 backdrop-blur-xs p-4">
      <div className="bg-surface-container-lowest dark:bg-[#15232F] rounded-2xl shadow-2xl border border-outline-variant/40 dark:border-[#2C4457] w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-outline-variant/30 dark:border-[#2C4457]/60 bg-surface-container-low dark:bg-[#1C2D3B]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0">
              <Clock className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-on-surface dark:text-[#F0F5F8]">
                Apontamento de Horas, Comentários e Status — Artia
              </h2>
              <p className="text-xs text-on-surface-variant dark:text-[#9AB3C4] truncate">
                {artiaContexto?.artiaUser
                  ? `Registro Artia vinculado: ${artiaContexto.artiaUser.name}${
                      artiaContexto.artiaUser.email ? ` (${artiaContexto.artiaUser.email})` : ''
                    }`
                  : 'Integração em tempo real com atividades vinculadas ao Artia.'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-outline hover:text-on-surface dark:hover:text-[#F0F5F8] hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {artiaReadOnly && (
            <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/12 border border-amber-500/35 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
              <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0" />
              <span>
                <strong>Modo somente leitura ativo (ARTIA_READ_ONLY=true):</strong> você pode consultar
                suas atividades e histórico em tempo real, mas envios de horas, comentários e status ao
                Artia ficam bloqueados pelo backend até configurar <code>ARTIA_READ_ONLY=false</code> no <code>.env</code>.
              </span>
            </div>
          )}

          {erro && (
            <div className="flex items-start gap-2 rounded-lg bg-error-container dark:bg-[#6E1C07]/30 border border-error/30 p-3 text-xs font-medium text-on-error-container dark:text-[#FAD4C8]">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{erro}</span>
            </div>
          )}

          {aviso && (
            <div className="flex items-start gap-2 rounded-lg bg-secondary-container/60 dark:bg-primary/20 border border-primary/20 p-3 text-xs font-medium text-on-secondary-fixed dark:text-inverse-primary">
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{aviso}</span>
            </div>
          )}

          {atividadesComArtia.length === 0 ? (
            <div className="py-8 text-center text-xs text-outline">
              Nenhuma atividade vinculada ao Artia foi encontrada para o seu registro.
            </div>
          ) : (
            <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4">
              {editandoArtiaId && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary/10 dark:bg-primary/25 border border-primary/35 px-3.5 py-2.5 text-xs text-primary dark:text-inverse-primary">
                  <span className="font-semibold">
                    Editando apontamento #{editandoArtiaId} no Artia (fora de Hora Extra o autorizador é salvo vazio).
                  </span>
                  <button
                    type="button"
                    onClick={cancelarEdicao}
                    className="px-2.5 py-1 rounded-lg bg-surface-container-lowest dark:bg-[#15232F] text-on-surface dark:text-[#F0F5F8] font-semibold hover:opacity-85 transition cursor-pointer"
                  >
                    Cancelar edição
                  </button>
                </div>
              )}

              {/* Seleção da atividade Artia / T+Fluxo */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4]">
                    Atividade no Artia *
                  </label>
                  {atividadeSelecionada?.linkArtia && (
                    <a
                      href={atividadeSelecionada.linkArtia}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-primary dark:text-inverse-primary hover:underline"
                    >
                      Abrir no Artia {artiaActivityId ? `#${artiaActivityId}` : ''}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <select
                  value={atividadeId}
                  disabled={Boolean(editandoArtiaId)}
                  onChange={(e) => setAtividadeId(e.target.value)}
                  className={`${inputClass} disabled:opacity-65`}
                >
                  {atividadesComArtia.map((atv) => (
                    <option key={atv.id} value={atv.id}>
                      {atv.id.startsWith('artia:') ? '[Artia] ' : '[T+Fluxo] '}
                      {atv.titulo}
                    </option>
                  ))}
                </select>
              </div>

              {/* Data + Hora Início + Hora Fim + Duração calculada */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    Data *
                  </label>
                  <input
                    type="date"
                    required
                    value={dataApontamento}
                    onChange={(e) => setDataApontamento(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    Hora início *
                  </label>
                  <input
                    type="time"
                    required
                    value={horaInicio}
                    onChange={(e) => setHoraInicio(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    Hora fim *
                  </label>
                  <input
                    type="time"
                    required
                    value={horaFim}
                    onChange={(e) => setHoraFim(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div className="rounded-lg border border-outline-variant/40 dark:border-[#2C4457] bg-surface-container dark:bg-[#203342] px-3 py-2 text-center">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-outline">
                    Total calculado
                  </div>
                  <div
                    className={`text-sm font-extrabold tabular-nums ${
                      duracaoCalculada === null
                        ? 'text-error'
                        : 'text-primary dark:text-inverse-primary'
                    }`}
                  >
                    {duracaoCalculada !== null
                      ? `${duracaoCalculada.toFixed(2)}h`
                      : 'Horário inválido'}
                  </div>
                </div>
              </div>

              {/* Período de Trabalho / Hora Extra / Ausência */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4]">
                  Tipo de Apontamento (Período de Trabalho) *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {tipoOptions.map((opt) => {
                    const ativo = tipoApontamento === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setTipoApontamento(opt)}
                        className={`px-3 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                          ativo
                            ? 'bg-primary text-on-primary border-primary shadow-xs'
                            : 'bg-surface-container-low dark:bg-[#1C2D3B] text-on-surface dark:text-[#F0F5F8] border-outline-variant/50 dark:border-[#2C4457] hover:bg-surface-container dark:hover:bg-[#203342]'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Autorizado por (somente Hora Extra) + Justificativa */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    <UserCheck className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
                    Autorizado por{' '}
                    <span className="font-normal text-outline">
                      {ehHoraExtra ? '(Hora Extra)' : '(somente Hora Extra)'}
                    </span>
                  </label>
                  {!ehHoraExtra ? (
                    <>
                      <select
                        value=""
                        disabled
                        aria-label="Autorizado por (vazio fora de Hora Extra)"
                        className={`${inputClass} opacity-65 cursor-not-allowed`}
                      >
                        <option value="">— (Vazio — não se aplica)</option>
                      </select>
                      <p className="text-[11px] text-outline mt-1">
                        Apenas Hora Extra pode ter autorizador; será enviada a opção vazia ao Artia.
                      </p>
                    </>
                  ) : autorizadorOptions.length > 0 ? (
                    <select
                      value={autorizadoPor}
                      onChange={(e) => setAutorizadoPor(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">— (Vazio / Sem autorizador)</option>
                      {autorizadorOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      maxLength={120}
                      value={autorizadoPor}
                      onChange={(e) => setAutorizadoPor(e.target.value)}
                      placeholder="Vazio ou nome de quem autorizou a Hora Extra"
                      className={inputClass}
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                    Justificativa {ehHoraExtra ? '(recomendada p/ Hora Extra)' : '(opcional)'}
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={justificativa}
                    onChange={(e) => setJustificativa(e.target.value)}
                    placeholder="Motivo / contexto adicional"
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Descrição do apontamento */}
              <div>
                <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1.5">
                  Descrição do trabalho realizado *
                </label>
                <textarea
                  rows={2}
                  required
                  minLength={3}
                  maxLength={500}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Descreva o que foi executado neste intervalo..."
                  className={inputClass}
                />
              </div>

              {/* Bloco integrado: Status no Artia + Comentário na atividade (apenas em novo lançamento) */}
              {!editandoArtiaId && (
                <div className="rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/70 bg-surface-container-low/60 dark:bg-[#1E3040] p-4 space-y-3">
                  <div className="text-xs font-bold text-on-surface dark:text-[#F0F5F8] flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
                    Atualização rápida na atividade do Artia (opcional)
                  </div>

                  {/* Status da atividade no Artia */}
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-end">
                    <div>
                      <label className="block text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4] mb-1">
                        Alterar status no Artia{' '}
                        {statusAtualArtiaNome ? `(atual: ${statusAtualArtiaNome})` : '(opcional)'}
                      </label>
                      <select
                        value={customStatusId}
                        onChange={(e) => setCustomStatusId(e.target.value)}
                        className={inputClass}
                      >
                        <option value="">
                          {statusAtualArtiaNome
                            ? `Manter status atual (${statusAtualArtiaNome})`
                            : 'Manter status atual'}
                        </option>
                        {(artiaContexto?.customStatuses ?? []).map((st) => (
                          <option key={st.id} value={String(st.id)}>
                            {st.statusName}
                            {st.closesActivity ? ' (encerra)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={updatingStatus || !customStatusId || !artiaActivityId}
                      onClick={handleAtualizarStatusAvulso}
                      className="px-3 py-2 rounded-lg text-xs font-semibold bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer disabled:opacity-45"
                    >
                      {updatingStatus ? 'Aplicando...' : 'Aplicar status agora'}
                    </button>
                  </div>

                  {/* Comentário na atividade */}
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant dark:text-[#9AB3C4]">
                      <MessageSquare className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
                      Comentário na atividade do Artia (enviado junto ou separadamente)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        maxLength={2000}
                        value={comentarioAtividade}
                        onChange={(e) => setComentarioAtividade(e.target.value)}
                        placeholder="Ex.: Publicado em validação, aguardando retorno do cliente..."
                        className={inputClass}
                      />
                      <button
                        type="button"
                        disabled={
                          sendingComment || !comentarioAtividade.trim() || !artiaActivityId
                        }
                        onClick={handleEnviarComentarioAvulso}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] shrink-0 transition cursor-pointer disabled:opacity-45"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {sendingComment ? 'Enviando...' : 'Só comentar'}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2">
                {editandoArtiaId ? (
                  <button
                    type="button"
                    onClick={cancelarEdicao}
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] hover:opacity-90 transition cursor-pointer"
                  >
                    Cancelar edição
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8] hover:opacity-90 transition cursor-pointer"
                  >
                    Fechar
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving || duracaoCalculada === null || artiaReadOnly}
                  className="px-5 py-2 rounded-lg bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold transition shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {saving
                    ? 'Salvando no Artia...'
                    : editandoArtiaId
                      ? 'Salvar alterações no Artia'
                      : 'Registrar apontamento no Artia'}
                </button>
              </div>
            </form>
          )}

          {/* Histórico ao vivo de apontamentos (Artia + local) */}
          {atividadeSelecionada && (
            <div className="pt-4 border-t border-outline-variant/30 dark:border-[#2C4457]/60 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-outline">
                  Histórico de apontamentos desta atividade
                </h3>
              </div>

              {loadingLista ? (
                <p className="text-xs text-outline py-4">Consultando apontamentos...</p>
              ) : apontamentosLocais.length === 0 && apontamentosArtia.length === 0 ? (
                <p className="text-xs text-outline py-3">
                  Nenhum apontamento registrado para esta atividade ainda.
                </p>
              ) : (
                <div className="space-y-2">
                  {apontamentosLocais.map((ap) => (
                    <div
                      key={`local-${ap.id}`}
                      className="rounded-xl bg-surface-container-low dark:bg-[#1C2D3B] border border-outline-variant/30 dark:border-[#2C4457]/60 p-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-primary dark:text-inverse-primary">
                            {ap.horas}h
                          </span>
                          {ap.horaInicio && ap.horaFim && (
                            <span className="font-mono text-[11px] text-outline">
                              ({ap.horaInicio}–{ap.horaFim})
                            </span>
                          )}
                          <span className="text-outline">•</span>
                          <span className="font-medium text-on-surface dark:text-[#F0F5F8]">
                            {ap.dataApontamento.slice(0, 10)}
                          </span>
                          <span className="text-outline">•</span>
                          <span className="text-on-surface-variant dark:text-[#9AB3C4]">
                            {ap.usuario.nome}
                          </span>
                          {ap.tipoApontamento && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4]">
                              {ap.tipoApontamento}
                            </span>
                          )}
                          {ap.autorizadoPor && (
                            <span className="text-[11px] text-outline">
                              Aut.: {ap.autorizadoPor}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-on-surface-variant dark:text-[#9AB3C4]">
                          {ap.descricao}
                        </p>
                        {ap.artiaSyncError && (
                          <p className="text-[11px] text-error dark:text-[#F28D6E]">
                            {ap.artiaSyncError}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          title={ap.artiaLastSyncAt ? formatDateTime(ap.artiaLastSyncAt) : undefined}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            ap.artiaSyncStatus === 'SINCRONIZADO'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : ap.artiaSyncStatus === 'ERRO'
                                ? 'bg-error-container text-on-error-container dark:bg-[#6E1C07]/45 dark:text-[#FAD4C8]'
                                : 'bg-surface-container-highest text-on-surface dark:bg-[#203342] dark:text-[#F0F5F8]'
                          }`}
                        >
                          {ap.artiaSyncStatus}
                        </span>

                        {ap.artiaSyncStatus !== 'SINCRONIZADO' && (
                          <button
                            type="button"
                            disabled={retryingId === ap.id}
                            onClick={() => handleReenviar(ap.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-primary text-on-primary text-[11px] font-semibold hover:opacity-90 transition cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${retryingId === ap.id ? 'animate-spin' : ''}`}
                            />
                            Reenviar
                          </button>
                        )}

                        {ap.artiaTimeEntryId && !artiaReadOnly && (
                          <button
                            type="button"
                            onClick={() =>
                              iniciarEdicaoArtia({
                                artiaTimeEntryId: ap.artiaTimeEntryId!,
                                dateAt: ap.dataApontamento,
                                startTime: ap.horaInicio ?? null,
                                endTime: ap.horaFim ?? null,
                                duration: ap.horas,
                                observation: ap.descricao,
                                tipoApontamento: ap.tipoApontamento,
                                autorizadoPor: ap.autorizadoPor,
                                justificativa: ap.justificativa,
                              })
                            }
                            title="Editar apontamento"
                            className="p-1.5 rounded-lg text-on-surface-variant dark:text-[#9AB3C4] hover:text-primary dark:hover:text-inverse-primary hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        )}

                        {(!ap.artiaTimeEntryId || !artiaReadOnly) &&
                          (confirmandoExclusaoKey ===
                          (ap.artiaTimeEntryId ? `artia:${ap.artiaTimeEntryId}` : `local:${ap.id}`) ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={
                                  deletingKey ===
                                  (ap.artiaTimeEntryId
                                    ? `artia:${ap.artiaTimeEntryId}`
                                    : `local:${ap.id}`)
                                }
                                onClick={() =>
                                  ap.artiaTimeEntryId
                                    ? handleExcluirArtia(ap.artiaTimeEntryId)
                                    : handleExcluirLocal(ap.id)
                                }
                                className="px-2 py-1 rounded-lg bg-error text-on-error text-[10px] font-bold hover:opacity-90 transition cursor-pointer disabled:opacity-50"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmandoExclusaoKey(null)}
                                className="px-2 py-1 rounded-lg bg-surface-container dark:bg-[#203342] text-[10px] font-semibold text-on-surface dark:text-[#F0F5F8] cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmandoExclusaoKey(
                                  ap.artiaTimeEntryId
                                    ? `artia:${ap.artiaTimeEntryId}`
                                    : `local:${ap.id}`
                                )
                              }
                              title="Apagar apontamento"
                              className="p-1.5 rounded-lg text-on-surface-variant dark:text-[#9AB3C4] hover:text-error hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>
                  ))}

                  {apontamentosArtia
                    .filter(
                      (ae) =>
                        !apontamentosLocais.some((loc) => loc.artiaTimeEntryId === ae.id)
                    )
                    .map((ae) => {
                      const delKey = `artia:${ae.id}`;
                      const autIndevido = Boolean(
                        ae.autorizadoPor && !/extra/i.test(ae.tipoApontamento ?? '')
                      );
                      return (
                        <div
                          key={`artia-${ae.id}`}
                          className={`rounded-xl bg-surface-container-low/70 dark:bg-[#1C2D3B]/70 border p-3 flex flex-wrap items-center justify-between gap-3 ${
                            editandoArtiaId === ae.id
                              ? 'border-primary dark:border-inverse-primary ring-1 ring-primary/30'
                              : 'border-outline-variant/30 dark:border-[#2C4457]/60'
                          }`}
                        >
                          <div className="space-y-0.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-bold text-primary dark:text-inverse-primary">
                                {ae.duration.toFixed(2)}h
                              </span>
                              {ae.startTime && (
                                <span className="font-mono text-[11px] text-outline">
                                  ({ae.startTime}
                                  {ae.endTime ? `–${ae.endTime}` : ''})
                                </span>
                              )}
                              <span className="text-outline">•</span>
                              <span className="font-medium text-on-surface dark:text-[#F0F5F8]">
                                {ae.dateAt}
                              </span>
                              {ae.registeredByName && (
                                <>
                                  <span className="text-outline">•</span>
                                  <span className="text-on-surface-variant dark:text-[#9AB3C4]">
                                    {ae.registeredByName}
                                  </span>
                                </>
                              )}
                              {ae.tipoApontamento && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4]">
                                  {ae.tipoApontamento}
                                </span>
                              )}
                              {ae.autorizadoPor && (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                    autIndevido
                                      ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                                      : 'text-outline'
                                  }`}
                                >
                                  Aut.: {ae.autorizadoPor}
                                </span>
                              )}
                            </div>
                            {ae.observation && (
                              <p className="text-xs text-on-surface-variant dark:text-[#9AB3C4]">
                                {ae.observation}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                              ARTIA
                            </span>

                            {!artiaReadOnly && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    iniciarEdicaoArtia({
                                      artiaTimeEntryId: ae.id,
                                      dateAt: ae.dateAt,
                                      startTime: ae.startTime,
                                      endTime: ae.endTime,
                                      duration: ae.duration,
                                      observation: ae.observation,
                                      tipoApontamento: ae.tipoApontamento,
                                      autorizadoPor: ae.autorizadoPor,
                                      justificativa: ae.justificativa,
                                    })
                                  }
                                  title="Editar apontamento no Artia"
                                  className="p-1.5 rounded-lg text-on-surface-variant dark:text-[#9AB3C4] hover:text-primary dark:hover:text-inverse-primary hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>

                                {confirmandoExclusaoKey === delKey ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={deletingKey === delKey}
                                      onClick={() => handleExcluirArtia(ae.id)}
                                      className="px-2 py-1 rounded-lg bg-error text-on-error text-[10px] font-bold hover:opacity-90 transition cursor-pointer disabled:opacity-50"
                                    >
                                      {deletingKey === delKey ? '...' : 'Confirmar'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmandoExclusaoKey(null)}
                                      className="px-2 py-1 rounded-lg bg-surface-container dark:bg-[#203342] text-[10px] font-semibold text-on-surface dark:text-[#F0F5F8] cursor-pointer"
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmandoExclusaoKey(delKey)}
                                    title="Apagar apontamento do Artia"
                                    className="p-1.5 rounded-lg text-on-surface-variant dark:text-[#9AB3C4] hover:text-error hover:bg-surface-container dark:hover:bg-[#203342] transition cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
