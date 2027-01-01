import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, '../../..');

describe('Stage 6 — Built-in Search, Cursor Pagination & Neutral Ranking Contracts', () => {
  it('exposes cursor pagination and SSE stream path in discoveryApi.ts', () => {
    const apiSrc = readFileSync(resolve(ROOT_DIR, 'frontend/src/discovery/discoveryApi.ts'), 'utf-8');
    expect(apiSrc).toContain("DISCOVERY_STREAM_PATH = '/api/discovery/stream'");
    expect(apiSrc).toContain("qs.set('cursor', params.cursor)");
    expect(apiSrc).toContain("qs.set('cursor', cursor)");
  });

  it('defines Stage 6 search_engine, diversity_cap, cursor, and cache_hit fields in types.ts', () => {
    const typesSrc = readFileSync(resolve(ROOT_DIR, 'frontend/src/discovery/types.ts'), 'utf-8');
    expect(typesSrc).toContain('next_cursor?: string | null');
    expect(typesSrc).toContain('has_more?: boolean');
    expect(typesSrc).toContain('diversity_cap?: number');
    expect(typesSrc).toContain("search_engine?: 'fts5' | 'tsvector' | string");
    expect(typesSrc).toContain('cache_hit?: boolean');
  });
});
