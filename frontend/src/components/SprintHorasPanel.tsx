import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  ExternalLink,
  Loader2,
  RefreshCw,
  User,
  Users,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  ArtiaClientSprintSummary,
  ArtiaEmployeeMonthSummary,
  ArtiaSprintHoursResult,
} from '../types';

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

interface DonutChartProps {
  slices: DonutSlice[];
  centerPrimary: string;
  centerSecondary: string;
  title: string;
  badgeText?: string;
  emptyText: string;
}

function DonutChart({
  slices,
  centerPrimary,
  centerSecondary,
  title,
  badgeText,
  emptyText,
}: DonutChartProps) {
  const totalBase = slices.reduce((acc, s) => acc + s.horas, 0);
  const radius = 56;
  const strokeWidth = 20;
  const circumference = 2 * Math.PI * radius;
  let accumulated = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6 py-3 pb-4 border-b border-outline-variant/30 dark:border-[#2C4457]/40">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 150 150" className="h-full w-full -rotate-90">
          <circle
            cx="75"
            cy="75"
            r={radius}
            fill="none"
            stroke="currentColor"
            className="text-surface-container dark:text-[#203342]"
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
          <span className="text-base font-extrabold text-on-surface dark:text-[#F0F5F8]">
            {centerPrimary}
          </span>
          <span className="text-[10px] text-outline">{centerSecondary}</span>
        </div>
      </div>

      <div className="flex-1 min-w-0 w-full space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-bold uppercase tracking-wider text-outline">
            {title}
          </span>
          {badgeText && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-error-container text-on-error-container">
              {badgeText}
            </span>
          )}
        </div>

        {slices.length === 0 ? (
          <p className="text-xs text-outline">{emptyText}</p>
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
                      className={`truncate ${s.isRestante
                          ? 'text-outline italic'
                          : 'text-on-surface dark:text-[#F0F5F8] font-medium'
                        }`}
                    >
                      {s.label}
                    </span>
                  </span>
                  <span className="font-mono shrink-0 text-on-surface-variant dark:text-[#9AB3C4]">
                    <strong className="text-on-surface dark:text-[#F0F5F8]">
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

  const estourado =
    cliente.horasDisponiveis !== null && cliente.horasDisponiveis < 0;

  return (
    <DonutChart
      slices={slices}
      centerPrimary={`${cliente.horasRealizadas.toFixed(1)}h`}
      centerSecondary={
        cliente.horasContratadas !== null
          ? `de ${cliente.horasContratadas}h`
          : 'apontadas'
      }
      title="Distribuição de horas no mês"
      badgeText={
        estourado && cliente.horasDisponiveis !== null
          ? `Meta excedida em ${Math.abs(cliente.horasDisponiveis).toFixed(2)}h`
          : undefined
      }
      emptyText="Nenhuma hora apontada e nenhuma meta configurada para este cliente."
    />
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

export interface SprintHorasPanelProps { }

export function SprintHorasPanel(_props: SprintHorasPanelProps) {
  const [monthValue, setMonthValue] = useState(getCurrentMonthInput);
  const [filtroUsuario, setFiltroUsuario] = useState('');
  const [visao, setVisao] = useState<'cliente' | 'funcionario'>('cliente');
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [dados, setDados] = useState<ArtiaSprintHoursResult | null>(null);
  const [expandidoCliente, setExpandidoCliente] = useState<string | null>(null);
  const [expandidoFunc, setExpandidoFunc] = useState<string | null>(null);

  const carregar = useCallback(
    async (forceRefresh = false, silencioso = false) => {
      if (!silencioso) {
        setLoading(true);
        setErro(null);
      }
      try {
        const mesAno = monthInputToMesAno(monthValue);
        const res = await api.listarHorasSprintsArtia(mesAno, forceRefresh);
        setDados(res);
        if (silencioso) setErro(null);
      } catch (err) {
        if (!silencioso) {
          setErro(
            err instanceof ApiError
              ? err.message
              : 'Não foi possível contabilizar as horas das sprints no Artia.'
          );
          setDados(null);
        }
      } finally {
        if (!silencioso) setLoading(false);
      }
    },
    [monthValue]
  );

  useEffect(() => {
    carregar(false, false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        carregar(false, true);
      }
    }, 300_000);
    return () => window.clearInterval(timer);
  }, [carregar]);

  const usuariosDisponiveis = useMemo(() => {
    if (!dados) return [];
    const nomes = new Set<string>();
    for (const c of dados.clientes) {
      for (const a of c.atividades) {
        nomes.add(a.responsavelArtia ?? 'Sem responsável');
      }
    }
    for (const f of dados.funcionarios ?? []) {
      nomes.add(f.nome);
    }
    return Array.from(nomes).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [dados]);

  useEffect(() => {
    if (filtroUsuario && !usuariosDisponiveis.includes(filtroUsuario)) {
      setFiltroUsuario('');
    }
  }, [filtroUsuario, usuariosDisponiveis]);

  const dadosExibidos = useMemo<ArtiaSprintHoursResult | null>(() => {
    if (!dados) return null;
    if (!filtroUsuario) return dados;

    const clientes = dados.clientes
      .map((c) => {
        const atividades = c.atividades.filter(
          (a) => (a.responsavelArtia ?? 'Sem responsável') === filtroUsuario
        );
        if (atividades.length === 0) return null;
        const horasRealizadas = Number(
          atividades.reduce((acc, a) => acc + a.horasRealizadas, 0).toFixed(2)
        );
        const horasEmSprint = Number(
          atividades
            .filter((a) => a.emSprint)
            .reduce((acc, a) => acc + a.horasRealizadas, 0)
            .toFixed(2)
        );
        const horasForaSprint = Number(
          atividades
            .filter((a) => !a.emSprint)
            .reduce((acc, a) => acc + a.horasRealizadas, 0)
            .toFixed(2)
        );
        const atividadesConcluidas = atividades.filter((a) => a.concluida).length;
        // Mantém horasContratadas/horasDisponiveis reais do cliente para não inflar o saldo restante
        return {
          ...c,
          atividades,
          totalAtividades: atividades.length,
          atividadesConcluidas,
          atividadesPendentes: atividades.length - atividadesConcluidas,
          horasRealizadas,
          horasEmSprint,
          horasForaSprint,
        };
      })
      .filter((c): c is ArtiaClientSprintSummary => c !== null)
      .sort(
        (a, b) =>
          b.horasRealizadas - a.horasRealizadas ||
          a.cliente.localeCompare(b.cliente)
      );

    return {
      ...dados,
      totalClientes: clientes.length,
      totalAtividades: clientes.reduce((acc, c) => acc + c.totalAtividades, 0),
      totalHorasRealizadas: Number(
        clientes.reduce((acc, c) => acc + c.horasRealizadas, 0).toFixed(2)
      ),
      clientes,
    };
  }, [dados, filtroUsuario]);

  // Visão "Por Funcionário" usa todos os lançamentos reais do mês (listingTimeEntriesV2), incluindo atividades fora de Sprint
  const funcionariosExibidos = useMemo<ArtiaEmployeeMonthSummary[]>(() => {
    const lista = dados?.funcionarios ?? [];
    if (!filtroUsuario) return lista;
    return lista.filter((f) => f.nome === filtroUsuario);
  }, [dados, filtroUsuario]);

  const totalHorasFuncionarios = useMemo(
    () =>
      Number(
        funcionariosExibidos.reduce((acc, f) => acc + f.totalHoras, 0).toFixed(2)
      ),
    [funcionariosExibidos]
  );

  return (
    <section className="space-y-6">
      {/* Cabeçalho com alternador de visão, filtro de usuário e mês/ano — Padrão Stitch */}
      <div className="bg-surface-container-lowest dark:bg-[#15232F] border border-outline-variant/40 dark:border-[#2C4457]/60 rounded-xl p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold tracking-tight text-on-surface dark:text-[#F0F5F8]">
              {visao === 'funcionario'
                ? 'Horas Investidas por Funcionário — Artia'
                : 'Horas por Cliente / Sprint — Artia'}
            </h2>
            <p className="text-xs text-on-surface-variant dark:text-[#9AB3C4] mt-0.5">
              {visao === 'funcionario'
                ? `Todos os lançamentos de horas do mês ${monthInputToMesAno(monthValue)} (dentro e fora de Sprints).`
                : `Apontamento geral de horas do mês ${monthInputToMesAno(monthValue)} por cliente (Sprint + fora de Sprint).`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Alternador de visão: Por Cliente vs Por Funcionário */}
          <div className="inline-flex rounded-lg bg-surface-container dark:bg-[#203342] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setVisao('cliente')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition cursor-pointer ${visao === 'cliente'
                  ? 'bg-surface-container-lowest dark:bg-[#15232F] text-primary dark:text-inverse-primary shadow-xs font-bold'
                  : 'text-on-surface-variant dark:text-[#9AB3C4] hover:text-on-surface dark:hover:text-[#F0F5F8]'
                }`}
            >
              <Building2 className="h-3.5 w-3.5" />
              Por Cliente
            </button>
            <button
              type="button"
              onClick={() => setVisao('funcionario')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition cursor-pointer ${visao === 'funcionario'
                  ? 'bg-surface-container-lowest dark:bg-[#15232F] text-primary dark:text-inverse-primary shadow-xs font-bold'
                  : 'text-on-surface-variant dark:text-[#9AB3C4] hover:text-on-surface dark:hover:text-[#F0F5F8]'
                }`}
            >
              <Users className="h-3.5 w-3.5" />
              Por Funcionário
            </button>
          </div>

          {usuariosDisponiveis.length > 0 && (
            <label className="inline-flex items-center gap-2 bg-surface-container dark:bg-[#203342] px-3 py-1.5 rounded-lg text-xs text-on-surface dark:text-[#F0F5F8] max-w-full">
              <User className="h-3.5 w-3.5 text-primary dark:text-inverse-primary shrink-0" />
              <select
                value={filtroUsuario}
                onChange={(e) => setFiltroUsuario(e.target.value)}
                aria-label="Filtrar por usuário"
                className="bg-transparent border-none focus:outline-none text-xs font-medium text-on-surface dark:text-[#F0F5F8] max-w-[210px] truncate"
              >
                <option value="">Todos os usuários</option>
                {usuariosDisponiveis.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="inline-flex items-center gap-2 bg-surface-container dark:bg-[#203342] px-3 py-1.5 rounded-lg text-xs text-on-surface dark:text-[#F0F5F8]">
            <Calendar className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
            <input
              type="month"
              value={monthValue}
              onChange={(e) => setMonthValue(e.target.value)}
              className="bg-transparent border-none focus:outline-none text-xs font-medium text-on-surface dark:text-[#F0F5F8]"
            />
          </label>
        </div>
      </div>

      {erro && (
        <div className="flex items-start gap-2 rounded-xl bg-error-container dark:bg-[#6E1C07]/35 border border-error/30 text-on-error-container dark:text-[#FAD4C8] px-4 py-3 text-xs font-medium">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{erro}</span>
        </div>
      )}

      {/* KPIs (alinhados aos KPI Cards Stitch) */}
      {dadosExibidos && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-[#15232F] border border-outline-variant/40 dark:border-[#2C4457]/60 rounded-xl p-4 shadow-xs flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant dark:text-[#9AB3C4]">
                {visao === 'funcionario'
                  ? `Funcionários (${dadosExibidos.mesAno})`
                  : `Clientes no Mês (${dadosExibidos.mesAno})`}
              </div>
              <div className="text-2xl font-bold text-on-surface dark:text-[#F0F5F8] mt-1 tabular-nums">
                {visao === 'funcionario'
                  ? funcionariosExibidos.length
                  : dadosExibidos.totalClientes}
              </div>
            </div>
            <div className="h-11 w-11 rounded-lg bg-secondary-container dark:bg-secondary/35 text-secondary dark:text-secondary-fixed flex items-center justify-center shrink-0">
              {visao === 'funcionario' ? (
                <Users className="h-5 w-5" />
              ) : (
                <Building2 className="h-5 w-5" />
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-[#15232F] border border-outline-variant/40 dark:border-[#2C4457]/60 rounded-xl p-4 shadow-xs flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant dark:text-[#9AB3C4]">
                {filtroUsuario
                  ? `Horas (${filtroUsuario})`
                  : visao === 'funcionario'
                    ? 'Horas Lançadas no Mês (Total)'
                    : 'Horas Apontadas no Mês'}
              </div>
              <div className="text-2xl font-bold text-primary dark:text-inverse-primary mt-1 tabular-nums">
                {(visao === 'funcionario'
                  ? totalHorasFuncionarios
                  : dadosExibidos.totalHorasRealizadas
                ).toFixed(2)}
                h
              </div>
            </div>
            <div className="h-11 w-11 rounded-lg bg-primary-container/15 dark:bg-primary-container/30 text-primary dark:text-inverse-primary flex items-center justify-center shrink-0">
              <Clock className="h-5 w-5" />
            </div>
          </div>

          <div className="bg-white dark:bg-[#15232F] border border-outline-variant/40 dark:border-[#2C4457]/60 rounded-xl p-4 shadow-xs flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant dark:text-[#9AB3C4]">
                {visao === 'funcionario'
                  ? 'Lançamentos de Horas'
                  : 'Atividades Contabilizadas'}
              </div>
              <div className="text-2xl font-bold text-on-surface dark:text-[#F0F5F8] mt-1 tabular-nums">
                {visao === 'funcionario'
                  ? funcionariosExibidos.reduce(
                    (acc, f) => acc + f.totalLancamentos,
                    0
                  )
                  : dadosExibidos.totalAtividades}
              </div>
            </div>
            <div className="h-11 w-11 rounded-lg bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
              <ClipboardList className="h-5 w-5" />
            </div>
          </div>
        </div>
      )}

      {/* Lista por Funcionário (TimeEntriesV2: Sprint + Fora de Sprint) ou por Cliente (Sprints) */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-sm text-outline">
          <Loader2 className="h-6 w-6 animate-spin text-primary dark:text-inverse-primary" />
          <span>Contabilizando horas no Artia...</span>
        </div>
      ) : visao === 'funcionario' ? (
        funcionariosExibidos.length === 0 ? (
          <div className="bg-surface-container-lowest dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 py-14 text-center text-sm text-outline">
            Nenhum lançamento de horas encontrado em{' '}
            <strong className="text-on-surface dark:text-[#F0F5F8]">
              {monthInputToMesAno(monthValue)}
            </strong>
            {filtroUsuario ? ` para ${filtroUsuario}` : ''}.
          </div>
        ) : (
          <div className="space-y-3">
            {funcionariosExibidos.map((f) => {
              const aberto = expandidoFunc === f.nome;
              const pctEquipe =
                totalHorasFuncionarios > 0
                  ? Math.round((f.totalHoras / totalHorasFuncionarios) * 100)
                  : 0;
              const destinosComCor = f.porDestino.map((d, idx) => ({
                ...d,
                color: DONUT_COLORS[idx % DONUT_COLORS.length],
                label: d.emSprint ? d.destino : `${d.destino} (Fora de Sprint)`,
              }));
              const slicesDestino: DonutSlice[] = destinosComCor
                .filter((x) => x.horas > 0)
                .map((x) => ({
                  label: x.label,
                  horas: x.horas,
                  color: x.color,
                }));

              return (
                <div
                  key={f.nome}
                  className="bg-surface-container-lowest dark:bg-[#15232F] border border-outline-variant/40 dark:border-[#2C4457]/60 rounded-xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandidoFunc(aberto ? null : f.nome)}
                    className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-4 text-left hover:bg-surface-container-low dark:hover:bg-[#1C2D3B] transition cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-base font-bold text-on-surface dark:text-[#F0F5F8]">
                          {f.nome}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-surface-container dark:bg-[#203342] text-outline font-medium">
                          Sprint: {f.horasEmSprint.toFixed(1)}h • Fora de Sprint:{' '}
                          {f.horasForaSprint.toFixed(1)}h
                        </span>
                      </div>

                      <div className="text-xs text-outline">
                        {f.atividades.length} atividade(s) • {f.totalLancamentos}{' '}
                        lançamento(s) • {pctEquipe}% das horas do mês
                      </div>

                      {f.totalHoras > 0 && (
                        <div className="space-y-1 pt-0.5 max-w-2xl">
                          <div className="h-2 w-full rounded-full bg-surface-container dark:bg-[#203342] overflow-hidden flex">
                            {destinosComCor
                              .filter((x) => x.horas > 0)
                              .map((x) => (
                                <div
                                  key={x.label}
                                  style={{
                                    width: `${(x.horas / f.totalHoras) * 100}%`,
                                    backgroundColor: x.color,
                                  }}
                                  title={`${x.label}: ${x.horas.toFixed(2)}h`}
                                />
                              ))}
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-outline">
                            {destinosComCor
                              .filter((x) => x.horas > 0)
                              .map((x) => (
                                <span
                                  key={x.label}
                                  className="inline-flex items-center gap-1"
                                >
                                  <span
                                    className="h-2 w-2 rounded-full shrink-0"
                                    style={{ backgroundColor: x.color }}
                                  />
                                  {x.label}:{' '}
                                  <strong className="text-on-surface-variant dark:text-[#9AB3C4]">
                                    {x.horas.toFixed(1)}h
                                  </strong>
                                </span>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-5 shrink-0">
                      <div className="text-right">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-outline">
                          Total no mês
                        </div>
                        <div className="text-lg font-extrabold text-primary dark:text-inverse-primary">
                          {f.totalHoras.toFixed(2)}h
                        </div>
                      </div>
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
                    <div className="border-t border-outline-variant/30 dark:border-[#2C4457]/60 px-5 py-4 bg-surface-container-low/50 dark:bg-[#0E1922]/60 space-y-3">
                      <DonutChart
                        slices={slicesDestino}
                        centerPrimary={`${f.totalHoras.toFixed(1)}h`}
                        centerSecondary="no mês"
                        title={`Onde ${f.nome} investiu as horas em ${dadosExibidos?.mesAno ?? ''}`}
                        emptyText="Nenhuma hora lançada por este funcionário no mês."
                      />

                      <div className="divide-y divide-outline-variant/30 dark:divide-[#2C4457]/40">
                        {f.atividades.map((a) => (
                          <div
                            key={`${a.artiaActivityId}-${a.folderId ?? '0'}`}
                            className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-on-surface dark:text-[#F0F5F8] break-words">
                                {a.observacao || `Atividade #${a.artiaActivityId}`}
                              </div>
                              <div className="text-[11px] text-outline mt-0.5 flex flex-wrap items-center gap-2">
                                <span className="px-2 py-0.5 rounded bg-secondary-container/70 dark:bg-primary/25 text-on-secondary-container dark:text-inverse-primary font-semibold">
                                  {a.destino}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded font-semibold ${a.emSprint
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                    }`}
                                >
                                  {a.emSprint ? 'Sprint' : 'Fora de Sprint'}
                                </span>
                                {a.pasta && <span>Pasta: {a.pasta}</span>}
                                {a.ultimaData && <span>Último: {a.ultimaData}</span>}
                                <a
                                  href={a.linkArtia}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-primary dark:text-inverse-primary hover:underline"
                                >
                                  Artia #{a.artiaActivityId}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono font-bold text-on-surface dark:text-[#F0F5F8]">
                              {a.horas.toFixed(2)}h
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : !dadosExibidos || dadosExibidos.clientes.length === 0 ? (
        <div className="bg-surface-container-lowest dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 py-14 text-center text-sm text-outline">
          Nenhuma pasta de Sprint ou apontamento encontrado para{' '}
          <strong className="text-on-surface dark:text-[#F0F5F8]">
            {monthInputToMesAno(monthValue)}
          </strong>
          {filtroUsuario ? ` com atividades de ${filtroUsuario}` : ''}.
        </div>
      ) : (
        <div className="space-y-3">
          {dadosExibidos.clientes.map((c) => {
            const aberto = expandidoCliente === c.cliente;
            const estourado =
              c.horasDisponiveis !== null && c.horasDisponiveis < 0;
            const usoPct =
              c.horasContratadas && c.horasContratadas > 0
                ? Math.min(100, (c.horasRealizadas / c.horasContratadas) * 100)
                : null;

            return (
              <div
                key={c.cliente}
                className="bg-surface-container-lowest dark:bg-[#15232F] border border-outline-variant/40 dark:border-[#2C4457]/60 rounded-xl overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandidoCliente(aberto ? null : c.cliente)}
                  className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-4 text-left hover:bg-surface-container-low dark:hover:bg-[#1C2D3B] transition cursor-pointer"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-base font-bold text-on-surface dark:text-[#F0F5F8]">
                        {c.cliente}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-surface-container dark:bg-[#203342] text-outline font-medium">
                        {c.sprintNome}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded-full bg-surface-container dark:bg-[#203342] text-outline font-medium">
                        Sprint: {c.horasEmSprint.toFixed(1)}h • Fora de Sprint:{' '}
                        {c.horasForaSprint.toFixed(1)}h
                      </span>
                    </div>
                    <div className="text-xs text-outline">
                      {c.totalAtividades} atividade(s) • {c.atividadesConcluidas}{' '}
                      concluída(s) • {c.atividadesPendentes} pendente(s)
                    </div>
                    {usoPct !== null && (
                      <div className="max-w-xs pt-1">
                        <div className="h-1.5 w-full rounded-full bg-surface-container dark:bg-[#203342] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${estourado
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
                          className={`text-sm font-bold ${estourado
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
                  <div className="border-t border-outline-variant/30 dark:border-[#2C4457]/60 px-5 py-4 bg-surface-container-low/50 dark:bg-[#0E1922]/60 space-y-3">
                    <SprintDonutChart cliente={c} />

                    {c.atividades.length === 0 ? (
                      <p className="text-xs text-outline py-2">
                        Nenhuma hora apontada para este cliente neste mês.
                      </p>
                    ) : (
                      <div className="divide-y divide-outline-variant/30 dark:divide-[#2C4457]/40">
                        {c.atividades.map((a) => (
                          <div
                            key={`${a.artiaActivityId}-${a.responsavelArtia ?? 'sem'}-${a.emSprint ? 's' : 'f'}`}
                            className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-on-surface dark:text-[#F0F5F8] break-words">
                                {a.titulo}
                              </div>
                              <div className="text-[11px] text-outline mt-0.5 flex flex-wrap items-center gap-2">
                                <span
                                  className={`px-2 py-0.5 rounded font-semibold ${a.emSprint
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                    }`}
                                >
                                  {a.emSprint ? 'Sprint' : 'Fora de Sprint'}
                                </span>
                                <span>{a.responsavelArtia ?? 'Sem responsável'}</span>
                                <span>•</span>
                                <span>{a.statusArtia}</span>
                                {a.pasta && (
                                  <>
                                    <span>•</span>
                                    <span>Pasta: {a.pasta}</span>
                                  </>
                                )}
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
                            <div className="shrink-0 text-right font-mono font-bold text-on-surface dark:text-[#F0F5F8]">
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
