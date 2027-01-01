import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  type AdminMetrics,
  type AdminProfile,
  type AdminSettings,
  type HealthWorkersResponse,
} from './controlApi';
import {
  buildBreadcrumbs,
  CONTROL_LOGIN_PATH,
  parseControlRoute,
  type ControlDomainId,
} from './routes';
import { useControlTheme } from './theme';
import { AppShell } from './components/AppShell';
import { CommandPalette } from './components/CommandPalette';
import { DiscoveryWorkspace } from './components/DiscoveryWorkspace';
import { DomainLandingView } from './components/DomainLandingView';
import { FinanceWorkspace } from './components/FinanceWorkspace';
import { GovernanceWorkspace } from './components/GovernanceWorkspace';
import { HealthWorkspace } from './components/HealthWorkspace';
import { LoginGate } from './components/LoginGate';
import { MarketsWorkspace } from './components/MarketsWorkspace';
import { ModerationWorkspace } from './components/ModerationWorkspace';
import { OverviewView } from './components/OverviewView';
import { ResolutionsWorkspace } from './components/ResolutionsWorkspace';
import { SourcesWorkspace } from './components/SourcesWorkspace';
import { SuggestionsWorkspace } from './components/SuggestionsWorkspace';
import { TradingWorkspace } from './components/TradingWorkspace';
import { UsersWorkspace } from './components/UsersWorkspace';

