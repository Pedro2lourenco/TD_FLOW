import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarDays,
  ChevronRight,
  Clock,
  RefreshCw,
  Users,
} from 'lucide-react';
import { api } from '../api';
import { CalendarioMensalResponse, Usuario } from '../types';

export interface BarraProgressoHorasMensalProps {
  readonly usuario: Usuario;
  readonly realtimeVersion: number;
  readonly onAbrirCalendario: (modoEquipe?: boolean) => void;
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

function formatarHoras(h: number): string {
  return `${h.toFixed(h % 1 === 0 ? 0 : 1)}h`;
}

export const BarraProgressoHorasMensal: React.FC<BarraProgressoHorasMensalProps> = ({
  usuario,
  realtimeVersion,
  onAbrirCalendario,
}) => {
  const [dados, setDados] = useState<CalendarioMensalResponse | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async (silencioso = false) => {
    if (!silencioso) setCarregando(true);
    try {
      const res = await api.obterCalendarioMensal();
      setDados(res);
      setErro(null);
    } catch {
      if (!silencioso) {
        setErro('Indisponível no momento');
      }
    } finally {
      if (!silencioso) setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar(dados !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtimeVersion]);

  if (erro && !dados) {
    return null;
  }

  const cal = dados?.calendario;
  const resumo = dados?.resumo;
  const nomeMes = cal ? `${MESES_PT[(cal.mes - 1) % 12]} ${cal.ano}` : 'Mês atual';

  const pctMesVisual = resumo ? Math.min(100, Math.max(0, resumo.percentualMes)) : 0;
  const pctEsperadoHoje =
    cal && cal.horasEsperadasMes > 0
      ? Math.min(100, Math.max(0, (cal.horasEsperadasAteHoje / cal.horasEsperadasMes) * 100))
      : 0;
  const emDia = resumo ? resumo.saldoAteHoje >= -0.25 : true;
  const metaConcluida = resumo ? resumo.totalHoras >= resumo.horasEsperadasMes && resumo.horasEsperadasMes > 0 : false;

  const isTechLead = usuario.perfil === 'TECH_LEAD';
  const totalEquipe = dados?.equipeResumo?.length ?? 0;

  return (
    <section
      aria-label="Progresso de horas mensais"
      className="shrink-0 bg-white dark:bg-[#15232F] rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/60 shadow-xs px-4 py-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary-container/15 dark:bg-primary-container/30 text-primary dark:text-inverse-primary flex items-center justify-center shrink-0">
            <Clock className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-on-surface-variant dark:text-[#9AB3C4]">
                Horas Mensais · {nomeMes}
              </span>
              {cal && (
                <span className="text-[11px] text-outline dark:text-[#9AB3C4]/85">
                  {cal.diasUteis} úteis
                  {cal.diasMeioExpediente > 0
                    ? ` · ${cal.diasMeioExpediente} meio exp.`
                    : ''}
                  {cal.diasFeriado > 0 ? ` · ${cal.diasFeriado} feriado(s)` : ''}
                </span>
              )}
            </div>
            {resumo ? (
              <div className="flex items-baseline gap-2 flex-wrap mt-0.5">
                <span className="text-base font-extrabold text-on-surface dark:text-[#F0F5F8] font-mono">
                  {resumo.totalHoras.toFixed(1)}h
                </span>
                <span className="text-xs text-outline dark:text-[#9AB3C4]">
                  de{' '}
                  <strong className="text-on-surface dark:text-[#F0F5F8]">
                    {formatarHoras(resumo.horasEsperadasMes)}
                  </strong>{' '}
                  esperadas ({resumo.percentualMes.toFixed(0)}%)
                </span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                    metaConcluida
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : emDia
                        ? 'bg-primary/10 dark:bg-inverse-primary/15 text-primary dark:text-inverse-primary'
                        : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {metaConcluida
                    ? 'Meta mensal atingida'
                    : `Esperado até hoje: ${formatarHoras(resumo.horasEsperadasAteHoje)} (${resumo.saldoAteHoje >= 0 ? '+' : ''}${resumo.saldoAteHoje.toFixed(1)}h)`}
                </span>
              </div>
            ) : (
              <div className="text-xs text-outline mt-0.5 flex items-center gap-1.5">
                <RefreshCw className="h-3 w-3 animate-spin" />
                Calculando horas do mês...
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {resumo && (
            <div className="hidden xl:flex items-center gap-1.5 text-[11px]">
              <span className="px-2 py-0.5 rounded-md bg-surface-container dark:bg-[#203342] text-on-surface-variant dark:text-[#9AB3C4] font-medium">
                Trabalho: <strong className="text-on-surface dark:text-[#F0F5F8]">{resumo.porTipo.trabalho.toFixed(1)}h</strong>
              </span>
              {resumo.porTipo.horaExtra > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-700 dark:text-violet-300 font-medium">
                  Extra: <strong>{resumo.porTipo.horaExtra.toFixed(1)}h</strong>
                </span>
              )}
              {resumo.porTipo.ausencia > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 font-medium">
                  Ausência: <strong>{resumo.porTipo.ausencia.toFixed(1)}h</strong>
                </span>
              )}
            </div>
          )}

          {isTechLead && totalEquipe > 0 && (
            <button
              type="button"
              onClick={() => onAbrirCalendario(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-surface-container dark:bg-[#203342] hover:bg-surface-container-high dark:hover:bg-[#2F475A] text-on-surface dark:text-[#F0F5F8] transition cursor-pointer"
            >
              <Users className="h-3.5 w-3.5 text-primary dark:text-inverse-primary" />
              Equipe ({totalEquipe})
            </button>
          )}

          <button
            type="button"
            onClick={() => onAbrirCalendario(false)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-primary/10 dark:bg-inverse-primary/15 hover:bg-primary/15 dark:hover:bg-inverse-primary/25 text-primary dark:text-inverse-primary transition cursor-pointer"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Calendário
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Barra de progresso mensal com marcador do ritmo esperado até hoje */}
      <div className="relative h-2.5 w-full rounded-full bg-surface-container dark:bg-[#203342] overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            carregando && !resumo
              ? 'w-1/4 bg-primary/40 animate-pulse'
              : metaConcluida
                ? 'bg-emerald-500'
                : emDia
                  ? 'bg-primary dark:bg-inverse-primary'
                  : 'bg-amber-500'
          }`}
          style={resumo ? { width: `${pctMesVisual}%` } : undefined}
        />
        {resumo && pctEsperadoHoje > 0 && pctEsperadoHoje < 100 && (
          <div
            title={`Ritmo esperado até hoje: ${formatarHoras(resumo.horasEsperadasAteHoje)}`}
            className="absolute top-0 bottom-0 w-0.5 bg-on-surface/65 dark:bg-white/80"
            style={{ left: `${pctEsperadoHoje}%` }}
          />
        )}
      </div>
    </section>
  );
};
