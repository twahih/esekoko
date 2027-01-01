import { describe, expect, it } from 'bun:test';
import { getDomainDefinition, parseControlRoute } from '../control/routes';

describe('Data-to-market unified Control Centre routing', () => {
  it('exposes clean unified Markets tabs without hard-coded per-league top-level tabs', () => {
    const markets = getDomainDefinition('markets');
    const labels = markets.subRoutes.map((r) => r.label);
    expect(labels).toEqual(['All markets', 'Events', 'Create market', 'Templates']);
    expect(labels.includes('NBA schedule')).toBe(false);
    expect(labels.includes('RPL matchday')).toBe(false);
  });

  it('exposes unified Data Sources tabs', () => {
    const sources = getDomainDefinition('sources');
    const labels = sources.subRoutes.map((r) => r.label);
    expect(labels).toEqual([
      'Sources',
      'Imported data',
      'Evidence archive',
      'Automation',
      'Connectors',
    ]);
  });

  it('preserves legacy deep links for NBA, RPL, NISR CPI, and Rwanda supply', () => {
    expect(parseControlRoute('/control/markets/nba').section).toBe('nba');
    expect(parseControlRoute('/control/markets/rpl').section).toBe('rpl');
    expect(parseControlRoute('/control/markets/templates').section).toBe('templates');
    expect(parseControlRoute('/control/sources/nisr-cpi').section).toBe('nisr-cpi');
    expect(parseControlRoute('/control/sources/rwanda').section).toBe('rwanda');
  });
});
