import React from 'react';

export interface FlowSyncLogoProps {
  readonly className?: string;
}

/**
 * Logotipo vetorial geométrico em formato de "T" do FlowSync,
 * estilizado com os tokens do Design System Stitch (Modo Claro e Modo Escuro).
 */
export const FlowSyncLogo: React.FC<FlowSyncLogoProps> = ({
  className = 'h-8 w-8',
}) => {
  return (
    <div
      className={`inline-flex items-center justify-center bg-primary text-on-primary dark:bg-inverse-primary dark:text-on-primary-fixed transition-colors ${className}`}
      role="img"
      aria-label="FlowSync Logo"
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
      >
        <path
          d="M15.5 14H48.5C49.88 14 51 15.12 51 16.5V21.5C51 22.88 49.88 24 48.5 24H15.5C14.12 24 13 22.88 13 21.5V16.5C13 15.12 14.12 14 15.5 14Z"
          fill="currentColor"
        />
        <path
          d="M26.5 24H37.5V48.2C37.5 49.55 35.95 50.32 34.84 49.54L27.45 44.36C26.85 43.94 26.5 43.26 26.5 42.53V24Z"
          fill="currentColor"
        />
      </svg>
    </div>
  );
};
