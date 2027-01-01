import React from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Building2,
  CloudRain,
  Cpu,
  Film,
  Flame,
  Globe,
  Layers,
  Music,
  Palette,
  Sparkles,
  TrendingUp,
} from 'lucide-react';

export interface SubtopicPillItem {
  key: string;
  label: string;
  count?: number;
}

export interface CategorySubtopicPillGridProps {
  items: SubtopicPillItem[];
  selectedKey: string;
  onSelect: (key: string) => void;
  className?: string;
}

function getSubtopicIcon(key: string): React.ReactNode {
  const k = key.toLowerCase();
  if (k === 'all') return <Layers className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('movie') || k.includes('film') || k.includes('cinema'))
    return <Film className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('music') || k.includes('song') || k.includes('concert'))
    return <Music className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('award') || k.includes('prize'))
    return <Award className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('art') || k.includes('collect') || k.includes('fashion'))
    return <Palette className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('edu') || k.includes('school') || k.includes('book'))
    return <BookOpen className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('rain') || k.includes('weather') || k.includes('climate') || k.includes('farm'))
    return <CloudRain className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('tech') || k.includes('ai') || k.includes('software') || k.includes('telco'))
    return <Cpu className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('compan') || k.includes('earn') || k.includes('bank') || k.includes('ipo'))
    return <Building2 className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('fx') || k.includes('inflation') || k.includes('cpi') || k.includes('rate'))
    return <BarChart3 className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('energy') || k.includes('oil') || k.includes('fuel'))
    return <Flame className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('trade') || k.includes('macro') || k.includes('global') || k.includes('gdp'))
    return <Globe className="h-3.5 w-3.5 shrink-0" />;
  if (k.includes('stock') || k.includes('rse') || k.includes('market') || k.includes('crypto'))
    return <TrendingUp className="h-3.5 w-3.5 shrink-0" />;
  return <Sparkles className="h-3.5 w-3.5 shrink-0" />;
}

/**
 * Reusable 2-row compact rounded-pill subcategory icon grid for mobile (<768px)
 * across all non-Sports categories (Culture, Economy, Weather, Finance, Companies, Tech).
 */
export const CategorySubtopicPillGrid: React.FC<CategorySubtopicPillGridProps> = ({
  items,
  selectedKey,
  onSelect,
  className = '',
}) => {
  if (items.length <= 1) return null;

  return (
    <div
      className={`overflow-x-auto pb-1 no-scrollbar md:hidden ${className}`}
      data-testid="category-subtopic-pill-grid"
    >
      <div className="grid w-max grid-flow-col grid-rows-2 gap-2">
        {items.map((item) => {
          const active = selectedKey === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelect(item.key)}
              aria-pressed={active}
              className={`inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-xs font-bold transition-colors active:scale-95 ${
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
              }`}
            >
              {getSubtopicIcon(item.key)}
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span
                  className={`tabular-nums text-[11px] ${
                    active ? 'opacity-85' : 'text-[var(--muted)]'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
