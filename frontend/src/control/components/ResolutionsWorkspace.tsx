import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  type AdminProfile,
  type AwaitingDeterminationMarketRow,
  type DeterminationRow,
  type DisputeRow,
  type PublicationCalendarResponse,
} from '../controlApi';
import { formatEpoch, formatSourceName, humanizeStatus, sideTextTone, statusTextTone } from '../format';
import { hasCapability } from '../roles';
import type { ParsedControlRoute } from '../routes';
import { ModalShell, PageHeader, StatusBanner } from './ui';

async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

interface ResolutionsWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}

const RES_TABS = [
  { label: 'Determinations & approvals', path: '/control/resolutions', section: null },
  { label: 'Awaiting result', path: '/control/resolutions/awaiting', section: 'awaiting' },
  { label: 'Disputes & frozen', path: '/control/resolutions/disputes', section: 'disputes' },
  { label: 'Overdue publications', path: '/control/resolutions/overdue', section: 'overdue' },
];

export function ResolutionsWorkspace({
  route,
  api,
  admin,
  onNavigate,
  onDataChanged,
}: ResolutionsWorkspaceProps) {
  const canPropose = hasCapability(admin, 'determination_propose');
  const canApprove = hasCapability(admin, 'determination_approve');
  const canDecideDispute = hasCapability(admin, 'dispute_resolve');
  const [proposeOpen, setProposeOpen] = useState(false);
  const [proposeMarketId, setProposeMarketId] = useState(route.entityId ?? '');
  const [proposeOutcome, setProposeOutcome] = useState('yes');
  const [proposeValue, setProposeValue] = useState('');
  const [proposeUrl, setProposeUrl] = useState('');
  const [proposeEvidence, setProposeEvidence] = useState('');
  const [proposeRawId, setProposeRawId] = useState('');
  const [captureBusy, setCaptureBusy] = useState(false);
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);
  const [proposeError, setProposeError] = useState<string | null>(null);
  const [proposeNotice, setProposeNotice] = useState<string | null>(null);
  const [proposeBusy, setProposeBusy] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  async function handleSnapshotUrl() {
    const targetUrl = proposeUrl.trim();
    if (!targetUrl) {
      setProposeError('Enter an official source URL before snapshotting.');
      return;
    }
    setCaptureBusy(true);
    setProposeError(null);
    setCaptureNotice(null);
    try {
      const res = await api.captureEvidence({ url: targetUrl });
      setProposeRawId(String(res.id));
      setCaptureNotice(`URL snapshotted as evidence #${res.id} (SHA-256 ${res.sha256.slice(0, 12)}…).`);
    } catch (err) {
      setProposeError(formatApiError(err));
    } finally {
      setCaptureBusy(false);
    }
  }

  async function handleUploadEvidence(file: File | null) {
    if (!file) return;
    setCaptureBusy(true);
    setProposeError(null);
    setCaptureNotice(null);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await api.captureEvidence({
        content_base64: contentBase64,
        content_type: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/html'),
        source_url: proposeUrl.trim() || 'upload://admin',
      });
      setProposeRawId(String(res.id));
      setCaptureNotice(`Uploaded ${file.name} as evidence #${res.id} (SHA-256 ${res.sha256.slice(0, 12)}…).`);
    } catch (err) {
      setProposeError(formatApiError(err));
    } finally {
      setCaptureBusy(false);
    }
  }

  async function handlePropose(e: FormEvent) {
    e.preventDefault();
    setProposeError(null);
    setProposeNotice(null);
    const mid = Number(proposeMarketId);
    if (!Number.isInteger(mid) || mid <= 0) {
      setProposeError('Enter a valid numeric market ID.');
      return;
    }
    setProposeBusy(true);
    try {
      await api.proposeDetermination(mid, {
        outcome: proposeOutcome,
        observed_value: proposeValue.trim(),
        source_url: proposeUrl.trim(),
        evidence_copy: proposeEvidence.trim(),
        raw_payload_id: proposeRawId.trim() ? Number(proposeRawId.trim()) : null,
      });
      setProposeNotice(`Determination proposed for Market #${mid}. An independent approver must review before settlement.`);
      setProposeOpen(false);
      setProposeValue('');
      setProposeUrl('');
      setProposeEvidence('');
      setProposeRawId('');
      setRefreshNonce((n) => n + 1);
      onDataChanged();
    } catch (err) {
      setProposeError(formatApiError(err));
    } finally {
      setProposeBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Resolutions & Disputes"
        subtitle="Dual-approval settlement determinations, cryptographic evidence verification, and active dispute freezes."
        actions={
          canPropose ? (
            <button
              type="button"
              onClick={() => {
                setProposeError(null);
                setCaptureNotice(null);
                setProposeMarketId(route.entityId ?? '');
                setProposeOpen(true);
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Propose determination
            </button>
          ) : undefined
        }
      />

      {proposeNotice && <StatusBanner tone="ok">{proposeNotice}</StatusBanner>}

      <div className="flex flex-wrap items-center gap-1 border-b cc-divider pb-2">
        {RES_TABS.map((tab) => {
          const active = route.section === tab.section;
          return (
            <button
              key={tab.path}
              type="button"
              onClick={() => onNavigate(tab.path)}
              className={`h-8 px-3 rounded-[6px] text-[12px] cursor-pointer cc-transition ${
                active ? 'cc-tab-active' : 'cc-tab-idle font-medium'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {route.section === 'awaiting' ? (
        <AwaitingResultQueueView
          key={refreshNonce}
          api={api}
          canPropose={canPropose}
          onEnterResult={(marketId) => {
            setProposeError(null);
            setCaptureNotice(null);
            setProposeMarketId(String(marketId));
            setProposeOpen(true);
          }}
          onNavigate={onNavigate}
        />
      ) : route.section === 'disputes' ? (
        <DisputesQueueView
          api={api}
          canDecideDispute={canDecideDispute}
          initialMarketId={route.query.get('q') ?? ''}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      ) : route.section === 'overdue' ? (
        <OverduePublicationsView api={api} onNavigate={onNavigate} />
      ) : (
        <DeterminationsSplitView
          key={refreshNonce}
          api={api}
          admin={admin}
          canApprove={canApprove}
          initialMarketId={route.entityId ?? ''}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      )}

      <ModalShell
        open={proposeOpen}
        onClose={() => setProposeOpen(false)}
        title="Propose market determination"
        maxWidthClass="max-w-[560px]"
      >
        <form onSubmit={handlePropose} className="space-y-3 text-[12px]">
          {proposeError && <StatusBanner tone="error">{proposeError}</StatusBanner>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">Market ID *</label>
              <input
                type="number"
                min={1}
                required
                value={proposeMarketId}
                onChange={(e) => setProposeMarketId(e.target.value)}
                className="w-full h-9 px-3 cc-input cc-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">Outcome *</label>
              <select
                value={proposeOutcome}
                onChange={(e) => setProposeOutcome(e.target.value)}
                className="w-full h-9 px-2.5 cc-input"
              >
                <option value="yes">YES</option>
                <option value="no">NO</option>
                <option value="void">VOID</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">Observed value *</label>
              <input
                type="text"
                required
                value={proposeValue}
                onChange={(e) => setProposeValue(e.target.value)}
                placeholder="e.g. 21.5%"
                className="w-full h-9 px-3 cc-input cc-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                Archived evidence ID (optional)
              </label>
              <input
                type="number"
                min={1}
                value={proposeRawId}
                onChange={(e) => setProposeRawId(e.target.value)}
                className="w-full h-9 px-3 cc-input cc-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-[var(--cc-muted)] mb-1">Official source URL *</label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="url"
                required
                minLength={8}
                value={proposeUrl}
                onChange={(e) => setProposeUrl(e.target.value)}
                placeholder="https://statistics.gov.rw/..."
                className="flex-1 min-w-[200px] h-9 px-3 cc-input cc-mono"
              />
              <button
                type="button"
                disabled={captureBusy || !proposeUrl.trim()}
                onClick={handleSnapshotUrl}
                className="h-9 px-3 cc-btn-secondary font-medium disabled:opacity-50 cursor-pointer"
              >
                {captureBusy ? 'Capturing…' : 'Snapshot URL'}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 cc-card-subtle p-2.5">
            <label className="text-[11px] font-semibold text-[var(--cc-muted)]">
              Upload PDF/HTML evidence:
              <input
                type="file"
                accept=".pdf,.html,.htm,application/pdf,text/html"
                disabled={captureBusy}
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  void handleUploadEvidence(f);
                  e.target.value = '';
                }}
                className="ml-2 text-[11px] font-normal text-[var(--cc-ink)]"
              />
            </label>
            {proposeRawId.trim() && Number(proposeRawId) > 0 && (
              <a
                href={api.getEvidenceDownloadUrl(Number(proposeRawId))}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] font-semibold text-[var(--cc-info)] hover:underline"
              >
                Download evidence #{proposeRawId}
              </a>
            )}
          </div>
          {captureNotice && <StatusBanner tone="ok">{captureNotice}</StatusBanner>}
          <div>
            <label className="block font-semibold text-[var(--cc-muted)] mb-1">Evidence extract *</label>
            <textarea
              rows={4}
              required
              minLength={10}
              value={proposeEvidence}
              onChange={(e) => setProposeEvidence(e.target.value)}
              placeholder="Exact quoted text or table extract supporting this outcome."
              className="w-full p-2.5 cc-input"
            />
          </div>
          <div className="pt-2 border-t cc-divider flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setProposeOpen(false)}
              className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={proposeBusy}
              className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-60 cursor-pointer"
            >
              {proposeBusy ? 'Submitting…' : 'Submit proposal'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

function DeterminationsSplitView({
  api,
  admin,
  canApprove,
  initialMarketId,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  admin: AdminProfile;
  canApprove: boolean;
  initialMarketId: string;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState('proposed');
  const [marketFilter, setMarketFilter] = useState(initialMarketId);
  const [items, setItems] = useState<DeterminationRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<number>>(new Set());

  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const load = useCallback(
    async (cursor?: string, append = false) => {
      if (!append) {
        setLoading(true);
        setError(null);
        setDenied(false);
      }
      try {
        const parsedMid = Number(marketFilter);
        const res = await api.listDeterminations({
          status: statusFilter || undefined,
          market_id: Number.isInteger(parsedMid) && parsedMid > 0 ? parsedMid : undefined,
          limit: 25,
          cursor,
          include_total: !append,
        });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        if (typeof res.page.total === 'number') setTotal(res.page.total);
        setHasMore(res.page.has_more);
        setNextCursor(res.page.next_cursor);
        if (!append) {
          setSelectedId((prev) =>
            prev && res.items.some((r) => r.id === prev) ? prev : (res.items[0]?.id ?? null)
          );
          setCheckedIds(new Set());
        }
      } catch (err) {
        if (isApiStatus(err, 403)) setDenied(true);
        else setError(formatApiError(err));
      } finally {
        setLoading(false);
      }
    },
    [api, statusFilter, marketFilter]
  );

  useEffect(() => {
    load();
  }, [load]);

  const selected = items.find((d) => d.id === selectedId) ?? null;
  const isSelfProposed = selected ? selected.proposer_id === admin.id : false;

  async function handleApproveSingle(d: DeterminationRow) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.approveDetermination(d.market_id, d.id);
      setNotice(
        `Determination #${d.id} approved. Market #${d.market_id} dispute window closes ${formatEpoch(res.dispute_until)}.`
      );
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkApprove() {
    const batch = items
      .filter((d) => checkedIds.has(d.id) && d.status === 'proposed' && d.proposer_id !== admin.id)
      .map((d) => ({ market_id: d.market_id, determination_id: d.id }));
    if (batch.length === 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.approveDeterminationsBulk(batch);
      setNotice(`Approved ${res.approved.length} determination(s).`);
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
      <div className="cc-card p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Determination status filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 px-2.5 cc-input text-[12px]"
          >
            <option value="proposed">Awaiting 2nd review (proposed)</option>
            <option value="approved">Approved (in dispute window)</option>
            <option value="disputed">Disputed</option>
            <option value="rejected">Rejected</option>
            <option value="settled">Settled</option>
            <option value="">All statuses</option>
          </select>
          <input
            type="text"
            value={marketFilter}
            onChange={(e) => setMarketFilter(e.target.value.replace(/[^\d]/g, ''))}
            placeholder="Market ID…"
            className="w-28 h-8 px-2.5 cc-input cc-mono text-[12px]"
          />
        </div>

        <div className="flex items-center gap-2">
          {canApprove && checkedIds.size > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={handleBulkApprove}
              className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
            >
              Bulk approve ({checkedIds.size})
            </button>
          )}
          <button
            type="button"
            onClick={() => load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {denied && (
        <StatusBanner tone="warn">
          Your operator role does not have access to review settlement determinations.
        </StatusBanner>
      )}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}

      <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-5 items-start">
        <section className="cc-card overflow-hidden">
          <div className="px-4 py-2.5 cc-table-head flex items-center justify-between text-[11px] font-semibold">
            <span>Queue ({total ?? items.length})</span>
            <span className="cc-mono">{statusFilter || 'all'}</span>
          </div>
          <div className="divide-y cc-divider max-h-[600px] overflow-y-auto">
            {items.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-[var(--cc-subtle)]">
                {loading ? 'Loading determinations…' : 'No determinations match this filter.'}
              </div>
            ) : (
              items.map((d) => {
                const eligibleForBulk = d.status === 'proposed' && d.proposer_id !== admin.id;
                const active = d.id === selected?.id;
                return (
                  <div
                    key={d.id}
                    onClick={() => setSelectedId(d.id)}
                    className={`px-4 py-3 flex items-start gap-2.5 cursor-pointer cc-transition ${
                      active ? 'bg-[var(--cc-surface-subtle)]' : 'cc-table-row'
                    }`}
                  >
                    {canApprove && eligibleForBulk && (
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={checkedIds.has(d.id)}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() =>
                          setCheckedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(d.id)) next.delete(d.id);
                            else next.add(d.id);
                            return next;
                          })
                        }
                        aria-label={`Select determination #${d.id}`}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] cc-mono">
                        <span className="text-[var(--cc-subtle)]">#{d.id} · M#{d.market_id}</span>
                        <span className={`font-semibold ${statusTextTone(d.status)}`}>
                          {humanizeStatus(d.status)}
                        </span>
                      </div>
                      <div className="mt-1 text-[13px] font-medium text-[var(--cc-ink)] truncate">
                        {d.market_title || `Market #${d.market_id}`}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--cc-subtle)]">
                        Outcome{' '}
                        <span className={`cc-mono font-semibold ${sideTextTone(d.outcome)}`}>
                          {d.outcome.toUpperCase()}
                        </span>{' '}
                        · {d.proposer_name || `Operator #${d.proposer_id}`}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          {hasMore && nextCursor && (
            <div className="p-2.5 border-t cc-divider bg-[var(--cc-surface-subtle)] text-center">
              <button
                type="button"
                onClick={() => load(nextCursor, true)}
                className="h-7 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Load more
              </button>
            </div>
          )}
        </section>

        <section className="cc-card p-5 space-y-5">
          {!selected ? (
            <div className="py-12 text-center text-[13px] text-[var(--cc-subtle)]">
              Select a determination from the queue to inspect evidence and governance checks.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b cc-divider pb-4">
                <div>
                  <div className="text-[11px] cc-mono text-[var(--cc-subtle)] flex flex-wrap gap-2">
                    <span>Determination #{selected.id}</span>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => onNavigate(`/control/markets/${selected.market_id}`)}
                      className="text-[var(--cc-primary)] hover:underline cursor-pointer"
                    >
                      Market #{selected.market_id}
                    </button>
                    <span>·</span>
                    <span className={`font-semibold ${statusTextTone(selected.status)}`}>
                      {humanizeStatus(selected.status)}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-[18px] font-bold text-[var(--cc-ink)]">
                    {selected.market_title || `Market #${selected.market_id}`}
                  </h2>
                </div>

                <div className="text-right">
                  <div className="text-[11px] text-[var(--cc-subtle)]">Proposed outcome</div>
                  <div
                    className={`text-[20px] font-bold cc-mono ${
                      selected.outcome.toLowerCase() === 'void'
                        ? 'text-[var(--cc-critical)]'
                        : sideTextTone(selected.outcome)
                    }`}
                  >
                    {selected.outcome.toUpperCase()}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 cc-card-subtle space-y-2 text-[12px]">
                  <div className="font-semibold text-[var(--cc-ink)]">Maker (Proposer)</div>
                  <div>
                    <span className="text-[var(--cc-subtle)]">Operator:</span>{' '}
                    <span className="font-medium text-[var(--cc-ink)]">
                      {selected.proposer_name || `#${selected.proposer_id}`}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--cc-subtle)]">Proposed:</span>{' '}
                    <span className="cc-mono text-[var(--cc-ink)]">{formatEpoch(selected.proposed_at)}</span>
                  </div>
                  <div>
                    <span className="text-[var(--cc-subtle)]">Observed value:</span>{' '}
                    <span className="cc-mono font-semibold text-[var(--cc-ink)]">
                      {selected.observed_value}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--cc-subtle)]">Source URL:</span>{' '}
                    <span className="cc-mono break-all text-[var(--cc-ink)]">{selected.source_url}</span>
                  </div>
                </div>

                <div className="p-4 cc-card-subtle space-y-2 text-[12px]">
                  <div className="font-semibold text-[var(--cc-ink)] flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-[var(--cc-primary)]" />
                    Checker (Independent Review)
                  </div>
                  <div>
                    <span className="text-[var(--cc-subtle)]">Approver:</span>{' '}
                    <span className="font-medium text-[var(--cc-ink)]">
                      {selected.approver_name || (selected.approver_id ? `#${selected.approver_id}` : 'Pending')}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--cc-subtle)]">Approved:</span>{' '}
                    <span className="cc-mono text-[var(--cc-ink)]">{formatEpoch(selected.approved_at)}</span>
                  </div>
                  <div>
                    <span className="text-[var(--cc-subtle)]">Dispute window ends:</span>{' '}
                    <span className="cc-mono text-[var(--cc-ink)]">{formatEpoch(selected.dispute_until)}</span>
                  </div>
                  <div>
                    <span className="text-[var(--cc-subtle)]">Cross-check:</span>{' '}
                    <span
                      className={`cc-mono font-semibold ${
                        selected.provider_mismatch
                          ? 'text-[var(--cc-critical)]'
                          : 'text-[var(--cc-nominal)]'
                      }`}
                    >
                      {selected.cross_check_status || (selected.provider_mismatch ? 'Mismatch' : 'Verified')}
                    </span>
                  </div>
                </div>
              </div>

              {Boolean(selected.provider_mismatch) && (
                <StatusBanner tone="error">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>
                      Secondary source mismatch flagged. Override reason:{' '}
                      <span className="cc-mono">{selected.mismatch_override_reason || 'None provided'}</span>
                    </span>
                  </div>
                </StatusBanner>
              )}

              <div className="space-y-2 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--cc-ink)]">Evidence snapshot</span>
                  <span className="cc-mono text-[11px] text-[var(--cc-subtle)]">
                    {selected.raw_payload_id ? `Evidence #${selected.raw_payload_id} · ` : ''}
                    {selected.evidence_sha256 ? `SHA-256: ${selected.evidence_sha256.slice(0, 16)}…` : 'No hash recorded'}
                  </span>
                </div>
                <pre className="p-3 cc-card-subtle text-[11px] cc-mono text-[var(--cc-muted)] whitespace-pre-wrap max-h-[200px] overflow-y-auto">
                  {selected.evidence_copy || 'No inline evidence extract recorded.'}
                </pre>
              </div>

              {canApprove && selected.status === 'proposed' && (
                <div className="pt-4 border-t cc-divider flex flex-wrap items-center justify-between gap-3">
                  {isSelfProposed ? (
                    <span className="text-[12px] font-medium text-[var(--cc-warning)]">
                      You proposed this determination — an independent operator must approve or reject.
                    </span>
                  ) : (
                    <span className="text-[12px] text-[var(--cc-muted)]">
                      Dual-control independence and non-participant checks are verified on submission.
                    </span>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || isSelfProposed}
                      onClick={() => {
                        setRejectReason('');
                        setRejectOpen(true);
                      }}
                      className="h-8 px-3 cc-btn-danger text-[12px] disabled:opacity-50 cursor-pointer"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={busy || isSelfProposed}
                      onClick={() => handleApproveSingle(selected)}
                      className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
                    >
                      Approve determination
                    </button>
                  </div>
                </div>
              )}
              {!canApprove && selected.status === 'proposed' && (
                <div className="pt-4 border-t cc-divider text-[12px] text-[var(--cc-subtle)]">
                  Approval or rejection requires an authorized settlement approver role.
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <ModalShell
        open={rejectOpen && Boolean(selected)}
        onClose={() => setRejectOpen(false)}
        title={selected ? `Reject determination #${selected.id}` : 'Reject determination'}
        maxWidthClass="max-w-[440px]"
      >
        {selected && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setRejectOpen(false);
              setBusy(true);
              setError(null);
              try {
                await api.rejectDetermination(selected.market_id, selected.id, rejectReason.trim());
                setNotice(`Determination #${selected.id} rejected.`);
                await load();
                onDataChanged();
              } catch (err) {
                setError(formatApiError(err));
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3"
          >
            <p className="text-[12px] text-[var(--cc-muted)]">
              Provide a mandatory reason (minimum 5 characters). Recorded in the immutable market audit trail.
            </p>
            <textarea
              rows={3}
              required
              minLength={5}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full p-2.5 cc-input text-[12px]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectOpen(false)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-8 px-3 cc-btn-danger text-[12px] cursor-pointer"
              >
                Confirm rejection
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

function DisputesQueueView({
  api,
  canDecideDispute,
  initialMarketId,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  canDecideDispute: boolean;
  initialMarketId: string;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState('open');
  const [rows, setRows] = useState<DisputeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{
    dispute: DisputeRow;
    action: 'dismiss' | 'uphold';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const mid = Number(initialMarketId);
      const res = await api.listDisputes({
        status: statusFilter || undefined,
        market_id: Number.isInteger(mid) && mid > 0 ? mid : undefined,
        limit: 50,
      });
      setRows(res.items);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api, statusFilter, initialMarketId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="cc-card p-3 flex flex-wrap items-center justify-between gap-2">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="open">Open (settlement frozen)</option>
          <option value="upheld">Upheld</option>
          <option value="dismissed">Dismissed</option>
          <option value="">All disputes</option>
        </select>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}

      <section className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 h-9">ID</th>
                <th className="px-4 h-9">Market</th>
                <th className="px-4 h-9">Filed by</th>
                <th className="px-4 h-9">Reason</th>
                <th className="px-4 h-9">Status</th>
                <th className="px-4 h-9">Created</th>
                {canDecideDispute && <th className="px-4 h-9 text-right">Decision</th>}
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    {loading ? 'Loading disputes…' : 'No disputes found for this filter.'}
                  </td>
                </tr>
              ) : (
                rows.map((ds) => (
                  <tr key={ds.id} className="align-top cc-table-row">
                    <td className="px-4 py-3 cc-mono text-[var(--cc-subtle)]">#{ds.id}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/markets/${ds.market_id}`)}
                        className="text-[var(--cc-primary)] hover:underline font-medium cursor-pointer text-left"
                      >
                        #{ds.market_id} {ds.market_title ? `— ${ds.market_title}` : ''}
                      </button>
                      <div className="cc-mono text-[11px] text-[var(--cc-subtle)]">
                        Determination #{ds.determination_id} ({ds.determination_outcome?.toUpperCase() || '—'})
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--cc-muted)]">{ds.user_name || `Account #${ds.user_id}`}</td>
                    <td className="px-4 py-3 text-[var(--cc-ink)] max-w-[300px]">{ds.reason}</td>
                    <td className={`px-4 py-3 cc-mono font-semibold ${statusTextTone(ds.status)}`}>
                      {humanizeStatus(ds.status)}
                    </td>
                    <td className="px-4 py-3 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatEpoch(ds.created)}
                    </td>
                    {canDecideDispute && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {ds.status === 'open' ? (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setReason('');
                                setDecisionTarget({ dispute: ds, action: 'dismiss' });
                              }}
                              className="h-7 px-2.5 cc-btn-secondary text-[11px] cursor-pointer"
                            >
                              Dismiss
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReason('');
                                setDecisionTarget({ dispute: ds, action: 'uphold' });
                              }}
                              className="h-7 px-2.5 cc-btn-danger text-[11px] cursor-pointer"
                            >
                              Uphold
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--cc-subtle)]">
                            {ds.resolved_by_name || 'Resolved'}
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ModalShell
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title={
          decisionTarget
            ? decisionTarget.action === 'uphold'
              ? `Uphold dispute #${decisionTarget.dispute.id}?`
              : `Dismiss dispute #${decisionTarget.dispute.id}?`
            : 'Dispute decision'
        }
        maxWidthClass="max-w-[460px]"
      >
        {decisionTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const { dispute, action } = decisionTarget;
              setDecisionTarget(null);
              setBusy(true);
              setError(null);
              try {
                await api.decideDispute(dispute.market_id, dispute.id, {
                  action,
                  reason: reason.trim(),
                });
                setNotice(
                  `Dispute #${dispute.id} ${
                    action === 'uphold' ? 'upheld (market reopened to closed)' : 'dismissed'
                  }.`
                );
                await load();
                onDataChanged();
              } catch (err) {
                setError(formatApiError(err));
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-3"
          >
            <p className="text-[12px] text-[var(--cc-muted)]">
              {decisionTarget.action === 'uphold'
                ? 'Upholding rejects the determination and returns the contract to closed so a new determination can be proposed.'
                : 'Dismissing closes this dispute. If no other open disputes remain, the determination returns to the settlement window.'}
            </p>
            <textarea
              rows={3}
              required
              minLength={5}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Document decision rationale (minimum 5 characters)…"
              className="w-full p-2.5 cc-input text-[12px]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className={`h-8 px-3 text-[12px] cursor-pointer ${
                  decisionTarget.action === 'uphold' ? 'cc-btn-danger' : 'cc-btn-primary'
                }`}
              >
                Confirm {decisionTarget.action}
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

function OverduePublicationsView({
  api,
  onNavigate,
}: {
  api: ControlApi;
  onNavigate: (path: string) => void;
}) {
  const [data, setData] = useState<PublicationCalendarResponse | null>(null);
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.getPublicationCalendar());
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const calendarRows = (data?.calendar ?? []).filter((m) =>
    onlyOverdue ? m.overdue_publication : true
  );
  const overdueCount = (data?.calendar ?? []).filter((m) => m.overdue_publication).length;
  const frozenRows = data?.frozen_disputes ?? [];

  return (
    <div className="space-y-5">
      <section className="cc-card overflow-hidden">
        <div className="px-4 py-3 cc-card-header flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
              Publication calendar ({calendarRows.length})
              {overdueCount > 0 && (
                <span className="ml-2 text-[12px] font-semibold text-[var(--cc-warning)]">
                  · {overdueCount} overdue
                </span>
              )}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--cc-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={onlyOverdue}
                onChange={(e) => setOnlyOverdue(e.target.checked)}
              />
              Overdue only
            </label>
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 cc-btn-secondary text-[11px] cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
        {error && (
          <div className="m-4">
            <StatusBanner tone="error">{error}</StatusBanner>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 h-9">Market</th>
                <th className="px-4 h-9">Source</th>
                <th className="px-4 h-9">Status</th>
                <th className="px-4 h-9">Expected publication</th>
                <th className="px-4 h-9">Latest determination</th>
                <th className="px-4 h-9">Schedule</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {calendarRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    {loading ? 'Loading publication calendar…' : 'No markets match the selected filter.'}
                  </td>
                </tr>
              ) : (
                calendarRows.map((m) => (
                  <tr key={m.id} className="h-10 cc-table-row">
                    <td className="px-4">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/markets/${m.id}`)}
                        className="text-[var(--cc-ink)] hover:underline font-medium cursor-pointer text-left"
                      >
                        <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{m.id}</span>
                        {m.title}
                      </button>
                    </td>
                    <td className="px-4 text-[var(--cc-muted)]">{formatSourceName(m.source)}</td>
                    <td className={`px-4 font-semibold ${statusTextTone(m.status)}`}>
                      {humanizeStatus(m.status)}
                    </td>
                    <td
                      className={`px-4 cc-mono whitespace-nowrap ${
                        m.overdue_publication
                          ? 'text-[var(--cc-warning)] font-semibold'
                          : 'text-[var(--cc-muted)]'
                      }`}
                    >
                      {formatEpoch(m.expected_publication_at)}
                    </td>
                    <td className="px-4 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatEpoch(m.latest_determination_at)}
                    </td>
                    <td className="px-4 text-[11px] font-semibold">
                      {m.overdue_publication ? (
                        <span className="text-[var(--cc-warning)]">Overdue</span>
                      ) : m.void_due ? (
                        <span className="text-[var(--cc-critical)]">Void due</span>
                      ) : (
                        <span className="text-[var(--cc-nominal)]">On schedule</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="cc-card overflow-hidden">
        <div className="px-4 py-3 cc-card-header flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
            Frozen disputes ({frozenRows.length})
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('/control/resolutions/disputes')}
            className="text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
          >
            Open disputes queue
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 h-9">Market</th>
                <th className="px-4 h-9">Determination</th>
                <th className="px-4 h-9">Outcome</th>
                <th className="px-4 h-9">Dispute deadline</th>
                <th className="px-4 h-9 text-right">Open disputes</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {frozenRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[var(--cc-subtle)]">
                    {loading ? 'Checking frozen disputes…' : 'No frozen disputes past their dispute window.'}
                  </td>
                </tr>
              ) : (
                frozenRows.map((fd) => (
                  <tr key={fd.determination_id} className="h-10 cc-table-row">
                    <td className="px-4">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/markets/${fd.market_id}`)}
                        className="text-[var(--cc-ink)] hover:underline font-medium cursor-pointer text-left"
                      >
                        <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{fd.market_id}</span>
                        {fd.market_title}
                      </button>
                    </td>
                    <td className="px-4 cc-mono text-[var(--cc-subtle)]">#{fd.determination_id}</td>
                    <td className={`px-4 cc-mono font-semibold ${sideTextTone(fd.outcome)}`}>
                      {fd.outcome.toUpperCase()}
                    </td>
                    <td className="px-4 cc-mono text-[var(--cc-critical)] whitespace-nowrap">
                      {formatEpoch(fd.dispute_until)}
                    </td>
                    <td className="px-4 text-right cc-mono font-semibold text-[var(--cc-critical)]">
                      {fd.open_disputes}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function AwaitingResultQueueView({
  api,
  canPropose,
  onEnterResult,
  onNavigate,
}: {
  api: ControlApi;
  canPropose: boolean;
  onEnterResult: (marketId: number) => void;
  onNavigate: (path: string) => void;
}) {
  const [rows, setRows] = useState<AwaitingDeterminationMarketRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listAwaitingDeterminations({ limit: 50, include_total: true });
      setRows(res.items ?? []);
      setTotal(typeof res.page?.total === 'number' ? res.page.total : null);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="cc-card p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] text-[var(--cc-muted)]">
          Closed markets with no proposed or approved determination ({total ?? rows.length}). Submitting a result proposes it for mandatory independent 2nd-admin approval.
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <section className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 h-9">Market</th>
                <th className="px-4 h-9">Category</th>
                <th className="px-4 h-9">Closed</th>
                <th className="px-4 h-9">Due by</th>
                <th className="px-4 h-9 text-right">Positions</th>
                <th className="px-4 h-9 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    {loading ? 'Checking closed markets…' : 'All closed markets currently have an active determination.'}
                  </td>
                </tr>
              ) : (
                rows.map((m) => (
                  <tr key={m.id} className="h-11 cc-table-row">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/markets/${m.id}`)}
                        className="text-[var(--cc-ink)] hover:underline font-medium cursor-pointer text-left"
                      >
                        <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{m.id}</span>
                        {m.title}
                      </button>
                      {m.event_title && (
                        <div className="text-[11px] text-[var(--cc-subtle)] truncate max-w-[380px]">
                          {m.event_title}
                        </div>
                      )}
                    </td>
                    <td className="px-4 text-[var(--cc-muted)]">{m.category}</td>
                    <td className="px-4 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatEpoch(m.closes_at)}
                    </td>
                    <td
                      className={`px-4 cc-mono whitespace-nowrap ${
                        m.overdue ? 'text-[var(--cc-warning)] font-semibold' : 'text-[var(--cc-muted)]'
                      }`}
                    >
                      {m.latest_determination_at ? formatEpoch(m.latest_determination_at) : '—'}
                      {m.overdue ? ' (Overdue)' : ''}
                    </td>
                    <td className="px-4 text-right cc-mono text-[var(--cc-ink)] tabular-nums">
                      {m.active_positions}
                    </td>
                    <td className="px-4 text-right whitespace-nowrap">
                      {canPropose ? (
                        <button
                          type="button"
                          onClick={() => onEnterResult(m.id)}
                          className="h-7 px-2.5 cc-btn-primary text-[11px] cursor-pointer"
                        >
                          Enter result
                        </button>
                      ) : (
                        <span className="text-[11px] text-[var(--cc-subtle)]">Read only</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
