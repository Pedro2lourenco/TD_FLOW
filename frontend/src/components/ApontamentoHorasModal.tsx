import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  RefreshCw,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import { ApontamentoHoras, Atividade, formatDateTime } from '../types';

export interface ApontamentoHorasModalProps {
  readonly atividadesComArtia: Atividade[];
  readonly atividadeInicial?: Atividade | null;
  readonly onClose: () => void;
}

export const ApontamentoHorasModal: React.FC<ApontamentoHorasModalProps> = ({
  atividadesComArtia,
  atividadeInicial,
  onClose,
}) => {
  const [atividadeId, setAtividadeId] = useState(
    atividadeInicial?.id ?? atividadesComArtia[0]?.id ?? ''
  );
  const [horas, setHoras] = useState('1');
  const [dataApontamento, setDataApontamento] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [descricao, setDescricao] = useState('');

  const [apontamentos, setApontamentos] = useState<ApontamentoHoras[]>([]);
  const [loadingLista, setLoadingLista] = useState(false);
  const [saving, setSaving] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function carregarHistorico(targetId: string) {
    if (!targetId) {
      setApontamentos([]);
      return;
    }
    setLoadingLista(true);
    try {
      const res = await api.listarApontamentos(targetId);
      setApontamentos(res.apontamentos);
    } catch {
      setApontamentos([]);
    } finally {
      setLoadingLista(false);
    }
  }

  useEffect(() => {
    carregarHistorico(atividadeId);
  }, [atividadeId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!atividadeId) return;
    setErro(null);
    setAviso(null);
    setSaving(true);
    try {
      const res = await api.criarApontamentoHoras(atividadeId, {
        horas: Number(horas),
        dataApontamento,
        descricao: descricao.trim(),
      });

      setDescricao('');
      await carregarHistorico(atividadeId);

      if (res.sucessoArtia) {
        setAviso('Horas apontadas e sincronizadas com o Artia com sucesso.');
      } else {
        setErro(
          `Apontamento salvo localmente, mas o envio ao Artia falhou: ${
            res.erroArtia ?? 'verifique as credenciais do Artia no backend.'
          }`
        );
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

  async function handleReenviar(apontamentoId: string) {
    if (!atividadeId) return;
    setRetryingId(apontamentoId);
    setErro(null);
    setAviso(null);
    try {
      const res = await api.reenviarApontamentoArtia(atividadeId, apontamentoId);
      await carregarHistorico(atividadeId);
      if (res.sucessoArtia) {
        setAviso('Apontamento reenviado ao Artia com sucesso.');
      }
    } catch (err) {
      await carregarHistorico(atividadeId);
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
    'w-full px-3 py-2 rounded-lg border border-outline-variant/50 dark:border-[#494551] bg-surface-container-low dark:bg-[#211f26] text-sm text-on-surface dark:text-[#e6e0e9] placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/30 dark:focus:ring-inverse-primary/30';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#141218]/65 backdrop-blur-xs p-4">
      <div className="bg-surface-container-lowest dark:bg-[#1d1b20] rounded-2xl shadow-2xl border border-outline-variant/40 dark:border-[#494551] w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-outline-variant/30 dark:border-[#494551]/60 bg-surface-container-low dark:bg-[#211f26]">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-primary text-on-primary flex items-center justify-center">
              <Clock className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-on-surface dark:text-[#e6e0e9]">
                Apontamento de Horas no Artia
              </h2>
              <p className="text-xs text-on-surface-variant dark:text-[#cbc4d2]">
                Envio direto para a tarefa vinculada no Artia com registro em auditoria.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-outline hover:text-on-surface dark:hover:text-[#e6e0e9] hover:bg-surface-container dark:hover:bg-[#2b2930] transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {erro && (
            <div className="flex items-start gap-2 rounded-lg bg-error-container dark:bg-[#93000a]/30 border border-error/30 p-3 text-xs font-medium text-on-error-container dark:text-[#ffdad6]">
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
              Nenhuma atividade com Link do Artia vinculado foi encontrada. Cadastre ou edite uma atividade com Link do Artia primeiro.
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#cbc4d2] mb-1.5">
                  Atividade vinculada ao Artia *
                </label>
                <select
                  value={atividadeId}
                  onChange={(e) => setAtividadeId(e.target.value)}
                  className={inputClass}
                >
                  {atividadesComArtia.map((atv) => (
                    <option key={atv.id} value={atv.id}>
                      {atv.titulo}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#cbc4d2] mb-1.5">
                    Quantidade de horas *
                  </label>
                  <input
                    type="number"
                    required
                    min="0.1"
                    max="24"
                    step="0.1"
                    value={horas}
                    onChange={(e) => setHoras(e.target.value)}
                    placeholder="Ex.: 1.5"
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#cbc4d2] mb-1.5">
                    Data do apontamento *
                  </label>
                  <input
                    type="date"
                    required
                    value={dataApontamento}
                    onChange={(e) => setDataApontamento(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-on-surface-variant dark:text-[#cbc4d2] mb-1.5">
                  Descrição / Observação *
                </label>
                <textarea
                  rows={2}
                  required
                  minLength={3}
                  maxLength={500}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Descreva o trabalho realizado..."
                  className={inputClass}
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-primary hover:opacity-90 dark:bg-primary-container text-on-primary text-xs font-semibold transition shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Enviando ao Artia...' : 'Registrar e enviar horas'}
                </button>
              </div>
            </form>
          )}

          {/* Histórico de apontamentos da atividade */}
          {atividadeId && (
            <div className="pt-4 border-t border-outline-variant/30 dark:border-[#494551]/60 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-outline">
                Histórico de apontamentos desta atividade
              </h3>

              {loadingLista ? (
                <p className="text-xs text-outline py-4">Carregando...</p>
              ) : apontamentos.length === 0 ? (
                <p className="text-xs text-outline py-3">
                  Nenhum apontamento registrado para esta atividade ainda.
                </p>
              ) : (
                <div className="space-y-2">
                  {apontamentos.map((ap) => (
                    <div
                      key={ap.id}
                      className="rounded-xl bg-surface-container-low dark:bg-[#211f26] border border-outline-variant/30 dark:border-[#494551]/60 p-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-primary dark:text-inverse-primary">
                            {ap.horas}h
                          </span>
                          <span className="text-outline">•</span>
                          <span className="font-medium text-on-surface dark:text-[#e6e0e9]">
                            {ap.dataApontamento.slice(0, 10)}
                          </span>
                          <span className="text-outline">•</span>
                          <span className="text-on-surface-variant dark:text-[#cbc4d2]">
                            {ap.usuario.nome}
                          </span>
                        </div>
                        <p className="text-xs text-on-surface-variant dark:text-[#cbc4d2]">
                          {ap.descricao}
                        </p>
                        {ap.artiaSyncError && (
                          <p className="text-[11px] text-error dark:text-[#ffb4ab]">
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
                              ? 'bg-error-container text-on-error-container dark:bg-[#93000a]/45 dark:text-[#ffdad6]'
                              : 'bg-surface-container-highest text-on-surface dark:bg-[#2b2930] dark:text-[#e6e0e9]'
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
                              className={`h-3 w-3 ${
                                retryingId === ap.id ? 'animate-spin' : ''
                              }`}
                            />
                            Reenviar
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
