import { RefObject, useEffect, useRef } from 'react';

interface UseTvAutoScrollOptions {
  /** Referência do contêiner interno que contém a lista de atividades */
  containerRef: RefObject<HTMLElement | null>;
  /** Ativa o auto-scroll apenas quando o Modo TV está em exibição automática */
  enabled: boolean;
  /** Chave de reset (ex.: etapa atual do carrossel + assinatura dos dados) */
  resetKey: string;
  /** Velocidade de rolagem em pixels por segundo */
  speedPxPerSec?: number;
  /** Pausa no topo antes de iniciar a rolagem (ms) */
  topPauseMs?: number;
  /** Pausa ao chegar no fim da lista antes de voltar ao topo (ms) */
  bottomPauseMs?: number;
  /** Tempo de espera sem interferir após interação manual de scroll (ms) */
  manualCooldownMs?: number;
}

const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' ',
]);

/**
 * Controla o scroll automático suave e contínuo exclusivamente dentro do contêiner
 * da lista de atividades no Modo TV / Telão (sem rolar a página inteira).
 */
export function useTvAutoScroll({
  containerRef,
  enabled,
  resetKey,
  speedPxPerSec = 28,
  topPauseMs = 2500,
  bottomPauseMs = 3000,
  manualCooldownMs = 8000,
}: UseTvAutoScrollOptions): void {
  const manualUntilRef = useRef<number>(0);
  const previousResetKeyRef = useRef<string>(resetKey);

  // Reinicia suavemente o scrollTop apenas do contêiner ao trocar de etapa ou atualizar dados
  useEffect(() => {
    const el = containerRef.current;
    if (!enabled) {
      previousResetKeyRef.current = resetKey;
      return;
    }

    if (previousResetKeyRef.current !== resetKey) {
      previousResetKeyRef.current = resetKey;
      if (el && el.scrollTop > 4) {
        el.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [containerRef, enabled, resetKey]);

  useEffect(() => {
    if (!enabled) return;
    const el = containerRef.current;
    if (!el) return;

    let rafId = 0;
    let lastTimestamp = performance.now();
    let phase: 'top_pause' | 'scrolling' | 'bottom_pause' | 'returning' = 'top_pause';
    let phaseUntil = lastTimestamp + topPauseMs;
    let virtualTop = el.scrollTop;

    const markManualInteraction = () => {
      manualUntilRef.current = performance.now() + manualCooldownMs;
      virtualTop = el.scrollTop;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (SCROLL_KEYS.has(e.key)) {
        markManualInteraction();
      }
    };

    el.addEventListener('wheel', markManualInteraction, { passive: true });
    el.addEventListener('touchstart', markManualInteraction, { passive: true });
    window.addEventListener('keydown', handleKeyDown, { passive: true });

    const tick = (now: number) => {
      const dtSec = Math.min((now - lastTimestamp) / 1000, 0.1);
      lastTimestamp = now;

      // Respeita interação manual recente
      if (now < manualUntilRef.current) {
        virtualTop = el.scrollTop;
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      const maxScroll = el.scrollHeight - el.clientHeight;

      // Se todas as atividades cabem na área visível do contêiner, não força rolagem
      if (maxScroll <= 8) {
        phase = 'top_pause';
        phaseUntil = now + topPauseMs;
        virtualTop = 0;
        rafId = window.requestAnimationFrame(tick);
        return;
      }

      if (phase === 'top_pause') {
        virtualTop = el.scrollTop;
        if (now >= phaseUntil) {
          phase = 'scrolling';
        }
      } else if (phase === 'scrolling') {
        if (Math.abs(virtualTop - el.scrollTop) > 40) {
          virtualTop = el.scrollTop;
        }

        virtualTop = Math.min(maxScroll, virtualTop + speedPxPerSec * dtSec);
        el.scrollTop = virtualTop;

        if (virtualTop >= maxScroll - 1) {
          phase = 'bottom_pause';
          phaseUntil = now + bottomPauseMs;
        }
      } else if (phase === 'bottom_pause') {
        if (now >= phaseUntil) {
          phase = 'returning';
          el.scrollTo({ top: 0, behavior: 'smooth' });
          phaseUntil = now + 900;
        }
      } else if (phase === 'returning') {
        if (el.scrollTop <= 2 || now >= phaseUntil) {
          virtualTop = 0;
          phase = 'top_pause';
          phaseUntil = now + topPauseMs;
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      el.removeEventListener('wheel', markManualInteraction);
      el.removeEventListener('touchstart', markManualInteraction);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    containerRef,
    enabled,
    resetKey,
    speedPxPerSec,
    topPauseMs,
    bottomPauseMs,
    manualCooldownMs,
  ]);
}
