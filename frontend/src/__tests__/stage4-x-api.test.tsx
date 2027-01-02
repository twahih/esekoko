import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, '../../..');

describe('Stage 4 — X (Twitter) Integration & Compliance', () => {
  it('keeps bearer tokens strictly on the backend and wires X controls in DiscoveryWorkspace', () => {
    const deskSrc = readFileSync(
      resolve(ROOT_DIR, 'frontend/src/control/components/DiscoveryWorkspace.tsx'),
      'utf-8'
    );
    expect(deskSrc).toContain('x_api');
    expect(deskSrc).toContain('Sync X deletions');
    expect(deskSrc).toContain('excluded from AI training');
    expect(deskSrc).toContain('since_id');
    expect(deskSrc.includes('X_BEARER_TOKEN')).toBe(false);
    expect(deskSrc.includes('TWITTER_BEARER_TOKEN')).toBe(false);

    const apiSrc = readFileSync(resolve(ROOT_DIR, 'frontend/src/api/domains/control/discoveryClient.ts'), 'utf-8');
    expect(apiSrc).toContain('/api/admin/v2/discovery/x/sync-deletes');
    expect(apiSrc).toContain('/api/admin/v2/discovery/x/usage');
    expect(apiSrc.includes('X_BEARER_TOKEN')).toBe(false);
  });

  it('renders official X attribution cards with strict x.com HTTPS URL validation and AI exclusion notice', () => {
    const storySrc = readFileSync(
      resolve(ROOT_DIR, 'frontend/src/discovery/StoryDetailView.tsx'),
      'utf-8'
    );
    expect(storySrc).toContain('x-post-attribution-card');
    expect(storySrc).toContain('View on X');
    expect(storySrc).toContain('Excluded from AI training');
    expect(storySrc).toContain('(x|twitter)\\.com');
    expect(storySrc.includes('dangerouslySetInnerHTML')).toBe(false);
  });
});
