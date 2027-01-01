import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  CircleDot,
  Clapperboard,
  CloudRain,
  Coins,
  Film,
  Gamepad2,
  Globe,
  Landmark,
  LineChart,
  Music,
  Palette,
  Sprout,
  Star,
  TrendingUp,
  Trophy,
  Tv,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { CATEGORY_LABELS, translate, type Locale } from './i18n';
import { isNbaGameMarket, isRplMarket } from './sports/nbaBackendBridge';
import type { Category, Market } from './types';

export interface CategorySubFilter {
  id: string;
  parentId?: string;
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
  quickChip?: {
    subFilterId: string;
    label: { en: string; rw: string; fr: string };
  };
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
        match: (m) => isRplMarket(m),
      },
      {
        id: 'nba',
        label: { en: 'NBA', rw: 'NBA', fr: 'NBA' },
        shortLabel: { en: 'NBA', rw: 'NBA', fr: 'NBA' },
        group: { en: 'Featured', rw: 'Bikunzwe', fr: 'À la une' },
        icon: CircleDot,
        match: (m) => isNbaGameMarket(m),
      },
      {
        id: 'futures',
        label: { en: 'Futures & titles', rw: 'Ibikombe', fr: 'Titres & futurs' },
        shortLabel: { en: 'Titles', rw: 'Ibikombe', fr: 'Titres' },
        group: { en: 'Market type', rw: 'Ubwoko bw\'isoko', fr: 'Type de marché' },
        icon: Calendar,
        match: (m) => m.category === 'Sports' && Boolean(m.eventId) && !isNbaGameMarket(m),
      },
      {
        id: 'other-sports',
        label: { en: 'Other matches', rw: 'Indi mikino', fr: 'Autres matchs' },
        shortLabel: { en: 'Matches', rw: 'Imikino', fr: 'Matchs' },
        group: { en: 'Market type', rw: 'Ubwoko bw\'isoko', fr: 'Type de marché' },
        icon: Activity,
        match: (m) => m.category === 'Sports' && !m.eventId && !isNbaGameMarket(m) && !isRplMarket(m),
      },
    ],
  },
  Culture: {
    id: 'Culture',
    layout: 'standard',
    accentClass: 'text-[#7C3AED] dark:text-[#A78BFA]',
    quickChip: {
      subFilterId: 'music',
      label: { en: 'Music', rw: 'Umuziki', fr: 'Musique' },
    },
    subFilters: [
      {
        id: 'all',
        label: { en: 'All markets', rw: 'Amasoko yose', fr: 'Tous les marchés' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Browse', rw: 'Shakisha', fr: 'Explorer' },
        icon: Clapperboard,
        match: (m) => m.category === 'Culture',
      },
      {
        id: 'movies',
        label: { en: 'Movies', rw: 'Filime', fr: 'Films' },
        shortLabel: { en: 'Movies', rw: 'Filime', fr: 'Films' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Film,
        match: (m) => {
          if (m.category !== 'Culture') return false;
          const topic = String(m.metadata?.topic ?? m.eventMetadata?.topic ?? '').toLowerCase();
          const txt = `${m.eventTitle?.en ?? ''} ${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return (
            topic === 'movies' ||
            topic === 'movie-charts' ||
            txt.includes('movie') ||
            txt.includes('film') ||
            txt.includes('box office') ||
            txt.includes('rotten tomatoes') ||
            txt.includes('tomatometer')
          );
        },
      },
      {
        id: 'movie-charts',
        parentId: 'movies',
        label: { en: 'Movie Charts', rw: 'Urutonde rwa filime', fr: 'Classements films' },
        shortLabel: { en: 'Charts', rw: 'Urutonde', fr: 'Charts' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: BarChart3,
        match: (m) => {
          if (m.category !== 'Culture') return false;
          const sub = String(m.metadata?.subtopic ?? m.eventMetadata?.subtopic ?? '').toLowerCase();
          const txt = `${m.eventTitle?.en ?? ''} ${m.title.en} ${m.seriesCode ?? ''}`.toLowerCase();
          return sub === 'movie-charts' || txt.includes('movie_charts') || txt.includes('streaming movie') || txt.includes('box office');
        },
      },
      {
        id: 'rotten-tomatoes',
        parentId: 'movies',
        label: { en: 'Rotten Tomatoes', rw: 'Rotten Tomatoes', fr: 'Rotten Tomatoes' },
        shortLabel: { en: 'Scores', rw: 'Amanota', fr: 'Scores' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Star,
        match: (m) => {
          if (m.category !== 'Culture') return false;
          const sub = String(m.metadata?.subtopic ?? m.eventMetadata?.subtopic ?? '').toLowerCase();
          const txt = `${m.eventTitle?.en ?? ''} ${m.title.en} ${m.seriesCode ?? ''}`.toLowerCase();
          return sub === 'rotten-tomatoes' || txt.includes('rotten_tomatoes') || txt.includes('rotten tomatoes') || txt.includes('tomatometer');
        },
      },
      {
        id: 'music',
        label: { en: 'Music', rw: 'Umuziki', fr: 'Musique' },
        shortLabel: { en: 'Music', rw: 'Umuziki', fr: 'Musique' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Music,
        match: (m) => {
          if (m.category !== 'Culture') return false;
          const topic = String(m.metadata?.topic ?? m.eventMetadata?.topic ?? '').toLowerCase();
          const txt = `${m.eventTitle?.en ?? ''} ${m.title.en} ${m.seriesCode ?? ''}`.toLowerCase();
          return topic === 'music' || txt.includes('music') || txt.includes('youtube') || txt.includes('spotify') || txt.includes('burna') || txt.includes('album') || txt.includes('concert');
        },
      },
      {
        id: 'art',
        label: { en: 'Art & Festivals', rw: 'Ubuhanzi n\'ibirori', fr: 'Arts & festivals' },
        shortLabel: { en: 'Art', rw: 'Ubuhanzi', fr: 'Arts' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Palette,
        match: (m) => {
          if (m.category !== 'Culture') return false;
          const topic = String(m.metadata?.topic ?? m.eventMetadata?.topic ?? '').toLowerCase();
          const txt = `${m.eventTitle?.en ?? ''} ${m.title.en} ${m.seriesCode ?? ''}`.toLowerCase();
          return topic === 'art' || txt.includes('festival') || txt.includes('art') || txt.includes('kigali film') || txt.includes('rwa.culture');
        },
      },
      {
        id: 'awards',
        label: { en: 'Awards', rw: 'Ibihembo', fr: 'Récompenses' },
        shortLabel: { en: 'Awards', rw: 'Ibihembo', fr: 'Prix' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Trophy,
        match: (m) => {
          if (m.category !== 'Culture') return false;
          const topic = String(m.metadata?.topic ?? m.eventMetadata?.topic ?? '').toLowerCase();
          const txt = `${m.eventTitle?.en ?? ''} ${m.title.en} ${m.seriesCode ?? ''}`.toLowerCase();
          return topic === 'awards' || txt.includes('oscar') || txt.includes('grammy') || txt.includes('bafta') || txt.includes('golden globe') || txt.includes('emmy') || txt.includes('award');
        },
      },
      {
        id: 'television',
        label: { en: 'Television', rw: 'Televiziyo', fr: 'Télévision' },
        shortLabel: { en: 'TV', rw: 'TV', fr: 'TV' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Tv,
        match: (m) => {
          if (m.category !== 'Culture') return false;
          const topic = String(m.metadata?.topic ?? m.eventMetadata?.topic ?? '').toLowerCase();
          const txt = `${m.eventTitle?.en ?? ''} ${m.title.en} ${m.seriesCode ?? ''}`.toLowerCase();
          return topic === 'television' || txt.includes('television') || txt.includes('tv series') || txt.includes('netflix series');
        },
      },
      {
        id: 'video-games',
        label: { en: 'Video games', rw: 'Imikino y\'amashusho', fr: 'Jeux vidéo' },
        shortLabel: { en: 'Games', rw: 'Imikino', fr: 'Jeux' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Gamepad2,
        match: (m) => {
          if (m.category !== 'Culture') return false;
          const topic = String(m.metadata?.topic ?? m.eventMetadata?.topic ?? '').toLowerCase();
          const txt = `${m.eventTitle?.en ?? ''} ${m.title.en} ${m.seriesCode ?? ''}`.toLowerCase();
          return topic === 'video-games' || txt.includes('gta') || txt.includes('video game') || txt.includes('gaming');
        },
      },
      {
        id: 'people',
        label: { en: 'People', rw: 'Abantu bazwi', fr: 'Personnalités' },
        shortLabel: { en: 'People', rw: 'Abantu', fr: 'Gens' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Users,
        match: (m) => {
          if (m.category !== 'Culture') return false;
          const topic = String(m.metadata?.topic ?? m.eventMetadata?.topic ?? '').toLowerCase();
          const txt = `${m.eventTitle?.en ?? ''} ${m.title.en} ${m.seriesCode ?? ''}`.toLowerCase();
          return topic === 'people' || txt.includes('person of the year') || txt.includes("time's");
        },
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
        label: { en: 'All markets', rw: 'Amasoko yose', fr: 'Tous les marchés' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Browse', rw: 'Shakisha', fr: 'Explorer' },
        icon: BarChart3,
        match: (m) => m.category === 'Economy',
      },
      {
        id: 'inflation',
        label: { en: 'Inflation & CPI', rw: 'Izamuka ry\'ibiciro', fr: 'Inflation & IPC' },
        shortLabel: { en: 'CPI', rw: 'Ibiciro', fr: 'IPC' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: TrendingUp,
        match: (m) => {
          if (m.category !== 'Economy') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return txt.includes('inflation') || txt.includes('cpi') || txt.includes('nisr');
        },
      },
      {
        id: 'fx',
        label: { en: 'FX & USD/RWF', rw: 'Ivunjisha (USD/RWF)', fr: 'Change (USD/RWF)' },
        shortLabel: { en: 'USD/RWF', rw: 'USD/RWF', fr: 'USD/RWF' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Coins,
        match: (m) => {
          if (m.category !== 'Economy') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return (
            txt.includes('dollar') ||
            txt.includes('usd') ||
            txt.includes('exchange rate') ||
            txt.includes('rwf/')
          );
        },
      },
      {
        id: 'bnr',
        label: { en: 'Central Bank (BNR)', rw: 'Banki Nkuru (BNR)', fr: 'Banque centrale (BNR)' },
        shortLabel: { en: 'BNR', rw: 'BNR', fr: 'BNR' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Landmark,
        match: (m) => {
          if (m.category !== 'Economy') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          const isFx =
            txt.includes('dollar') || txt.includes('usd') || txt.includes('exchange rate');
          if (isFx) return false;
          return (
            txt.includes('policy rate') ||
            txt.includes('central bank rate') ||
            txt.includes('repo rate') ||
            txt.includes('mpc') ||
            txt.includes('bnr') ||
            txt.includes('national bank')
          );
        },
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
        label: { en: 'All markets', rw: 'Amasoko yose', fr: 'Tous les marchés' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Browse', rw: 'Shakisha', fr: 'Explorer' },
        icon: Globe,
        match: (m) => m.category === 'Weather & farming',
      },
      {
        id: 'rains',
        label: { en: 'Rainfall & seasons', rw: 'Imvura n\'ibihe', fr: 'Pluies & saisons' },
        shortLabel: { en: 'Rain', rw: 'Imvura', fr: 'Pluie' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: CloudRain,
        match: (m) => {
          if (m.category !== 'Weather & farming') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return txt.includes('meteo') || txt.includes('rain') || txt.includes('rainfall');
        },
      },
      {
        id: 'food',
        label: { en: 'Food & agriculture', rw: 'Ibiribwa n\'umusaruro', fr: 'Alimentation & récoltes' },
        shortLabel: { en: 'Crops', rw: 'Ibiribwa', fr: 'Récoltes' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Sprout,
        match: (m) => {
          if (m.category !== 'Weather & farming') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return (
            txt.includes('food') ||
            txt.includes('agriculture') ||
            txt.includes('crop') ||
            txt.includes('harvest') ||
            txt.includes('rab') ||
            txt.includes('nisr')
          );
        },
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
        label: { en: 'All markets', rw: 'Amasoko yose', fr: 'Tous les marchés' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Browse', rw: 'Shakisha', fr: 'Explorer' },
        icon: LineChart,
        match: (m) => m.category === 'Finance',
      },
      {
        id: 'tbills',
        label: { en: 'Treasury & bonds', rw: 'Impapuro z\'agaciro', fr: 'Bons du Trésor & obligations' },
        shortLabel: { en: 'T-Bills', rw: 'T-Bills', fr: 'Bons' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Landmark,
        match: (m) => {
          if (m.category !== 'Finance') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return (
            txt.includes('t-bill') ||
            txt.includes('treasury') ||
            txt.includes('bond') ||
            txt.includes('yield')
          );
        },
      },
      {
        id: 'banking',
        label: { en: 'Banking & credit', rw: 'Amabanki n\'inguzanyo', fr: 'Banques & crédit' },
        shortLabel: { en: 'Banking', rw: 'Amabanki', fr: 'Banques' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Coins,
        match: (m) => {
          if (m.category !== 'Finance') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return (
            txt.includes('loan') ||
            txt.includes('credit') ||
            txt.includes('deposit') ||
            txt.includes('interest') ||
            (txt.includes('bank') && !txt.includes('treasury') && !txt.includes('t-bill'))
          );
        },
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
        label: { en: 'All markets', rw: 'Amasoko yose', fr: 'Tous les marchés' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Browse', rw: 'Shakisha', fr: 'Explorer' },
        icon: Building2,
        match: (m) => m.category === 'Companies',
      },
      {
        id: 'banks',
        label: { en: 'Banking', rw: 'Amabanki', fr: 'Banques' },
        shortLabel: { en: 'Banks', rw: 'Amabanki', fr: 'Banques' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Landmark,
        match: (m) => {
          if (m.category !== 'Companies') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return txt.includes('bk group') || txt.includes('bok') || txt.includes('bank');
        },
      },
      {
        id: 'telecoms',
        label: { en: 'Telecoms', rw: 'Itumanaho', fr: 'Télécoms' },
        shortLabel: { en: 'Telecoms', rw: 'Telecoms', fr: 'Télécoms' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Activity,
        match: (m) => {
          if (m.category !== 'Companies') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return (
            txt.includes('mtn') ||
            txt.includes('mtnc') ||
            txt.includes('airtel') ||
            txt.includes('telecom')
          );
        },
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
        label: { en: 'All markets', rw: 'Amasoko yose', fr: 'Tous les marchés' },
        shortLabel: { en: 'All', rw: 'Byose', fr: 'Tous' },
        group: { en: 'Browse', rw: 'Shakisha', fr: 'Explorer' },
        icon: Briefcase,
        match: (m) => m.category === 'Tech & business',
      },
      {
        id: 'rse',
        label: { en: 'Capital markets (RSE)', rw: 'Isoko ry\'imigabane (RSE)', fr: 'Bourse (RSE)' },
        shortLabel: { en: 'RSE', rw: 'RSE', fr: 'RSE' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: LineChart,
        match: (m) => {
          if (m.category !== 'Tech & business') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return txt.includes('stock') || txt.includes('rse') || txt.includes('list shares');
        },
      },
      {
        id: 'investment',
        label: { en: 'Investment (RDB)', rw: 'Ishoramari (RDB)', fr: 'Investissements (RDB)' },
        shortLabel: { en: 'RDB', rw: 'RDB', fr: 'RDB' },
        group: { en: 'Topics', rw: 'Ibice', fr: 'Thèmes' },
        icon: Building2,
        match: (m) => {
          if (m.category !== 'Tech & business') return false;
          const txt = `${m.title.en} ${m.source} ${m.seriesCode ?? ''}`.toLowerCase();
          return (
            txt.includes('rdb') ||
            txt.includes('development board') ||
            txt.includes('investment')
          );
        },
      },
    ],
  },
};

export const WATCHLIST_ICON = Star;

export function getCategoryConfig(cat: string): CategoryConfig | null {
  if (
    cat === 'Sports' ||
    cat === 'Culture' ||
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

export const CATEGORY_OPTIONS: readonly string[] = [
  'All',
  'Sports',
  'Economy',
  'Culture',
  'Finance',
  'Companies',
  'Weather & farming',
  'Tech & business',
];

export function getCategoryLabel(category: string, locale: Locale): string {
  if (!category || category === 'All') {
    return locale === 'fr' ? 'Tout' : locale === 'rw' ? 'Byose' : 'All';
  }
  if (category === 'Uncategorised') {
    return locale === 'fr'
      ? 'Non classé'
      : locale === 'rw'
        ? 'Bidafite icyiciro'
        : 'Uncategorised';
  }
  const key = CATEGORY_LABELS[category as Category];
  return key ? translate(locale, key) : category;
}

