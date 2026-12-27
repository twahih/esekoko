import { useEffect, useMemo, useRef, useState } from 'react';
import { createExchangeServices, type ExchangeServices } from '../api/services';
import { RealtimeClient } from '../api/realtime/realtimeClient';
import type { ExchangeEvent, RealtimeSnapshot } from '../api/realtime/eventTypes';
import type { MockScenario } from '../api/config/apiConfig';
import type { ExchangeState } from '../types';

export interface UseExchangeIntegrationResult {
  services: ExchangeServices;
  realtime: RealtimeClient;
  realtimeSnapshot: RealtimeSnapshot;
  scenario: MockScenario;
  setScenario: (scenario: MockScenario) => void;
  lastEvent: ExchangeEvent | null;
}

export function useExchangeIntegration(
  stateRef: React.MutableRefObject<ExchangeState>,
  onStateChange: (next: ExchangeState) => void,
  onResync?: () => Promise<void> | void
): UseExchangeIntegrationResult {
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;

  const onResyncRef = useRef(onResync);
  onResyncRef.current = onResync;

  const services = useMemo(
    () =>
      createExchangeServices({
        getState: () => stateRef.current,
        setState: (next) => {
          stateRef.current = next;
          onStateChangeRef.current(next);
        },
      }),
    [stateRef]
  );

  const realtime = useMemo(
    () =>
      new RealtimeClient({
        config: services.config.realtime,
        liveEnabled: services.flags.liveRealtimeStream,
        sseEventName: 'markets',
        mapSsePayload: (payload) => {
          if (!Array.isArray(payload)) return [];
          const timestamp = new Date().toISOString();
          return payload
            .filter((item): item is Record<string, unknown> =>
              Boolean(item) && typeof item === 'object')
            .map((item) => ({
              type: 'market.price_changed' as const,
              entity_id: String(item.id),
              timestamp,
              data: {
                lastYesPrice: item.last ?? item.ask_yes ?? 50,
                status: item.status,
                volume: item.volume,
              },
              source: 'live' as const,
            }));
        },
        onPoll: async () => {
          if (!services.flags.liveCoreExchange) return [];
          const res = await services.core.listMarkets();
          if (!res.ok || !res.data) return [];
          const ts = new Date().toISOString();
          return res.data.map((m) => ({
            type: 'market.price_changed' as const,
            entity_id: m.id,
            timestamp: ts,
            data: { lastYesPrice: m.lastYesPrice, status: m.status, volume: m.volumeContracts },
            source: 'live' as const,
          }));
        },
        onResync: () => onResyncRef.current?.(),
      }),
    [services]
  );

  const [realtimeSnapshot, setRealtimeSnapshot] = useState<RealtimeSnapshot>(() =>
    realtime.getSnapshot()
  );
  const [lastEvent, setLastEvent] = useState<ExchangeEvent | null>(null);
  const [scenario, setScenarioState] = useState<MockScenario>('normal');

  useEffect(() => {
    const offStatus = realtime.onStatusChange(setRealtimeSnapshot);
    const offAny = realtime.subscribe('*', setLastEvent);
    realtime.start();
    return () => {
      offStatus();
      offAny();
      realtime.stop();
    };
  }, [realtime]);

  const setScenario = (next: MockScenario) => {
    setScenarioState(next);
    services.mock.setScenario(next);
  };

  return {
    services,
    realtime,
    realtimeSnapshot,
    scenario,
    setScenario,
    lastEvent,
  };
}
