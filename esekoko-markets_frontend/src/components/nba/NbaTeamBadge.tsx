import React, { useEffect, useState } from 'react';
import { NBA_TEAMS } from '../../sports/nbaMockData';

interface NbaTeamBadgeProps {
  teamCode?: string;
  color?: string;
  logoSrc?: string;
  logoPad?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<NbaTeamBadgeProps['size']>, string> = {
  xs: 'h-5 w-5 text-[8px]',
  sm: 'h-6 w-6 text-[9px]',
  md: 'h-8 w-8 text-[10px]',
  lg: 'h-10 w-10 text-xs',
};

export const NbaTeamBadge: React.FC<NbaTeamBadgeProps> = ({
  teamCode,
  color,
  logoSrc,
  logoPad = false,
  size = 'md',
  className = '',
}) => {
  const team = teamCode ? NBA_TEAMS[teamCode] : undefined;
  const resolvedSrc = logoSrc ?? (team ? `/assets/sports/nba/${team.code}.png` : undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolvedSrc]);

  if (resolvedSrc && !failed) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${
          logoPad ? 'border border-[var(--line)] bg-white p-[2px]' : 'bg-transparent'
        } ${SIZE_CLASSES[size]} ${className}`}
      >
        <img
          src={resolvedSrc}
          alt={team?.shortName ?? teamCode ?? 'Team'}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain"
        />
      </span>
    );
  }

  const bg = team?.primaryColor ?? color ?? '#08140F';
  const ring = team?.secondaryColor ?? '#E6EAE8';
  const label = team?.code ?? teamCode?.slice(0, 3).toUpperCase() ?? 'SPT';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-extrabold leading-none tracking-[-0.03em] text-white shadow-sm ${SIZE_CLASSES[size]} ${className}`}
      style={{
        backgroundColor: bg,
        boxShadow: `inset 0 0 0 1.5px ${ring}55`,
      }}
    >
      {label}
    </span>
  );
};
