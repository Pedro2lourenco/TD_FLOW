import React, { useId } from 'react';

export interface FlowSyncLogoProps {
  readonly className?: string;
  readonly variant?: 'wordmark' | 'mark';
}

/**
 * Logotipo vetorial oficial do produto t+fluxo (ecossistema TASCOM),
 * com alinhamento de linha de base (y=53.5), altura-x (y=24.5) e ascendentes (y=10)
 * entre "t", a cruz "+" no gradiente do manual (#006968 -> #009F9D -> #C4D82E) e "fluxo".
 */
export const TFluxoLogo: React.FC<FlowSyncLogoProps> = ({
  className = 'h-8',
  variant = 'wordmark',
}) => {
  const uid = useId().replace(/:/g, '');
  const gradLightId = `tfluxo-grad-l-${uid}`;
  const gradDarkId = `tfluxo-grad-d-${uid}`;

  const viewBox = variant === 'mark' ? '0 0 83 55' : '0 0 216 55';

  const renderCross = (gradId: string, extraClass: string) => (
    <g className={extraClass}>
      <path
        d="M54.2 10H64.8A2.2 2.2 0 0 1 67 12.2V21.8Q67 24.5 69.7 24.5H79.3A2.2 2.2 0 0 1 81.5 26.7V37.3A2.2 2.2 0 0 1 79.3 39.5H68.7A2.2 2.2 0 0 1 66.5 37.3V27.2Q66.5 25 64.3 25H54.2A2.2 2.2 0 0 1 52 22.8V12.2A2.2 2.2 0 0 1 54.2 10Z"
        fill={`url(#${gradId})`}
      />
      <path
        d="M39.2 24.5H49.8A2.2 2.2 0 0 1 52 26.7V36.8Q52 39 54.2 39H64.3A2.2 2.2 0 0 1 66.5 41.2V51.3A2.2 2.2 0 0 1 64.3 53.5H53.7A2.2 2.2 0 0 1 51.5 51.3V42.2Q51.5 39.5 48.8 39.5H39.2A2.2 2.2 0 0 1 37 37.3V26.7A2.2 2.2 0 0 1 39.2 24.5Z"
        fill={`url(#${gradId})`}
      />
    </g>
  );

  return (
    <svg
      viewBox={viewBox}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="t+fluxo"
      className={`w-auto select-none shrink-0 text-[#253948] dark:text-[#F1F5F8] transition-colors ${className}`}
    >
      <defs>
        <linearGradient
          id={gradLightId}
          gradientUnits="userSpaceOnUse"
          x1="37"
          y1="53.5"
          x2="81.5"
          y2="10"
        >
          <stop offset="0%" stopColor="#006968" />
          <stop offset="52%" stopColor="#009F9D" />
          <stop offset="100%" stopColor="#C4D82E" />
        </linearGradient>
        <linearGradient
          id={gradDarkId}
          gradientUnits="userSpaceOnUse"
          x1="37"
          y1="53.5"
          x2="81.5"
          y2="10"
        >
          <stop offset="0%" stopColor="#009F9D" />
          <stop offset="55%" stopColor="#2DD4D0" />
          <stop offset="100%" stopColor="#C4D82E" />
        </linearGradient>
      </defs>

      {/* Letra "t" geométrica — base y=53.5 */}
      <path
        d="M19.8 0.5H21.2C21.7 0.5 22 0.9 22 1.4V12.5H30.5C31.3 12.5 32 13.2 32 14V22C32 22.8 31.3 23.5 30.5 23.5H22V39C22 40.5 23.1 41.5 24.5 41.5H30.3C31.1 41.5 31.8 42.2 31.8 43V52C31.8 52.8 31.1 53.5 30.3 53.5H20.8C12.2 53.5 7.5 47.8 7.5 38.8V23.5H1.4C0.6 23.5 0 22.9 0 22.1V20.6C0 20 0.2 19.4 0.7 19L18.5 1C18.9 0.7 19.3 0.5 19.8 0.5Z"
        fill="currentColor"
      />

      {/* Cruz "+" de 4 pétalas — topo y=10, braço y=24.5..39.5, base y=53.5 */}
      {renderCross(gradLightId, 'block dark:hidden')}
      {renderCross(gradDarkId, 'hidden dark:block')}

      {/* Wordmark "fluxo" — ascendentes y=10, altura-x y=24.5, base y=53.5 */}
      {variant === 'wordmark' && (
        <g
          stroke="currentColor"
          strokeWidth="2.75"
          strokeLinecap="butt"
          strokeLinejoin="round"
          fill="none"
        >
          <path d="M107 11.2C101.2 9.8 97.8 12.4 97.8 18V53.5" />
          <path d="M91 24.5H106" />
          <path d="M114.5 10V53.5" />
          <path d="M124.5 24.5V41.5C124.5 49 129.2 52.6 135.2 52.6C141.2 52.6 146 48.8 146 41.5" />
          <path d="M146 24.5V53.5" />
          <path d="M155.5 25L176 53" />
          <path d="M176 25L155.5 53" />
          <ellipse cx="198" cy="39" rx="13" ry="13.8" />
        </g>
      )}
    </svg>
  );
};

export const FlowSyncLogo = TFluxoLogo;
