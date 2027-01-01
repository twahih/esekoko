import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  type LiquidityAssignResponse,
  type LiquidityMode,
  type LiquidityProfileRow,
  type LiquidityQuotePreviewResponse,
  type LiquidityStatusResponse,
} from '../../controlApi';
import { ModalShell, StatusBanner } from '../ui';

export function MarketMakingProfilesTab({
  api,
  isOwner,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  isOwner: boolean;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [statusData, setStatusData] = useState<LiquidityStatusResponse | null>(null);
  const [profiles, setProfiles] = useState<LiquidityProfileRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Profile modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<LiquidityProfileRow | null>(null);
  const [pName, setPName] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pScope, setPScope] = useState('sports');
  const [pMode, setPMode] = useState<LiquidityMode>('automated');
  const [pFair, setPFair] = useState('50');
  const [pSpread, setPSpread] = useState('6');
  const [pSize, setPSize] = useState('20');
  const [pMaxOrder, setPMaxOrder] = useState('20');
  const [pInvCap, setPInvCap] = useState('200');
  const [pMaxLoss, setPMaxLoss] = useState('10000');
  const [pReplenish, setPReplenish] = useState(true);
  const [pDefault, setPDefault] = useState(false);
  const [pPropagate, setPPropagate] = useState(true);

  // Bulk assign state
  const [assignProfileId, setAssignProfileId] = useState('');
  const [assignScope, setAssignScope] = useState<'category' | 'all_open' | 'market_ids'>('category');
  const [assignCategory, setAssignCategory] = useState('weather');
  const [assignMarketIds, setAssignMarketIds] = useState('');
  const [assignOverride, setAssignOverride] = useState(false);
  const [assignReason, setAssignReason] = useState('');
  const [preview, setPreview] = useState<LiquidityAssignResponse | null>(null);
  const [quotePreview, setQuotePreview] = useState<LiquidityQuotePreviewResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const [profRes, stRes] = await Promise.all([
        api.listLiquidityProfiles(),
        isOwner ? api.getLiquidityStatus().catch(() => null) : Promise.resolve(null),
      ]);
      setProfiles(profRes.profiles);
      setStatusData(stRes);
      if (!assignProfileId && profRes.profiles.length > 0) {
        setAssignProfileId(String(profRes.profiles[0].id));
      }
    } catch (err) {
      if (isApiStatus(err, 403)) setDenied(true);
      else setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api, isOwner, assignProfileId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!modalOpen) {
      setQuotePreview(null);
      return;
    }
    const fair = Number(pFair);
    const spread = Number(pSpread);
    const size = Number(pSize);
    const invCap = Number(pInvCap);
    const maxLoss = Number(pMaxLoss);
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
  }, [api, modalOpen, pFair, pSpread, pSize, pInvCap, pMaxLoss]);

  async function handleMakerToggle() {
    if (!statusData) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = !statusData.enabled;
      await api.setLiquidityEnabled(next);
      setNotice(next ? 'Market maker turned on.' : 'Market maker turned off and resting quotes cancelled.');
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  function openNewProfile() {
    setEditingProfile(null);
    setPName('');
    setPDesc('');
    setPScope('sports');
    setPMode('automated');
    setPFair('50');
    setPSpread('6');
    setPSize('20');
    setPMaxOrder('20');
    setPInvCap('200');
    setPMaxLoss('10000');
    setPReplenish(true);
    setPDefault(false);
    setPPropagate(false);
    setModalOpen(true);
  }

  function openEditProfile(p: LiquidityProfileRow) {
    setEditingProfile(p);
    setPName(p.name);
    setPDesc(p.description);
    setPScope(p.category_scope);
    setPMode(p.mode);
    setPFair(String(p.default_fair_price));
    setPSpread(String(p.spread));
    setPSize(String(p.quote_size));
    setPMaxOrder(p.max_order_size ? String(p.max_order_size) : '');
    setPInvCap(String(p.inventory_cap));
    setPMaxLoss(String(p.max_loss));
    setPReplenish(p.replenishment_enabled);
    setPDefault(p.is_default);
    setPPropagate(true);
    setModalOpen(true);
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        name: pName.trim(),
        description: pDesc.trim(),
        category_scope: pScope,
        mode: pMode,
        default_fair_price: Number(pFair),
        spread: Number(pSpread),
        quote_size: Number(pSize),
        max_order_size: pMaxOrder.trim() ? Number(pMaxOrder) : null,
        inventory_cap: Number(pInvCap),
        max_loss: Number(pMaxLoss),
        replenishment_enabled: pReplenish,
        is_default: pDefault,
      };
      if (editingProfile) {
        const res = await api.updateLiquidityProfile(editingProfile.id, {
          ...payload,
          propagate: pPropagate,
          reason: `Updated profile '${payload.name}'`,
        });
        setNotice(`Updated profile '${payload.name}' (${res.propagated_markets} non-overridden market(s) refreshed).`);
      } else {
        await api.createLiquidityProfile({ ...payload, reason: `Created profile '${payload.name}'` });
        setNotice(`Created reusable liquidity profile '${payload.name}'.`);
      }
      setModalOpen(false);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleProfileStatus(p: LiquidityProfileRow, next: 'active' | 'paused' | 'disabled') {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.setLiquidityProfileStatus(p.id, next, `Set profile '${p.name}' to ${next}`);
      setNotice(`Profile '${p.name}' set to ${next} (${res.affected_markets} market(s) updated).`);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDuplicate(p: LiquidityProfileRow) {
    setBusy(true);
    setError(null);
    try {
      await api.duplicateLiquidityProfile(p.id);
      setNotice(`Duplicated '${p.name}'.`);
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(p: LiquidityProfileRow) {
    setBusy(true);
    setError(null);
    try {
      await api.deleteLiquidityProfile(p.id);
      setNotice(`Deleted unused profile '${p.name}'.`);
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function runAssign(dryRun: boolean) {
    if (!assignProfileId) return;
    const ids = assignMarketIds
      .split(/[,\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (assignScope === 'market_ids' && ids.length === 0) {
      setError('Enter one or more comma-separated numeric market IDs.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.assignLiquidityProfile({
        profile_id: Number(assignProfileId),
        scope: assignScope,
        category: assignScope === 'category' ? assignCategory : undefined,
        market_ids: assignScope === 'market_ids' ? ids : undefined,
        override_existing: assignOverride,
        dry_run: dryRun,
        reason: assignReason.trim() || `Bulk assigned profile #${assignProfileId}`,
      });
      if (dryRun) {
        setPreview(res);
      } else {
        setPreview(null);
        setNotice(
          `Assigned profile to ${res.updated_count ?? 0} market(s). Preserved ${res.skipped_override.length} manual override(s).`
        );
        await load();
        onDataChanged();
      }
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  if (denied) {
    return (
      <div className="cc-card p-6 text-[13px] text-[var(--cc-muted)]">
        Market-making controls are restricted to authorized senior operators in simulation mode.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      {/* Master switch */}
      {isOwner && (
        <div className="cc-card p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
              Exchange automated liquidity desk
            </div>
            <div
              className={`mt-1 text-[18px] font-bold ${
                statusData?.enabled ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-muted)]'
              }`}
            >
              {loading && !statusData ? 'Loading…' : statusData?.enabled ? 'Active' : 'Disabled'}
            </div>
            {statusData && (
              <div className="text-[12px] text-[var(--cc-subtle)] cc-mono mt-0.5">
                Funded LP capital: {statusData.balance.toLocaleString('en-US')} RWF · {statusData.markets.length} configured market(s)
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={load}
              className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              disabled={!statusData || busy}
              onClick={handleMakerToggle}
              className={`h-8 px-3.5 text-[12px] cursor-pointer disabled:opacity-50 ${
                statusData?.enabled ? 'cc-btn-danger' : 'cc-btn-primary'
              }`}
            >
              {statusData?.enabled ? 'Turn off market maker' : 'Turn on market maker'}
            </button>
          </div>
        </div>
      )}

      {/* Reusable Profiles Table */}
      <div className="cc-card overflow-hidden">
        <div className="px-4 py-3 cc-card-header flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Reusable liquidity profiles</h2>
            <p className="text-[11px] text-[var(--cc-subtle)]">
              Category defaults apply automatically to newly opened markets across Sports, Weather, Economy, and custom categories.
            </p>
          </div>
          {isOwner && (
            <button
              type="button"
              onClick={openNewProfile}
              className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
            >
              New profile
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Profile</th>
                <th className="px-4 py-2.5">Scope / Mode</th>
                <th className="px-4 py-2.5 text-right">Fair / Spread</th>
                <th className="px-4 py-2.5 text-right">Size / Inv cap</th>
                <th className="px-4 py-2.5 text-right">Max loss</th>
                <th className="px-4 py-2.5 text-right">Markets</th>
                <th className="px-4 py-2.5">Status</th>
                {isOwner && <th className="px-4 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {profiles.map((p) => (
                <tr key={p.id} className="cc-table-row align-top">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-[var(--cc-ink)]">
                      {p.name}
                      {p.is_default && (
                        <span className="ml-1.5 text-[10px] font-bold uppercase text-[var(--cc-primary)]">
                          Default
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5 max-w-[260px]">
                      {p.description || p.profile_key}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="capitalize text-[var(--cc-ink)]">{p.category_scope}</div>
                    <div className="text-[11px] uppercase cc-mono text-[var(--cc-subtle)]">{p.mode}</div>
                  </td>
                  <td className="px-4 py-2.5 text-right cc-mono whitespace-nowrap text-[var(--cc-ink)]">
                    {p.default_fair_price} / {p.spread} RWF
                  </td>
                  <td className="px-4 py-2.5 text-right cc-mono whitespace-nowrap text-[var(--cc-ink)]">
                    {p.quote_size} / {p.inventory_cap}
                  </td>
                  <td className="px-4 py-2.5 text-right cc-mono whitespace-nowrap text-[var(--cc-muted)]">
                    {p.max_loss.toLocaleString('en-US')} RWF
                  </td>
                  <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)]">
                    {p.assigned_markets ?? 0}
                    {(p.overridden_markets ?? 0) > 0 && (
                      <div className="text-[11px] text-[var(--cc-subtle)]">
                        {p.overridden_markets} override
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`text-[11px] font-semibold uppercase ${
                        p.status === 'active'
                          ? 'text-[var(--cc-nominal)]'
                          : p.status === 'paused'
                            ? 'text-[var(--cc-warning)]'
                            : 'text-[var(--cc-subtle)]'
                      }`}
                    >
                      {p.status}
                    </span>
                  </td>
                  {isOwner && (
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button type="button" onClick={() => openEditProfile(p)} className="h-7 px-2 cc-btn-secondary text-[11px] cursor-pointer">
                          Edit
                        </button>
                        <button type="button" disabled={busy} onClick={() => handleDuplicate(p)} className="h-7 px-2 cc-btn-secondary text-[11px] cursor-pointer">
                          Copy
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleProfileStatus(p, p.status === 'active' ? 'paused' : 'active')}
                          className="h-7 px-2 cc-btn-secondary text-[11px] cursor-pointer"
                        >
                          {p.status === 'active' ? 'Pause' : 'Activate'}
                        </button>
                        {(p.assigned_markets ?? 0) === 0 && !p.is_default && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDelete(p)}
                            className="h-7 px-2 cc-btn-secondary text-[11px] text-[var(--cc-critical)] cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bulk Group Assignment with Impact Preview */}
      {isOwner && (
        <div className="cc-card p-5 space-y-3">
          <div>
            <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Bulk assign profile to markets</h2>
            <p className="text-[11px] text-[var(--cc-subtle)]">
              Preview impact before applying. Intentional per-market overrides are preserved unless you explicitly allow replacement.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-[12px]">
            <select
              value={assignProfileId}
              onChange={(e) => {
                setAssignProfileId(e.target.value);
                setPreview(null);
              }}
              className="h-8 px-2.5 cc-input"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.spread} RWF / {p.quote_size} qty)
                </option>
              ))}
            </select>
            <select
              value={assignScope}
              onChange={(e) => {
                setAssignScope(e.target.value as 'category' | 'all_open' | 'market_ids');
                setPreview(null);
              }}
              className="h-8 px-2.5 cc-input"
            >
              <option value="category">By category (open markets)</option>
              <option value="all_open">All open markets</option>
              <option value="market_ids">Selected market IDs</option>
            </select>
            {assignScope === 'category' ? (
              <select
                value={assignCategory}
                onChange={(e) => {
                  setAssignCategory(e.target.value);
                  setPreview(null);
                }}
                className="h-8 px-2.5 cc-input"
              >
                <option value="sports">Sports</option>
                <option value="weather">Weather</option>
                <option value="economy">Economy</option>
                <option value="politics">Politics</option>
                <option value="culture">Culture</option>
              </select>
            ) : assignScope === 'market_ids' ? (
              <input
                type="text"
                value={assignMarketIds}
                onChange={(e) => {
                  setAssignMarketIds(e.target.value);
                  setPreview(null);
                }}
                placeholder="e.g. 1, 43, 44"
                className="h-8 px-2.5 cc-input cc-mono"
              />
            ) : (
              <div className="h-8 px-2.5 flex items-center text-[var(--cc-subtle)]">Every active open contract</div>
            )}
            <input
              type="text"
              value={assignReason}
              onChange={(e) => setAssignReason(e.target.value)}
              placeholder="Audit reason…"
              className="h-8 px-2.5 cc-input"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-ink)]">
              <input
                type="checkbox"
                checked={assignOverride}
                onChange={(e) => {
                  setAssignOverride(e.target.checked);
                  setPreview(null);
                }}
              />
              Replace existing manual per-market overrides
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy || !assignProfileId}
                onClick={() => runAssign(true)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer disabled:opacity-50"
              >
                Preview impact
              </button>
              <button
                type="button"
                disabled={busy || !assignProfileId}
                onClick={() => runAssign(false)}
                className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer disabled:opacity-50"
              >
                Apply profile
              </button>
            </div>
          </div>

          {preview && (
            <div className="rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] p-3 text-[12px] space-y-1.5">
              <div className="font-semibold text-[var(--cc-ink)]">
                Impact preview: {(preview.will_update ?? []).length} market(s) will update · {preview.skipped_override.length} manual override(s) preserved · {preview.skipped_closed.length} closed skipped
              </div>
              {(preview.will_update ?? []).slice(0, 8).map((m) => (
                <div key={m.market_id} className="text-[var(--cc-muted)]">
                  <span className="cc-mono">#{m.market_id}</span> {m.title} <span className="capitalize text-[var(--cc-subtle)]">({m.category})</span>
                </div>
              ))}
              {(preview.will_update ?? []).length > 8 && (
                <div className="text-[var(--cc-subtle)]">…and {(preview.will_update ?? []).length - 8} more</div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Existing quick jump */}
      <div className="text-right">
        <button
          type="button"
          onClick={() => onNavigate('/control/trading?tab=liquidity')}
          className="text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
        >
          View live per-market order book & overrides in Market Liquidity →
        </button>
      </div>

      {/* Profile Create / Edit Modal */}
      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingProfile ? `Edit profile — ${editingProfile.name}` : 'Create reusable liquidity profile'}
        maxWidthClass="max-w-[520px]"
      >
        <form onSubmit={handleSaveProfile} className="space-y-3 text-[12px]">
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Profile name</span>
              <input
                type="text"
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="e.g. Weekend Sports Liquidity"
                className="w-full h-8 px-2.5 cc-input"
              />
            </label>
            <label className="col-span-2 space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Description</span>
              <input
                type="text"
                value={pDesc}
                onChange={(e) => setPDesc(e.target.value)}
                placeholder="Where and why operators should use this profile"
                className="w-full h-8 px-2.5 cc-input"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Category scope</span>
              <select value={pScope} onChange={(e) => setPScope(e.target.value)} className="w-full h-8 px-2.5 cc-input">
                <option value="all">All (fallback)</option>
                <option value="sports">Sports</option>
                <option value="weather">Weather</option>
                <option value="economy">Economy</option>
                <option value="politics">Politics</option>
                <option value="culture">Culture</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Quoting mode</span>
              <select value={pMode} onChange={(e) => setPMode(e.target.value as LiquidityMode)} className="w-full h-8 px-2.5 cc-input">
                <option value="automated">Automated</option>
                <option value="hybrid">Hybrid</option>
                <option value="manual">Manual only</option>
                <option value="disabled">Disabled</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Default fair price (RWF)</span>
              <input type="number" min={2} max={98} value={pFair} onChange={(e) => setPFair(e.target.value)} className="w-full h-8 px-2.5 cc-input cc-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Spread (RWF)</span>
              <input type="number" min={2} max={98} value={pSpread} onChange={(e) => setPSpread(e.target.value)} className="w-full h-8 px-2.5 cc-input cc-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Quote size (contracts)</span>
              <input type="number" min={1} max={10000} value={pSize} onChange={(e) => setPSize(e.target.value)} className="w-full h-8 px-2.5 cc-input cc-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Max order size</span>
              <input type="number" min={1} max={10000} value={pMaxOrder} onChange={(e) => setPMaxOrder(e.target.value)} placeholder="Optional" className="w-full h-8 px-2.5 cc-input cc-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Inventory cap</span>
              <input type="number" min={1} max={100000} value={pInvCap} onChange={(e) => setPInvCap(e.target.value)} className="w-full h-8 px-2.5 cc-input cc-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-[var(--cc-subtle)] font-semibold">Max loss (RWF)</span>
              <input type="number" min={1} max={100000000} value={pMaxLoss} onChange={(e) => setPMaxLoss(e.target.value)} className="w-full h-8 px-2.5 cc-input cc-mono" />
            </label>
          </div>
          <div className="flex flex-wrap gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-[var(--cc-ink)]">
              <input type="checkbox" checked={pReplenish} onChange={(e) => setPReplenish(e.target.checked)} />
              Auto-replenish on fills
            </label>
            <label className="inline-flex items-center gap-2 text-[var(--cc-ink)]">
              <input type="checkbox" checked={pDefault} onChange={(e) => setPDefault(e.target.checked)} />
              Default for category scope
            </label>
            {editingProfile && (
              <label className="inline-flex items-center gap-2 text-[var(--cc-ink)]">
                <input type="checkbox" checked={pPropagate} onChange={(e) => setPPropagate(e.target.checked)} />
                Propagate to non-overridden markets
              </label>
            )}
          </div>
          {quotePreview && (
            <div className="rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                <span>Live quote preview</span>
                <span className="cc-mono">Budget: {(quotePreview.effective_budget ?? 0).toLocaleString('en-US')} RWF</span>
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
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="h-8 px-3 cc-btn-secondary cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="h-8 px-3 cc-btn-primary cursor-pointer disabled:opacity-50">
              {busy ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}
