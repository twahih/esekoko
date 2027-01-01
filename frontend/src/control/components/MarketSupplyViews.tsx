import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  type AdminProfile,
  type EventGroupItem,
  type NbaAdminGameRow,
  type RplMatchesResponse,
} from '../controlApi';
import {
  EXCHANGE_CATEGORIES,
  humanizeStatus,
  statusTextTone,
} from '../format';

export { MarketBuilderStudio as CreateMarketView } from './MarketBuilderStudio';

// ---------------------------------------------------------------------------
// Event Groups (/control/markets/events)
// ---------------------------------------------------------------------------
export function EventsView({
  api,
  canMutate,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  canMutate: boolean;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [events, setEvents] = useState<EventGroupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [category, setCategory] = useState('Economy');
  const [titleEn, setTitleEn] = useState('');
  const [titleRw, setTitleRw] = useState('');
  const [titleFr, setTitleFr] = useState('');
  const [descriptionEn, setDescriptionEn] = useState('');
  const [mutuallyExclusive, setMutuallyExclusive] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setEvents(await api.listEvents());
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.createEvent({
        category,
        title: titleEn.trim(),
        title_en: titleEn.trim(),
        title_rw: titleRw.trim(),
        title_fr: titleFr.trim(),
        description: descriptionEn.trim(),
        description_en: descriptionEn.trim(),
        mutually_exclusive: mutuallyExclusive,
      });
      setCreateOpen(false);
      setTitleEn('');
      setTitleRw('');
      setTitleFr('');
      setDescriptionEn('');
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
            Event groups
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--cc-muted)]">
            Multi-bucket event containers grouping related binary prediction contracts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canMutate && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              New event group
            </button>
          )}
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] font-semibold cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && <div className="px-4 py-3 cc-banner-error text-[12px]">{error}</div>}

      <section className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold">
                <th className="px-4 h-9">ID</th>
                <th className="px-4 h-9">Event title</th>
                <th className="px-4 h-9">Category</th>
                <th className="px-4 h-9">Type</th>
                <th className="px-4 h-9">Published contracts</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[13px]">
              {events.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[12px] text-[var(--cc-subtle)]">
                    {loading ? 'Loading events…' : 'No event groups found.'}
                  </td>
                </tr>
              ) : (
                events.map((ev) => (
                  <tr key={ev.id} className="align-top cc-table-row">
                    <td className="px-4 py-3 cc-mono text-[var(--cc-subtle)]">#{ev.id}</td>
                    <td className="px-4 py-3 font-medium text-[var(--cc-ink)] max-w-[360px]">
                      {ev.title}
                    </td>
                    <td className="px-4 py-3 text-[var(--cc-muted)]">{ev.category}</td>
                    <td className="px-4 py-3 text-[12px] text-[var(--cc-muted)]">
                      {ev.mutually_exclusive ? 'Mutually exclusive' : 'Independent'}
                    </td>
                    <td className="px-4 py-3 text-[12px]">
                      {ev.markets.length === 0 ? (
                        <span className="text-[var(--cc-subtle)]">No published markets</span>
                      ) : (
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {ev.markets.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => onNavigate(`/control/markets/${m.id}`)}
                              className="cc-mono text-[var(--cc-primary)] hover:underline cursor-pointer"
                            >
                              #{m.id} ({m.status})
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {createOpen && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={handleCreate}
            onClick={(e) => e.stopPropagation()}
            className="cc-glass-modal w-full max-w-[500px] rounded-[12px] p-5 space-y-3"
          >
            <h2 className="text-[16px] font-bold text-[var(--cc-ink)]">Create event group</h2>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-9 px-2.5 cc-input text-[13px]"
              >
                {EXCHANGE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                Title (English) *
              </label>
              <input
                type="text"
                required
                minLength={5}
                value={titleEn}
                onChange={(e) => setTitleEn(e.target.value)}
                className="w-full h-9 px-3 cc-input text-[13px]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                  Title (RW)
                </label>
                <input
                  type="text"
                  value={titleRw}
                  onChange={(e) => setTitleRw(e.target.value)}
                  className="w-full h-9 px-3 cc-input text-[13px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                  Title (FR)
                </label>
                <input
                  type="text"
                  value={titleFr}
                  onChange={(e) => setTitleFr(e.target.value)}
                  className="w-full h-9 px-3 cc-input text-[13px]"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                Description (English)
              </label>
              <textarea
                rows={2}
                value={descriptionEn}
                onChange={(e) => setDescriptionEn(e.target.value)}
                className="w-full p-2.5 cc-input text-[13px]"
              />
            </div>
            <label className="flex items-center gap-2 text-[12px] text-[var(--cc-muted)]">
              <input
                type="checkbox"
                checked={mutuallyExclusive}
                onChange={(e) => setMutuallyExclusive(e.target.checked)}
              />
              Mutually exclusive outcome buckets
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
              >
                {busy ? 'Creating…' : 'Create event'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// NBA Schedule & Bulk Publish (/control/markets/nba)
// ---------------------------------------------------------------------------
export function NbaMarketsView({
  api,
  admin,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const canPublish =
    admin.role === 'owner' ||
    admin.role === 'platform_admin' ||
    admin.role === 'market_creator';
  const isOwner =
    admin.role === 'owner' ||
    admin.role === 'platform_admin' ||
    admin.role === 'system_operator';

  const [games, setGames] = useState<NbaAdminGameRow[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  const [fairPrice, setFairPrice] = useState(50);
  const [spread, setSpread] = useState(6);
  const [size, setSize] = useState(25);
  const [inventoryCap, setInventoryCap] = useState(200);
  const [maxLoss, setMaxLoss] = useState(25000);
  const [positionLimit, setPositionLimit] = useState(100);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const list = await api.listNbaMarkets();
      setGames(list);
      setSelected(new Set());
    } catch (err) {
      if (isApiStatus(err, 403)) setDenied(true);
      else setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  function toggleGame(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleBulkPublish(e: FormEvent) {
    e.preventDefault();
    if (selected.size === 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.publishNbaMarkets({
        game_ids: [...selected],
        fair_price: Number(fairPrice),
        spread: Number(spread),
        size: Number(size),
        inventory_cap: Number(inventoryCap),
        max_loss: Number(maxLoss),
      });
      setNotice(`Published ${res.published.length} market(s), updated ${res.updated.length}.`);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleRiskUpdate(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.setNbaLiveRisk(Number(positionLimit));
      setNotice(`Updated NBA live position limit to ${positionLimit}.`);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
            NBA schedule & bulk publish
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--cc-muted)]">
            Fixture feed, contract eligibility, liquidity quoting setup, and live exposure cap.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] font-semibold cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {denied && (
        <div className="px-4 py-3 cc-card-subtle text-[12px] text-[var(--cc-muted)]">
          Your operator role does not have access to the NBA schedule desk.
        </div>
      )}
      {error && <div className="px-4 py-3 cc-banner-error text-[12px]">{error}</div>}
      {notice && <div className="px-4 py-3 cc-banner-ok text-[12px]">{notice}</div>}

      {canPublish && (
        <form
          onSubmit={handleBulkPublish}
          className="cc-card p-4 flex flex-wrap items-end gap-3"
        >
          <div>
            <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
              Fair price
            </label>
            <input
              type="number"
              min={2}
              max={98}
              value={fairPrice}
              onChange={(e) => setFairPrice(Number(e.target.value))}
              className="w-20 h-8 px-2 cc-input cc-mono text-[12px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
              Spread
            </label>
            <input
              type="number"
              min={2}
              max={98}
              value={spread}
              onChange={(e) => setSpread(Number(e.target.value))}
              className="w-20 h-8 px-2 cc-input cc-mono text-[12px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
              Size
            </label>
            <input
              type="number"
              min={1}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="w-20 h-8 px-2 cc-input cc-mono text-[12px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
              Inv cap
            </label>
            <input
              type="number"
              min={1}
              value={inventoryCap}
              onChange={(e) => setInventoryCap(Number(e.target.value))}
              className="w-24 h-8 px-2 cc-input cc-mono text-[12px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
              Max loss
            </label>
            <input
              type="number"
              min={1}
              value={maxLoss}
              onChange={(e) => setMaxLoss(Number(e.target.value))}
              className="w-28 h-8 px-2 cc-input cc-mono text-[12px]"
            />
          </div>
          <button
            type="submit"
            disabled={busy || selected.size === 0}
            className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
          >
            Publish / update selected ({selected.size})
          </button>
        </form>
      )}

      <section className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold">
                {canPublish && <th className="px-3 h-9 w-8" />}
                <th className="px-4 h-9">Matchup</th>
                <th className="px-4 h-9">Status</th>
                <th className="px-4 h-9">Tip-off</th>
                <th className="px-4 h-9">Contract</th>
                <th className="px-4 h-9 text-right">Fair</th>
                <th className="px-4 h-9">Eligibility</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {games.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    {loading ? 'Loading NBA fixtures…' : 'No NBA fixtures synced yet.'}
                  </td>
                </tr>
              ) : (
                games.map((g) => (
                  <tr key={g.game_id} className="h-10 cc-table-row">
                    {canPublish && (
                      <td className="px-3">
                        <input
                          type="checkbox"
                          checked={selected.has(g.game_id)}
                          onChange={() => toggleGame(g.game_id)}
                          aria-label={`Select ${g.away_team_name} at ${g.home_team_name}`}
                        />
                      </td>
                    )}
                    <td className="px-4 font-medium text-[var(--cc-ink)] whitespace-nowrap">
                      {g.away_team_name} @ {g.home_team_name}
                      {g.void_due && (
                        <span className="ml-2 cc-mono text-[var(--cc-critical)]">Void due</span>
                      )}
                      {g.result_mismatch && (
                        <span className="ml-2 cc-mono text-[var(--cc-critical)]">Mismatch</span>
                      )}
                    </td>
                    <td className="px-4 cc-mono text-[var(--cc-muted)]">{g.status}</td>
                    <td className="px-4 cc-mono text-[var(--cc-muted)] whitespace-nowrap">
                      {g.start_time || '—'}
                    </td>
                    <td className="px-4 cc-mono whitespace-nowrap">
                      {g.market_id ? (
                        <button
                          type="button"
                          onClick={() => onNavigate(`/control/markets/${g.market_id}`)}
                          className={`hover:underline cursor-pointer ${statusTextTone(g.market_status)}`}
                        >
                          #{g.market_id} ({humanizeStatus(g.market_status)})
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 text-right cc-mono text-[var(--cc-muted)]">
                      {g.fair_price ?? '—'}
                    </td>
                    <td className="px-4 text-[var(--cc-muted)] max-w-[320px] truncate">
                      {g.publish_reason}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {isOwner && (
        <form onSubmit={handleRiskUpdate} className="cc-card p-4 flex flex-wrap items-center gap-3">
          <span className="text-[12px] font-semibold text-[var(--cc-ink)]">
            NBA live position limit:
          </span>
          <input
            type="number"
            min={1}
            max={100000}
            value={positionLimit}
            onChange={(e) => setPositionLimit(Number(e.target.value))}
            className="w-24 h-8 px-2 cc-input cc-mono text-[12px]"
          />
          <button
            type="submit"
            disabled={busy}
            className="h-8 px-3 cc-btn-secondary text-[12px] font-semibold cursor-pointer"
          >
            Update limit
          </button>
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// RPL Matchday Supply (/control/markets/rpl)
// ---------------------------------------------------------------------------
export function RplSupplyView({
  api,
  admin,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const canRun =
    admin.role === 'owner' ||
    admin.role === 'platform_admin' ||
    admin.role === 'resolver' ||
    admin.role === 'resolution_operator' ||
    admin.role === 'system_operator';
  const [data, setData] = useState<RplMatchesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [target, setTarget] = useState<'fixtures' | 'standings'>('fixtures');
  const [dryRun, setDryRun] = useState(true);
  const [syncKickoffs, setSyncKickoffs] = useState(true);
  const [htmlText, setHtmlText] = useState('');
  const [runBusy, setRunBusy] = useState(false);
  const [runOutput, setRunOutput] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.listRplMatches());
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRun(e: FormEvent) {
    e.preventDefault();
    setRunBusy(true);
    setError(null);
    setRunOutput(null);
    try {
      const res = await api.runRplOperator({
        target,
        html_text: htmlText.trim() || undefined,
        fetch_remote: !htmlText.trim(),
        sync_kickoffs: dryRun ? false : syncKickoffs,
        dry_run: dryRun,
      });
      setRunOutput(JSON.stringify(res, null, 2));
      if (!dryRun) {
        await load();
        onDataChanged();
      }
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setRunBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
            Rwanda Premier League matchday supply
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--cc-muted)]">
            Official 90-minute Home/Draw/Away fixtures and operator schedule synchronization.
            {data?.attribution && (
              <span className="ml-1 text-[var(--cc-subtle)]">· {data.attribution}</span>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] font-semibold cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && <div className="px-4 py-3 cc-banner-error text-[12px]">{error}</div>}

      <section className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold">
                <th className="px-4 h-9">MW</th>
                <th className="px-4 h-9">Fixture</th>
                <th className="px-4 h-9">Kickoff</th>
                <th className="px-4 h-9">Status</th>
                <th className="px-4 h-9">Linked contracts</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {!data || data.matches.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    {loading ? 'Loading RPL fixtures…' : 'No RPL fixtures recorded.'}
                  </td>
                </tr>
              ) : (
                data.matches.map((m) => (
                  <tr key={m.id} className="h-10 cc-table-row">
                    <td className="px-4 cc-mono text-[var(--cc-subtle)]">{m.matchweek ?? '—'}</td>
                    <td className="px-4 font-medium text-[var(--cc-ink)] whitespace-nowrap">
                      {m.home_team_name} vs {m.away_team_name}
                      {m.regulation_only && (
                        <span className="ml-2 cc-mono text-[11px] text-[var(--cc-subtle)]">
                          90 min
                        </span>
                      )}
                    </td>
                    <td className="px-4 cc-mono text-[var(--cc-muted)] whitespace-nowrap">
                      {m.start_time || '—'}
                    </td>
                    <td className="px-4 cc-mono text-[var(--cc-muted)]">{m.status}</td>
                    <td className="px-4">
                      {m.markets.length === 0 ? (
                        <span className="text-[var(--cc-subtle)]">No published contracts</span>
                      ) : (
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          {m.markets.map((mk) => (
                            <button
                              key={mk.id}
                              type="button"
                              onClick={() => onNavigate(`/control/markets/${mk.id}`)}
                              className="cc-mono text-[var(--cc-primary)] hover:underline cursor-pointer"
                            >
                              {mk.outcome_key}: #{mk.id} ({mk.status})
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {canRun && (
        <form onSubmit={handleRun} className="cc-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
              Operator fixture sync
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[12px]">
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value as 'fixtures' | 'standings')}
              className="h-8 px-2.5 cc-input"
            >
              <option value="fixtures">Fixtures</option>
              <option value="standings">Standings</option>
            </select>
            <label className="flex items-center gap-1.5 text-[var(--cc-muted)]">
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
              Preview only (no changes saved)
            </label>
            <label className="flex items-center gap-1.5 text-[var(--cc-muted)]">
              <input
                type="checkbox"
                checked={syncKickoffs}
                disabled={dryRun}
                onChange={(e) => setSyncKickoffs(e.target.checked)}
              />
              Sync kickoffs
            </label>
          </div>
          <textarea
            rows={4}
            value={htmlText}
            onChange={(e) => setHtmlText(e.target.value)}
            placeholder="Optional: paste official schedule HTML snapshot (leave blank to fetch live source)."
            className="w-full p-2.5 cc-input text-[12px] cc-mono"
          />
          <button
            type="submit"
            disabled={runBusy}
            className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-60 cursor-pointer"
          >
            {runBusy ? 'Running…' : dryRun ? 'Run preview check' : 'Run & record evidence'}
          </button>
          {runOutput && (
            <pre className="p-3 cc-card-subtle text-[11px] cc-mono text-[var(--cc-ink)] overflow-x-auto max-h-[260px]">
              {runOutput}
            </pre>
          )}
        </form>
      )}
    </div>
  );
}
