import { useEffect, useMemo, useRef, useState } from 'react';
import { createExchangeServices, type ExchangeServices } from '../api/services';
import { RealtimeClient } from '../api/realtime/realtimeClient';
import type { ExchangeEvent, RealtimeSnapshot } from '../api/realtime/eventTypes';
import type { MockScenario } from '../api/config/apiConfig';
import type { ExchangeState } from '../types';
import { applyBackendAccountSnapshot } from '../api/syncBackendState';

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
  onResync?: () => Promise<void> | void,
  realtimeEnabled = true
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
        liveEnabled: services.flags.liveRealtimeStream && realtimeEnabled,
        onPoll: async () => {
          if (!services.flags.liveCoreExchange || !realtimeEnabled) return [];
          const res = await services.core.listMarkets();
          if (!res.ok || !res.data) throw new Error(res.error ?? 'Market polling failed.');
          const ts = new Date().toISOString();
          return res.data.map((m) => ({
            type: 'market.price_changed' as const,
            entity_id: m.id,
            timestamp: ts,
            data: {
              lastYesPrice: m.lastYesPrice,
              lastTradeYes: m.lastTradeYes ?? null,
              history: m.history,
              askYes: m.askYes ?? null,
              askNo: m.askNo ?? null,
              bestYesBid: m.bestYesBid ?? null,
              bestNoBid: m.bestNoBid ?? null,
              midpointYes: m.midpointYes ?? null,
              status: m.status,
              volume: m.volumeContracts,
            },
            source: 'live' as const,
          }));
        },
        onResync: async () => {
          if (onResyncRef.current) {
            await onResyncRef.current();
            return;
          }
          if (services.core.kind !== 'backend' || !realtimeEnabled) return;
          const [marketsRes, eventsRes, meRes] = await Promise.all([
            services.core.listMarkets(),
            services.core.listEvents(),
            services.core.getMe(),
          ]);
          if (!marketsRes.ok || !marketsRes.data) {
            throw new Error(marketsRes.error ?? 'Could not refresh market data.');
          }
          const notificationsRes =
            meRes.ok && meRes.data ? await services.notifications.listNotifications() : null;
          let next: ExchangeState = {
            ...stateRef.current,
            markets: marketsRes.data,
            events: eventsRes.ok && eventsRes.data
              ? eventsRes.data
              : stateRef.current.events,
          };
          if (meRes.ok && meRes.data) {
            next = applyBackendAccountSnapshot(
              next,
              meRes.data,
              notificationsRes?.ok ? notificationsRes.data : undefined
            );
          }
          stateRef.current = next;
          onStateChangeRef.current(next);
        },
      }),
    [services, realtimeEnabled]
  );

  const [realtimeSnapshot, setRealtimeSnapshot] = useState<RealtimeSnapshot>(() =>
    realtime.getSnapshot()
  );
  const [lastEvent, setLastEvent] = useState<ExchangeEvent | null>(null);
  const [scenario, setScenarioState] = useState<MockScenario>('normal');

  useEffect(() => {
    const offStatus = realtime.onStatusChange(setRealtimeSnapshot);
    const offAny = realtime.subscribe('*', setLastEvent);
    if (!services.flags.liveRealtimeStream || realtimeEnabled) {
      realtime.start();
    } else {
      realtime.stop();
    }
    return () => {
      offStatus();
      offAny();
      realtime.stop();
    };
  }, [realtime, services.flags.liveRealtimeStream, realtimeEnabled]);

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