export function ControlApp() {
  const api = useMemo(() => new ControlApi(), []);
  const { theme, toggleTheme } = useControlTheme();

  const [locationKey, setLocationKey] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
  }));
  const [authState, setAuthState] = useState<'loading' | 'authenticated' | 'unauthenticated'>('loading');
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [admin, setAdmin] = useState<AdminProfile | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [metricsDenied, setMetricsDenied] = useState(false);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [workers, setWorkers] = useState<HealthWorkersResponse | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [liveCadence, setLiveCadence] = useState<'stream' | '15s' | '30s' | 'manual'>('stream');
  const [streamConnected, setStreamConnected] = useState(false);
  const [streamSequence, setStreamSequence] = useState(0);

  const route = useMemo(
    () => parseControlRoute(locationKey.pathname, locationKey.search),
    [locationKey.pathname, locationKey.search]
  );

  const breadcrumbs = useMemo(() => buildBreadcrumbs(route), [route]);

  const navigate = useCallback((rawPath: string, replace = false) => {
    const target = rawPath.startsWith('/control') ? rawPath : '/control';
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (target !== currentFull) {
      if (replace) {
        window.history.replaceState(null, '', target);
      } else {
        window.history.pushState(null, '', target);
      }
    }
    const url = new URL(target, window.location.origin);
    setLocationKey({ pathname: url.pathname, search: url.search });
  }, []);

  const safeControlNextTarget = useCallback((): string => {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('next');
      if (raw && raw.startsWith('/control') && !raw.startsWith(CONTROL_LOGIN_PATH)) {
        return raw;
      }
    } catch {
      // Ignore URL parsing errors
    }
    return '/control';
  }, []);

  // Listen to browser back/forward navigation.
  useEffect(() => {
    function onPopState() {
      setLocationKey({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Global Ctrl+K / Cmd+K shortcut for Command Palette.
  useEffect(() => {
    if (authState !== 'authenticated') return;
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authState]);

  // Register global 401 handler on HttpClient so expired sessions return to /control/login?next=...
  useEffect(() => {
    api.http.setUnauthorizedHandler(() => {
      const currentFull = `${window.location.pathname}${window.location.search}`;
      setAdmin(null);
      setAuthState('unauthenticated');
      setSearchOpen(false);
      if (window.location.pathname !== CONTROL_LOGIN_PATH) {
        const nextUrl = currentFull.startsWith('/control')
          ? `${CONTROL_LOGIN_PATH}?next=${encodeURIComponent(currentFull)}`
          : CONTROL_LOGIN_PATH;
        navigate(nextUrl, true);
      }
    });
  }, [api, navigate]);

  // Bootstrap administrator session.
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    async function checkAuth() {
      try {
        const me = await api.getAdminMe(controller.signal);
        if (cancelled) return;
        setAdmin(me);
        setAuthNotice(null);
        setAuthState('authenticated');
        if (window.location.pathname === CONTROL_LOGIN_PATH) {
          navigate(safeControlNextTarget(), true);
        }
      } catch (err) {
        if (cancelled) return;
        setAdmin(null);
        setAuthState('unauthenticated');
        if (isApiStatus(err, 403)) {
          setAuthNotice(formatApiError(err));
        } else {
          setAuthNotice(null);
        }
        if (window.location.pathname !== CONTROL_LOGIN_PATH) {
          const currentFull = `${window.location.pathname}${window.location.search}`;
          const nextUrl = currentFull.startsWith('/control')
            ? `${CONTROL_LOGIN_PATH}?next=${encodeURIComponent(currentFull)}`
            : CONTROL_LOGIN_PATH;
          navigate(nextUrl, true);
        }
      }
    }

    checkAuth();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [api, navigate, safeControlNextTarget]);

  const loadOperationalSnapshot = useCallback(async () => {
    setOverviewLoading(true);
    setMetricsError(null);
    setMetricsDenied(false);

    const [settingsRes, metricsRes, workersRes] = await Promise.allSettled([
      api.getSettings(),
      api.getMetrics(),
      api.getHealthWorkers(),
    ]);

    if (settingsRes.status === 'fulfilled') setSettings(settingsRes.value);
    if (workersRes.status === 'fulfilled') setWorkers(workersRes.value);

    if (metricsRes.status === 'fulfilled') {
      setMetrics(metricsRes.value);
    } else if (isApiStatus(metricsRes.reason, 403)) {
      setMetricsDenied(true);
      setMetrics(null);
    } else {
      setMetricsError(formatApiError(metricsRes.reason));
    }

    setLastUpdated(Math.floor(Date.now() / 1000));
    setOverviewLoading(false);
  }, [api]);

  useEffect(() => {
    if (authState !== 'authenticated') return;
    loadOperationalSnapshot();
  }, [authState, loadOperationalSnapshot]);

  // Real-time authenticated SSE posture stream + fallback polling
  useEffect(() => {
    if (authState !== 'authenticated' || liveCadence === 'manual') {
      setStreamConnected(false);
      return;
    }

    if (liveCadence === '15s' || liveCadence === '30s') {
      setStreamConnected(false);
      const intervalMs = liveCadence === '15s' ? 15_000 : 30_000;
      const timer = window.setInterval(() => {
        loadOperationalSnapshot();
        setStreamSequence((n) => n + 1);
      }, intervalMs);
      return () => window.clearInterval(timer);
    }

    if (typeof ReadableStream === 'undefined') {
      const timer = window.setInterval(() => {
        loadOperationalSnapshot();
        setStreamSequence((n) => n + 1);
      }, 15_000);
      return () => window.clearInterval(timer);
    }

    let closed = false;
    let firstEvent = true;
    const abortController = new AbortController();

    const applyPostureFrame = (rawJson: string) => {
      try {
        const snap = JSON.parse(rawJson);
        setLastUpdated(Math.floor(Date.now() / 1000));
        setSettings((prev) =>
          prev
            ? {
                ...prev,
                emergency_stop: Boolean(snap.emergency_stop),
                liquidity_enabled: Boolean(snap.liquidity_enabled),
              }
            : prev
        );
        setMetrics((prev) =>
          prev
            ? {
                ...prev,
                open_markets: Number(snap.open_markets ?? prev.open_markets),
                open_orders: Number(snap.open_orders ?? prev.open_orders),
                trades_24h: Number(snap.trades_24h ?? prev.trades_24h),
                open_disputes: Number(snap.open_disputes ?? prev.open_disputes),
                overdue_publications: Number(snap.overdue_publications ?? prev.overdue_publications),
                pending_payments: Number(snap.pending_payments ?? prev.pending_payments),
              }
            : prev
        );
        if (snap.worker_status) {
          setWorkers((prev) =>
            prev
              ? {
                  ...prev,
                  worker_status: snap.worker_status,
                  worker_mode: snap.worker_mode ?? prev.worker_mode,
                  heartbeat_age_seconds:
                    snap.heartbeat_age_seconds !== undefined
                      ? snap.heartbeat_age_seconds
                      : prev.heartbeat_age_seconds,
                  stale_after_seconds: snap.stale_after_seconds ?? prev.stale_after_seconds,
                }
              : prev
          );
        }
        if (firstEvent) {
          firstEvent = false;
        } else {
          setStreamSequence((n) => n + 1);
        }
      } catch {
        // Ignore malformed telemetry frame
      }
    };

    const connectStream = async () => {
      while (!closed) {
        try {
          const res = await fetch(api.getStreamUrl(), {
            method: 'GET',
            credentials: 'include',
            headers: {
              Accept: 'text/event-stream',
              ...api.http.getAuthHeaders(),
            },
            signal: abortController.signal,
          });
          if (!res.ok || !res.body) {
            setStreamConnected(false);
            if (res.status === 401 || res.status === 403) break;
            await new Promise((r) => setTimeout(r, 4_000));
            continue;
          }

          setStreamConnected(true);
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (!closed) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let sepIdx = buffer.indexOf('\n\n');
            while (sepIdx >= 0) {
              const block = buffer.slice(0, sepIdx);
              buffer = buffer.slice(sepIdx + 2);
              let eventName = 'message';
              const dataLines: string[] = [];
              for (const line of block.split('\n')) {
                if (line.startsWith('event:')) {
                  eventName = line.slice(6).trim();
                } else if (line.startsWith('data:')) {
                  dataLines.push(line.slice(5).trim());
                }
              }
              if (eventName === 'posture' && dataLines.length > 0) {
                applyPostureFrame(dataLines.join('\n'));
              }
              sepIdx = buffer.indexOf('\n\n');
            }
          }
        } catch {
          if (closed || abortController.signal.aborted) break;
        }
        if (!closed) {
          setStreamConnected(false);
          await new Promise((r) => setTimeout(r, 4_000));
        }
      }
    };

    void connectStream();

    return () => {
      closed = true;
      setStreamConnected(false);
      abortController.abort();
    };
  }, [authState, liveCadence, api, loadOperationalSnapshot]);

  const queueCounts = useMemo<Partial<Record<ControlDomainId, number>>>(() => {
    if (!metrics) return {};
    return {
      resolutions: metrics.open_disputes + metrics.overdue_publications,
      finance: metrics.pending_payments,
      suggestions: metrics.open_suggestions,
      sources: metrics.data_sources_error,
    };
  }, [metrics]);

  async function handleLogout() {
    try {
      await api.logout();
    } catch {
      // Clear local UI auth state even if network fails.
    }
    api.http.clearSession();
    setAdmin(null);
    setSettings(null);
    setMetrics(null);
    setWorkers(null);
    setLastUpdated(null);
    setSearchOpen(false);
    setAuthState('unauthenticated');
    navigate(CONTROL_LOGIN_PATH, true);
  }

  function handleAuthenticated(profile: AdminProfile) {
    setAdmin(profile);
    setAuthNotice(null);
    setAuthState('authenticated');
    navigate(safeControlNextTarget(), true);
  }

  if (authState === 'loading') {
    return (
      <div className="min-h-screen bg-[var(--cc-canvas)] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <img
            src={theme === 'dark' ? '/logo/mark-dark.svg' : '/logo/mark-light.svg'}
            alt="eSokoko"
            className="h-8 w-8"
          />
          <div className="text-[13px] text-[var(--cc-muted)]">Verifying operator session…</div>
        </div>
      </div>
    );
  }

  if (authState === 'unauthenticated' || !admin || route.isLogin) {
    return (
      <LoginGate
        api={api}
        initialNotice={authNotice}
        theme={theme}
        onToggleTheme={toggleTheme}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <>
      <AppShell
        admin={admin}
        activeDomain={route.domain}
        breadcrumbs={breadcrumbs}
        settings={settings}
        queueCounts={queueCounts}
        theme={theme}
        onToggleTheme={toggleTheme}
        onNavigate={(path) => navigate(path)}
        onOpenSearch={() => setSearchOpen(true)}
        onLogout={handleLogout}
      >
        {(workers?.worker_status === 'stopped' ||
          workers?.worker_status === 'stale' ||
          workers?.worker_status === 'degraded') && (
          <div
            role="alert"
            className={`mb-4 rounded-[6px] border px-3.5 py-2.5 text-[12px] flex flex-wrap items-center justify-between gap-2 ${
              workers.worker_status === 'stopped'
                ? 'border-[var(--cc-danger)]/60 bg-[var(--cc-danger)]/10 text-[var(--cc-ink)]'
                : 'border-[var(--cc-warning)]/60 bg-[var(--cc-warning)]/10 text-[var(--cc-ink)]'
            }`}
          >
            <div>
              <span className="font-semibold">
                {workers.worker_status === 'stopped'
                  ? 'Background worker stopped:'
                  : workers.worker_status === 'degraded'
                  ? 'Background worker step failing:'
                  : 'Background worker heartbeat stale:'}
              </span>{' '}
              {workers.worker_status === 'degraded'
                ? `Failing step(s): ${(workers.degraded_steps ?? []).join(', ') || 'unknown'}.`
                : `Scheduled market closes, settlements, AI drafts, and source polls are paused until a worker is running${
                    workers.heartbeat_age_seconds != null
                      ? ` (last heartbeat ${workers.heartbeat_age_seconds.toFixed(1)}s ago).`
                      : ' (no heartbeat recorded).'
                  }`}
            </div>
            <button
              type="button"
              onClick={() => navigate('/control/health/workers')}
              className="text-[12px] font-semibold underline cursor-pointer shrink-0"
            >
              Inspect worker health
            </button>
          </div>
        )}
        {route.notFound ? (
          <div className="cc-card p-8 max-w-[520px]">
            <h1 className="text-[18px] font-bold text-[var(--cc-ink)]">Page not found</h1>
            <p className="mt-2 text-[13px] text-[var(--cc-muted)]">
              The path <span className="cc-mono text-[var(--cc-ink)]">{route.pathname}</span> does not match any Control Centre workspace.
            </p>
            <button
              type="button"
              onClick={() => navigate('/control')}
              className="mt-4 h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
            >
              Return to Command Overview
            </button>
          </div>
        ) : route.domain === 'overview' ? (
          <OverviewView
            api={api}
            metrics={metrics}
            metricsDenied={metricsDenied}
            metricsError={metricsError}
            settings={settings}
            workers={workers}
            lastUpdated={lastUpdated}
            loading={overviewLoading}
            liveCadence={liveCadence}
            streamConnected={streamConnected}
            streamSequence={streamSequence}
            onLiveCadenceChange={setLiveCadence}
            onRefresh={loadOperationalSnapshot}
            onNavigate={(path) => navigate(path)}
          />
        ) : route.domain === 'markets' ? (
          <MarketsWorkspace
            route={route}
            api={api}
            admin={admin}
            onNavigate={(path) => navigate(path)}
            onDataChanged={loadOperationalSnapshot}
          />
        ) : route.domain === 'resolutions' ? (
          <ResolutionsWorkspace
            route={route}
            api={api}
            admin={admin}
            onNavigate={(path) => navigate(path)}
            onDataChanged={loadOperationalSnapshot}
          />
        ) : route.domain === 'finance' ? (
          <FinanceWorkspace
            route={route}
            api={api}
            admin={admin}
            onNavigate={(path) => navigate(path)}
            onDataChanged={loadOperationalSnapshot}
          />
        ) : route.domain === 'discovery' ? (
          <DiscoveryWorkspace
            route={route}
            api={api}
            admin={admin}
            onNavigate={(path) => navigate(path)}
            onDataChanged={loadOperationalSnapshot}
            onAdminUpdated={setAdmin}
          />
        ) : route.domain === 'users' ? (
          <UsersWorkspace
            route={route}
            api={api}
            admin={admin}
            onNavigate={(path) => navigate(path)}
            onDataChanged={loadOperationalSnapshot}
          />
        ) : route.domain === 'trading' ? (
          <TradingWorkspace
            route={route}
            api={api}
            admin={admin}
            onNavigate={(path) => navigate(path)}
            onDataChanged={loadOperationalSnapshot}
          />
        ) : route.domain === 'moderation' ? (
          <ModerationWorkspace
            route={route}
            api={api}
            admin={admin}
            onNavigate={(path) => navigate(path)}
            onDataChanged={loadOperationalSnapshot}
          />
        ) : route.domain === 'sources' ? (
          <SourcesWorkspace
            route={route}
            api={api}
            admin={admin}
            onNavigate={(path) => navigate(path)}
            onDataChanged={loadOperationalSnapshot}
            onAdminUpdated={setAdmin}
          />
        ) : route.domain === 'health' ? (
          <HealthWorkspace
            route={route}
            api={api}
            onNavigate={(path) => navigate(path)}
          />
        ) : route.domain === 'governance' ? (
          <GovernanceWorkspace
            route={route}
            api={api}
            admin={admin}
            onNavigate={(path) => navigate(path)}
            onDataChanged={loadOperationalSnapshot}
            onAdminUpdated={setAdmin}
          />
        ) : route.domain === 'suggestions' ? (
          <SuggestionsWorkspace
            route={route}
            api={api}
            admin={admin}
            onNavigate={(path) => navigate(path)}
            onDataChanged={loadOperationalSnapshot}
          />
        ) : (
          <DomainLandingView
            route={route}
            api={api}
            onNavigate={(path) => navigate(path)}
          />
        )}
      </AppShell>

      <CommandPalette
        open={searchOpen}
        api={api}
        onClose={() => setSearchOpen(false)}
        onNavigate={(path) => navigate(path)}
      />
    </>
  );
}
