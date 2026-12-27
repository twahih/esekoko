import type { NbaTicketSelection } from '../sports/nbaTypes';

export interface RwandaCityWeather {
  id: string;
  name: string;
  province: string;
  code: string;
  skyTone: 'sunny' | 'partly' | 'rain' | 'storm';
  today: {
    highRange: string;
    lowRange: string;
    rainProb: number;
    targetProb: number;
    targetQuestion: string;
    targetOutcome: string;
  };
  tomorrow: {
    highRange: string;
    lowRange: string;
    rainProb: number;
    targetProb: number;
    targetQuestion: string;
    targetOutcome: string;
  };
}

export interface WeatherOutcomeRow {
  id: string;
  label: string;
  prob: number;
  delta?: number;
  color: string;
}

export interface WeatherHubCard {
  id: string;
  cityId: string;
  cityLabel: string;
  topic: 'temperature' | 'rainfall' | 'crops' | 'drought' | 'hydrology';
  frequency: 'daily' | 'weekly' | 'monthly' | 'seasonal';
  title: string;
  subtitle: string;
  closesLabel: string;
  logoSrc?: string;
  logoPad?: boolean;
  fallbackCode: string;
  fallbackColor: string;
  volumeContracts: number;
  outcomes: WeatherOutcomeRow[];
}

export const WEATHER_LEFT_FILTERS = [
  { id: 'all', label: 'All markets' },
  { id: 'temperature', label: 'Daily temperature' },
  { id: 'rainfall', label: 'Rainfall & seasons' },
  { id: 'crops', label: 'Food & crops' },
  { id: 'drought', label: 'Drought & dry spells' },
  { id: 'hydrology', label: 'Lake Kivu & hydrology' },
] as const;

