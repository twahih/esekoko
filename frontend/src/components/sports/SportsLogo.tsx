import React, { useEffect, useState } from 'react';

interface SportsLogoProps {
  src?: string;
  alt: string;
  fallbackCode?: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  pad?: boolean;
  rounded?: 'full' | 'square';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<SportsLogoProps['size']>, string> = {
  xs: 'h-5 w-5 text-[7px]',
  sm: 'h-6 w-6 text-[8px]',
  md: 'h-8 w-8 text-[9px]',
  lg: 'h-10 w-10 text-[11px]',
};

export const SportsLogo: React.FC<SportsLogoProps> = ({
  src,
  alt,
  fallbackCode,
  color = '#08140F',
  size = 'md',
  pad = false,
  rounded = 'full',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);
  const shape = rounded === 'square' ? 'rounded-[8px]' : 'rounded-full';
  const [logosEnabled, setLogosEnabled] = useState(() =>
    typeof window === 'undefined'
      ? true
      : window.localStorage.getItem('esekoko_logos_enabled') !== 'false');

  useEffect(() => {
    const update = () => setLogosEnabled(
      window.localStorage.getItem('esekoko_logos_enabled') !== 'false');
    window.addEventListener('storage', update);
    window.addEventListener('esekoko-logo-setting', update);
    return () => {
      window.removeEventListener('storage', update);
      window.removeEventListener('esekoko-logo-setting', update);
    };
  }, []);

  if (!logosEnabled || !src || failed) {
    const code = (fallbackCode ?? alt).slice(0, 3).toUpperCase();
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 select-none items-center justify-center font-extrabold leading-none tracking-[-0.03em] text-white ${shape} ${SIZE_CLASSES[size]} ${className}`}
        style={{ backgroundColor: color }}
      >
        {code}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden ${shape} ${
        pad
          ? 'border border-[var(--line)] bg-white p-[2px]'
          : 'bg-transparent'
      } ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
    </span>
  );
};
