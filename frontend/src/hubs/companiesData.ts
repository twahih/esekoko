import type { NbaTicketSelection } from '../sports/nbaTypes';

export type CompanySectorId =
  | 'all'
  | 'energy'
  | 'education'
  | 'banking'
  | 'telecom'
  | 'transport'
  | 'industry'
  | 'tech';

export interface CompanyOutcomeRow {
  id: string;
  label: string;
  prob: number;
  delta?: number;
  color: string;
}

export interface CompanyMarketCard {
  id: string;
  sector: Exclude<CompanySectorId, 'all'>;
  companyName: string;
  frequency: 'monthly' | 'quarterly' | 'annual';
  title: string;
  subtitle: string;
  closesLabel: string;
  logoSrc?: string;
  logoPad?: boolean;
  fallbackCode: string;
  fallbackColor: string;
  volumeContracts: number;
  outcomes: CompanyOutcomeRow[];
}

export const COMPANY_SECTORS: Array<{ id: CompanySectorId; label: string }> = [
  { id: 'all', label: 'All companies' },
  { id: 'energy', label: 'Energy' },
  { id: 'education', label: 'Education' },
  { id: 'banking', label: 'Banking & Finance' },
  { id: 'telecom', label: 'Telecom & Fintech' },
  { id: 'transport', label: 'Transport & Aviation' },
  { id: 'industry', label: 'Industry & Beverages' },
  { id: 'tech', label: 'Tech & Innovation' },
];