export const RWANDA_CITIES: RwandaCityWeather[] = [
  {
    id: 'kigali',
    name: 'Kigali',
    province: 'Kigali City',
    code: 'KGL',
    skyTone: 'partly',
    today: {
      highRange: '26â€“27°C',
      lowRange: '15â€“16°C',
      rainProb: 38,
      targetProb: 68,
      targetQuestion: 'Highest temperature in Kigali today?',
      targetOutcome: '26â€“27°C',
    },
    tomorrow: {
      highRange: '25â€“26°C',
      lowRange: '15â€“16°C',
      rainProb: 54,
      targetProb: 61,
      targetQuestion: 'Highest temperature in Kigali tomorrow?',
      targetOutcome: '25â€“26°C',
    },
  },
  {
    id: 'musanze',
    name: 'Musanze',
    province: 'Northern',
    code: 'MSZ',
    skyTone: 'rain',
    today: {
      highRange: '21â€“22°C',
      lowRange: '11â€“12°C',
      rainProb: 72,
      targetProb: 74,
      targetQuestion: 'Will it rain in Musanze today?',
      targetOutcome: 'Rain â‰¥ 5mm',
    },
    tomorrow: {
      highRange: '20â€“21°C',
      lowRange: '11â€“12°C',
      rainProb: 78,
      targetProb: 79,
      targetQuestion: 'Will it rain in Musanze tomorrow?',
      targetOutcome: 'Rain â‰¥ 5mm',
    },
  },
  {
    id: 'rubavu',
    name: 'Rubavu',
    province: 'Western',
    code: 'RBV',
    skyTone: 'rain',
    today: {
      highRange: '24â€“25°C',
      lowRange: '14â€“15°C',
      rainProb: 56,
      targetProb: 62,
      targetQuestion: 'Highest temperature in Rubavu today?',
      targetOutcome: '24â€“25°C',
    },
    tomorrow: {
      highRange: '23â€“24°C',
      lowRange: '14â€“15°C',
      rainProb: 64,
      targetProb: 65,
      targetQuestion: 'Will it rain in Rubavu tomorrow?',
      targetOutcome: 'Rain â‰¥ 5mm',
    },
  },
  {
    id: 'huye',
    name: 'Huye',
    province: 'Southern',
    code: 'HYE',
    skyTone: 'partly',
    today: {
      highRange: '25â€“26°C',
      lowRange: '14â€“15°C',
      rainProb: 44,
      targetProb: 71,
      targetQuestion: 'Highest temperature in Huye today?',
      targetOutcome: '25â€“26°C',
    },
    tomorrow: {
      highRange: '24â€“25°C',
      lowRange: '14â€“15°C',
      rainProb: 49,
      targetProb: 64,
      targetQuestion: 'Highest temperature in Huye tomorrow?',
      targetOutcome: '24â€“25°C',
    },
  },
  {
    id: 'nyagatare',
    name: 'Nyagatare',
    province: 'Eastern',
    code: 'NYG',
    skyTone: 'sunny',
    today: {
      highRange: '29â€“30°C',
      lowRange: '17â€“18°C',
      rainProb: 18,
      targetProb: 81,
      targetQuestion: 'Highest temperature in Nyagatare today?',
      targetOutcome: '29°C or above',
    },
    tomorrow: {
      highRange: '30â€“31°C',
      lowRange: '17â€“18°C',
      rainProb: 14,
      targetProb: 84,
      targetQuestion: 'Highest temperature in Nyagatare tomorrow?',
      targetOutcome: '30°C or above',
    },
  },
  {
    id: 'rusizi',
    name: 'Rusizi',
    province: 'Western',
    code: 'RSZ',
    skyTone: 'storm',
    today: {
      highRange: '25â€“26°C',
      lowRange: '15â€“16°C',
      rainProb: 63,
      targetProb: 58,
      targetQuestion: 'Rain in Rusizi (Kamembe) today?',
      targetOutcome: 'Rain â‰¥ 8mm',
    },
    tomorrow: {
      highRange: '24â€“25°C',
      lowRange: '15â€“16°C',
      rainProb: 68,
      targetProb: 66,
      targetQuestion: 'Rain in Rusizi (Kamembe) tomorrow?',
      targetOutcome: 'Rain â‰¥ 8mm',
    },
  },
  {
    id: 'muhanga',
    name: 'Muhanga',
    province: 'Southern',
    code: 'MHG',
    skyTone: 'partly',
    today: {
      highRange: '24â€“25°C',
      lowRange: '14â€“15°C',
      rainProb: 41,
      targetProb: 67,
      targetQuestion: 'Highest temperature in Muhanga today?',
      targetOutcome: '24â€“25°C',
    },
    tomorrow: {
      highRange: '24â€“25°C',
      lowRange: '13â€“14°C',
      rainProb: 46,
      targetProb: 63,
      targetQuestion: 'Highest temperature in Muhanga tomorrow?',
      targetOutcome: '24â€“25°C',
    },
  },
  {
    id: 'rwamagana',
    name: 'Rwamagana',
    province: 'Eastern',
    code: 'RWM',
    skyTone: 'sunny',
    today: {
      highRange: '27â€“28°C',
      lowRange: '16â€“17°C',
      rainProb: 27,
      targetProb: 76,
      targetQuestion: 'Highest temperature in Rwamagana today?',
      targetOutcome: '27â€“28°C',
    },
    tomorrow: {
      highRange: '27â€“28°C',
      lowRange: '16â€“17°C',
      rainProb: 31,
      targetProb: 72,
      targetQuestion: 'Highest temperature in Rwamagana tomorrow?',
      targetOutcome: '27â€“28°C',
    },
  },
];

export const WEATHER_WEEKEND_SERIES = [
  {
    id: 'kigali',
    label: 'Kigali',
    color: '#00875F',
    prob: 55,
    mult: '1.82x',
    points: [44, 46, 48, 47, 50, 52, 51, 53, 54, 52, 56, 55],
  },
  {
    id: 'musanze',
    label: 'Musanze',
    color: '#1763D6',
    prob: 74,
    mult: '1.35x',
    points: [62, 65, 64, 67, 69, 68, 70, 72, 71, 73, 75, 74],
  },
  {
    id: 'rubavu',
    label: 'Rubavu',
    color: '#D97706',
    prob: 62,
    mult: '1.61x',
    points: [51, 52, 54, 53, 56, 58, 57, 60, 59, 61, 63, 62],
  },
];

