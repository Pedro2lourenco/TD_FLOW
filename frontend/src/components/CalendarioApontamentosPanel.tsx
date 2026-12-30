import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar as CalendarIcon,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  Users,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  CalendarioDiaCalculado,
  CalendarioMembroEquipeResumo,
  CalendarioMensalResponse,
  TipoExcecaoCalendario,
  Usuario,
} from '../types';

export interface CalendarioApontamentosPanelProps {
  readonly usuarioAtual: Usuario;
  readonly realtimeVersion: number;
  readonly modoEquipeInicial?: boolean;
  readonly onApontarNaData: (dataIso: string) => void;
  readonly onMutated?: () => void;
}

const MESES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

const DIAS_SEMANA_CURTO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const DIAS_SEMANA_LONGO = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

const DESTINO_COLORS = [
  '#006A6A',
  '#0ea5e9',
  '#10b981',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#14b8a6',
  '#f97316',
];

function mesAnoAtualSp(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? String(new Date().getFullYear());
  const m =
    parts.find((p) => p.type === 'month')?.value ??
    String(new Date().getMonth() + 1).padStart(2, '0');
  return `${m}/${y}`;
}

function deslocarMesAno(mesAno: string, delta: number): string {
  const [mmStr, yyStr] = mesAno.split('/');
  const d = new Date(Date.UTC(Number(yyStr), Number(mmStr) - 1 + delta, 1));
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

function formatarDataBr(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function formatarHoras(h: number): string {
  return `${h.toFixed(h % 1 === 0 ? 0 : 1)}h`;
}

function BarraDivisaoTipos({
  trabalho,
  horaExtra,
  ausencia,
  outros,
  total,
}: {
  trabalho: number;
  horaExtra: number;
  ausencia: number;
  outros: number;
  total: number;
}) {
  if (total <= 0) {
    return (
      <div className="h-2 w-full rounded-full bg-surface-container dark:bg-[#203342]" />
    );
  }
  const pct = (v: number) => `${Math.max(0, (v / total) * 100).toFixed(1)}%`;
  return (
    <div className="h-2 w-full rounded-full bg-surface-container dark:bg-[#203342] overflow-hidden flex">
      {trabalho > 0 && (
        <div
          style={{ width: pct(trabalho) }}
          className="h-full bg-primary dark:bg-inverse-primary"
          title={`Período de Trabalho: ${trabalho.toFixed(2)}h`}
        />
      )}
      {horaExtra > 0 && (
        <div
          style={{ width: pct(horaExtra) }}
          className="h-full bg-violet-500"
          title={`Hora Extra: ${horaExtra.toFixed(2)}h`}
        />
      )}
      {ausencia > 0 && (
        <div
          style={{ width: pct(ausencia) }}
          className="h-full bg-amber-500"
          title={`Ausência: ${ausencia.toFixed(2)}h`}
        />
      )}
      {outros > 0 && (
        <div
          style={{ width: pct(outros) }}
          className="h-full bg-slate-400"
          title={`Outros: ${outros.toFixed(2)}h`}
        />
      )}
    </div>
  );
}

export const CalendarioApontamentosPanel: React.FC<CalendarioApontamentosPanelProps> = ({
  usuarioAtual,
  realtimeVersion,
  modoEquipeInicial = false,
  onApontarNaData,
  onMutated,
}) => {
  const isTechLead = usuarioAtual.perfil === 'TECH_LEAD';

  const [mesAno, setMesAno] = useState<string>(mesAnoAtualSp);
  const [subAba, setSubAba] = useState<'calendario' | 'equipe'>(
    isTechLead && modoEquipeInicial ? 'equipe' : 'calendario'
  );
  const [alvoArtiaUserId, setAlvoArtiaUserId] = useState<number | null>(null);
  const [dados, setDados] = useState<CalendarioMensalResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [diaSelecionadoIso, setDiaSelecionadoIso] = useState<string | null>(null);

  // Editor de exceção do dia (Tech Lead)
  const [editandoExcecao, setEditandoExcecao] = useState(false);
  const [exTipo, setExTipo] = useState<TipoExcecaoCalendario>('FERIADO');
  const [exNome, setExNome] = useState('');
  const [exHoras, setExHoras] = useState('0');
  const [salvandoExcecao, setSalvandoExcecao] = useState(false);

  useEffect(() => {
    if (isTechLead && modoEquipeInicial) {
      setSubAba('equipe');
    }
  }, [isTechLead, modoEquipeInicial]);

  const carregar = useCallback(
    async (refresh = false, silencioso = false) => {
      if (!silencioso) {
        setLoading(true);
        setErro(null);
      }
      try {
        const res = await api.obterCalendarioMensal({
          mesAno,
          artiaUserId: isTechLead && alvoArtiaUserId ? alvoArtiaUserId : undefined,
          refresh,
        });
        setDados(res);
        setDiaSelecionadoIso((prev) => {
          if (prev && res.calendario.dias.some((d) => d.data === prev)) {
            return prev;
          }
          const hojeDia = res.calendario.dias.find((d) => d.ehHoje);
          return hojeDia?.data ?? res.calendario.dias[0]?.data ?? null;
        });
        if (silencioso) setErro(null);
      } catch (err) {
        if (!silencioso) {
          setErro(
            err instanceof ApiError
              ? err.message
              : 'Não foi possível carregar o calendário de apontamentos.'
          );
        }
      } finally {
        if (!silencioso) setLoading(false);
      }
    },
    [mesAno, isTechLead, alvoArtiaUserId]
  );

  useEffect(() => {
    carregar(false, false);
  }, [carregar]);

  useEffect(() => {
    if (realtimeVersion > 0) {
      carregar(true, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtimeVersion]);

  const diaSelecionado: CalendarioDiaCalculado | null = useMemo(() => {
    if (!dados || !diaSelecionadoIso) return null;
    return dados.calendario.dias.find((d) => d.data === diaSelecionadoIso) ?? null;
  }, [dados, diaSelecionadoIso]);

  useEffect(() => {
    setEditandoExcecao(false);
    if (!diaSelecionado) return;
    if (diaSelecionado.tipoDia === 'FERIADO') {
      setExTipo('FERIADO');
      setExHoras('0');
    } else if (diaSelecionado.tipoDia === 'MEIO_EXPEDIENTE') {
      setExTipo('MEIO_EXPEDIENTE');
      setExHoras(String(diaSelecionado.horasEsperadas || 4));
    } else {
      setExTipo('DIA_UTIL_NORMAL');
      setExHoras(String(diaSelecionado.horasEsperadas || 8));
    }
    setExNome(diaSelecionado.descricao ?? '');
  }, [diaSelecionado]);

  async function handleSalvarExcecao(e: React.FormEvent) {
    e.preventDefault();
    if (!diaSelecionado) return;
    setSalvandoExcecao(true);
    setErro(null);
    setAviso(null);
    try {
      const horasNum =
        exTipo === 'FERIADO'
          ? 0
          : Number.parseFloat(exHoras.replace(',', '.'));
      await api.salvarExcecaoCalendario(diaSelecionado.data, {
        tipo: exTipo,
        nome:
          exNome.trim() ||
          (exTipo === 'FERIADO'
            ? 'Feriado'
            : exTipo === 'MEIO_EXPEDIENTE'
              ? 'Meio expediente'
              : 'Dia útil normal'),
        horasEsperadas: Number.isFinite(horasNum) ? horasNum : undefined,
      });
      setAviso(
        `Regra do dia ${formatarDataBr(diaSelecionado.data)} salva no calendário.`
      );
      setEditandoExcecao(false);
      await carregar(true, false);
      onMutated?.();
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível salvar a exceção do dia.'
      );
    } finally {
      setSalvandoExcecao(false);
    }
  }

  async function handleRemoverExcecao() {
    if (!diaSelecionado) return;
    setSalvandoExcecao(true);
    setErro(null);
    setAviso(null);
    try {
      await api.removerExcecaoCalendario(diaSelecionado.data);
      setAviso(
        `Dia ${formatarDataBr(diaSelecionado.data)} restaurado para a regra automática.`
      );
      setEditandoExcecao(false);
      await carregar(true, false);
      onMutated?.();
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível restaurar a regra automática.'
      );
    } finally {
      setSalvandoExcecao(false);
    }
  }

  function abrirCalendarioMembro(membro: CalendarioMembroEquipeResumo) {
    setAlvoArtiaUserId(membro.artiaUserId);
    setSubAba('calendario');
  }

  const cal = dados?.calendario;
  const resumo = dados?.resumo;
  const nomeMesTitulo = cal
    ? `${MESES_PT[(cal.mes - 1) % 12]} de ${cal.ano}`
    : mesAno;

  // Células vazias iniciais para alinhar o dia 1 ao dia da semana correto (0=Dom..6=Sáb)
  const leadingEmptyCells = cal && cal.dias.length > 0 ? cal.dias[0].diaSemana : 0;

  const pctMesVisual = resumo ? Math.min(100, Math.max(0, resumo.percentualMes)) : 0;
  const pctEsperadoHoje =
    cal && cal.horasEsperadasMes > 0
      ? Math.min(100, Math.max(0, (cal.horasEsperadasAteHoje / cal.horasEsperadasMes) * 100))
      : 0;
  const metaConcluida = Boolean(
    resumo && resumo.horasEsperadasMes > 0 && resumo.totalHoras >= resumo.horasEsperadasMes
  );
  const emDia = resumo ? resumo.saldoAteHoje >= -0.25 : true;

  return (
    <div className="space-y-5">
      {/* Cabeçalho do Calendário */}
      <div className="bg-white dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary-container/15 dark:bg-primary-container/30 text-primary dark:text-inverse-primary flex items-center justify-center shrink-0">
            <CalendarDays className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-display font-bold text-on-surface dark:text-[#F0F5F8] leading-tight">
              Calendário de Apontamentos
            </h1>
            <p className="text-xs text-outline dark:text-[#9AB3C4]">
              8h/dia útil · 4h meio expediente · Feriados nacionais + PE/Recife automáticos
              {isTechLead ? ' + ajustes manuais' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isTechLead && (
            <div className="inline-flex items-center rounded-lg bg-surface-container dark:bg-[#203342] p-0.5">
              <button
                type="button"
                onClick={() => setSubAba('calendario')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 ${
                  subAba === 'calendario'
                    ? 'bg-white dark:bg-[#15232F] text-primary dark:text-inverse-primary shadow-xs'
                    : 'text-on-surface-variant dark:text-[#9AB3C4] hover:text-on-surface'
                }`}
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                Calendário
              </button>
              <button
                type="button"
                onClick={() => setSubAba('equipe')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 ${
                  subAba === 'equipe'
                    ? 'bg-white dark:bg-[#15232F] text-primary dark:text-inverse-primary shadow-xs'
                    : 'text-on-surface-variant dark:text-[#9AB3C4] hover:text-on-surface'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                Equipe ({dados?.equipeResumo?.length ?? 0})
              </button>
            </div>
          )}

          {/* Navegação de Mês */}
          <div className="inline-flex items-center rounded-lg border border-outline-variant/50 dark:border-[#2C4457] bg-surface-container-lowest dark:bg-[#1C2D3B] overflow-hidden">
            <button
              type="button"
              onClick={() => setMesAno((m) => deslocarMesAno(m, -1))}
              title="Mês anterior"
              className="p-2 hover:bg-surface-container dark:hover:bg-[#203342] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-3 text-xs font-bold text-on-surface dark:text-[#F0F5F8] min-w-[130px] text-center">
              {nomeMesTitulo}
            </span>
            <button
              type="button"
              onClick={() => setMesAno((m) => deslocarMesAno(m, 1))}
              title="Próximo mês"
              className="p-2 hover:bg-surface-container dark:hover:bg-[#203342] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMesAno(mesAnoAtualSp())}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
          >
            Hoje
          </button>

          <button
            type="button"
            onClick={() => carregar(true, false)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {erro && (
        <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-xl border border-error/30 bg-error-container dark:bg-[#6E1C07]/40 text-on-error-container dark:text-[#FAD4C8] text-xs font-medium">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {erro}
          </span>
          <button onClick={() => setErro(null)} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {aviso && (
        <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-xl border border-primary/25 bg-secondary-container/60 dark:bg-primary/25 text-on-secondary-fixed dark:text-inverse-primary text-xs font-medium">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {aviso}
          </span>
          <button onClick={() => setAviso(null)} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Banner quando Tech Lead está inspecionando o calendário de outro colaborador */}
      {isTechLead && dados && !dados.usuarioAlvo.ehProprioUsuario && subAba === 'calendario' && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-primary/10 dark:bg-inverse-primary/15 border border-primary/25 text-xs">
          <span className="font-semibold text-primary dark:text-inverse-primary">
            Visualizando calendário de: <strong>{dados.usuarioAlvo.nome}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubAba('equipe')}
              className="px-2.5 py-1 rounded-md bg-white/80 dark:bg-[#15232F] text-on-surface dark:text-[#F0F5F8] font-semibold hover:opacity-90 cursor-pointer"
            >
              Ver toda equipe
            </button>
            <button
              type="button"
              onClick={() => setAlvoArtiaUserId(null)}
              className="px-2.5 py-1 rounded-md bg-primary text-on-primary font-semibold hover:opacity-90 cursor-pointer"
            >
              Voltar para o meu
            </button>
          </div>
        </div>
      )}

      {/* SUB-ABA: EQUIPE (EXCLUSIVA TECH_LEAD) */}
      {isTechLead && subAba === 'equipe' ? (
        <div className="space-y-4">
          {cal && (
            <div className="bg-white dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-on-surface dark:text-[#F0F5F8]">
                  Meta mensal da equipe ({nomeMesTitulo}):
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-primary/10 dark:bg-inverse-primary/15 text-primary dark:text-inverse-primary font-bold font-mono">
                  {formatarHoras(cal.horasEsperadasMes)} / pessoa
                </span>
                <span className="text-outline dark:text-[#9AB3C4]">
                  Esperado até hoje: <strong>{formatarHoras(cal.horasEsperadasAteHoje)}</strong> ·{' '}
                  {cal.diasUteis} dias úteis · {cal.diasMeioExpediente} meio exp. ·{' '}
                  {cal.diasFeriado} feriado(s)
                </span>
              </div>
              <span className="text-outline dark:text-[#9AB3C4]">
                Clique em um colaborador para abrir o calendário dia a dia
              </span>
            </div>
          )}

          {loading && !dados ? (
            <div className="bg-white dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 py-14 text-center text-sm text-outline">
              Carregando progresso da equipe...
            </div>
          ) : !dados?.equipeResumo || dados.equipeResumo.length === 0 ? (
            <div className="bg-white dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 py-14 text-center text-sm text-outline">
              Nenhum colaborador encontrado para este mês.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {dados.equipeResumo.map((m) => {
                const pctBar = Math.min(100, Math.max(0, m.percentualMes));
                const pctToday =
                  m.horasEsperadasMes > 0
                    ? Math.min(100, Math.max(0, (m.horasEsperadasAteHoje / m.horasEsperadasMes) * 100))
                    : 0;
                const mMetaOk = m.horasEsperadasMes > 0 && m.totalHoras >= m.horasEsperadasMes;
                const mEmDia = m.saldoAteHoje >= -0.25;

                return (
                  <div
                    key={m.artiaUserId}
                    className="bg-white dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-on-surface dark:text-[#F0F5F8] truncate">
                          {m.nome}
                        </h3>
                        <div className="text-xs text-outline dark:text-[#9AB3C4] mt-0.5 flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-on-surface dark:text-[#F0F5F8]">
                            {m.totalHoras.toFixed(1)}h / {formatarHoras(m.horasEsperadasMes)}
                          </span>
                          <span>({m.percentualMes.toFixed(0)}%)</span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                              mMetaOk
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : mEmDia
                                  ? 'bg-primary/10 dark:bg-inverse-primary/15 text-primary dark:text-inverse-primary'
                                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {m.saldoAteHoje >= 0 ? '+' : ''}
                            {m.saldoAteHoje.toFixed(1)}h até hoje
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => abrirCalendarioMembro(m)}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-surface-container dark:bg-[#203342] hover:bg-primary/15 hover:text-primary dark:hover:text-inverse-primary text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
                      >
                        <CalendarIcon className="h-3.5 w-3.5" />
                        Ver calendário
                      </button>
                    </div>

                    {/* Barra de progresso mensal esperada */}
                    <div className="relative h-2.5 w-full rounded-full bg-surface-container dark:bg-[#203342] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          mMetaOk
                            ? 'bg-emerald-500'
                            : mEmDia
                              ? 'bg-primary dark:bg-inverse-primary'
                              : 'bg-amber-500'
                        }`}
                        style={{ width: `${pctBar}%` }}
                      />
                      {pctToday > 0 && pctToday < 100 && (
                        <div
                          title={`Esperado até hoje: ${formatarHoras(m.horasEsperadasAteHoje)}`}
                          className="absolute top-0 bottom-0 w-0.5 bg-on-surface/65 dark:bg-white/80"
                          style={{ left: `${pctToday}%` }}
                        />
                      )}
                    </div>

                    {/* Divisão das horas por tipo */}
                    <div className="space-y-1.5 pt-1 border-t border-outline-variant/30 dark:border-[#2C4457]/50">
                      <div className="flex items-center justify-between text-[11px] text-outline dark:text-[#9AB3C4]">
                        <span className="font-semibold uppercase tracking-wider">
                          Divisão por tipo ({m.totalLancamentos} lanç.)
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <span>
                            Trabalho:{' '}
                            <strong className="text-on-surface dark:text-[#F0F5F8]">
                              {m.porTipo.trabalho.toFixed(1)}h
                            </strong>
                          </span>
                          {m.porTipo.horaExtra > 0 && (
                            <span className="text-violet-700 dark:text-violet-300">
                              Extra: <strong>{m.porTipo.horaExtra.toFixed(1)}h</strong>
                            </span>
                          )}
                          {m.porTipo.ausencia > 0 && (
                            <span className="text-amber-700 dark:text-amber-300">
                              Ausência: <strong>{m.porTipo.ausencia.toFixed(1)}h</strong>
                            </span>
                          )}
                        </div>
                      </div>
                      <BarraDivisaoTipos
                        trabalho={m.porTipo.trabalho}
                        horaExtra={m.porTipo.horaExtra}
                        ausencia={m.porTipo.ausencia}
                        outros={m.porTipo.outros}
                        total={m.totalHoras}
                      />
                    </div>

                    {/* Divisão por destino / cliente */}
                    {m.porDestino.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-outline dark:text-[#9AB3C4]">
                          Divisão por cliente / destino
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {m.porDestino.slice(0, 6).map((d, idx) => {
                            const pctDest =
                              m.totalHoras > 0
                                ? Math.round((d.horas / m.totalHoras) * 100)
                                : 0;
                            return (
                              <span
                                key={`${d.destino}-${d.emSprint ? 's' : 'f'}`}
                                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8]"
                              >
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{
                                    backgroundColor:
                                      DESTINO_COLORS[idx % DESTINO_COLORS.length],
                                  }}
                                />
                                <span className="truncate max-w-[140px]">{d.destino}</span>
                                <strong className="font-mono">{d.horas.toFixed(1)}h</strong>
                                <span className="text-outline">({pctDest}%)</span>
                              </span>
                            );
                          })}
                          {m.porDestino.length > 6 && (
                            <span className="text-[11px] text-outline self-center">
                              +{m.porDestino.length - 6} outro(s)
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* SUB-ABA: CALENDÁRIO INDIVIDUAL (OU DO COLABORADOR SELECIONADO PELO TECH LEAD) */
        <>
          {/* Card Hero: Barra de Progresso + Divisões */}
          {resumo && cal && (
            <div className="bg-white dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-outline dark:text-[#9AB3C4]">
                    Progresso Mensal · {dados?.usuarioAlvo.nome}
                  </div>
                  <div className="flex items-baseline gap-2.5 flex-wrap mt-1">
                    <span className="text-2xl font-extrabold font-mono text-primary dark:text-inverse-primary">
                      {resumo.totalHoras.toFixed(2)}h
                    </span>
                    <span className="text-sm text-outline dark:text-[#9AB3C4]">
                      de{' '}
                      <strong className="text-on-surface dark:text-[#F0F5F8]">
                        {formatarHoras(resumo.horasEsperadasMes)}
                      </strong>{' '}
                      esperadas ({resumo.percentualMes.toFixed(1)}%)
                    </span>
                    <span
                      className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                        metaConcluida
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : emDia
                            ? 'bg-primary/10 dark:bg-inverse-primary/15 text-primary dark:text-inverse-primary'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      Esperado até hoje: {formatarHoras(resumo.horasEsperadasAteHoje)} (
                      {resumo.saldoAteHoje >= 0 ? '+' : ''}
                      {resumo.saldoAteHoje.toFixed(1)}h)
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-surface-container dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4]">
                    <strong>{cal.diasUteis}</strong> úteis (8h)
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-sky-500/10 text-sky-700 dark:text-sky-300">
                    <strong>{cal.diasMeioExpediente}</strong> meio exp. (4h)
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-700 dark:text-rose-300">
                    <strong>{cal.diasFeriado}</strong> feriado(s)
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-surface-container dark:bg-[#203342] text-outline">
                    <strong>{cal.diasFimDeSemana}</strong> fim de sem.
                  </span>
                </div>
              </div>

              {/* Barra principal */}
              <div className="space-y-1">
                <div className="relative h-3 w-full rounded-full bg-surface-container dark:bg-[#203342] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      metaConcluida
                        ? 'bg-emerald-500'
                        : emDia
                          ? 'bg-primary dark:bg-inverse-primary'
                          : 'bg-amber-500'
                    }`}
                    style={{ width: `${pctMesVisual}%` }}
                  />
                  {pctEsperadoHoje > 0 && pctEsperadoHoje < 100 && (
                    <div
                      title={`Ritmo esperado até hoje: ${formatarHoras(resumo.horasEsperadasAteHoje)}`}
                      className="absolute top-0 bottom-0 w-0.5 bg-on-surface/75 dark:bg-white/85"
                      style={{ left: `${pctEsperadoHoje}%` }}
                    />
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px] text-outline dark:text-[#9AB3C4]">
                  <span>0h</span>
                  <span>
                    Saldo do mês:{' '}
                    <strong
                      className={
                        resumo.saldoMes >= 0
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-on-surface dark:text-[#F0F5F8]'
                      }
                    >
                      {resumo.saldoMes >= 0 ? '+' : ''}
                      {resumo.saldoMes.toFixed(1)}h
                    </strong>
                  </span>
                  <span>Meta: {formatarHoras(resumo.horasEsperadasMes)}</span>
                </div>
              </div>

              {/* Divisão das horas apontadas (por tipo e por destino) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-outline-variant/30 dark:border-[#2C4457]/50">
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-outline dark:text-[#9AB3C4]">
                    Divisão por tipo de apontamento
                  </div>
                  <BarraDivisaoTipos
                    trabalho={resumo.porTipo.trabalho}
                    horaExtra={resumo.porTipo.horaExtra}
                    ausencia={resumo.porTipo.ausencia}
                    outros={resumo.porTipo.outros}
                    total={resumo.totalHoras}
                  />
                  <div className="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant dark:text-[#9AB3C4]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-primary dark:bg-inverse-primary" />
                      Trabalho: <strong className="text-on-surface dark:text-[#F0F5F8]">{resumo.porTipo.trabalho.toFixed(1)}h</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-violet-500" />
                      Hora Extra: <strong className="text-on-surface dark:text-[#F0F5F8]">{resumo.porTipo.horaExtra.toFixed(1)}h</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                      Ausência: <strong className="text-on-surface dark:text-[#F0F5F8]">{resumo.porTipo.ausencia.toFixed(1)}h</strong>
                    </span>
                    {resumo.porTipo.outros > 0 && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                        Outros: <strong className="text-on-surface dark:text-[#F0F5F8]">{resumo.porTipo.outros.toFixed(1)}h</strong>
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-outline dark:text-[#9AB3C4]">
                    Divisão por cliente / destino
                  </div>
                  {resumo.porDestino.length === 0 ? (
                    <p className="text-xs text-outline">Nenhum apontamento registrado neste mês.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {resumo.porDestino.slice(0, 8).map((d, idx) => {
                        const pctDest =
                          resumo.totalHoras > 0
                            ? Math.round((d.horas / resumo.totalHoras) * 100)
                            : 0;
                        return (
                          <span
                            key={`${d.destino}-${d.emSprint ? 's' : 'f'}`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-surface-container dark:bg-[#203342] text-on-surface dark:text-[#F0F5F8]"
                          >
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{
                                backgroundColor:
                                  DESTINO_COLORS[idx % DESTINO_COLORS.length],
                              }}
                            />
                            <span className="truncate max-w-[150px] font-medium">
                              {d.destino}
                            </span>
                            <strong className="font-mono">{d.horas.toFixed(1)}h</strong>
                            <span className="text-[11px] text-outline">({pctDest}%)</span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Grade do Calendário + Painel do Dia Selecionado */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Grade Mensal */}
            <div className="xl:col-span-8 bg-white dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs p-4">
              <div className="grid grid-cols-7 gap-1.5 mb-2">
                {DIAS_SEMANA_CURTO.map((d, i) => (
                  <div
                    key={d}
                    className={`text-center text-[11px] font-bold uppercase tracking-wider py-1 ${
                      i === 0 || i === 6
                        ? 'text-outline/75'
                        : 'text-on-surface-variant dark:text-[#9AB3C4]'
                    }`}
                  >
                    {d}
                  </div>
                ))}
              </div>

              {loading && !cal ? (
                <div className="py-20 text-center text-sm text-outline">
                  Carregando calendário...
                </div>
              ) : cal ? (
                <div className="grid grid-cols-7 gap-1.5">
                  {Array.from({ length: leadingEmptyCells }).map((_, idx) => (
                    <div
                      key={`empty-${idx}`}
                      className="min-h-[82px] sm:min-h-[92px] rounded-lg bg-surface-container-low/40 dark:bg-[#0E1922]/30"
                    />
                  ))}

                  {cal.dias.map((dia) => {
                    const selecionado = dia.data === diaSelecionadoIso;
                    const pctDia =
                      dia.horasEsperadas > 0
                        ? Math.min(100, (dia.horasApontadas / dia.horasEsperadas) * 100)
                        : dia.horasApontadas > 0
                          ? 100
                          : 0;
                    const diaCompleto =
                      dia.horasEsperadas > 0 && dia.horasApontadas >= dia.horasEsperadas;
                    const diaExtra =
                      (dia.horasEsperadas === 0 && dia.horasApontadas > 0) ||
                      (dia.horasEsperadas > 0 && dia.horasApontadas > dia.horasEsperadas);

                    let cellBg =
                      'bg-surface-container-lowest dark:bg-[#182835] hover:bg-surface-container-low dark:hover:bg-[#1E3140]';
                    if (dia.tipoDia === 'FIM_DE_SEMANA') {
                      cellBg =
                        'bg-surface-container/60 dark:bg-[#111E28] hover:bg-surface-container dark:hover:bg-[#182835]';
                    } else if (dia.tipoDia === 'FERIADO') {
                      cellBg =
                        'bg-rose-500/8 dark:bg-rose-500/12 hover:bg-rose-500/15';
                    } else if (dia.tipoDia === 'MEIO_EXPEDIENTE') {
                      cellBg =
                        'bg-sky-500/8 dark:bg-sky-500/12 hover:bg-sky-500/15';
                    }

                    return (
                      <button
                        key={dia.data}
                        type="button"
                        onClick={() => setDiaSelecionadoIso(dia.data)}
                        title={
                          dia.descricao
                            ? `${formatarDataBr(dia.data)} — ${dia.descricao}`
                            : formatarDataBr(dia.data)
                        }
                        className={`min-h-[82px] sm:min-h-[92px] p-2 rounded-lg border text-left flex flex-col justify-between transition cursor-pointer ${cellBg} ${
                          selecionado
                            ? 'border-primary dark:border-inverse-primary ring-2 ring-primary/30 dark:ring-inverse-primary/30'
                            : dia.ehHoje
                              ? 'border-primary/60 dark:border-inverse-primary/60'
                              : 'border-outline-variant/35 dark:border-[#2C4457]/55'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1 w-full">
                          <span
                            className={`text-xs font-bold leading-none ${
                              dia.ehHoje
                                ? 'px-1.5 py-0.5 rounded-md bg-primary text-on-primary'
                                : dia.tipoDia === 'FIM_DE_SEMANA'
                                  ? 'text-outline'
                                  : 'text-on-surface dark:text-[#F0F5F8]'
                            }`}
                          >
                            {dia.dia}
                          </span>

                          {dia.tipoDia === 'FERIADO' ? (
                            <span className="text-[9px] font-bold uppercase px-1 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 leading-none">
                              Fer.
                            </span>
                          ) : dia.tipoDia === 'MEIO_EXPEDIENTE' ? (
                            <span className="text-[9px] font-bold uppercase px-1 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 leading-none">
                              {formatarHoras(dia.horasEsperadas)}
                            </span>
                          ) : dia.origemRegra === 'MANUAL' ? (
                            <span className="text-[9px] font-bold uppercase px-1 py-0.5 rounded bg-primary/15 text-primary dark:text-inverse-primary leading-none">
                              {formatarHoras(dia.horasEsperadas)}
                            </span>
                          ) : null}
                        </div>

                        {dia.descricao && (
                          <div className="text-[10px] leading-tight text-outline dark:text-[#9AB3C4] line-clamp-1 my-0.5">
                            {dia.descricao}
                          </div>
                        )}

                        <div className="w-full space-y-1 mt-auto">
                          {dia.horasApontadas > 0 ? (
                            <>
                              <div className="flex items-center justify-between text-[11px] font-mono">
                                <span
                                  className={`font-bold ${
                                    diaExtra
                                      ? 'text-violet-700 dark:text-violet-300'
                                      : diaCompleto
                                        ? 'text-emerald-700 dark:text-emerald-300'
                                        : 'text-primary dark:text-inverse-primary'
                                  }`}
                                >
                                  {dia.horasApontadas.toFixed(1)}h
                                </span>
                                {dia.horasEsperadas > 0 && (
                                  <span className="text-[10px] text-outline">
                                    /{formatarHoras(dia.horasEsperadas)}
                                  </span>
                                )}
                              </div>
                              <div className="h-1 w-full rounded-full bg-surface-container dark:bg-[#203342] overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    diaExtra
                                      ? 'bg-violet-500'
                                      : diaCompleto
                                        ? 'bg-emerald-500'
                                        : 'bg-primary dark:bg-inverse-primary'
                                  }`}
                                  style={{ width: `${pctDia}%` }}
                                />
                              </div>
                            </>
                          ) : (
                            <div className="text-[10px] text-outline/60 font-mono">
                              {dia.horasEsperadas > 0 ? `0/${formatarHoras(dia.horasEsperadas)}` : '—'}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {/* Legenda compacta */}
              <div className="mt-4 pt-3 border-t border-outline-variant/30 dark:border-[#2C4457]/50 flex flex-wrap items-center gap-3 text-[11px] text-outline dark:text-[#9AB3C4]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                  Meta do dia atingida
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-primary dark:bg-inverse-primary" />
                  Parcial
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-violet-500" />
                  Acima / Hora Extra
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-sky-500/40" />
                  Meio expediente
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/40" />
                  Feriado
                </span>
              </div>
            </div>

            {/* Painel de Detalhes do Dia Selecionado */}
            <div className="xl:col-span-4 bg-white dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs p-4 space-y-4">
              {diaSelecionado ? (
                <>
                  <div className="flex items-start justify-between gap-2 pb-3 border-b border-outline-variant/30 dark:border-[#2C4457]/50">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-outline dark:text-[#9AB3C4]">
                        {DIAS_SEMANA_LONGO[diaSelecionado.diaSemana]}
                      </div>
                      <h2 className="text-base font-bold text-on-surface dark:text-[#F0F5F8]">
                        {formatarDataBr(diaSelecionado.data)}
                      </h2>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            diaSelecionado.tipoDia === 'FERIADO'
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : diaSelecionado.tipoDia === 'MEIO_EXPEDIENTE'
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                : diaSelecionado.tipoDia === 'FIM_DE_SEMANA'
                                  ? 'bg-surface-container dark:bg-[#203342] text-outline'
                                  : 'bg-primary/10 dark:bg-inverse-primary/15 text-primary dark:text-inverse-primary'
                          }`}
                        >
                          {diaSelecionado.tipoDia === 'FERIADO'
                            ? 'Feriado (0h)'
                            : diaSelecionado.tipoDia === 'MEIO_EXPEDIENTE'
                              ? `Meio expediente (${formatarHoras(diaSelecionado.horasEsperadas)})`
                              : diaSelecionado.tipoDia === 'FIM_DE_SEMANA'
                                ? 'Fim de semana (0h)'
                                : `Dia útil (${formatarHoras(diaSelecionado.horasEsperadas)})`}
                        </span>
                        {diaSelecionado.origemRegra === 'MANUAL' && (
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                            Ajuste manual
                          </span>
                        )}
                      </div>
                      {diaSelecionado.descricao && (
                        <p className="text-xs text-on-surface-variant dark:text-[#9AB3C4] mt-1">
                          {diaSelecionado.descricao}
                        </p>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-outline">
                        Apontado
                      </div>
                      <div className="text-lg font-extrabold font-mono text-primary dark:text-inverse-primary">
                        {diaSelecionado.horasApontadas.toFixed(2)}h
                      </div>
                    </div>
                  </div>

                  {/* Ações do dia */}
                  <div className="flex flex-wrap items-center gap-2">
                    {dados?.usuarioAlvo.ehProprioUsuario && (
                      <button
                        type="button"
                        onClick={() => onApontarNaData(diaSelecionado.data)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary hover:bg-primary-container text-on-primary transition cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Apontar neste dia
                      </button>
                    )}

                    {isTechLead && (
                      <button
                        type="button"
                        onClick={() => setEditandoExcecao((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        {editandoExcecao ? 'Fechar ajuste' : 'Ajustar feriado / expediente'}
                      </button>
                    )}
                  </div>

                  {/* Formulário Tech Lead para ajustar feriado / meio expediente no banco */}
                  {isTechLead && editandoExcecao && (
                    <form
                      onSubmit={handleSalvarExcecao}
                      className="p-3 rounded-xl bg-surface-container-low dark:bg-[#0E1922] border border-outline-variant/40 dark:border-[#2C4457]/60 space-y-2.5"
                    >
                      <div className="text-xs font-bold text-on-surface dark:text-[#F0F5F8]">
                        Regra do dia {formatarDataBr(diaSelecionado.data)} (vale para toda a equipe)
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            ['FERIADO', 'Feriado (0h)', '0'],
                            ['MEIO_EXPEDIENTE', 'Meio exp. (4h)', '4'],
                            ['DIA_UTIL_NORMAL', 'Dia útil (8h)', '8'],
                          ] as const
                        ).map(([tipoVal, label, horasDef]) => (
                          <button
                            key={tipoVal}
                            type="button"
                            onClick={() => {
                              setExTipo(tipoVal);
                              setExHoras(horasDef);
                            }}
                            className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                              exTipo === tipoVal
                                ? 'bg-primary text-on-primary border-primary'
                                : 'bg-white dark:bg-[#15232F] text-on-surface dark:text-[#F0F5F8] border-outline-variant/40 dark:border-[#2C4457]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-outline mb-1">
                            Descrição *
                          </label>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={120}
                            value={exNome}
                            onChange={(e) => setExNome(e.target.value)}
                            placeholder="Ex.: Feriado Municipal, Emenda..."
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-[#15232F] border border-outline-variant/50 dark:border-[#2C4457] text-on-surface dark:text-[#F0F5F8] focus:outline-none focus:ring-2 focus:ring-primary"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-outline mb-1">
                            Horas esp.
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={12}
                            disabled={exTipo === 'FERIADO'}
                            value={exTipo === 'FERIADO' ? '0' : exHoras}
                            onChange={(e) => setExHoras(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-[#15232F] border border-outline-variant/50 dark:border-[#2C4457] text-on-surface dark:text-[#F0F5F8] disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {diaSelecionado.origemRegra === 'MANUAL' ? (
                          <button
                            type="button"
                            disabled={salvandoExcecao}
                            onClick={handleRemoverExcecao}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 transition cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Restaurar automático
                          </button>
                        ) : (
                          <span />
                        )}
                        <button
                          type="submit"
                          disabled={salvandoExcecao}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary hover:bg-primary-container text-on-primary transition cursor-pointer disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {salvandoExcecao ? 'Salvando...' : 'Salvar regra'}
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Lista de apontamentos do dia */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-outline dark:text-[#9AB3C4]">
                      Apontamentos do dia ({diaSelecionado.apontamentos.length})
                    </div>

                    {diaSelecionado.apontamentos.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-outline-variant/50 dark:border-[#2C4457] py-6 px-4 text-center text-xs text-outline">
                        Nenhum apontamento registrado nesta data.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                        {diaSelecionado.apontamentos.map((ap) => (
                          <div
                            key={ap.id}
                            className="p-3 rounded-lg border border-outline-variant/35 dark:border-[#2C4457]/60 bg-surface-container-low/50 dark:bg-[#0E1922]/60 space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-on-surface dark:text-[#F0F5F8] break-words">
                                  {ap.activityTitle || `Atividade #${ap.activityId}`}
                                </div>
                                <div className="text-[11px] text-outline flex flex-wrap items-center gap-1.5 mt-0.5">
                                  <span className="inline-flex items-center gap-1 font-mono font-semibold text-primary dark:text-inverse-primary">
                                    <Clock className="h-3 w-3" />
                                    {ap.duration.toFixed(2)}h
                                  </span>
                                  {ap.startTime && ap.endTime && (
                                    <span className="font-mono">
                                      ({ap.startTime}–{ap.endTime})
                                    </span>
                                  )}
                                  <span className="px-1.5 py-0.5 rounded bg-surface-container dark:bg-[#203342] text-[10px] font-semibold">
                                    {ap.destino}
                                  </span>
                                </div>
                              </div>
                              {ap.linkArtia && (
                                <a
                                  href={ap.linkArtia}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Abrir atividade no Artia"
                                  className="shrink-0 p-1 rounded hover:bg-surface-container dark:hover:bg-[#203342] text-primary dark:text-inverse-primary"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {ap.tipoApontamento && (
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                    /extra/i.test(ap.tipoApontamento)
                                      ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                                      : /aus[eê]nc/i.test(ap.tipoApontamento)
                                        ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                        : 'bg-primary/10 dark:bg-inverse-primary/15 text-primary dark:text-inverse-primary'
                                  }`}
                                >
                                  {ap.tipoApontamento}
                                </span>
                              )}
                              {ap.autorizadoPor && (
                                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                                  Aut.: {ap.autorizadoPor}
                                </span>
                              )}
                            </div>

                            {ap.observation && (
                              <p className="text-xs text-on-surface-variant dark:text-[#9AB3C4] whitespace-pre-wrap break-words">
                                {ap.observation}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="py-12 text-center text-xs text-outline">
                  Selecione um dia no calendário para ver os detalhes.
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
