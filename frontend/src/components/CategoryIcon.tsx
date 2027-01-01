import React from 'react';
import { Briefcase, Building2, Clapperboard, CloudRain, Landmark, LineChart, Trophy } from 'lucide-react';
import type { Category } from '../types';

interface CategoryIconProps {
  category: Category;
  size?: 'sm' | 'md' | 'lg';
}

const STYLE_MAP: Record<Category, { bg: string; color: string; Icon: React.ElementType }> = {
  Economy: {
    bg: 'bg-[#1763D6]/12 dark:bg-[#6FA8FF]/18',
    color: 'text-[#1763D6] dark:text-[#6FA8FF]',
    Icon: Landmark,
  },
  Sports: {
    bg: 'bg-[#00875F]/12 dark:bg-[#2EE6A6]/18',
    color: 'text-[#00875F] dark:text-[#2EE6A6]',
    Icon: Trophy,
  },
  Culture: {
    bg: 'bg-[#7C3AED]/12 dark:bg-[#A78BFA]/18',
    color: 'text-[#7C3AED] dark:text-[#A78BFA]',
    Icon: Clapperboard,
  },
  'Weather & farming': {
    bg: 'bg-[#C97A10]/14 dark:bg-[#F0A342]/18',
    color: 'text-[#B86A08] dark:text-[#F0A342]',
    Icon: CloudRain,
  },
  Finance: {
    bg: 'bg-[#00875F]/12 dark:bg-[#2EE6A6]/18',
    color: 'text-[#00875F] dark:text-[#2EE6A6]',
    Icon: LineChart,
  },
  Companies: {
    bg: 'bg-[#D92D20]/12 dark:bg-[#F87171]/18',
    color: 'text-[#D92D20] dark:text-[#F87171]',
    Icon: Building2,
  },
  'Tech & business': {
    bg: 'bg-[#D92D20]/12 dark:bg-[#F87171]/18',
    color: 'text-[#D92D20] dark:text-[#F87171]',
    Icon: Briefcase,
  },
};

export const CategoryIcon: React.FC<CategoryIconProps> = ({ category, size = 'md' }) => {
  const cfg = STYLE_MAP[category] ?? STYLE_MAP.Economy;
  const Icon = cfg.Icon;

  const boxClass =
    size === 'sm'
      ? 'h-7 w-7 rounded-[7px]'
      : size === 'lg'
        ? 'h-10 w-10 rounded-[10px]'
        : 'h-9 w-9 rounded-[8px]';
  const iconClass = size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-4 w-4';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center ${boxClass} ${cfg.bg} ${cfg.color}`}
    >
      <Icon className={iconClass} strokeWidth={2.2} />
    </span>
  );
};