export const WEATHER_MARKETS: WeatherHubCard[] = [
  {
    id: 'wx-kigali-temp',
    cityId: 'kigali',
    cityLabel: 'Kigali',
    topic: 'temperature',
    frequency: 'daily',
    title: 'Highest temperature at Kigali International Airport today?',
    subtitle: 'Meteo Rwanda · Kigali Station',
    closesLabel: 'Closes 18:00 CAT',
    logoSrc: '/assets/companies/meteo.png',
    logoPad: true,
    fallbackCode: 'KGL',
    fallbackColor: '#00875F',
    volumeContracts: 14820,
    outcomes: [
      { id: '26-27', label: '26°C to 27°C', prob: 68, delta: 3, color: '#00875F' },
      { id: '28-plus', label: '28°C or above', prob: 22, delta: -2, color: '#1763D6' },
    ],
  },
  {
    id: 'wx-musanze-rain',
    cityId: 'musanze',
    cityLabel: 'Musanze',
    topic: 'rainfall',
    frequency: 'weekly',
    title: 'Cumulative rainfall in Musanze this week?',
    subtitle: 'Meteo Rwanda · Northern Highlands',
    closesLabel: 'Closes Sun 23:59 CAT',
    logoSrc: '/assets/companies/meteo.png',
    logoPad: true,
    fallbackCode: 'MSZ',
    fallbackColor: '#1763D6',
    volumeContracts: 9410,
    outcomes: [
      { id: '25mm', label: 'At least 25 mm', prob: 74, delta: 4, color: '#00875F' },
      { id: '45mm', label: 'At least 45 mm', prob: 39, delta: 1, color: '#1763D6' },
    ],
  },
  {
    id: 'wx-nyagatare-temp',
    cityId: 'nyagatare',
    cityLabel: 'Nyagatare',
    topic: 'temperature',
    frequency: 'daily',
    title: 'Highest temperature in Nyagatare today?',
    subtitle: 'Meteo Rwanda · Eastern Province',
    closesLabel: 'Closes 18:00 CAT',
    logoSrc: '/assets/companies/meteo.png',
    logoPad: true,
    fallbackCode: 'NYG',
    fallbackColor: '#D97706',
    volumeContracts: 8150,
    outcomes: [
      { id: '29-plus', label: '29°C or above', prob: 81, delta: 2, color: '#00875F' },
      { id: '31-plus', label: '31°C or above', prob: 34, delta: -1, color: '#D97706' },
    ],
  },
  {
    id: 'wx-rubavu-kivu',
    cityId: 'rubavu',
    cityLabel: 'Rubavu',
    topic: 'hydrology',
    frequency: 'weekly',
    title: 'Will Rubavu & Lake Kivu shoreline record â‰¥ 20mm rain this weekend?',
    subtitle: 'Meteo Rwanda · Western Province',
    closesLabel: 'Closes Sun 23:59 CAT',
    logoSrc: '/assets/companies/meteo.png',
    logoPad: true,
    fallbackCode: 'RBV',
    fallbackColor: '#0284C7',
    volumeContracts: 6720,
    outcomes: [
      { id: '20mm', label: 'Rubavu â‰¥ 20 mm', prob: 62, delta: 3, color: '#00875F' },
      { id: 'rusizi-25mm', label: 'Rusizi â‰¥ 25 mm', prob: 58, delta: 2, color: '#1763D6' },
    ],
  },
  {
    id: 'wx-huye-coffee',
    cityId: 'huye',
    cityLabel: 'Huye',
    topic: 'crops',
    frequency: 'seasonal',
    title: 'Rwanda Season B washed Arabica coffee volume (Huye & Nyamasheke)?',
    subtitle: 'NAEB · Agricultural Export Index',
    closesLabel: 'Closes Jun 2027',
    logoSrc: '/assets/companies/rdb.png',
    logoPad: true,
    fallbackCode: 'HYE',
    fallbackColor: '#7C3AED',
    volumeContracts: 11290,
    outcomes: [
      { id: '22kt', label: 'Above 22,000 MT', prob: 64, delta: 2, color: '#00875F' },
      { id: '25kt', label: 'Above 25,000 MT', prob: 31, delta: -1, color: '#7C3AED' },
    ],
  },
  {
    id: 'wx-musanze-potato',
    cityId: 'musanze',
    cityLabel: 'Musanze',
    topic: 'crops',
    frequency: 'seasonal',
    title: 'Musanze & Burera Irish potato Season A wholesale index?',
    subtitle: 'MINAGRI · eSoko Market Price Tracker',
    closesLabel: 'Closes Feb 2027',
    logoSrc: '/assets/companies/meteo.png',
    logoPad: true,
    fallbackCode: 'POT',
    fallbackColor: '#059669',
    volumeContracts: 10340,
    outcomes: [
      { id: 'below-420', label: 'Below RWF 420 / kg', prob: 57, delta: 1, color: '#00875F' },
      { id: 'below-380', label: 'Below RWF 380 / kg', prob: 29, delta: -2, color: '#1763D6' },
    ],
  },
  {
    id: 'wx-rwamagana-maize',
    cityId: 'rwamagana',
    cityLabel: 'Rwamagana',
    topic: 'crops',
    frequency: 'seasonal',
    title: 'Eastern Province (Rwamagana & Kayonza) Season A maize harvest?',
    subtitle: 'RAB · Rwanda Agriculture Board',
    closesLabel: 'Closes Mar 2027',
    logoSrc: '/assets/companies/meteo.png',
    logoPad: true,
    fallbackCode: 'RWM',
    fallbackColor: '#B45309',
    volumeContracts: 7830,
    outcomes: [
      { id: 'above-norm', label: 'Above 5-year average', prob: 66, delta: 4, color: '#00875F' },
      { id: 'plus-12', label: '+12% or higher', prob: 35, delta: 2, color: '#D97706' },
    ],
  },
  {
    id: 'wx-nyagatare-dry',
    cityId: 'nyagatare',
    cityLabel: 'Nyagatare',
    topic: 'drought',
    frequency: 'monthly',
    title: 'Will Nyagatare & Bugesera see 10+ consecutive dry days this month?',
    subtitle: 'Meteo Rwanda · Agrometeorology Bulletin',
    closesLabel: 'Closes Month End',
    logoSrc: '/assets/companies/meteo.png',
    logoPad: true,
    fallbackCode: 'DRY',
    fallbackColor: '#C22F6B',
    volumeContracts: 5490,
    outcomes: [
      { id: 'nyg-10d', label: 'Nyagatare 10+ dry days', prob: 48, delta: -3, color: '#00875F' },
      { id: 'muhanga-10d', label: 'Muhanga 10+ dry days', prob: 21, delta: 0, color: '#1763D6' },
    ],
  },
];

