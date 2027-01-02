import type React from 'react';
import {
  Activity,
  Building2,
  CloudRain,
  Coins,
  Landmark,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { NbaComboLeg } from '../../sports/nbaTypes';
import type { Side } from '../../types';

export type BuilderCategoryId =
  | 'all'
  | 'nba'
  | 'football'
  | 'soccer'
  | 'hockey'
  | 'economy'
  | 'finance'
  | 'weather'
  | 'companies';

export interface BuilderOutcomeRow {
  selectionId: string;
  marketKey: string; // distinct market identifier for dedupe
  backendMarketId?: string;
  eventTitle: string;
  outcomeLabel: string;
  teamCode?: string;
  logoSrc?: string;
  logoPad?: boolean;
  color: string;
  yesProb: number;
  noProb: number;
  subtitle: string;
  contractType: string;
  isLiveBackend: boolean;
  yesSide: Side; // usually 'yes'; for NBA away binary maps to 'no' on home market
  noSide: Side;  // usually 'no'; for NBA away binary maps to 'yes' on home market
}

export interface BuilderEventCard {
  id: string;
  sectionId: Exclude<BuilderCategoryId, 'all'>;
  sectionLabel: string;
  title: string;
  meta: string;
  isLiveNow: boolean;
  isSampleData: boolean;
  volumeContracts: number;
  rows: BuilderOutcomeRow[];
}

export interface FeaturedComboIdea {
  id: string;
  label: string;
  stakeRwf: number;
  payoutRwf: number;
  volume: number;
  legs: NbaComboLeg[];
}

export interface ComboSectionGroup {
  id: Exclude<BuilderCategoryId, 'all'>;
  title: string;
  cards: BuilderEventCard[];
}

export const MAX_COMBO_LEGS = 8;
export const PRESET_CONTRACTS = [10, 25, 50, 100];

export const CATEGORY_TABS: Array<{
  id: BuilderCategoryId;
  label: string;
  icon: React.ElementType;
}> = [
  { id: 'all', label: 'All', icon: Sparkles },
  { id: 'nba', label: 'NBA', icon: Trophy },
  { id: 'football', label: 'Football', icon: Trophy },
  { id: 'soccer', label: 'Soccer', icon: Activity },
  { id: 'hockey', label: 'Hockey', icon: Activity },
  { id: 'economy', label: 'Economy', icon: Landmark },
  { id: 'finance', label: 'Finance', icon: Coins },
  { id: 'weather', label: 'Weather', icon: CloudRain },
  { id: 'companies', label: 'Companies', icon: Building2 },
];

export const SECTION_ORDER: Exclude<BuilderCategoryId, 'all'>[] = [
  'nba',
  'economy',
  'finance',
  'weather',
  'companies',
  'football',
  'soccer',
  'hockey',
];

export const SECTION_TITLES: Record<Exclude<BuilderCategoryId, 'all'>, string> = {
  nba: 'NBA',
  football: 'Football',
  soccer: 'Soccer & Sports',
  hockey: 'Hockey',
  economy: 'Current events & Economy',
  finance: 'Finance & Markets',
  weather: 'Weather & Farming',
  companies: 'Companies',
};

export function formatMultiplier(probPct: number): string {
  const p = Math.max(1, Math.min(99, probPct));
  const mult = 100 / p;
  return `${mult >= 10 ? mult.toFixed(1) : mult.toFixed(2)}x`;
}
