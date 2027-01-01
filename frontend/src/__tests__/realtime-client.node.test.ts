import assert from 'node:assert/strict';
import test from 'node:test';
import { loadApiConfig } from '../api/config/apiConfig';
import { RealtimeClient } from '../api/realtime/realtimeClient';

test('auto realtime connects to SSE before WebSocket', () => {
  let sseConnections = 0;
  let websocketConnections = 0;
  const realtime = loadApiConfig().realtime;
  const client = new RealtimeClient({
    config: { ...realtime, transport: 'auto' },
    liveEnabled: true,
    sseFactory: () => {
      sseConnections += 1;
      return {
        onopen: null,
        onmessage: null,
        onerror: null,
        addEventListener() {},
        close() {},
      } as unknown as EventSource;
    },
    wsFactory: () => {
      websocketConnections += 1;
      throw new Error('auto mode must not attempt the unsupported WebSocket route');
    },
  });

  client.start();
  assert.equal(sseConnections, 1);
  assert.equal(websocketConnections, 0);
  assert.equal(client.getSnapshot().transport, 'sse');
  client.stop();
});

test('polling recovery invokes authoritative resynchronization', async () => {
  let recovered = false;
  let resyncCalls = 0;
  const client = new RealtimeClient({
    config: { ...loadApiConfig().realtime, transport: 'polling', pollingIntervalMs: 5 },
    liveEnabled: true,
    onPoll: async () => {
      if (!recovered) throw new Error('backend unavailable');
      return [];
    },
    onResync: () => {
      resyncCalls += 1;
    },
  });

  client.start();
  await new Promise((resolve) => setTimeout(resolve, 10));
  recovered = true;
  await new Promise((resolve) => setTimeout(resolve, 25));
  client.stop();
  assert.equal(resyncCalls, 1);
  assert.equal(client.getSnapshot().status, 'closed');
});