export function makeWeatherCitySelection(
  city: RwandaCityWeather,
  day: 'today' | 'tomorrow'
): NbaTicketSelection {
  const data = day === 'today' ? city.today : city.tomorrow;
  return {
    id: `city:${city.id}:${day}`,
    kind: 'market',
    eventTitle: data.targetQuestion,
    outcomeLabel: `${city.name} · ${data.targetOutcome}`,
    teamCode: city.code,
    logoSrc: '/assets/companies/meteo.png',
    logoPad: true,
    color: '#00875F',
    yesProb: data.targetProb,
    subtitle: `${city.province} · ${day === 'today' ? 'Today' : 'Tomorrow'}`,
    side: 'yes',
  };
}

export function makeWeatherMarketSelection(
  card: WeatherHubCard,
  outcome: WeatherOutcomeRow
): NbaTicketSelection {
  return {
    id: `wx:${card.id}:${outcome.id}`,
    kind: 'market',
    eventTitle: card.title,
    outcomeLabel: `${card.cityLabel} · ${outcome.label}`,
    teamCode: card.fallbackCode,
    logoSrc: card.logoSrc,
    logoPad: card.logoPad,
    color: outcome.color,
    yesProb: outcome.prob,
    subtitle: `${card.subtitle} · ${card.closesLabel}`,
    side: 'yes',
  };
}
