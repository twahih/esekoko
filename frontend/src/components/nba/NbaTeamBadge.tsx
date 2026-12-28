import { NBA_TEAMS } from '../../sports/nbaMockData';
import { SportsLogo } from '../sports/SportsLogo';

interface NbaTeamBadgeProps {
  teamCode?: string;
  color?: string;
  logoSrc?: string;
  logoPad?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

export const NbaTeamBadge: React.FC<NbaTeamBadgeProps> = ({
  teamCode,
  color,
  logoSrc,
  logoPad = false,
  size = 'md',
  className = '',
}) => {
  const team = teamCode ? NBA_TEAMS[teamCode] : undefined;
  return (
    <SportsLogo
      src={logoSrc ?? (teamCode ? `/assets/sports/nba/${teamCode}.png` : undefined)}
      alt={team?.shortName ?? teamCode ?? 'Team'}
      fallbackCode={team?.code ?? teamCode}
      color={team?.primaryColor ?? color}
      size={size}
      pad={logoPad}
      className={className}
    />
  );
};
