import React from 'react';

interface ViaColLogoProps {
  compact?: boolean;
  dark?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function ViaColLogo({
  compact = false,
  dark = false,
  size,
}: ViaColLogoProps) {
  const resolvedSize = size ?? (compact ? 'sm' : 'md');

  const sizeClass =
    resolvedSize === 'sm'
      ? 'h-9 max-w-[160px]'
      : resolvedSize === 'lg'
        ? 'h-14 sm:h-16 max-w-[260px]'
        : 'h-11 max-w-[205px]';

  return (
    <div className="inline-flex items-center select-none">
      <img
        src="/assets/viacol-logo.png"
        alt="ViaCol — Movilidad Inteligente"
        draggable={false}
        className={`${sizeClass} w-auto object-contain shrink-0 ${
          dark ? 'drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)]' : ''
        }`}
      />
    </div>
  );
}
