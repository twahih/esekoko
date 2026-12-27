import type { NbaTicketSelection } from '../sports/nbaTypes';

export interface FinanceOutcomeRow {
  id: string;
  label: string;
  prob: number;
  delta?: number;
  color: string;
}

export interface FinanceMarketCard {
  id: string;
  topic: 'fx' | 'indices' | 'rates' | 'momo';
  frequency: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annual';
  title: string;
  timeCallout?: string;
  subtitle: string;
  closesLabel: string;
  logoSrc?: string;
  logoPad?: boolean;
  fallbackCode: string;
  fallbackColor: string;
  volumeContracts: number;
  outcomes: FinanceOutcomeRow[];
}

export const FINANCE_FREQUENCIES = [
  { id: 'all', label: 'All markets' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
  { id: 'annual', label: 'Annual' },
] as const;

export const FINANCE_TOPICS = [
  { id: 'all', label: 'All finance' },
  { id: 'fx', label: 'Foreign Exchange' },
  { id: 'indices', label: 'RSE & Indices' },
  { id: 'rates', label: 'Interest Rates & T-Bills' },
  { id: 'momo', label: 'Mobile Money & Banking' },
] as const;

export const FINANCE_MARKETS: FinanceMarketCard[] = [
  {
    id: 'fin-usd-rwf-bnr',
    topic: 'fx',
    frequency: 'daily',
    title: 'USD/RWF official mid-rate at 5:00 PM CAT (BNR close)',
    timeCallout: 'Today at 5:00 PM CAT',
    subtitle: 'National Bank of Rwanda · FX Fixing',
    closesLabel: 'Daily close',
    logoSrc: '/assets/companies/bnr.png',
    logoPad: true,
    fallbackCode: 'FX',
    fallbackColor: '#00875F',
    volumeContracts: 46802,
    outcomes: [
      { id: 'above-1455', label: 'Above RWF 1,455', prob: 71, delta: 2, color: '#00875F' },
      { id: 'above-1475', label: 'Above RWF 1,475', prob: 26, delta: -1, color: '#1763D6' },
    ],
  },
  {
    id: 'fin-eur-rwf-month',
    topic: 'fx',
    frequency: 'monthly',
    title: 'EUR/RWF official mid-rate at end of next month?',
    subtitle: 'National Bank of Rwanda · FX Table',
    closesLabel: 'Monthly close',
    logoSrc: '/assets/companies/bnr.png',
    logoPad: true,
    fallbackCode: 'EUR',
    fallbackColor: '#1763D6',
    volumeContracts: 19370,
    outcomes: [
      { id: 'above-1560', label: 'Above RWF 1,560', prob: 54, delta: 3, color: '#00875F' },
      { id: 'above-1600', label: 'Above RWF 1,600', prob: 21, delta: -2, color: '#1763D6' },
    ],
  },
  {
    id: 'fin-rse-alsi',
    topic: 'indices',
    frequency: 'quarterly',
    title: 'How high will the Rwanda Stock Exchange (ALSI) close in Q1 2027?',
    subtitle: 'Rwanda Stock Exchange · Market Summary',
    closesLabel: 'Closes Mar 31',
    logoSrc: '/assets/companies/rse.png',
    logoPad: true,
    fallbackCode: 'RSE',
    fallbackColor: '#00875F',
    volumeContracts: 34659,
    outcomes: [
      { id: 'above-148', label: 'Above 148.0 pts', prob: 64, delta: 4, color: '#00875F' },
      { id: 'above-152', label: 'Above 152.0 pts', prob: 28, delta: 1, color: '#1763D6' },
    ],
  },
  {
    id: 'fin-bok-share',
    topic: 'indices',
    frequency: 'monthly',
    title: 'BK Group (BOK) share price on the RSE this month?',
    subtitle: 'Rwanda Stock Exchange · Equities',
    closesLabel: 'Monthly close',
    logoSrc: '/assets/companies/bk.ico',
    logoPad: true,
    fallbackCode: 'BOK',
    fallbackColor: '#1D4ED8',
    volumeContracts: 28410,
    outcomes: [
      { id: 'above-305', label: 'Above RWF 305', prob: 69, delta: 2, color: '#00875F' },
      { id: 'above-320', label: 'Above RWF 320', prob: 33, delta: 1, color: '#1D4ED8' },
    ],
  },
  {
    id: 'fin-blr-share',
    topic: 'indices',
    frequency: 'monthly',
    title: 'Bralirwa (BLR) share price on the RSE next month?',
    subtitle: 'Rwanda Stock Exchange · Equities',
    closesLabel: 'Monthly close',
    logoSrc: '/assets/companies/bralirwa.png',
    logoPad: true,
    fallbackCode: 'BLR',
    fallbackColor: '#DC2626',
    volumeContracts: 16890,
    outcomes: [
      { id: 'above-190', label: 'Above RWF 190', prob: 58, delta: -1, color: '#00875F' },
      { id: 'above-210', label: 'Above RWF 210', prob: 24, delta: 0, color: '#C22F6B' },
    ],
  },
  {
    id: 'fin-tbill-364',
    topic: 'rates',
    frequency: 'weekly',
    title: 'Rwanda 364-day Treasury Bill auction weighted yield?',
    timeCallout: 'Thursday BNR Auction',
    subtitle: 'BNR · Government Securities Auction',
    closesLabel: 'Weekly auction',
    logoSrc: '/assets/companies/bnr.png',
    logoPad: true,
    fallbackCode: 'TB',
    fallbackColor: '#0F766E',
    volumeContracts: 23376,
    outcomes: [
      { id: 'above-925', label: 'Above 9.25%', prob: 62, delta: 2, color: '#00875F' },
      { id: 'above-975', label: 'Above 9.75%', prob: 29, delta: -2, color: '#1763D6' },
    ],
  },
  {
    id: 'fin-momo-vol',
    topic: 'momo',
    frequency: 'quarterly',
    title: 'MTN MoMo Rwanda quarterly transaction value in Q1 2027?',
    subtitle: 'BNR Payment Systems · RURA',
    closesLabel: 'Quarterly report',
    logoSrc: '/assets/companies/mtn.png',
    logoPad: true,
    fallbackCode: 'MTN',
    fallbackColor: '#EAB308',
    volumeContracts: 41250,
    outcomes: [
      { id: 'above-32t', label: 'Above RWF 3.2 Trillion', prob: 76, delta: 5, color: '#00875F' },
      { id: 'above-35t', label: 'Above RWF 3.5 Trillion', prob: 38, delta: 2, color: '#1763D6' },
    ],
  },
  {
    id: 'fin-kes-rwf',
    topic: 'fx',
    frequency: 'weekly',
    title: 'KES/RWF cross rate before month end?',
    subtitle: 'BNR · Regional Cross Rates',
    closesLabel: 'Weekly close',
    logoSrc: '/assets/companies/kcb.png',
    logoPad: true,
    fallbackCode: 'KES',
    fallbackColor: '#15803D',
    volumeContracts: 11840,
    outcomes: [
      { id: 'above-1120', label: 'Above RWF 11.20', prob: 47, delta: -1, color: '#00875F' },
      { id: 'above-1150', label: 'Above RWF 11.50', prob: 18, delta: 0, color: '#1763D6' },
    ],
  },
  {
    id: 'fin-imbank-roe',
    topic: 'momo',
    frequency: 'annual',
    title: 'I&M Bank Rwanda FY2026 Return on Equity (ROE)?',
    subtitle: 'Rwanda Stock Exchange · Audited Filing',
    closesLabel: 'Annual report',
    logoSrc: '/assets/companies/imbank.png',
    logoPad: true,
    fallbackCode: 'IMR',
    fallbackColor: '#1D4ED8',
    volumeContracts: 14920,
    outcomes: [
      { id: 'above-19', label: 'Above 19.0%', prob: 67, delta: 3, color: '#00875F' },
      { id: 'above-21', label: 'Above 21.0%', prob: 34, delta: 1, color: '#1763D6' },
    ],
  },
  {
    id: 'fin-airtel-money',
    topic: 'momo',
    frequency: 'quarterly',
    title: 'Airtel Money Rwanda active wallet growth YoY?',
    subtitle: 'RURA · Telecom & Mobile Money Statistics',
    closesLabel: 'Quarterly report',
    logoSrc: '/assets/companies/airtel.png',
    logoPad: true,
    fallbackCode: 'AIR',
    fallbackColor: '#DC2626',
    volumeContracts: 15280,
    outcomes: [
      { id: 'above-20', label: 'Above +20% YoY', prob: 61, delta: 2, color: '#00875F' },
      { id: 'above-28', label: 'Above +28% YoY', prob: 27, delta: -1, color: '#C22F6B' },
    ],
  },
];

export function makeFinanceSelection(
  card: FinanceMarketCard,
  outcome: FinanceOutcomeRow
): NbaTicketSelection {
  return {
    id: `fin:${card.id}:${outcome.id}`,
    kind: 'market',
    eventTitle: card.title,
    outcomeLabel: outcome.label,
    teamCode: card.fallbackCode,
    logoSrc: card.logoSrc,
    logoPad: card.logoPad,
    color: outcome.color,
    yesProb: outcome.prob,
    subtitle: `${card.subtitle} · ${card.closesLabel}`,
    side: 'yes',
  };
}
