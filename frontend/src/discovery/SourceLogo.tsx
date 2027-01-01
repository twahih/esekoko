import React, { useEffect, useState } from 'react';
import { getPublisherInitials } from './predictionMath';
import { resolveSourceLogoSrc } from './mediaUrl';

const AVATAR_PALETTES = [
  'bg-[#e8b85c] text-[#1a1405]',
  'bg-[#3ee09c] text-[#052418]',
  'bg-[#7db4ff] text-[#091c36]',
  'bg-[#e69a8d] text-[#2a100c]',
  'bg-[#b99eff] text-[#1c103b]',
  'bg-[#84d9ba] text-[#07261c]',
];

function hashIndex(seed: string, len: number): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % len;
}

export interface SourceLogoProps {
  name: string;
  logoUrl?: string | null;
  sourceId?: number | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  shape?: 'circle' | 'rounded';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<SourceLogoProps['size']>, string> = {
  xs: 'h-5 w-5 text-[9px]',
  sm: 'h-8 w-8 text-[11px]',
  md: 'h-10 w-10 text-[13px]',
  lg: 'h-11 w-11 text-[14px]',
};

/**
 * Reusable publisher, YouTube channel, or X account avatar.
 * Renders the real logo image when available with automatic monogram fallback (zero broken images).
 */
export const SourceLogo: React.FC<SourceLogoProps> = ({
  name,
  logoUrl,
  sourceId,
  size = 'md',
  shape = 'circle',
  className = '',
}) => {
  const src = resolveSourceLogoSrc(logoUrl, sourceId);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const shapeClass = shape === 'circle' ? 'rounded-full' : 'rounded-[10px]';
  const sizeClass = SIZE_CLASSES[size];
  const palette = AVATAR_PALETTES[hashIndex(name || 'S', AVATAR_PALETTES.length)];
  const initials = getPublisherInitials(name || 'S');

  if (src && !failed) {
    return (
      <span
        className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden bg-white ring-1 ring-white/15 ${shapeClass} ${sizeClass} ${className}`}
      >
        <img
          src={src}
          alt={`${name} logo`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center font-extrabold tracking-tight ring-1 ring-white/10 ${shapeClass} ${sizeClass} ${palette} ${className}`}
    >
      {initials}
    </span>
  );
};
