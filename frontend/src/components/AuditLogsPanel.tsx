import React, { useEffect, useState } from 'react';
import { History, RefreshCw, X } from 'lucide-react';
import { api } from '../api';
import {
  ACAO_LOG_LABELS,
  AcaoLog,
  Atividade,
  AtividadeLog,
  formatDateTime,
  Usuario,
} from '../types';

export interface AuditLogsPanelProps {
  readonly equipe: Usuario[];
  readonly atividadeSelecionada?: Atividade | null;
  readonly onClearAtividade?: () => void;
}

const ACAO_BADGE: Record<AcaoLog, string> = {
  CRIACAO:
    'bg-primary-fixed text-on-primary-fixed dark:bg-primary/35 dark:text-inverse-primary',
  ATUALIZACAO:
    'bg-surface-container-highest text-on-surface dark:bg-[#2b2930] dark:text-[#e6e0e9]',
  MUDANCA_STATUS:
    'bg-secondary-container text-on-secondary-container dark:bg-secondary/35 dark:text-secondary-fixed',
  MUDANCA_AMBIENTE:
    'bg-tertiary-fixed text-on-tertiary-fixed dark:bg-tertiary/35 dark:text-tertiary-fixed',
  VINCULO_COMMIT:
    'bg-primary-container/20 text-primary dark:bg-primary-container/35 dark:text-inverse-primary',
  SYNC_DUPLA_PAINEL:
    'bg-secondary-fixed text-on-secondary-fixed dark:bg-secondary/35 dark:text-secondary-fixed',
  SYNC_ARTIA_SUCESSO:
    'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
  SYNC_ARTIA_ERRO:
    'bg-error-container text-on-error-container dark:bg-[#93000a]/45 dark:text-[#ffdad6]',
  APONTAMENTO_HORAS_ARTIA:
    'bg-tertiary-fixed text-on-tertiary-fixed dark:bg-tertiary/35 dark:text-tertiary-fixed',
};

export const AuditLogsPanel: React.FC<AuditLogsPanelProps> = ({
  equipe,
  atividadeSelecionada,
  onClearAtividade,
}) => {
  const [logs, setLogs] = useState<AtividadeLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [usuarioId, setUsuarioId] = useState('');
  const [acao, setAcao] = useState('');

  async function carregarLogs() {
    setLoading(true);
    try {
      const res = await api.listarLogsEquipe({
        atividadeId: atividadeSelecionada?.id ?? '',
        usuarioId,
        acao,
      });
      setLogs(res.logs);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    carregarLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atividadeSelecionada?.id, usuarioId, acao]);

  return (
    <div className="bg-surface-container-lowest dark:bg-[#1d1b20] rounded-xl border border-outline-variant/40 dark:border-[#494551]/60 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-outline-variant/30 dark:border-[#494551]/60 bg-surface-container-low dark:bg-[#211f26] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-primary text-on-primary flex items-center justify-center">
            <History className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-on-surface dark:text-[#e6e0e9]">
              Auditoria Imutável (AtividadeLog)
            </h2>
            <p className="text-xs text-on-surface-variant dark:text-[#cbc4d2]">
              Histórico completo de alterações, trocas de ambiente, commits e integrações Artia.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {atividadeSelecionada && onClearAtividade && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary-fixed dark:bg-primary/35 text-on-primary-fixed dark:text-inverse-primary text-xs font-semibold">
              Atividade: {atividadeSelecionada.titulo}
              <button
                onClick={onClearAtividade}
                className="hover:opacity-75 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          )}

          <select
            value={usuarioId}
            onChange={(e) => setUsuarioId(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-outline-variant/50 dark:border-[#494551] bg-surface-container-lowest dark:bg-[#141218] text-xs text-on-surface dark:text-[#e6e0e9]"
          >
            <option value="">Todos os usuários</option>
            {equipe.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nome}
              </option>
            ))}
          </select>

          <select
            value={acao}
            onChange={(e) => setAcao(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-outline-variant/50 dark:border-[#494551] bg-surface-container-lowest dark:bg-[#141218] text-xs text-on-surface dark:text-[#e6e0e9]"
          >
            <option value="">Todas as ações</option>
            {(Object.keys(ACAO_LOG_LABELS) as AcaoLog[]).map((k) => (
              <option key={k} value={k}>
                {ACAO_LOG_LABELS[k]}
              </option>
            ))}
          </select>

          <button
            onClick={carregarLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-outline-variant/50 dark:border-[#494551] bg-surface-container-lowest dark:bg-[#141218] hover:bg-surface-container dark:hover:bg-[#2b2930] text-xs font-medium text-on-surface dark:text-[#e6e0e9] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      <div className="divide-y divide-outline-variant/25 dark:divide-[#494551]/50">
        {loading ? (
          <div className="p-10 text-center text-xs text-outline">
            Carregando logs de auditoria...
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-xs text-outline">
            Nenhum registro de auditoria encontrado para os filtros aplicados.
          </div>
        ) : (
          logs.map((log) => (
            <div
              key={log.id}
              className="p-4 hover:bg-surface-container-low/70 dark:hover:bg-[#211f26]/60 transition"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${ACAO_BADGE[log.acao]}`}
                  >
                    {ACAO_LOG_LABELS[log.acao]}
                  </span>
                  {log.atividade && (
                    <span className="text-sm font-semibold text-on-surface dark:text-[#e6e0e9]">
                      {log.atividade.titulo}
                    </span>
                  )}
                </div>
                <span className="text-xs text-outline dark:text-[#cbc4d2]">
                  <strong className="text-on-surface dark:text-[#e6e0e9]">
                    {log.usuario.nome}
                  </strong>{' '}
                  • <span className="tabular-nums">{formatDateTime(log.criadoEm)}</span>
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                {log.valorAnterior && (
                  <div className="rounded-lg bg-surface-container-low dark:bg-[#141218] border border-outline-variant/30 dark:border-[#494551]/60 p-2.5 overflow-x-auto">
                    <span className="block font-semibold text-outline mb-1">
                      Valor anterior
                    </span>
                    <pre className="text-on-surface-variant dark:text-[#cbc4d2] whitespace-pre-wrap break-all font-mono text-[11px]">
                      {JSON.stringify(log.valorAnterior, null, 2)}
                    </pre>
                  </div>
                )}
                {log.valorNovo && (
                  <div className="rounded-lg bg-primary-fixed/35 dark:bg-primary/15 border border-primary/15 dark:border-primary/30 p-2.5 overflow-x-auto">
                    <span className="block font-semibold text-primary dark:text-inverse-primary mb-1">
                      Valor novo
                    </span>
                    <pre className="text-on-surface dark:text-[#e6e0e9] whitespace-pre-wrap break-all font-mono text-[11px]">
                      {JSON.stringify(log.valorNovo, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
