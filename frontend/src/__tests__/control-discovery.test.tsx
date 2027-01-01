import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasCapability } from '../control/roles';
import { buildBreadcrumbs, parseControlRoute } from '../control/routes';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, '../../..');

describe('Control Centre — Discovery Desk (Stage 2)', () => {
  it('parses Discovery Desk sub-routes and builds breadcrumbs cleanly', () => {
    const queue = parseControlRoute('/control/discovery');
    expect(queue.domain).toBe('discovery');
    expect(queue.section).toBe(null);
    expect(queue.notFound).toBe(false);
    expect(buildBreadcrumbs(queue).map((b) => b.label)).toEqual(['Control Centre', 'Discovery Desk']);

    const watch = parseControlRoute('/control/discovery/watch-queue');
    expect(watch.domain).toBe('discovery');
    expect(watch.section).toBe('watch-queue');
    expect(watch.notFound).toBe(false);

    const feeds = parseControlRoute('/control/discovery/feeds');
    expect(feeds.domain).toBe('discovery');
    expect(feeds.section).toBe('feeds');
    expect(feeds.notFound).toBe(false);
  });

  it('enforces Editorial Operator role isolation on client capability checks', () => {
    const editorProfile = { role: 'content_operator', permissions: [] as string[] };
    expect(hasCapability(editorProfile, 'discovery_read')).toBe(true);
    expect(hasCapability(editorProfile, 'discovery_review')).toBe(true);
    expect(hasCapability(editorProfile, 'discovery_escalate')).toBe(true);

    // Strictly isolated from markets, determinations, PII, and source allowlist additions
    expect(hasCapability(editorProfile, 'market_write')).toBe(false);
    expect(hasCapability(editorProfile, 'determination_propose')).toBe(false);
    expect(hasCapability(editorProfile, 'determination_approve')).toBe(false);
    expect(hasCapability(editorProfile, 'users_pii')).toBe(false);
    expect(hasCapability(editorProfile, 'discovery_allowlist_write')).toBe(false);
  });

  it('keeps DiscoveryWorkspace compliant with Stage 2 guardrails and AI/X posture copy', () => {
    const src = readFileSync(
      resolve(ROOT_DIR, 'frontend/src/control/components/DiscoveryWorkspace.tsx'),
      'utf-8'
    );
    expect(src).toContain('AI off — manual review active');
    expect(src).toContain('Awaiting budget approval (Stage 4)');
    expect(src).toContain('Prediction Card shows only while approved');
    expect(src).toContain("You&apos;re all caught up");
    expect(src).toContain('Revert to verbatim excerpt');
    expect(src).toContain('Escalate Market Opportunity');
    expect(src).toContain('referrerPolicy="no-referrer"');
    expect(src).toContain('youtube_api');
    expect(src.includes('YOUTUBE_API_KEY')).toBe(false);

    const controlApp = readFileSync(resolve(ROOT_DIR, 'frontend/src/control/ControlApp.tsx'), 'utf-8');
    expect(controlApp).toContain("route.domain === 'discovery'");
    expect(controlApp).toContain('<DiscoveryWorkspace');
  });
});
