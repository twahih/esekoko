import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDiscoveryCopy } from '../discovery/predictionMath';
import { buildBreadcrumbs, parseControlRoute } from '../control/routes';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, '../../..');

describe('Discovery Stage 7 — Pluggable AI & LLM Configuration + Guardrails', () => {
  it('routes /control/discovery/ai and builds clean breadcrumbs', () => {
    const aiRoute = parseControlRoute('/control/discovery/ai');
    expect(aiRoute.domain).toBe('discovery');
    expect(aiRoute.section).toBe('ai');
    expect(aiRoute.notFound).toBe(false);
    expect(buildBreadcrumbs(aiRoute).map((b) => b.label)).toEqual([
      'Control Centre',
      'Discovery Desk',
      'AI & LLM setup',
    ]);
  });

  it('provides localized Summary assisted · Source verified badges in EN, FR, and RW', () => {
    expect(getDiscoveryCopy('en').aiAssistedBadge).toBe('Summary assisted · Source verified');
    expect(getDiscoveryCopy('fr').aiAssistedBadge).toBe('Résumé assisté · Source vérifiée');
    expect(getDiscoveryCopy('rw').aiAssistedBadge).toBe('Incamake ifashijwe · Isoko ryagenzuwe');
  });

  it('wires easy NVIDIA NIM / multi-provider UI setup, test connection, Kinyarwanda gate, and AI draft controls cleanly', () => {
    const workspaceSrc = readFileSync(
      resolve(ROOT_DIR, 'frontend/src/control/components/DiscoveryWorkspace.tsx'),
      'utf-8'
    );
    expect(workspaceSrc).toContain('/control/discovery/ai');
    expect(workspaceSrc).toContain('integrate.api.nvidia.com/v1');
    expect(workspaceSrc).toContain('Test Connection');
    expect(workspaceSrc).toContain('Save AI Configuration');
    expect(workspaceSrc).toContain('Kinyarwanda Quality Gate');
    expect(workspaceSrc).toContain('Draft EN/FR/RW + Links (AI)');
    expect(workspaceSrc).toContain('AI Conflict Check');
    expect(workspaceSrc).toContain('Summary assisted · Source verified');
    // Keys must never be prefilled or requested via plain HTTP without password input
    expect(workspaceSrc).toContain('type="password"');

    const controlApiSrc = readFileSync(
      resolve(ROOT_DIR, 'frontend/src/api/domains/control/discoveryClient.ts'),
      'utf-8'
    );
    expect(controlApiSrc).toContain('/api/admin/v2/discovery/ai/config');
    expect(controlApiSrc).toContain('/api/admin/v2/discovery/ai/test');
    expect(controlApiSrc).toContain('/api/admin/v2/discovery/ai/benchmark-rw');
    expect(controlApiSrc).toContain('/ai-draft');
    expect(controlApiSrc).toContain('/ai-conflict-check');

    const feedCardSrc = readFileSync(resolve(ROOT_DIR, 'frontend/src/discovery/FeedItemCard.tsx'), 'utf-8');
    const detailSrc = readFileSync(resolve(ROOT_DIR, 'frontend/src/discovery/StoryDetailView.tsx'), 'utf-8');
    expect(feedCardSrc).toContain("summary_origin === 'ai_assisted'");
    expect(feedCardSrc).toContain('copy.aiAssistedBadge');
    expect(detailSrc).toContain("summary_origin === 'ai_assisted'");
    expect(detailSrc).toContain('copy.aiAssistedBadge');
  });
});
