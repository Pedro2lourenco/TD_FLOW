import React from 'react';

export interface UserAvatarProps {
  readonly nome: string;
  readonly fotoPerfilUrl?: string | null;
  readonly className?: string;
}

function getInitials(nome: string): string {
  const parts = nome.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  nome,
  fotoPerfilUrl,
  className = 'h-9 w-9 text-xs',
}) => {
  if (fotoPerfilUrl) {
    return (
      <img
        src={fotoPerfilUrl}
        alt={nome}
        title={nome}
        className={`rounded-full object-cover shrink-0 border border-primary/25 dark:border-inverse-primary/30 bg-surface-container dark:bg-[#2b2930] ${className}`}
      />
    );
  }

  return (
    <div
      title={nome}
      className={`rounded-full shrink-0 flex items-center justify-center font-bold bg-secondary-container dark:bg-[#2b2930] text-primary dark:text-inverse-primary border border-primary/20 dark:border-inverse-primary/25 select-none ${className}`}
    >
      {getInitials(nome)}
    </div>
  );
};
