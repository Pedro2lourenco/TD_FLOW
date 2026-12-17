import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { api, ApiError } from '../api';
import { ArtiaClientSprintSummary, ArtiaSprintHoursResult } from '../types';

const DONUT_COLORS = [
  '#6750a4', // roxo FlowSync
  '#0ea5e9', // azul
  '#10b981', // verde
  '#f59e0b', // âmbar
  '#ec4899', // rosa
  '#14b8a6', // teal
  '#8b5cf6', // violeta
  '#f97316', // laranja
];

interface DonutSlice {
  label: string;
  horas: number;
  color: string;
  isRestante?: boolean;
}

function SprintDonutChart({ cliente }: { cliente: ArtiaClientSprintSummary }) {
  const porPessoa = new Map<string, number>();
  for (const a of cliente.atividades) {
    if (a.horasRealizadas <= 0) continue;
    const nome = a.responsavelArtia ?? 'Sem responsável';
    porPessoa.set(nome, (porPessoa.get(nome) ?? 0) + a.horasRealizadas);
  }

  const slices: DonutSlice[] = Array.from(porPessoa.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label, horas], idx) => ({
      label,
      horas: Number(horas.toFixed(2)),
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
    }));

  if (cliente.horasDisponiveis !== null && cliente.horasDisponiveis > 0) {
    slices.push({
      label: 'Disponível (falta)',
      horas: cliente.horasDisponiveis,
      color: '#94a3b8',
      isRestante: true,
    });
  }

  const totalBase = slices.reduce((acc, s) => acc + s.horas, 0);
  const radius = 56;
  const strokeWidth = 20;
  const circumference = 2 * Math.PI * radius;
  let accumulated = 0;

  const estourado =
    cliente.horasDisponiveis !== null && cliente.horasDisponiveis < 0;

  return (
    <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6 py-3 pb-4 border-b border-outline-variant/30 dark:border-[#494551]/40">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 150 150" className="h-full w-full -rotate-90">
          <circle
            cx="75"
            cy="75"
            r={radius}
            fill="none"
            stroke="currentColor"
            className="text-surface-container dark:text-[#2b2930]"
            strokeWidth={strokeWidth}
          />
          {totalBase > 0 &&
            slices.map((s) => {
              const frac = s.horas / totalBase;
              const dash = frac * circumference;
              const offset = -(accumulated / totalBase) * circumference;
              accumulated += s.horas;
              return (
                <circle
                  key={s.label}
                  cx="75"
                  cy="75"
                  r={radius}
                  fill="none"
                  stroke={s.color}
                  strokeOpacity={s.isRestante ? 0.35 : 1}
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={offset}
                >
                  <title>{`${s.label}: ${s.horas.toFixed(2)}h`}</title>
                </circle>
              );
            })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="text-base font-extrabold text-on-surface dark:text-[#e6e0e9]">
            {cliente.horasRealizadas.toFixed(1)}h
          </span>
          <span className="text-[10px] text-outline">
            {cliente.horasContratadas !== null
              ? `de ${cliente.horasContratadas}h`
              : 'apontadas'}
          </span>
        </div>
      </div>

      <div className="flex-1 min-w-0 w-full space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-bold uppercase tracking-wider text-outline">
            Distribuição de horas na sprint
          </span>
          {estourado && cliente.horasDisponiveis !== null && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-error-container text-on-error-container">
              Meta excedida em {Math.abs(cliente.horasDisponiveis).toFixed(2)}h
            </span>
          )}
        </div>

        {slices.length === 0 ? (
          <p className="text-xs text-outline">
            Nenhuma hora apontada e nenhuma meta configurada para este cliente.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
            {slices.map((s) => {
              const pct = totalBase > 0 ? Math.round((s.horas / totalBase) * 100) : 0;
              return (
                <div
                  key={s.label}
                  className="flex items-center justify-between gap-2 min-w-0"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: s.color,
                        opacity: s.isRestante ? 0.45 : 1,
                      }}
                    />
                    <span
                      className={`truncate ${
                        s.isRestante
                          ? 'text-outline italic'
                          : 'text-on-surface dark:text-[#e6e0e9] font-medium'
                      }`}
                    >
                      {s.label}
                    </span>
                  </span>
                  <span className="font-mono shrink-0 text-on-surface-variant dark:text-[#cbc4d2]">
                    <strong className="text-on-surface dark:text-[#e6e0e9]">
                      {s.horas.toFixed(2)}h
                    </strong>{' '}
                    ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function getCurrentMonthInput(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function monthInputToMesAno(value: string): string {
  const [year, month] = value.split('-');
  return month && year ? `${month}/${year}` : '';
}

export function SprintHorasPanel() {
  const [monthValue, setMonthValue] = useState(getCurrentMonthInput);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [dados, setDados] = useState<ArtiaSprintHoursResult | null>(null);
  const [expandidoId, setExpandidoId] = useState<number | null>(null);

  const carregar = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setErro(null);
      try {
        const mesAno = monthInputToMesAno(monthValue);
        const res = await api.listarHorasSprintsArtia(mesAno, forceRefresh);
        setDados(res);
      } catch (err) {
        setErro(
          err instanceof ApiError
            ? err.message
            : 'Não foi possível contabilizar as horas das sprints no Artia.'
        );
        setDados(null);
      } finally {
        setLoading(false);
      }
    },
    [monthValue]
  );

  useEffect(() => {
    carregar(false);
  }, [carregar]);

  return (
    <section className="space-y-6">
      {/* Cabeçalho com filtro de mês/ano */}
      <div className="bg-surface-container-lowest dark:bg-[#1d1b20] border border-outline-variant/40 dark:border-[#494551]/60 rounded-xl px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-primary dark:text-inverse-primary">
            Horas por Cliente / Sprint — Artia
          </h2>
          <p className="text-xs text-outline mt-0.5">
            Contabilização exclusiva para Tech Lead das pastas{' '}
            <span className="font-medium">
              Cliente &gt; Sprints &gt; {monthInputToMesAno(monthValue)}
            </span>{' '}
            (somente leitura).
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <label className="inline-flex items-center gap-2 bg-surface-container dark:bg-[#2b2930] px-3 py-1.5 rounded-lg text-xs text-on-surface dark:text-[#e6e0e9]">
            <Calendar className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
            <input
              type="month"
              value={monthValue}
              onChange={(e) => setMonthValue(e.target.value)}
              className="bg-transparent border-none focus:outline-none text-xs font-medium text-on-surface dark:text-[#e6e0e9]"
            />
          </label>

          <button
            type="button"
            onClick={() => carregar(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-surface-container dark:bg-[#2b2930] hover:bg-surface-container-high dark:hover:bg-[#322f35] text-on-surface dark:text-[#e6e0e9] transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {erro && (
        <div className="flex items-start gap-2 rounded-xl bg-error-container/70 text-on-error-container px-4 py-3 text-xs">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{erro}</span>
        </div>
      )}

      {/* KPIs da Sprint */}
      {dados && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-surface-container-lowest dark:bg-[#1d1b20] border border-outline-variant/40 dark:border-[#494551]/60 rounded-xl p-5 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-outline">
                Clientes na Sprint ({dados.mesAno})
              </div>
              <div className="text-3xl font-extrabold text-on-surface dark:text-[#e6e0e9] mt-1">
                {dados.totalClientes}
              </div>
            </div>
            <div className="h-10 w-10 rounded-xl bg-secondary-container/70 dark:bg-primary/25 text-primary dark:text-inverse-primary flex items-center justify-center">
              <Building2 className="h-5 w-5" />
            </div>
          </div>

          <div className="bg-surface-container-lowest dark:bg-[#1d1b20] border border-outline-variant/40 dark:border-[#494551]/60 rounded-xl p-5 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-outline">
                Horas Apontadas (Total)
              </div>
              <div className="text-3xl font-extrabold text-primary dark:text-inverse-primary mt-1">
                {dados.totalHorasRealizadas.toFixed(2)}h
              </div>
            </div>
            <div className="h-10 w-10 rounded-xl bg-primary-fixed dark:bg-primary-container/40 text-on-primary-fixed dark:text-primary-fixed flex items-center justify-center">
              <Clock className="h-5 w-5" />
            </div>
          </div>

          <div className="bg-surface-container-lowest dark:bg-[#1d1b20] border border-outline-variant/40 dark:border-[#494551]/60 rounded-xl p-5 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-outline">
                Atividades Contabilizadas
              </div>
              <div className="text-3xl font-extrabold text-on-surface dark:text-[#e6e0e9] mt-1">
                {dados.totalAtividades}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lista por Cliente */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-sm text-outline">
          <Loader2 className="h-6 w-6 animate-spin text-primary dark:text-inverse-primary" />
          <span>Contabilizando horas das sprints no Artia...</span>
        </div>
      ) : !dados || dados.clientes.length === 0 ? (
        <div className="bg-surface-container-lowest dark:bg-[#1d1b20] rounded-xl border border-outline-variant/40 dark:border-[#494551]/60 py-14 text-center text-sm text-outline">
          Nenhuma pasta de Sprint encontrada para{' '}
          <strong className="text-on-surface dark:text-[#e6e0e9]">
            {monthInputToMesAno(monthValue)}
          </strong>
          .
        </div>
      ) : (
        <div className="space-y-3">
          {dados.clientes.map((c) => {
            const aberto = expandidoId === c.folderId;
            const estourado =
              c.horasDisponiveis !== null && c.horasDisponiveis < 0;
            const usoPct =
              c.horasContratadas && c.horasContratadas > 0
                ? Math.min(100, (c.horasRealizadas / c.horasContratadas) * 100)
                : null;

            return (
              <div
                key={c.folderId}
                className="bg-surface-container-lowest dark:bg-[#1d1b20] border border-outline-variant/40 dark:border-[#494551]/60 rounded-xl overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandidoId(aberto ? null : c.folderId)}
                  className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-4 text-left hover:bg-surface-container-low/60 dark:hover:bg-[#242229] transition cursor-pointer"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-base font-bold text-on-surface dark:text-[#e6e0e9]">
                        {c.cliente}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-surface-container dark:bg-[#2b2930] text-outline font-medium">
                        {c.sprintNome}
                      </span>
                    </div>
                    <div className="text-xs text-outline">
                      {c.totalAtividades} atividade(s) • {c.atividadesConcluidas} concluída(s) •{' '}
                      {c.atividadesPendentes} pendente(s)
                    </div>
                    {usoPct !== null && (
                      <div className="max-w-xs pt-1">
                        <div className="h-1.5 w-full rounded-full bg-surface-container dark:bg-[#2b2930] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              estourado
                                ? 'bg-error'
                                : 'bg-primary dark:bg-inverse-primary'
                            }`}
                            style={{ width: `${usoPct}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-6 shrink-0">
                    <div className="text-right">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-outline">
                        Apontadas
                      </div>
                      <div className="text-lg font-extrabold text-primary dark:text-inverse-primary">
                        {c.horasRealizadas.toFixed(2)}h
                      </div>
                    </div>

                    {c.horasContratadas !== null && c.horasDisponiveis !== null && (
                      <div className="text-right">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-outline">
                          Disponíveis ({c.horasContratadas}h)
                        </div>
                        <div
                          className={`text-sm font-bold ${
                            estourado
                              ? 'text-error'
                              : 'text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {c.horasDisponiveis.toFixed(2)}h
                        </div>
                      </div>
                    )}

                    <div className="text-outline">
                      {aberto ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </div>
                  </div>
                </button>

                {aberto && (
                  <div className="border-t border-outline-variant/40 dark:border-[#494551]/60 px-5 py-3 bg-surface-container-low/40 dark:bg-[#19171c] space-y-3">
                    <SprintDonutChart cliente={c} />

                    {c.atividades.length === 0 ? (
                      <p className="text-xs text-outline py-2">
                        Nenhuma atividade registrada nesta sprint.
                      </p>
                    ) : (
                      <div className="divide-y divide-outline-variant/30 dark:divide-[#494551]/40">
                        {c.atividades.map((a) => (
                          <div
                            key={a.artiaActivityId}
                            className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-on-surface dark:text-[#e6e0e9] break-words">
                                {a.titulo}
                              </div>
                              <div className="text-[11px] text-outline mt-0.5 flex flex-wrap items-center gap-2">
                                <span>{a.responsavelArtia ?? 'Sem responsável'}</span>
                                <span>•</span>
                                <span>{a.statusArtia}</span>
                                <a
                                  href={a.linkArtia}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-primary dark:text-inverse-primary hover:underline"
                                >
                                  Artia #{a.artiaActivityId}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                                {a.linkGlpi && (
                                  <a
                                    href={a.linkGlpi}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-0.5 text-primary dark:text-inverse-primary hover:underline"
                                  >
                                    GLPI
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono font-bold text-on-surface dark:text-[#e6e0e9]">
                              {a.horasRealizadas.toFixed(2)}h
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
