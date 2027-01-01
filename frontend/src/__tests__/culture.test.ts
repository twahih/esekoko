import { describe, expect, it } from 'bun:test';
import { getCategoryConfig } from '../categoryConfig';
import { formatSourceName, mapSuggestionCategoryToExchange } from '../control/format';
import { getMarketEntityLogo, getTicketOutcomeLogo, matchCultureLogo } from '../utils/entityLogos';
import { CATEGORY_LABELS } from '../i18n';
import type { Market } from '../types';

function makeCultureMarket(overrides: Partial<Market> = {}): Market {
  return {
    id: 'cult_test_1',
    category: 'Culture',
    title: {
      en: 'Will The Odyssey win Best Picture?',
      rw: 'The Odyssey izatsindira Filime Nziza?',
      fr: 'The Odyssey remportera-t-il le Meilleur film ?',
    },
    rules: { en: 'Rules', rw: 'Amategeko', fr: 'Règles' },
    source: 'Official Awards Ceremony (Culture Feed)',
    closesAt: Date.now() + 86400 * 1000 * 30,
    latestDeterminationAt: Date.now() + 86400 * 1000 * 40,
    delayPolicy: 'Standard',
    revisionPolicy: 'Official final announcement',
    cancellationPolicy: 'Void if cancelled',
    status: 'open',
    volumeContracts: 1200,
    history: [{ ts: Date.now(), yes: 52 }],
    clarifications: [],
    lastYesPrice: 52,
    seriesCode: 'GLOBAL.CULTURE.AWARDS',
    metadata: { topic: 'awards', subtopic: 'oscars', frequency: 'annual' },
    ...overrides,
  };
}

describe('Culture category integration', () => {
  it('registers Culture in categoryConfig with nested Movies hierarchy', () => {
    const cfg = getCategoryConfig('Culture');
    expect(cfg !== null).toBe(true);
    expect(cfg?.layout).toBe('standard');
    const movieCharts = cfg?.subFilters.find((f) => f.id === 'movie-charts');
    const rt = cfg?.subFilters.find((f) => f.id === 'rotten-tomatoes');
    expect(movieCharts?.parentId).toBe('movies');
    expect(rt?.parentId).toBe('movies');
  });

  it('matches Culture sub-filters by metadata and text fallback', () => {
    const cfg = getCategoryConfig('Culture')!;
    const awardsMarket = makeCultureMarket();
    const rtMarket = makeCultureMarket({
      id: 'cult_rt',
      title: { en: 'Remain Rotten Tomatoes score above 70%?', rw: 'Amanota?', fr: 'Score ?' },
      seriesCode: 'GLOBAL.CULTURE.ROTTEN_TOMATOES',
      metadata: { topic: 'movies', subtopic: 'rotten-tomatoes', frequency: 'weekly' },
    });
    const chartMarket = makeCultureMarket({
      id: 'cult_mc',
      title: { en: '#1 streaming movie above 18M views?', rw: 'Filime?', fr: 'Film ?' },
      seriesCode: 'GLOBAL.CULTURE.MOVIE_CHARTS',
      metadata: { topic: 'movies', subtopic: 'movie-charts', frequency: 'weekly' },
    });
    const musicMarket = makeCultureMarket({
      id: 'cult_music',
      title: { en: 'Burna Boy daily YouTube views above 14M?', rw: 'Umuziki?', fr: 'Musique ?' },
      seriesCode: 'GLOBAL.CULTURE.MUSIC_VIEWS',
      metadata: { topic: 'music', subtopic: 'music-charts', frequency: 'daily' },
    });
    const rwaMarket = makeCultureMarket({
      id: 'cult_rwa',
      title: { en: 'Kigali Film & Arts Festival attendance above 5,000?', rw: 'Ibirori?', fr: 'Festival ?' },
      seriesCode: 'RWA.CULTURE.FESTIVAL',
      metadata: { topic: 'art', subtopic: 'festivals', frequency: 'annual' },
    });

    const awardsFilter = cfg.subFilters.find((f) => f.id === 'awards')!;
    const moviesFilter = cfg.subFilters.find((f) => f.id === 'movies')!;
    const rtFilter = cfg.subFilters.find((f) => f.id === 'rotten-tomatoes')!;
    const chartsFilter = cfg.subFilters.find((f) => f.id === 'movie-charts')!;
    const musicFilter = cfg.subFilters.find((f) => f.id === 'music')!;
    const artFilter = cfg.subFilters.find((f) => f.id === 'art')!;

    expect(awardsFilter.match(awardsMarket)).toBe(true);
    expect(moviesFilter.match(rtMarket)).toBe(true);
    expect(moviesFilter.match(chartMarket)).toBe(true);
    expect(rtFilter.match(rtMarket)).toBe(true);
    expect(rtFilter.match(chartMarket)).toBe(false);
    expect(chartsFilter.match(chartMarket)).toBe(true);
    expect(musicFilter.match(musicMarket)).toBe(true);
    expect(artFilter.match(rwaMarket)).toBe(true);
  });

  it('resolves local SVG emblems for all Culture sub-topics', () => {
    expect(matchCultureLogo('Oscar Winner: Best Picture')?.src).toBe('/assets/culture/oscars.svg');
    expect(matchCultureLogo('Rotten Tomatoes score')?.src).toBe('/assets/culture/rotten_tomatoes.svg');
    expect(matchCultureLogo('#1 streaming movie views')?.src).toBe('/assets/culture/movie_charts.svg');
    expect(matchCultureLogo('Burna Boy YouTube views')?.src).toBe('/assets/culture/music_charts.svg');
    expect(matchCultureLogo('Kigali Film & Arts Festival')?.src).toBe('/assets/culture/rwandan_culture.svg');
    expect(matchCultureLogo('GTA VI release')?.src).toBe('/assets/culture/gaming.svg');
    expect(matchCultureLogo("TIME's Person of the Year")?.src).toBe('/assets/culture/people.svg');
    expect(matchCultureLogo('Top global TV series')?.src).toBe('/assets/culture/television.svg');

    const m = makeCultureMarket();
    expect(getMarketEntityLogo(m)?.src).toBe('/assets/culture/oscars.svg');
    expect(getTicketOutcomeLogo(m)?.src).toBe('/assets/culture/oscars.svg');
  });

  it('wires Culture labels and Control Centre format helpers', () => {
    expect(CATEGORY_LABELS.Culture).toBe('category.culture');
    expect(formatSourceName('culture_feed')).toBe('Culture & Entertainment Feed');
    expect(mapSuggestionCategoryToExchange('Culture')).toBe('Culture');
    expect(mapSuggestionCategoryToExchange('Entertainment')).toBe('Culture');
  });
});
