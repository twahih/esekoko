import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  CircleDot,
  CloudRain,
  Coins,
  Globe,
  Landmark,
  LineChart,
  Sprout,
  Star,
  TrendingUp,
  Trophy,
  type LucideIcon,
} from 'lucide-react';
import type { Category, Market } from './types';

export interface CategorySubFilter {
  id: string;
  label: { en: string; rw: string; fr: string };
  shortLabel: { en: string; rw: string; fr: string };
  group: { en: string; rw: string; fr: string };
  icon: LucideIcon;
  match: (m: Market) => boolean;
}

export interface CategoryConfig {
  id: Category;
  layout: 'sports' | 'standard';
  accentClass: string;
  subFilters: CategorySubFilter[];
}

export const CATEGORY_CONFIGS: Record<Category, CategoryConfig> = {
  Sports: {
    id: 'Sports',
    layout: 'sports',
    accentClass: 'text-[var(--primary)]',
    subFilters: [
      {
        id: 'all',
        label: { en: 'All sports', rw: 'Imikino yose', fr: 'Tous les sports' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Featured', rw: 'Bikunzwe', fr: 'À la une' },
        icon: Trophy,
        match: (m) => m.category === 'Sports',
      },
      {
        id: 'rpl',
        label: { en: 'Rwanda Premier League', rw: 'Shampiyona y\'u Rwanda', fr: 'Premier League Rwanda' },
        shortLabel: { en: 'RPL', rw: 'RPL', fr: 'RPL' },
        group: { en: 'Featured', rw: 'Bikunzwe', fr: 'À la une' },
        icon: Trophy,
        match: (m) =>
          m.category === 'Sports' &&
          (m.eventId === 'rpl-2026-27' || m.source.toLowerCase().includes('ferwafa')),
      },
      {
        id: 'nba',
        label: { en: 'NBA', rw: 'NBA', fr: 'NBA' },
        shortLabel: { en: 'NBA', rw: 'NBA', fr: 'NBA' },
        group: { en: 'Featured', rw: 'Bikunzwe', fr: 'À la une' },
        icon: CircleDot,
        match: () => false, // Uses dedicated NBA hub UI preview (ready for backend API)
      },
      {
        id: 'futures',
        label: { en: 'Futures & titles', rw: 'Ibikombe', fr: 'Titres & futurs' },
        shortLabel: { en: 'Titles', rw: 'Ibikombe', fr: 'Titres' },
        group: { en: 'Market type', rw: 'Ubwoko bw\'isoko', fr: 'Type de marché' },
        icon: Calendar,
        match: (m) => m.category === 'Sports' && Boolean(m.eventId),
      },
      {
        id: 'other-sports',
        label: { en: 'Other matches', rw: 'Indi mikino', fr: 'Autres matchs' },
        shortLabel: { en: 'Matches', rw: 'Imikino', fr: 'Matchs' },
        group: { en: 'Market type', rw: 'Ubwoko bw\'isoko', fr: 'Type de marché' },
        icon: Activity,
        match: (m) => m.category === 'Sports' && !m.eventId,
      },
    ],
  },
  Economy: {
    id: 'Economy',
    layout: 'standard',
    accentClass: 'text-[var(--yes)]',
    subFilters: [
      {
        id: 'all',
        label: { en: 'All economy', rw: 'Ubukungu bwose', fr: 'Toute l\'économie' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Overview', rw: 'Incamake', fr: 'Aperçu' },
        icon: BarChart3,
        match: (m) => m.category === 'Economy',
      },
      {
        id: 'bnr',
        label: { en: 'Central Bank (BNR)', rw: 'Banki Nkuru (BNR)', fr: 'Banque centrale (BNR)' },
        shortLabel: { en: 'BNR', rw: 'BNR', fr: 'BNR' },
        group: { en: 'Central bank & rates', rw: 'Inyungu fatizo', fr: 'Banques centrales' },
        icon: Landmark,
        match: (m) =>
          m.category === 'Economy' &&
          (m.source.toLowerCase().includes('bnr') ||
            m.source.toLowerCase().includes('national bank') ||
            m.title.en.toLowerCase().includes('rate')),
      },
      {
        id: 'inflation',
        label: { en: 'Inflation & CPI', rw: 'Izamuka ry\'ibiciro', fr: 'Inflation & IPC' },
        shortLabel: { en: 'CPI', rw: 'Ibiciro', fr: 'IPC' },
        group: { en: 'Inflation & prices', rw: 'Ibiciro', fr: 'Inflation & prix' },
        icon: TrendingUp,
        match: (m) =>
          m.category === 'Economy' &&
          (m.title.en.toLowerCase().includes('inflation') ||
            m.source.toLowerCase().includes('cpi') ||
            m.source.toLowerCase().includes('nisr')),
      },
      {
        id: 'fx',
        label: { en: 'FX & USD/RWF', rw: 'Ivunjisha (USD/RWF)', fr: 'Change (USD/RWF)' },
        shortLabel: { en: 'USD/RWF', rw: 'USD/RWF', fr: 'USD/RWF' },
        group: { en: 'Currency', rw: 'Ifaranga', fr: 'Devises' },
        icon: Coins,
        match: (m) =>
          m.category === 'Economy' &&
          (m.title.en.toLowerCase().includes('dollar') ||
            m.title.en.toLowerCase().includes('usd') ||
            m.source.toLowerCase().includes('exchange')),
      },
    ],
  },
  'Weather & farming': {
    id: 'Weather & farming',
    layout: 'standard',
    accentClass: 'text-[#C97A10] dark:text-[#F0A342]',
    subFilters: [
      {
        id: 'all',
        label: { en: 'All weather & farming', rw: 'Ikirere n\'ubuhinzi', fr: 'Météo & agriculture' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Overview', rw: 'Incamake', fr: 'Aperçu' },
        icon: Globe,
        match: (m) => m.category === 'Weather & farming',
      },
      {
        id: 'rains',
        label: { en: 'Rainfall & seasons', rw: 'Imvura n\'ibihe', fr: 'Pluies & saisons' },
        shortLabel: { en: 'Rain', rw: 'Imvura', fr: 'Pluie' },
        group: { en: 'Climate', rw: 'Ikirere', fr: 'Climat' },
        icon: CloudRain,
        match: (m) =>
          m.category === 'Weather & farming' &&
          (m.source.toLowerCase().includes('meteo') ||
            m.title.en.toLowerCase().includes('rain')),
      },
      {
        id: 'food',
        label: { en: 'Food & agriculture', rw: 'Ibiribwa n\'umusaruro', fr: 'Alimentation & récoltes' },
        shortLabel: { en: 'Crops', rw: 'Ibiribwa', fr: 'Récoltes' },
        group: { en: 'Farming & prices', rw: 'Ubuhinzi', fr: 'Agriculture & prix' },
        icon: Sprout,
        match: (m) =>
          m.category === 'Weather & farming' &&
          (m.title.en.toLowerCase().includes('food') ||
            m.source.toLowerCase().includes('nisr')),
      },
    ],
  },
  Finance: {
    id: 'Finance',
    layout: 'standard',
    accentClass: 'text-[var(--primary)]',
    subFilters: [
      {
        id: 'all',
        label: { en: 'All finance', rw: 'Imari yose', fr: 'Toute la finance' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Finance Hub', rw: 'Imari', fr: 'Pôle Finance' },
        icon: LineChart,
        match: (m) => m.category === 'Finance',
      },
    ],
  },
  Companies: {
    id: 'Companies',
    layout: 'standard',
    accentClass: 'text-[var(--no)]',
    subFilters: [
      {
        id: 'all',
        label: { en: 'All companies', rw: 'Ibigo byose', fr: 'Toutes les entreprises' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Rwandan Sectors', rw: 'Ibigo mu Rwanda', fr: 'Secteurs rwandais' },
        icon: Building2,
        match: (m) => m.category === 'Companies',
      },
    ],
  },
  'Tech & business': {
    id: 'Tech & business',
    layout: 'standard',
    accentClass: 'text-[var(--no)]',
    subFilters: [
      {
        id: 'all',
        label: { en: 'All tech & business', rw: 'Ikoranabuhanga & Ubucuruzi', fr: 'Tech & business' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Overview', rw: 'Incamake', fr: 'Aperçu' },
        icon: Briefcase,
        match: (m) => m.category === 'Tech & business',
      },
      {
        id: 'rse',
        label: { en: 'Capital markets (RSE)', rw: 'Isoko ry\'imigabane (RSE)', fr: 'Bourse (RSE)' },
        shortLabel: { en: 'RSE', rw: 'RSE', fr: 'RSE' },
        group: { en: 'Companies & markets', rw: 'Ibigo n\'amasoko', fr: 'Entreprises & marchés' },
        icon: LineChart,
        match: (m) =>
          m.category === 'Tech & business' &&
          (m.source.toLowerCase().includes('stock') || m.title.en.toLowerCase().includes('rse')),
      },
      {
        id: 'investment',
        label: { en: 'Investment (RDB)', rw: 'Ishoramari (RDB)', fr: 'Investissements (RDB)' },
        shortLabel: { en: 'RDB', rw: 'RDB', fr: 'RDB' },
        group: { en: 'Growth & trade', rw: 'Iterambere', fr: 'Croissance' },
        icon: Building2,
        match: (m) =>
          m.category === 'Tech & business' &&
          (m.source.toLowerCase().includes('rdb') ||
            m.source.toLowerCase().includes('development board') ||
            m.title.en.toLowerCase().includes('investment')),
      },
    ],
  },
};

export const WATCHLIST_ICON = Star;

export function getCategoryConfig(cat: string): CategoryConfig | null {
  if (
    cat === 'Sports' ||
    cat === 'Economy' ||
    cat === 'Weather & farming' ||
    cat === 'Finance' ||
    cat === 'Companies' ||
    cat === 'Tech & business'
  ) {
    return CATEGORY_CONFIGS[cat];
  }
  return null;
}

export function groupSubFilters(filters: CategorySubFilter[]) {
  const groups: Array<{ title: CategorySubFilter['group']; items: CategorySubFilter[] }> = [];
  for (const f of filters) {
    const existing = groups.find((g) => g.title.en === f.group.en);
    if (existing) existing.items.push(f);
    else groups.push({ title: f.group, items: [f] });
  }
  return groups;
}
