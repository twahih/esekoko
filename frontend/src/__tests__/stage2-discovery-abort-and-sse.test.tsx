import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadApiConfig } from '../api/config/apiConfig';
import { RealtimeClient } from '../api/realtime/realtimeClient';
import { HttpClient } from '../api/client/httpClient';
import { ControlApi } from '../control/controlApi';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, '../../..');

describe('Stage 2 — Discovery AbortController & Auth-Gated SSE', () => {
  it('forwards AbortSignal through ControlApi.getDiscoveryClusterAiJobs', async () => {
    let seenSignal: AbortSignal | undefined;
    let abortedMidFlight = false;
    const controller = new AbortController();
    const fakeFetch: typeof fetch = async (_input, init) => {
      seenSignal = init?.signal ?? undefined;
      expect(seenSignal?.aborted).toBe(false);
      controller.abort();
      abortedMidFlight = Boolean(seenSignal?.aborted);
      return new Response(JSON.stringify({ cluster_id: 7, jobs: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const api = new ControlApi(
      new HttpClient({ ...loadApiConfig(), baseUrl: 'https://esokoko.test', csrfEnabled: false }, fakeFetch)
    );
    await api.getDiscoveryClusterAiJobs(7, 10, controller.signal);
    expect(Boolean(seenSignal)).toBe(true);
    expect(abortedMidFlight).toBe(true);
  });

  it('aborts in-flight workspace & cluster detail loads and ignores stale/AbortError in DiscoveryWorkspace', () => {
    const deskSrc = readFileSync(
      resolve(ROOT_DIR, 'frontend/src/control/components/DiscoveryWorkspace.tsx'),
      'utf-8'
    );
    expect(deskSrc).toContain('workspaceAbortRef');
    expect(deskSrc).toContain('workspaceSeqRef');
    expect(deskSrc).toContain('detailAbortRef');
    expect(deskSrc).toContain('detailSeqRef');
    expect(deskSrc).toContain('isAbortError(err)');
    expect(deskSrc).toContain('api.getDiscoveryClusterDetail(clusterId, signal)');
    expect(deskSrc).toContain('api.getDiscoveryMergeCandidates(clusterId, 12, signal)');
    expect(deskSrc).toContain('api.getDiscoveryClusterAiJobs(clusterId, 10, signal)');
    expect(deskSrc).toContain('workspaceAbortRef.current?.abort()');
    expect(deskSrc).toContain('detailAbortRef.current?.abort()');
    expect(deskSrc).toContain('pollController.abort()');
  });

  it('never opens SSE or polling when RealtimeClient liveEnabled is false (signed out)', () => {
    let sseOpened = 0;
    let wsOpened = 0;
    let polls = 0;
    const cfg = loadApiConfig().realtime;
    const client = new RealtimeClient({
      config: { ...cfg, transport: 'auto' },
      liveEnabled: false,
      onPoll: async () => {
        polls += 1;
        return [];
      },
      sseFactory: () => {
        sseOpened += 1;
        throw new Error('SSE must not open when signed out');
      },
      wsFactory: () => {
        wsOpened += 1;
        throw new Error('WS must not open when signed out');
      },
    });

    client.start();
    expect(sseOpened).toBe(0);
    expect(wsOpened).toBe(0);
    expect(polls).toBe(0);
    expect(client.getSnapshot().status).toBe('idle');
    client.stop();
  });

  it('gates both /api/markets/stream and /api/social/stream on authenticated user state', () => {
    const appSrc = readFileSync(resolve(ROOT_DIR, 'frontend/src/App.tsx'), 'utf-8');
    expect(appSrc).toContain('!IS_BACKEND_BUILD || state.user.signedIn');

    const socialSrc = readFileSync(
      resolve(ROOT_DIR, 'frontend/src/components/social/SocialFeed.tsx'),
      'utf-8'
    );
    expect(socialSrc).toContain('if (!isSignedIn)');
  });
});
