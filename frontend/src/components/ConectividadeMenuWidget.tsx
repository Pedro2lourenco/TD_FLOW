import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  WifiOff,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import {
  ConectividadeIntegracoesResumo,
  ServicoConectividadeResumo,
} from '../types';

const AUTO_POLL_MS = 180_000;

function getDotClass(servico?: ServicoConectividadeResumo): string {
  if (!servico) return 'bg-outline/50 animate-pulse';
  if (servico.status === 'OK') {
    return servico.modo === 'web_only' ? 'bg-sky-500' : 'bg-emerald-500';
  }
  if (servico.status === 'INDISPONIVEL' || servico.status === 'TIMEOUT') {
    return 'bg-amber-500';
  }
  if (servico.status === 'NAO_CONFIGURADO') {
    return 'bg-outline/60';
  }
  return 'bg-error';
}

function getStatusBadge(servico: ServicoConectividadeResumo): {
  label: string;
  className: string;
} {
  if (servico.status === 'OK') {
    if (servico.modo === 'web_only') {
      return {
        label: 'Portal OK',
        className:
          'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30',
      };
    }
    return {
      label: 'Online',
      className:
        'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
    };
  }
  if (servico.status === 'INDISPONIVEL') {
    return {
      label: 'Indisponível',
      className:
        'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30',
    };
  }
  if (servico.status === 'TIMEOUT') {
    return {
      label: 'Timeout',
      className:
        'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30',
    };
  }
  if (servico.status === 'ERRO_AUTENTICACAO') {
    return {
      label: 'Erro Auth',
      className:
        'bg-error-container text-on-error-container dark:bg-[#6E1C07]/45 dark:text-[#FAD4C8] border border-error/30',
    };
  }
  if (servico.status === 'NAO_CONFIGURADO') {
    return {
      label: 'Não config.',
      className:
        'bg-surface-container-highest dark:bg-[#2F475A] text-on-surface-variant dark:text-[#9AB3C4] border border-outline-variant/40',
    };
  }
  return {
    label: 'Offline',
    className:
      'bg-error-container text-on-error-container dark:bg-[#6E1C07]/45 dark:text-[#FAD4C8] border border-error/30',
  };
}

export const ConectividadeMenuWidget: React.FC = () => {
  const [aberto, setAberto] = useState(false);
  const [dados, setDados] = useState<ConectividadeIntegracoesResumo | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const carregar = useCallback(async (forceRefresh = false) => {
    setCarregando(true);
    setErro(null);
    try {
      const res = await api.obterConectividadeIntegracoes(forceRefresh);
      setDados(res);
    } catch (err) {
      setErro(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível verificar a conectividade das APIs.'
      );
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar(false);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        carregar(false);
      }
    }, AUTO_POLL_MS);
    return () => window.clearInterval(timer);
  }, [carregar]);

  useEffect(() => {
    if (!aberto) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setAberto(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAberto(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [aberto]);

  const temAlerta = Boolean(
    dados &&
      ((!dados.artia.conectado && dados.artia.status !== 'NAO_CONFIGURADO') ||
        (!dados.glpi.conectado && dados.glpi.status !== 'NAO_CONFIGURADO'))
  );

  const renderCard = (servico: ServicoConectividadeResumo) => {
    const badge = getStatusBadge(servico);
    return (
      <div
        key={servico.servico}
        className="rounded-xl border border-outline-variant/40 dark:border-[#2C4457]/70 bg-surface-container-low dark:bg-[#1C2D3B] p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${getDotClass(servico)}`} />
            <span className="text-xs font-bold text-on-surface dark:text-[#F0F5F8]">
              {servico.nome}
            </span>
          </div>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${badge.className}`}>
            {badge.label}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          const next = !aberto;
          setAberto(next);
          if (next) carregar(false);
        }}
        title={
          dados
            ? `Artia: ${getStatusBadge(dados.artia).label} • GLPI: ${getStatusBadge(dados.glpi).label}`
            : 'Status de conectividade (Artia e GLPI)'
        }
        aria-label="Status de conectividade (Artia e GLPI)"
        aria-expanded={aberto}
        className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
          temAlerta
            ? 'bg-amber-500/10 dark:bg-amber-500/15 border-amber-500/35 text-amber-900 dark:text-amber-200 hover:bg-amber-500/15'
            : 'bg-surface-container dark:bg-[#203342] border-outline-variant/40 dark:border-[#2C4457]/70 text-on-surface dark:text-[#F0F5F8] hover:bg-surface-container-high dark:hover:bg-[#2F475A]'
        }`}
      >
        {temAlerta ? (
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
        ) : (
          <Activity className="h-3.5 w-3.5 text-primary dark:text-inverse-primary shrink-0" />
        )}
        <span className="inline-flex items-center gap-1">
          <span
            className={`h-2 w-2 rounded-full ${getDotClass(dados?.artia)}`}
            title="Artia"
          />
          <span
            className={`h-2 w-2 rounded-full ${getDotClass(dados?.glpi)}`}
            title="GLPI"
          />
        </span>
      </button>

      {aberto && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-surface-container-lowest dark:bg-[#15232F] border border-outline-variant/50 dark:border-[#2C4457] shadow-2xl z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-outline-variant/30 dark:border-[#2C4457]/60 bg-surface-container-low dark:bg-[#1C2D3B]">
            <div className="flex items-center gap-2">
              {temAlerta ? (
                <WifiOff className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              )}
              <span className="text-xs font-bold text-on-surface dark:text-[#F0F5F8]">
                Conectividade das APIs
              </span>
            </div>

            <button
              type="button"
              onClick={() => setAberto(false)}
              aria-label="Fechar visualizador de conectividade"
              className="p-1 rounded-lg text-outline hover:text-on-surface dark:hover:text-[#F0F5F8] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="p-3.5 space-y-3 max-h-[75vh] overflow-y-auto">
            {erro && (
              <div className="rounded-lg bg-error-container dark:bg-[#6E1C07]/35 border border-error/30 px-3 py-2 text-[11px] font-medium text-on-error-container dark:text-[#FAD4C8]">
                {erro}
              </div>
            )}

            {!dados && carregando ? (
              <div className="py-6 text-center text-xs text-outline">
                Verificando Artia e GLPI...
              </div>
            ) : dados ? (
              <div className="space-y-2.5">
                {renderCard(dados.artia)}
                {renderCard(dados.glpi)}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
