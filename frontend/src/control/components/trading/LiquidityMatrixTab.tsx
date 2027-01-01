import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  type LiquidityMarketMatrixRow,
  type LiquidityMarketsMatrixResponse,
  type LiquidityMode,
  type LiquidityProfileRow,
  type LiquidityQuotePreviewResponse,
} from '../../controlApi';
import { ModalShell, StatusBanner } from '../ui';

export function LiquidityMatrixTab({
  api,
  isOwner,
  initialCategory = '',
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  isOwner: boolean;
  initialCategory?: string;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [data, setData] = useState<LiquidityMarketsMatrixResponse | null>(null);
  const [profiles, setProfiles] = useState<LiquidityProfileRow[]>([]);
  const [category, setCategory] = useState(initialCategory);
  const [status, setStatus] = useState('open');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [editing, setEditing] = useState<LiquidityMarketMatrixRow | null>(null);
  const [editMode, setEditMode] = useState<LiquidityMode>('hybrid');
  const [editProfileId, setEditProfileId] = useState<string>('');
  const [editFair, setEditFair] = useState('50');
  const [editSpread, setEditSpread] = useState('6');
  const [editSize, setEditSize] = useState('20');
  const [editMaxOrder, setEditMaxOrder] = useState('');
  const [editInvCap, setEditInvCap] = useState('200');
  const [editMaxLoss, setEditMaxLoss] = useState('10000');
  const [editReplenish, setEditReplenish] = useState(true);
  const [editOverride, setEditOverride] = useState(true);
  const [editReason, setEditReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [quotePreview, setQuotePreview] = useState<LiquidityQuotePreviewResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mat, prof] = await Promise.all([
        api.listLiquidityMarkets({
          category: category || undefined,
          status,
          search: search.trim() || undefined,
          limit: 120,
        }),
        api.listLiquidityProfiles(),
      ]);
      setData(mat);
      setProfiles(prof.profiles);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api, category, status, search]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!editing) {
      setQuotePreview(null);
      return;
    }
    const fair = Number(editFair);
    const spread = Number(editSpread);
    const size = Number(editSize);
    const invCap = Number(editInvCap);
    const maxLoss = Number(editMaxLoss);
    if (
      !Number.isFinite(fair) ||
      !Number.isFinite(spread) ||
      !Number.isFinite(size) ||
      !Number.isFinite(invCap) ||
      !Number.isFinite(maxLoss)
    ) {
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api
        .previewLiquidityQuotes({
          market_id: editing.market_id,
          fair_price: fair,
          spread,
          size,
          inventory_cap: invCap,
          max_loss: maxLoss,
        })
        .then((res) => {
          if (!cancelled) setQuotePreview(res);
        })
        .catch(() => {
          if (!cancelled) setQuotePreview(null);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [api, editing, editFair, editSpread, editSize, editInvCap, editMaxLoss]);

  function openEdit(row: LiquidityMarketMatrixRow) {
    setEditing(row);
    setEditMode(row.configured ? row.mode : 'automated');
    setEditProfileId(row.profile_id ? String(row.profile_id) : '');
    setEditFair(String(row.fair_price ?? 50));
    setEditSpread(String(row.spread ?? 6));
    setEditSize(String(row.size ?? 20));
    setEditMaxOrder(row.mm_max_order_size ? String(row.mm_max_order_size) : '');
    setEditInvCap(String(row.inventory_cap ?? 200));
    setEditMaxLoss(String(row.max_loss ?? 10000));
    setEditReplenish(row.configured ? row.replenishment_enabled : true);
    setEditOverride(true);
    setEditReason('');
  }

  async function handleAction(row: LiquidityMarketMatrixRow, action: 'pause' | 'resume' | 'refresh') {
    setBusyId(row.market_id);
    setError(null);
    setNotice(null);
    try {
      await api.marketLiquidityAction(row.market_id, action, `Operator triggered ${action} from Liquidity matrix`);
      setNotice(`Market #${row.market_id}: liquidity ${action} completed.`);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api.configureMarketLiquidityV2(editing.market_id, {
        profile_id: editProfileId ? Number(editProfileId) : null,
        mode: editMode,
        enabled: editMode !== 'disabled',
        paused: false,
        override_profile: editOverride,
        fair_price: Number(editFair),
        spread: Number(editSpread),
        size: Number(editSize),
        max_order_size: editMaxOrder.trim() ? Number(editMaxOrder) : null,
        inventory_cap: Number(editInvCap),
        max_loss: Number(editMaxLoss),
        replenishment_enabled: editReplenish,
        reason: editReason.trim() || `Configured liquidity for Market #${editing.market_id}`,
      });
      setNotice(`Saved liquidity configuration for Market #${editing.market_id}.`);
      setEditing(null);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="cc-card p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search market ID or title…"
            className="w-56 h-8 px-2.5 cc-input text-[12px]"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-8 px-2.5 cc-input text-[12px]"
          >
            <option value="">All categories</option>
            <option value="sports">Sports</option>
            <option value="weather">Weather</option>
            <option value="economy">Economy</option>
            <option value="politics">Politics</option>
            <option value="culture">Culture</option>
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="h-8 px-2.5 cc-input text-[12px]"
          >
            <option value="open">Open markets</option>
            <option value="paused">Paused</option>
            <option value="closed">Closed</option>
            <option value="all">All statuses</option>
          </select>
        </div>
        <div className="flex items-center gap-3 text-[12px]">
          <span className="text-[var(--cc-subtle)] cc-mono">
            Desk: {data?.enabled ? 'ON' : 'OFF'} · Capital: {(data?.balance ?? 0).toLocaleString('en-US')} RWF
          </span>
          <button
            type="button"
            onClick={load}
            className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Contract</th>
                <th className="px-4 py-2.5 text-right">Book (YES bid / ask)</th>
                <th className="px-4 py-2.5 text-right">Trader / LP depth</th>
                <th className="px-4 py-2.5">Profile & mode</th>
                <th className="px-4 py-2.5 text-right">Size / Cap</th>
                <th className="px-4 py-2.5 text-right">Headroom</th>
                <th className="px-4 py-2.5">Status & reason</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    Loading market liquidity matrix…
                  </td>
                </tr>
              ) : (data?.markets ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    No markets match the selected filters.
                  </td>
                </tr>
              ) : (
                data!.markets.map((m) => (
                  <tr key={m.market_id} className="cc-table-row align-top">
                    <td className="px-4 py-2.5 max-w-[260px]">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/markets/${m.market_id}`)}
                        className="font-medium text-[var(--cc-ink)] hover:underline text-left cursor-pointer"
                      >
                        <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{m.market_id}</span>
                        {m.title}
                      </button>
                      <div className="text-[11px] capitalize text-[var(--cc-subtle)] mt-0.5">
                        {m.category} · {m.status}
                        {m.max_order_size ? ` · Max order ${m.max_order_size}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono whitespace-nowrap">
                      <span className="text-[var(--cc-yes)]">{m.best_yes_bid !== null ? `${m.best_yes_bid}` : '—'}</span>
                      {' / '}
                      <span className="text-[var(--cc-no)]">{m.best_yes_ask !== null ? `${m.best_yes_ask}` : '—'}</span>
                      <span className="text-[var(--cc-subtle)] ml-1">RWF</span>
                      {m.live_spread !== null && (
                        <div className="text-[11px] text-[var(--cc-subtle)]">Spread {m.live_spread} RWF</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono whitespace-nowrap">
                      <div className="text-[var(--cc-info)]">{m.trader_depth} ({m.trader_orders} ord)</div>
                      <div className="text-[11px] text-[var(--cc-subtle)]">{m.lp_depth} LP ({m.lp_orders} ord)</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="text-[var(--cc-ink)] font-medium">
                        {m.profile_name || (m.configured ? 'Custom' : 'None')}
                      </div>
                      <div className="text-[11px] text-[var(--cc-subtle)] uppercase cc-mono">
                        {m.mode}
                        {m.override_profile ? ' · override' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono whitespace-nowrap text-[var(--cc-ink)]">
                      {m.configured ? `${m.size} / ${m.inventory_cap}` : '—'}
                      {m.configured && (
                        <div className="text-[11px] text-[var(--cc-subtle)]">
                          Inv {m.inventory_yes}Y / {m.inventory_no}N
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono whitespace-nowrap">
                      {m.configured ? (
                        <>
                          <div className={m.remaining_headroom < 200 ? 'text-[var(--cc-warning)] font-semibold' : 'text-[var(--cc-nominal)]'}>
                            {m.remaining_headroom.toLocaleString('en-US')} RWF
                          </div>
                          <div className="text-[11px] text-[var(--cc-subtle)]">
                            {m.loss_used.toLocaleString('en-US')} / {(m.max_loss ?? 0).toLocaleString('en-US')}
                          </div>
                        </>
                      ) : (
                        <span className="text-[var(--cc-subtle)]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 max-w-[220px]">
                      <div
                        className={`text-[11px] font-semibold uppercase ${
                          m.last_status === 'active'
                            ? 'text-[var(--cc-nominal)]'
                            : m.last_status === 'paused' || m.last_status === 'unconfigured' || m.last_status === 'manual_only'
                              ? 'text-[var(--cc-subtle)]'
                              : 'text-[var(--cc-warning)]'
                        }`}
                      >
                        {m.last_status.replace(/_/g, ' ')}
                      </div>
                      {m.last_reason && (
                        <div className="text-[11px] text-[var(--cc-muted)] mt-0.5 leading-snug">
                          {m.last_reason}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {isOwner ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(m)}
                            className="h-7 px-2 cc-btn-secondary text-[11px] cursor-pointer"
                          >
                            {m.configured ? 'Configure' : 'Enable'}
                          </button>
                          {m.configured && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === m.market_id}
                                onClick={() => handleAction(m, m.paused ? 'resume' : 'pause')}
                                className="h-7 px-2 cc-btn-secondary text-[11px] cursor-pointer disabled:opacity-40"
                              >
                                {m.paused ? 'Resume' : 'Pause'}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === m.market_id}
                                onClick={() => handleAction(m, 'refresh')}
                                className="h-7 px-2 cc-btn-secondary text-[11px] cursor-pointer disabled:opacity-40"
                              >
                                Refresh
                              </button>
                            </>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-[var(--cc-subtle)]">View only</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ModalShell
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `Configure liquidity — Market #${editing.market_id}` : ''}
        maxWidthClass="max-w-[520px]"
      >
        {editing && (
          <form onSubmit={handleSaveConfig} className="space-y-3 text-[12px]">
            <p className="text-[var(--cc-muted)] font-medium">{editing.title}</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[var(--cc-subtle)] font-semibold">Mode</span>
                <select
                  value={editMode}
                  onChange={(e) => setEditMode(e.target.value as LiquidityMode)}
                  className="w-full h-8 px-2.5 cc-input"
                >
                  <option value="automated">Automated</option>
                  <option value="hybrid">Hybrid (profile + override)</option>
                  <option value="manual">Manual only</option>
                  <option value="disabled">Disabled</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cc-subtle)] font-semibold">Linked profile</span>
                <select
                  value={editProfileId}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditProfileId(val);
                    const p = profiles.find((x) => String(x.id) === val);
                    if (p) {
                      setEditSpread(String(p.spread));
                      setEditSize(String(p.quote_size));
                      setEditMaxOrder(p.max_order_size ? String(p.max_order_size) : '');
                      setEditInvCap(String(p.inventory_cap));
                      setEditMaxLoss(String(p.max_loss));
                      setEditReplenish(p.replenishment_enabled);
                    }
                  }}
                  className="w-full h-8 px-2.5 cc-input"
                >
                  <option value="">No linked profile</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.category_scope})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cc-subtle)] font-semibold">Fair price (RWF)</span>
                <input
                  type="number"
                  min={2}
                  max={98}
                  value={editFair}
                  onChange={(e) => setEditFair(e.target.value)}
                  className="w-full h-8 px-2.5 cc-input cc-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cc-subtle)] font-semibold">Spread (RWF)</span>
                <input
                  type="number"
                  min={2}
                  max={98}
                  value={editSpread}
                  onChange={(e) => setEditSpread(e.target.value)}
                  className="w-full h-8 px-2.5 cc-input cc-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cc-subtle)] font-semibold">Quote size</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={editSize}
                  onChange={(e) => setEditSize(e.target.value)}
                  className="w-full h-8 px-2.5 cc-input cc-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cc-subtle)] font-semibold">Max quote order size</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={editMaxOrder}
                  onChange={(e) => setEditMaxOrder(e.target.value)}
                  placeholder="Optional"
                  className="w-full h-8 px-2.5 cc-input cc-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cc-subtle)] font-semibold">Inventory cap</span>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={editInvCap}
                  onChange={(e) => setEditInvCap(e.target.value)}
                  className="w-full h-8 px-2.5 cc-input cc-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--cc-subtle)] font-semibold">Max loss (RWF)</span>
                <input
                  type="number"
                  min={1}
                  max={100000000}
                  value={editMaxLoss}
                  onChange={(e) => setEditMaxLoss(e.target.value)}
                  className="w-full h-8 px-2.5 cc-input cc-mono"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-[var(--cc-ink)]">
                <input
                  type="checkbox"
                  checked={editReplenish}
                  onChange={(e) => setEditReplenish(e.target.checked)}
                />
                Auto-replenish on fills
              </label>
              <label className="inline-flex items-center gap-2 text-[var(--cc-ink)]">
                <input
                  type="checkbox"
                  checked={editOverride}
                  onChange={(e) => setEditOverride(e.target.checked)}
                />
                Protect as manual override (skip bulk overwrites)
              </label>
            </div>
            {quotePreview && (
              <div className="rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                  <span>Live quote preview</span>
                  <span className="cc-mono">Headroom: {(quotePreview.remaining_headroom ?? 0).toLocaleString('en-US')} RWF</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[12px] cc-mono">
                  <div>
                    <div className="text-[11px] text-[var(--cc-subtle)]">YES side (Bid / Ask)</div>
                    <div className="font-semibold text-[var(--cc-ink)]">
                      {quotePreview.yes_bid} / {quotePreview.ask_yes} RWF · {quotePreview.yes_qty} qty
                    </div>
                    <div className="text-[10px] text-[var(--cc-subtle)]">
                      Order cost: {(quotePreview.yes_cost ?? 0).toLocaleString('en-US')} RWF · Worst loss: {(quotePreview.projected_yes_loss ?? 0).toLocaleString('en-US')} RWF
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--cc-subtle)]">NO side (Bid / Ask)</div>
                    <div className="font-semibold text-[var(--cc-ink)]">
                      {quotePreview.no_bid} / {quotePreview.ask_no} RWF · {quotePreview.no_qty} qty
                    </div>
                    <div className="text-[10px] text-[var(--cc-subtle)]">
                      Order cost: {(quotePreview.no_cost ?? 0).toLocaleString('en-US')} RWF · Worst loss: {(quotePreview.projected_no_loss ?? 0).toLocaleString('en-US')} RWF
                    </div>
                  </div>
                </div>
                {quotePreview.warning && (
                  <div className="text-[11px] font-medium text-[var(--cc-warning)]">
                    {quotePreview.warning}
                  </div>
                )}
              </div>
            )}
            <label className="block space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Audit reason</span>
              <input
                type="text"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="Reason for liquidity change…"
                className="w-full h-8 px-2.5 cc-input"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-8 px-3 cc-btn-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-8 px-3 cc-btn-primary cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save configuration'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}