export const COMPANIES_MARKETS: CompanyMarketCard[] = [
  // ENERGY
  {
    id: 'cmp-reg-access',
    sector: 'energy',
    companyName: 'Rwanda Energy Group (REG)',
    frequency: 'annual',
    title: 'REG national household electricity connectivity by end of 2027?',
    subtitle: 'Rwanda Energy Group · MININFRA',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/reg.png',
    logoPad: true,
    fallbackCode: 'REG',
    fallbackColor: '#00875F',
    volumeContracts: 18420,
    outcomes: [
      { id: '82pct', label: 'At least 82%', prob: 74, delta: 3, color: '#00875F' },
      { id: '86pct', label: 'At least 86%', prob: 38, delta: 1, color: '#1763D6' },
    ],
  },
  {
    id: 'cmp-reg-capacity',
    sector: 'energy',
    companyName: 'REG / EUCL Grid Generation',
    frequency: 'annual',
    title: 'Total new renewable & peat MW added to Rwanda national grid in 2027?',
    subtitle: 'EUCL · Rwanda Energy Group',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/reg.png',
    logoPad: true,
    fallbackCode: 'EUCL',
    fallbackColor: '#0F766E',
    volumeContracts: 11250,
    outcomes: [
      { id: '100mw', label: 'At least 100 MW', prob: 63, delta: 2, color: '#00875F' },
      { id: '140mw', label: 'At least 140 MW', prob: 27, delta: -1, color: '#1763D6' },
    ],
  },
  {
    id: 'cmp-shema-kivu',
    sector: 'energy',
    companyName: 'Shema Power Lake Kivu',
    frequency: 'quarterly',
    title: 'Kivu-56 methane gas power plant average dispatch output in 2027?',
    subtitle: 'Rubavu · Independent Power Producer',
    closesLabel: 'Closes Q4 2027',
    fallbackCode: 'SP',
    fallbackColor: '#0284C7',
    volumeContracts: 7890,
    outcomes: [
      { id: '50mw', label: 'At least 50 MW', prob: 71, delta: 4, color: '#00875F' },
      { id: '56mw', label: 'Full 56 MW nameplate', prob: 42, delta: 2, color: '#0284C7' },
    ],
  },

  // EDUCATION
  {
    id: 'cmp-ur-stem',
    sector: 'education',
    companyName: 'University of Rwanda (UR)',
    frequency: 'annual',
    title: 'University of Rwanda 2026/27 STEM & medical sciences intake growth?',
    subtitle: 'University of Rwanda · HEC',
    closesLabel: 'Closes Oct 2027',
    logoSrc: '/assets/companies/ur.png',
    logoPad: true,
    fallbackCode: 'UR',
    fallbackColor: '#1D4ED8',
    volumeContracts: 9640,
    outcomes: [
      { id: 'plus-12', label: 'At least +12%', prob: 68, delta: 2, color: '#00875F' },
      { id: 'plus-18', label: 'At least +18%', prob: 31, delta: 0, color: '#1D4ED8' },
    ],
  },
  {
    id: 'cmp-cmu-africa',
    sector: 'education',
    companyName: 'CMU-Africa (Kigali Innovation City)',
    frequency: 'annual',
    title: 'CMU-Africa incoming Masterâ€™s cohort in AI, ECE & Cybersecurity?',
    subtitle: 'Carnegie Mellon University Africa',
    closesLabel: 'Closes Sep 2027',
    logoSrc: '/assets/companies/cmu.png',
    logoPad: true,
    fallbackCode: 'CMU',
    fallbackColor: '#B91C1C',
    volumeContracts: 8420,
    outcomes: [
      { id: '320', label: 'At least 320 students', prob: 72, delta: 3, color: '#00875F' },
      { id: '360', label: 'At least 360 students', prob: 39, delta: 1, color: '#B91C1C' },
    ],
  },
  {
    id: 'cmp-alu-rwanda',
    sector: 'education',
    companyName: 'African Leadership University (ALU)',
    frequency: 'annual',
    title: 'ALU Kigali graduate startup & placement rate within 6 months?',
    subtitle: 'ALU Rwanda · Bumbogo Campus',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/alu.png',
    logoPad: true,
    fallbackCode: 'ALU',
    fallbackColor: '#7C3AED',
    volumeContracts: 7310,
    outcomes: [
      { id: '80pct', label: 'Above 80%', prob: 76, delta: 2, color: '#00875F' },
      { id: '88pct', label: 'Above 88%', prob: 41, delta: -1, color: '#7C3AED' },
    ],
  },
  {
    id: 'cmp-kepler-college',
    sector: 'education',
    companyName: 'Kepler College',
    frequency: 'annual',
    title: 'Kepler College Kigali employment rate for Class of 2026 graduates?',
    subtitle: 'Kepler · Kimironko & Kiziba',
    closesLabel: 'Closes Jun 2027',
    logoSrc: '/assets/companies/kepler.png',
    logoPad: true,
    fallbackCode: 'KPL',
    fallbackColor: '#059669',
    volumeContracts: 5180,
    outcomes: [
      { id: '88pct', label: 'Above 88%', prob: 79, delta: 1, color: '#00875F' },
      { id: '92pct', label: 'Above 92%', prob: 46, delta: 2, color: '#1763D6' },
    ],
  },

  // BANKING & FINANCE
  {
    id: 'cmp-bk-profit',
    sector: 'banking',
    companyName: 'Bank of Kigali (BK Group)',
    frequency: 'annual',
    title: 'BK Group Plc FY2026 full-year net profit?',
    subtitle: 'Bank of Kigali · RSE: BOK',
    closesLabel: 'Closes Mar 2027',
    logoSrc: '/assets/companies/bk.ico',
    logoPad: true,
    fallbackCode: 'BK',
    fallbackColor: '#1D4ED8',
    volumeContracts: 31450,
    outcomes: [
      { id: '95b', label: 'Above RWF 95 Billion', prob: 73, delta: 4, color: '#00875F' },
      { id: '105b', label: 'Above RWF 105 Billion', prob: 37, delta: 2, color: '#1D4ED8' },
    ],
  },
  {
    id: 'cmp-imbank-assets',
    sector: 'banking',
    companyName: 'I&M Bank Rwanda',
    frequency: 'quarterly',
    title: 'I&M Bank Rwanda digital loan book share in 2027?',
    subtitle: 'I&M Bank Rwanda · RSE: IMR',
    closesLabel: 'Closes Q2 2027',
    logoSrc: '/assets/companies/imbank.png',
    logoPad: true,
    fallbackCode: 'IM',
    fallbackColor: '#0284C7',
    volumeContracts: 14210,
    outcomes: [
      { id: '35pct', label: 'Above 35% of retail loans', prob: 64, delta: 2, color: '#00875F' },
      { id: '42pct', label: 'Above 42% of retail loans', prob: 29, delta: -1, color: '#1763D6' },
    ],
  },
  {
    id: 'cmp-bpr-kcb',
    sector: 'banking',
    companyName: 'BPR Bank Rwanda (KCB Group)',
    frequency: 'annual',
    title: 'BPR Bank Rwanda customer deposit growth in FY2026?',
    subtitle: 'KCB Group · Kigali',
    closesLabel: 'Closes Apr 2027',
    logoSrc: '/assets/companies/kcb.png',
    logoPad: true,
    fallbackCode: 'BPR',
    fallbackColor: '#15803D',
    volumeContracts: 10890,
    outcomes: [
      { id: '14pct', label: 'Above +14% YoY', prob: 66, delta: 1, color: '#00875F' },
      { id: '19pct', label: 'Above +19% YoY', prob: 32, delta: 0, color: '#15803D' },
    ],
  },
  {
    id: 'cmp-access-rw',
    sector: 'banking',
    companyName: 'Access Bank Rwanda',
    frequency: 'quarterly',
    title: 'Access Bank Rwanda digital transaction share in Q1 2027?',
    subtitle: 'Access Bank Plc · Rwanda',
    closesLabel: 'Closes Q1 2027',
    logoSrc: '/assets/companies/access.png',
    logoPad: true,
    fallbackCode: 'ACC',
    fallbackColor: '#EA580C',
    volumeContracts: 6820,
    outcomes: [
      { id: '80pct', label: 'Above 80%', prob: 71, delta: 2, color: '#00875F' },
      { id: '86pct', label: 'Above 86%', prob: 35, delta: 1, color: '#EA580C' },
    ],
  },

  // TELECOM & FINTECH
  {
    id: 'cmp-mtn-rwanda',
    sector: 'telecom',
    companyName: 'MTN Rwanda (MTNR)',
    frequency: 'quarterly',
    title: 'MTN Rwandacell active Mobile Money (MoMo) subscribers in 2027?',
    subtitle: 'MTN Rwanda · RSE: MTNR',
    closesLabel: 'Closes Q2 2027',
    logoSrc: '/assets/companies/mtn.png',
    logoPad: true,
    fallbackCode: 'MTN',
    fallbackColor: '#CA8A04',
    volumeContracts: 37920,
    outcomes: [
      { id: '54m', label: 'At least 5.4M users', prob: 75, delta: 3, color: '#00875F' },
      { id: '58m', label: 'At least 5.8M users', prob: 34, delta: 1, color: '#1763D6' },
    ],
  },
  {
    id: 'cmp-airtel-4g',
    sector: 'telecom',
    companyName: 'Airtel Rwanda',
    frequency: 'quarterly',
    title: 'Airtel Rwanda 4G/LTE mobile data subscriber share?',
    subtitle: 'Airtel Rwanda · RURA Quarterly Report',
    closesLabel: 'Closes Q2 2027',
    logoSrc: '/assets/companies/airtel.png',
    logoPad: true,
    fallbackCode: 'AIR',
    fallbackColor: '#DC2626',
    volumeContracts: 19450,
    outcomes: [
      { id: 'plus-15', label: 'Above +15% YoY', prob: 67, delta: 2, color: '#00875F' },
      { id: 'plus-22', label: 'Above +22% YoY', prob: 36, delta: -1, color: '#C22F6B' },
    ],
  },
  {
    id: 'cmp-irembo-gov',
    sector: 'telecom',
    companyName: 'Irembo',
    frequency: 'annual',
    title: 'Irembo e-government & IremboPay annual transactions in 2027?',
    subtitle: 'Irembo Ltd · Kigali',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/irembo.png',
    logoPad: true,
    fallbackCode: 'IRM',
    fallbackColor: '#0284C7',
    volumeContracts: 15840,
    outcomes: [
      { id: '12m', label: 'At least 12M filings', prob: 79, delta: 3, color: '#00875F' },
      { id: '15m', label: 'At least 15M filings', prob: 44, delta: 2, color: '#0284C7' },
    ],
  },

  // TRANSPORT & AVIATION
  {
    id: 'cmp-rwandair-pax',
    sector: 'transport',
    companyName: 'RwandAir',
    frequency: 'annual',
    title: 'RwandAir annual passengers carried via Kigali hub in 2027?',
    subtitle: 'RwandAir · Kigali International Airport',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/rwandair.png',
    logoPad: true,
    fallbackCode: 'WB',
    fallbackColor: '#0284C7',
    volumeContracts: 22190,
    outcomes: [
      { id: '14m', label: 'At least 1.4M passengers', prob: 72, delta: 4, color: '#00875F' },
      { id: '16m', label: 'At least 1.6M passengers', prob: 39, delta: 2, color: '#0284C7' },
    ],
  },
  {
    id: 'cmp-zipline-rw',
    sector: 'transport',
    companyName: 'Zipline Rwanda',
    frequency: 'annual',
    title: 'Zipline Rwanda cumulative autonomous drone deliveries by Dec 2027?',
    subtitle: 'Muhanga & Kayonza Hubs',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/zipline.png',
    logoPad: true,
    fallbackCode: 'ZIP',
    fallbackColor: '#DC2626',
    volumeContracts: 13680,
    outcomes: [
      { id: '12m', label: 'At least 1.2M deliveries', prob: 77, delta: 3, color: '#00875F' },
      { id: '14m', label: 'At least 1.4M deliveries', prob: 43, delta: 1, color: '#1763D6' },
    ],
  },
  {
    id: 'cmp-vw-kigali',
    sector: 'transport',
    companyName: 'Volkswagen Mobility Solutions Rwanda',
    frequency: 'annual',
    title: 'Volkswagen Kigali electric e-Golf & Move fleet size by end of 2027?',
    subtitle: 'Kigali Special Economic Zone',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/volkswagen.png',
    logoPad: true,
    fallbackCode: 'VW',
    fallbackColor: '#1E3A8A',
    volumeContracts: 8930,
    outcomes: [
      { id: '220', label: 'At least 220 EVs', prob: 64, delta: 2, color: '#00875F' },
      { id: '300', label: 'At least 300 EVs', prob: 28, delta: -1, color: '#1E3A8A' },
    ],
  },

  // INDUSTRY & BEVERAGES
  {
    id: 'cmp-bralirwa-rev',
    sector: 'industry',
    companyName: 'Bralirwa Plc',
    frequency: 'annual',
    title: 'Bralirwa FY2026 annual net revenue growth?',
    subtitle: 'Bralirwa · Gisenyi & Kigali · RSE: BLR',
    closesLabel: 'Closes Mar 2027',
    logoSrc: '/assets/companies/bralirwa.png',
    logoPad: true,
    fallbackCode: 'BLR',
    fallbackColor: '#DC2626',
    volumeContracts: 17420,
    outcomes: [
      { id: 'plus-12', label: 'Above +12% YoY', prob: 69, delta: 2, color: '#00875F' },
      { id: 'plus-16', label: 'Above +16% YoY', prob: 33, delta: 0, color: '#C22F6B' },
    ],
  },
  {
    id: 'cmp-cimerwa-cap',
    sector: 'industry',
    companyName: 'CIMERWA Plc',
    frequency: 'annual',
    title: 'CIMERWA Rusizi cement plant capacity utilization in 2027?',
    subtitle: 'CIMERWA · Bugarama, Rusizi',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/cimerwa.png',
    logoPad: true,
    fallbackCode: 'CMR',
    fallbackColor: '#0F766E',
    volumeContracts: 12050,
    outcomes: [
      { id: '85pct', label: 'Above 85%', prob: 71, delta: 3, color: '#00875F' },
      { id: '92pct', label: 'Above 92%', prob: 35, delta: 1, color: '#1763D6' },
    ],
  },
  {
    id: 'cmp-inyange-export',
    sector: 'industry',
    companyName: 'Inyange Industries',
    frequency: 'annual',
    title: 'Inyange Industries dairy & fruit processing export growth in 2027?',
    subtitle: 'Masaka Plant · Kigali',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/inyange.png',
    logoPad: true,
    fallbackCode: 'INY',
    fallbackColor: '#16A34A',
    volumeContracts: 9120,
    outcomes: [
      { id: 'plus-18', label: 'Above +18% YoY', prob: 65, delta: 2, color: '#00875F' },
      { id: 'plus-25', label: 'Above +25% YoY', prob: 30, delta: -1, color: '#1763D6' },
    ],
  },
  {
    id: 'cmp-skol-output',
    sector: 'industry',
    companyName: 'Skol Brewery Rwanda',
    frequency: 'annual',
    title: 'Skol Brewery Nzove annual production milestone in 2027?',
    subtitle: 'Nzove, Kigali',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/skol.png',
    logoPad: true,
    fallbackCode: 'SKL',
    fallbackColor: '#B45309',
    volumeContracts: 6470,
    outcomes: [
      { id: '11m', label: 'Above 1.1M hL', prob: 62, delta: 1, color: '#00875F' },
      { id: '13m', label: 'Above 1.3M hL', prob: 26, delta: 0, color: '#D97706' },
    ],
  },

  // TECH & INNOVATION
  {
    id: 'cmp-norrsken-kigali',
    sector: 'tech',
    companyName: 'Norrsken East Africa',
    frequency: 'annual',
    title: 'Norrsken House Kigali active member founders & startups in 2027?',
    subtitle: 'Norrsken Kigali Campus',
    closesLabel: 'Closes Dec 2027',
    logoSrc: '/assets/companies/norrsken.png',
    logoPad: true,
    fallbackCode: 'NRK',
    fallbackColor: '#111827',
    volumeContracts: 11430,
    outcomes: [
      { id: '1400', label: 'At least 1,400 members', prob: 74, delta: 3, color: '#00875F' },
      { id: '1700', label: 'At least 1,700 members', prob: 41, delta: 2, color: '#1763D6' },
    ],
  },
  {
    id: 'cmp-rdb-ict',
    sector: 'tech',
    companyName: 'Rwanda Development Board (RDB)',
    frequency: 'annual',
    title: 'RDB registered ICT & innovation investments in Rwanda?',
    subtitle: 'Rwanda Development Board · MINICT',
    closesLabel: 'Closes Mar 2027',
    logoSrc: '/assets/companies/rdb.png',
    logoPad: true,
    fallbackCode: 'RDB',
    fallbackColor: '#00875F',
    volumeContracts: 16210,
    outcomes: [
      { id: '650m', label: 'Above USD 650M', prob: 67, delta: 3, color: '#00875F' },
      { id: '800m', label: 'Above USD 800M', prob: 32, delta: 1, color: '#1763D6' },
    ],
  },
];

export function makeCompanySelection(
  card: CompanyMarketCard,
  outcome: CompanyOutcomeRow
): NbaTicketSelection {
  return {
    id: `cmp:${card.id}:${outcome.id}`,
    kind: 'market',
    eventTitle: card.title,
    outcomeLabel: `${card.companyName} · ${outcome.label}`,
    teamCode: card.fallbackCode,
    logoSrc: card.logoSrc,
    logoPad: card.logoPad,
    color: outcome.color,
    yesProb: outcome.prob,
    subtitle: `${card.subtitle} · ${card.closesLabel}`,
    side: 'yes',
  };
}
