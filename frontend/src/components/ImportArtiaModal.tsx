import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Folder,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  Ambiente,
  AMBIENTE_LABELS,
  ArtiaPendingActivity,
  STATUS_LABELS,
  StatusAtividade,
  TIPO_LABELS,
  TipoAtividade,
  Usuario,
} from '../types';

interface ImportArtiaModalProps {
  usuarioAtual: Usuario;
  equipe: Usuario[];
  onClose: () => void;
  onImported: (titulo: string) => void;
}

export function ImportArtiaModal({
  usuarioAtual,
  equipe,
  onClose,
  onImported,
}: ImportArtiaModalProps) {
  const isTechLead = usuarioAtual.perfil === 'TECH_LEAD';
  const colaboradores = equipe.filter((u) => u.perfil !== 'TV');

  const [usuarioAlvoId, setUsuarioAlvoId] = useState<string>(usuarioAtual.id);
  const [tipoPadrao, setTipoPadrao] = useState<TipoAtividade>('TRANSFORMACAO_DIGITAL');
  const [statusPadrao, setStatusPadrao] = useState<StatusAtividade>('ANDAMENTO');
  const [ambientePadrao, setAmbientePadrao] = useState<Ambiente>('VALIDACAO');

  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [artiaUserNome, setArtiaUserNome] = useState<string | null>(null);
  const [atividades, setAtividades] = useState<ArtiaPendingActivity[]>([]);
  const [importingId, setImportingId] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setLoading(true);
    setErro(null);
    try {
      const res = await api.listarPendentesArtia(
        isTechLead && usuarioAlvoId !== usuarioAtual.id ? usuarioAlvoId : undefined
      );
      setArtiaUserNome(res.artiaUserNome);
      setAtividades(res.atividades);
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível consultar as atividades pendentes no Artia.'
      );
      setAtividades([]);
    } finally {
      setLoading(false);
    }
  }, [isTechLead, usuarioAlvoId, usuarioAtual.id]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function handleImportar(item: ArtiaPendingActivity) {
    setImportingId(item.artiaActivityId);
    setErro(null);
    try {
      const descricaoParts = [
        item.pasta ? `Pasta Artia: ${item.pasta}` : null,
        item.statusArtia ? `Status Artia: ${item.statusArtia}` : null,
        item.prazoEstimado ? `Prazo estimado: ${item.prazoEstimado}` : null,
      ].filter(Boolean);

      await api.importarAtividadeArtia({
        artiaActivityId: item.artiaActivityId,
        folderId: item.folderId,
        titulo: item.titulo,
        descricao: descricaoParts.length > 0 ? descricaoParts.join(' | ') : null,
        tipo: tipoPadrao,
        status: statusPadrao,
        ambiente:
          tipoPadrao === 'PROJETO' || tipoPadrao === 'PAINEL'
            ? ambientePadrao
            : null,
        responsavelId: isTechLead ? usuarioAlvoId : undefined,
      });

      setAtividades((prev) =>
        prev.map((a) =>
          a.artiaActivityId === item.artiaActivityId
            ? { ...a, jaImportada: true }
            : a
        )
      );
      onImported(item.titulo);
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Erro ao importar atividade do Artia.'
      );
    } finally {
      setImportingId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-surface-container-lowest dark:bg-[#1d1b20] border border-outline-variant/60 dark:border-[#494551] rounded-2xl shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-outline-variant/50 dark:border-[#494551] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-on-surface dark:text-[#e6e0e9] flex items-center gap-2">
              <Download className="h-5 w-5 text-primary dark:text-inverse-primary" />
              Importar Atividades Pendentes do Artia
            </h2>
            <p className="text-xs text-on-surface-variant dark:text-[#cbc4d2] mt-0.5">
              {artiaUserNome
                ? `Usuário Artia vinculado: ${artiaUserNome}`
                : 'Consulta em tempo real (somente leitura) das atividades não concluídas no Artia.'}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={carregar}
              disabled={loading}
              title="Atualizar lista do Artia"
              className="p-2 rounded-lg hover:bg-surface-container dark:hover:bg-[#2b2930] text-on-surface-variant dark:text-[#cbc4d2] transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Fechar"
              className="p-2 rounded-lg hover:bg-surface-container dark:hover:bg-[#2b2930] text-on-surface-variant dark:text-[#cbc4d2] transition cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Opções de importação */}
        <div className="px-6 py-3 bg-surface-container-low dark:bg-[#242229] border-b border-outline-variant/40 dark:border-[#494551] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {isTechLead && colaboradores.length > 0 && (
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-on-surface-variant dark:text-[#cbc4d2]">
                Colaborador
              </span>
              <select
                value={usuarioAlvoId}
                onChange={(e) => setUsuarioAlvoId(e.target.value)}
                className="bg-surface-container-lowest dark:bg-[#1d1b20] border border-outline-variant/60 dark:border-[#494551] rounded-lg px-2.5 py-1.5 text-on-surface dark:text-[#e6e0e9]"
              >
                {colaboradores.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1">
            <span className="font-semibold text-on-surface-variant dark:text-[#cbc4d2]">
              Tipo no FlowSync
            </span>
            <select
              value={tipoPadrao}
              onChange={(e) => setTipoPadrao(e.target.value as TipoAtividade)}
              className="bg-surface-container-lowest dark:bg-[#1d1b20] border border-outline-variant/60 dark:border-[#494551] rounded-lg px-2.5 py-1.5 text-on-surface dark:text-[#e6e0e9]"
            >
              {(Object.keys(TIPO_LABELS) as TipoAtividade[]).map((t) => (
                <option key={t} value={t}>
                  {TIPO_LABELS[t]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-semibold text-on-surface-variant dark:text-[#cbc4d2]">
              Status inicial
            </span>
            <select
              value={statusPadrao}
              onChange={(e) => setStatusPadrao(e.target.value as StatusAtividade)}
              className="bg-surface-container-lowest dark:bg-[#1d1b20] border border-outline-variant/60 dark:border-[#494551] rounded-lg px-2.5 py-1.5 text-on-surface dark:text-[#e6e0e9]"
            >
              {(['ANDAMENTO', 'ESPERA', 'PROCESSO_VALIDACAO'] as StatusAtividade[]).map(
                (st) => (
                  <option key={st} value={st}>
                    {STATUS_LABELS[st]}
                  </option>
                )
              )}
            </select>
          </label>

          {(tipoPadrao === 'PROJETO' || tipoPadrao === 'PAINEL') && (
            <label className="flex flex-col gap-1">
              <span className="font-semibold text-on-surface-variant dark:text-[#cbc4d2]">
                Ambiente
              </span>
              <select
                value={ambientePadrao}
                onChange={(e) => setAmbientePadrao(e.target.value as Ambiente)}
                className="bg-surface-container-lowest dark:bg-[#1d1b20] border border-outline-variant/60 dark:border-[#494551] rounded-lg px-2.5 py-1.5 text-on-surface dark:text-[#e6e0e9]"
              >
                {(Object.keys(AMBIENTE_LABELS) as Ambiente[]).map((amb) => (
                  <option key={amb} value={amb}>
                    {AMBIENTE_LABELS[amb]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Corpo */}
        <div className="p-6 overflow-y-auto flex-1 space-y-3">
          {erro && (
            <div className="flex items-start gap-2 rounded-xl bg-error-container/70 text-on-error-container px-4 py-3 text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{erro}</span>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-on-surface-variant dark:text-[#cbc4d2] text-sm">
              <Loader2 className="h-6 w-6 animate-spin text-primary dark:text-inverse-primary" />
              <span>Consultando atividades pendentes no Artia...</span>
            </div>
          ) : atividades.length === 0 ? (
            <div className="py-10 text-center text-sm text-on-surface-variant dark:text-[#cbc4d2]">
              {artiaUserNome
                ? 'Nenhuma atividade pendente encontrada no Artia para este usuário.'
                : 'Usuário não localizado no Artia pelo e-mail ou nome cadastrado no FlowSync.'}
            </div>
          ) : (
            atividades.map((item) => {
              const isImporting = importingId === item.artiaActivityId;
              return (
                <div
                  key={item.artiaActivityId}
                  className="rounded-xl border border-outline-variant/50 dark:border-[#494551] bg-surface-container-low/60 dark:bg-[#25232b] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-surface-container dark:bg-[#322f38] text-on-surface-variant dark:text-[#cbc4d2]">
                        #{item.artiaActivityId}
                      </span>
                      <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-secondary-container/70 dark:bg-primary/25 text-on-secondary-container dark:text-inverse-primary">
                        {item.statusArtia}
                      </span>
                      <span className="text-xs text-on-surface-variant dark:text-[#cbc4d2]">
                        {item.ehResponsavel ? 'Responsável' : 'Participante'}
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-on-surface dark:text-[#e6e0e9] mt-1.5 break-words">
                      {item.titulo}
                    </h3>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-on-surface-variant dark:text-[#cbc4d2]">
                      {item.pasta && (
                        <span className="inline-flex items-center gap-1">
                          <Folder className="h-3.5 w-3.5" />
                          {item.pasta}
                        </span>
                      )}
                      {item.prazoEstimado && (
                        <span>Prazo: {item.prazoEstimado}</span>
                      )}
                      <span>
                        Horas: {(item.esforcoReal ?? 0).toFixed(2)}h
                      </span>
                      <a
                        href={item.linkArtia}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-primary dark:text-inverse-primary hover:underline"
                      >
                        Abrir no Artia
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {item.jaImportada ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        Já importada
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isImporting}
                        onClick={() => handleImportar(item)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary hover:opacity-90 dark:bg-primary-container dark:hover:bg-primary text-on-primary transition cursor-pointer disabled:opacity-50"
                      >
                        {isImporting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4" />
                        )}
                        Importar
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
