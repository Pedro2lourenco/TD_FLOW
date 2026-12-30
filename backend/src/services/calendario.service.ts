import { TipoExcecaoCalendario } from '@prisma/client';

export const HORAS_DIA_UTIL_PADRAO = 8;
export const HORAS_MEIO_EXPEDIENTE_PADRAO = 4;

export type TipoDiaCalendario =
  | 'DIA_UTIL'
  | 'MEIO_EXPEDIENTE'
  | 'FERIADO'
  | 'FIM_DE_SEMANA';

export type OrigemRegraDia = 'PADRAO' | 'AUTOMATICO' | 'MANUAL';

export interface CalendarioExcecaoInput {
  id?: string;
  data: string; // AAAA-MM-DD
  tipo: TipoExcecaoCalendario;
  nome: string;
  horasEsperadas: number;
}

export interface DiaCalendarioCalculado {
  data: string; // AAAA-MM-DD
  dia: number; // 1..31
  diaSemana: number; // 0=Dom .. 6=Sab
  tipoDia: TipoDiaCalendario;
  horasEsperadas: number;
  descricao: string | null;
  origemRegra: OrigemRegraDia;
  ehHoje: boolean;
  excecaoId: string | null;
}

export interface CalendarioMesCalculado {
  mesAno: string; // MM/AAAA
  ano: number;
  mes: number; // 1..12
  dataInicio: string; // AAAA-MM-01
  dataFim: string; // AAAA-MM-DD
  hojeIso: string; // AAAA-MM-DD em America/Sao_Paulo
  horasDiaUtilPadrao: number;
  horasMeioExpedientePadrao: number;
  horasEsperadasMes: number;
  horasEsperadasAteHoje: number;
  diasUteis: number;
  diasMeioExpediente: number;
  diasFeriado: number;
  diasFimDeSemana: number;
  dias: DiaCalendarioCalculado[];
}

interface RegraAutomaticaDia {
  tipo: 'FERIADO' | 'MEIO_EXPEDIENTE';
  nome: string;
  horasEsperadas: number;
}

