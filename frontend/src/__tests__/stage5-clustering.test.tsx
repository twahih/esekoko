import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, '../../..');

describe('Stage 5 — Story Clustering, Split & Merge (cluster_lock=1)', () => {
  it('wires all Stage 5 clustering endpoints in controlApi.ts', () => {
    const apiSrc = [
      readFileSync(resolve(ROOT_DIR, 'frontend/src/api/domains/control/discoveryClient.ts'), 'utf-8'),
      readFileSync(resolve(ROOT_DIR, 'frontend/src/api/domains/control/types/discovery.ts'), 'utf-8'),
    ].join('\n');
    expect(apiSrc).toContain('/merge-candidates');
    expect(apiSrc).toContain('/split');
    expect(apiSrc).toContain('/merge');
    expect(apiSrc).toContain('/cluster-lock');
    expect(apiSrc).toContain('/api/admin/v2/discovery/clustering/run');
    expect(apiSrc).toContain('DiscoveryMergeCandidate');
  });

  it('exposes Split, Merge, Lock/Unlock, and Re-run clustering controls in DiscoveryWorkspace', () => {
    const deskSrc = readFileSync(
      resolve(ROOT_DIR, 'frontend/src/control/components/DiscoveryWorkspace.tsx'),
      'utf-8'
    );
    expect(deskSrc).toContain('Split to new story');
    expect(deskSrc).toContain('Merge cluster');
    expect(deskSrc).toContain('Merge into another story');
    expect(deskSrc).toContain('Re-run clustering');
    expect(deskSrc).toContain('cluster_lock');
    expect(deskSrc).toContain('period conflict');
    expect(deskSrc.includes('dangerouslySetInnerHTML')).toBe(false);
  });
});