export function obterHojeSaoPauloIso(agora = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(agora);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function parseMesAno(
  mesAno: string
): { ano: number; mes: number; mesAno: string; dataInicio: string; dataFim: string; diasNoMes: number } | null {
  const match = mesAno.trim().match(/^(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const mes = Number.parseInt(match[1], 10);
  const ano = Number.parseInt(match[2], 10);
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) return null;
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) return null;
  const diasNoMes = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const mm = String(mes).padStart(2, '0');
  return {
    ano,
    mes,
    mesAno: `${mm}/${ano}`,
    dataInicio: `${ano}-${mm}-01`,
    dataFim: `${ano}-${mm}-${String(diasNoMes).padStart(2, '0')}`,
    diasNoMes,
  };
}

/** Algoritmo Gregoriano Anônimo (Meeus/Jones/Butcher) para calcular o Domingo de Páscoa em UTC. */
export function calcularPascoaUtc(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}

function formatUtcIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDaysUtc(base: Date, deltaDays: number): Date {
  const copy = new Date(base.getTime());
  copy.setUTCDate(copy.getUTCDate() + deltaDays);
  return copy;
}

/**
 * Gera mapa de feriados nacionais (BR), estaduais (PE), municipais (Recife)
 * e meios expedientes padrão para um determinado ano.
 */
export function obterRegrasAutomaticasAno(ano: number): Map<string, RegraAutomaticaDia> {
  const map = new Map<string, RegraAutomaticaDia>();
  const setFixo = (
    mmdd: string,
    tipo: 'FERIADO' | 'MEIO_EXPEDIENTE',
    nome: string,
    horasEsperadas = tipo === 'FERIADO' ? 0 : HORAS_MEIO_EXPEDIENTE_PADRAO
  ) => {
    map.set(`${ano}-${mmdd}`, { tipo, nome, horasEsperadas });
  };

  // Feriados Nacionais (Brasil)
  setFixo('01-01', 'FERIADO', 'Confraternização Universal (Nacional)');
  setFixo('04-21', 'FERIADO', 'Tiradentes (Nacional)');
  setFixo('05-01', 'FERIADO', 'Dia do Trabalho (Nacional)');
  setFixo('09-07', 'FERIADO', 'Independência do Brasil (Nacional)');
  setFixo('10-12', 'FERIADO', 'Nossa Senhora Aparecida (Nacional)');
  setFixo('11-02', 'FERIADO', 'Finados (Nacional)');
  setFixo('11-15', 'FERIADO', 'Proclamação da República (Nacional)');
  setFixo('11-20', 'FERIADO', 'Consciência Negra (Nacional)');
  setFixo('12-25', 'FERIADO', 'Natal (Nacional)');

  // Feriados Estaduais (PE) e Municipais (Recife)
  setFixo('03-06', 'FERIADO', 'Data Magna de Pernambuco (PE)');
  setFixo('06-24', 'FERIADO', 'São João (Recife/PE)');
  setFixo('07-16', 'FERIADO', 'Nossa Senhora do Carmo (Recife)');
  setFixo('12-08', 'FERIADO', 'Nossa Senhora da Conceição (Recife)');

  // Meios expedientes fixos (vésperas)
  setFixo('12-24', 'MEIO_EXPEDIENTE', 'Véspera de Natal (Meio expediente)');
  setFixo('12-31', 'MEIO_EXPEDIENTE', 'Véspera de Ano Novo (Meio expediente)');

  // Feriados e meios expedientes móveis (Páscoa)
  const pascoa = calcularPascoaUtc(ano);
  map.set(formatUtcIso(addDaysUtc(pascoa, -48)), {
    tipo: 'FERIADO',
    nome: 'Carnaval — Segunda-feira',
    horasEsperadas: 0,
  });
  map.set(formatUtcIso(addDaysUtc(pascoa, -47)), {
    tipo: 'FERIADO',
    nome: 'Carnaval — Terça-feira',
    horasEsperadas: 0,
  });
  map.set(formatUtcIso(addDaysUtc(pascoa, -46)), {
    tipo: 'MEIO_EXPEDIENTE',
    nome: 'Quarta-feira de Cinzas (Meio expediente)',
    horasEsperadas: HORAS_MEIO_EXPEDIENTE_PADRAO,
  });
  map.set(formatUtcIso(addDaysUtc(pascoa, -2)), {
    tipo: 'FERIADO',
    nome: 'Sexta-feira Santa (Nacional)',
    horasEsperadas: 0,
  });
  map.set(formatUtcIso(addDaysUtc(pascoa, 60)), {
    tipo: 'FERIADO',
    nome: 'Corpus Christi',
    horasEsperadas: 0,
  });

  return map;
}

export function calcularCalendarioMes(
  mesAnoRaw: string,
  excecoesManuais: CalendarioExcecaoInput[] = [],
  hojeIso = obterHojeSaoPauloIso()
): CalendarioMesCalculado {
  const parsed = parseMesAno(mesAnoRaw);
  if (!parsed) {
    throw new Error('Formato de mês/ano inválido. Use MM/AAAA (ex.: 12/2026).');
  }

  const { ano, mes, mesAno, dataInicio, dataFim, diasNoMes } = parsed;
  const regrasAuto = obterRegrasAutomaticasAno(ano);
  const manualByDate = new Map<string, CalendarioExcecaoInput>();
  for (const ex of excecoesManuais) {
    manualByDate.set(ex.data, ex);
  }

  const dias: DiaCalendarioCalculado[] = [];
  let horasEsperadasMes = 0;
  let horasEsperadasAteHoje = 0;
  let diasUteis = 0;
  let diasMeioExpediente = 0;
  let diasFeriado = 0;
  let diasFimDeSemana = 0;

  const mm = String(mes).padStart(2, '0');

  for (let dia = 1; dia <= diasNoMes; dia += 1) {
    const dd = String(dia).padStart(2, '0');
    const dataIso = `${ano}-${mm}-${dd}`;
    const dt = new Date(Date.UTC(ano, mes - 1, dia));
    const diaSemana = dt.getUTCDay(); // 0=Dom, 6=Sab
    const ehFimDeSemana = diaSemana === 0 || diaSemana === 6;

    const manual = manualByDate.get(dataIso);
    const auto = regrasAuto.get(dataIso);

    let tipoDia: TipoDiaCalendario;
    let horasEsperadas: number;
    let descricao: string | null = null;
    let origemRegra: OrigemRegraDia = 'PADRAO';
    let excecaoId: string | null = null;

    if (manual) {
      origemRegra = 'MANUAL';
      excecaoId = manual.id ?? null;
      descricao = manual.nome.trim() || null;
      if (manual.tipo === TipoExcecaoCalendario.FERIADO) {
        tipoDia = 'FERIADO';
        horasEsperadas = 0;
      } else if (manual.tipo === TipoExcecaoCalendario.MEIO_EXPEDIENTE) {
        tipoDia = 'MEIO_EXPEDIENTE';
        horasEsperadas = Number(
          Math.max(0, Math.min(12, manual.horasEsperadas)).toFixed(2)
        );
      } else {
        tipoDia = 'DIA_UTIL';
        horasEsperadas = Number(
          Math.max(0, Math.min(12, manual.horasEsperadas)).toFixed(2)
        );
      }
    } else if (ehFimDeSemana) {
      tipoDia = 'FIM_DE_SEMANA';
      horasEsperadas = 0;
      descricao = auto?.nome ?? null;
      origemRegra = auto ? 'AUTOMATICO' : 'PADRAO';
    } else if (auto) {
      origemRegra = 'AUTOMATICO';
      descricao = auto.nome;
      tipoDia = auto.tipo === 'FERIADO' ? 'FERIADO' : 'MEIO_EXPEDIENTE';
      horasEsperadas = auto.horasEsperadas;
    } else {
      tipoDia = 'DIA_UTIL';
      horasEsperadas = HORAS_DIA_UTIL_PADRAO;
      origemRegra = 'PADRAO';
    }

    if (tipoDia === 'DIA_UTIL') diasUteis += 1;
    else if (tipoDia === 'MEIO_EXPEDIENTE') diasMeioExpediente += 1;
    else if (tipoDia === 'FERIADO') diasFeriado += 1;
    else diasFimDeSemana += 1;

    horasEsperadasMes += horasEsperadas;
    if (dataIso <= hojeIso) {
      horasEsperadasAteHoje += horasEsperadas;
    }

    dias.push({
      data: dataIso,
      dia,
      diaSemana,
      tipoDia,
      horasEsperadas,
      descricao,
      origemRegra,
      ehHoje: dataIso === hojeIso,
      excecaoId,
    });
  }

  return {
    mesAno,
    ano,
    mes,
    dataInicio,
    dataFim,
    hojeIso,
    horasDiaUtilPadrao: HORAS_DIA_UTIL_PADRAO,
    horasMeioExpedientePadrao: HORAS_MEIO_EXPEDIENTE_PADRAO,
    horasEsperadasMes: Number(horasEsperadasMes.toFixed(2)),
    horasEsperadasAteHoje: Number(horasEsperadasAteHoje.toFixed(2)),
    diasUteis,
    diasMeioExpediente,
    diasFeriado,
    diasFimDeSemana,
    dias,
  };
}
