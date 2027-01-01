import { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, ShieldAlert, X } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  type SearchResultItem,
} from '../controlApi';
import { statusTextTone } from '../format';
import { CONTROL_DOMAINS, searchEntityToControlPath } from '../routes';

interface CommandPaletteProps {
  open: boolean;
  api: ControlApi;
  onClose: () => void;
  onNavigate: (path: string) => void;
}

interface PaletteEntry {
  key: string;
  label: string;
  subtitle: string;
  group: string;
  path: string;
  status?: string | null;
}

const ENTITY_LABELS: Record<string, string> = {
  users: 'Accounts',
  markets: 'Markets',
  orders: 'Orders',
  trades: 'Trades',
  disputes: 'Disputes',
  determinations: 'Determinations',
  ledger: 'Ledger entries',
  payments: 'Payments',
  suggestions: 'Suggestions',
  audit: 'Audit events',
};

export function CommandPalette({
  open,
  api,
  onClose,
  onNavigate,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [excludedTypes, setExcludedTypes] = useState<string[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setResults([]);
    setExcludedTypes([]);
    setTruncated(false);
    setError(null);
    setActiveIndex(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setExcludedTypes([]);
      setTruncated(false);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.search(trimmed, 20, controller.signal);
        setResults(res.items);
        setExcludedTypes(res.excluded_by_permission);
        setTruncated(res.truncated);
        setActiveIndex(0);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(formatApiError(err));
          setResults([]);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, api]);

  const navEntries = useMemo<PaletteEntry[]>(() => {
    const trimmed = query.trim().toLowerCase();
    const items: PaletteEntry[] = [];
    for (const domain of CONTROL_DOMAINS) {
      if (
        !trimmed ||
        domain.label.toLowerCase().includes(trimmed) ||
        domain.description.toLowerCase().includes(trimmed) ||
        domain.id.includes(trimmed)
      ) {
        items.push({
          key: `nav-${domain.id}`,
          label: domain.label,
          subtitle: domain.description,
          group: 'Workspaces',
          path: domain.path,
        });
      }
      for (const sub of domain.subRoutes) {
        if (
          trimmed &&
          sub.path !== domain.path &&
          (sub.label.toLowerCase().includes(trimmed) ||
            sub.path.toLowerCase().includes(trimmed))
        ) {
          items.push({
            key: `sub-${domain.id}-${sub.path}`,
            label: `${domain.label} / ${sub.label}`,
            subtitle: domain.label,
            group: 'Workspaces',
            path: sub.path,
          });
        }
      }
    }
    return items.slice(0, trimmed ? 8 : 11);
  }, [query]);

  const entityEntries = useMemo<PaletteEntry[]>(
    () =>
      results.map((item) => ({
        key: `${item.entity_type}-${item.id}`,
        label: item.label,
        subtitle: `${ENTITY_LABELS[item.entity_type] ?? item.entity_type} · #${item.id}`,
        group: ENTITY_LABELS[item.entity_type] ?? item.entity_type,
        path: searchEntityToControlPath(item.entity_type, item.id),
        status: item.status,
      })),
    [results]
  );

  const allEntries = useMemo(
    () => [...entityEntries, ...navEntries],
    [entityEntries, navEntries]
  );

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (allEntries.length ? (prev + 1) % allEntries.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          allEntries.length ? (prev - 1 + allEntries.length) % allEntries.length : 0
        );
      } else if (e.key === 'Enter' && allEntries[activeIndex]) {
        e.preventDefault();
        onNavigate(allEntries[activeIndex].path);
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, allEntries, activeIndex, onClose, onNavigate]);

  if (!open) return null;

  return (
    <div
      className="cc-glass-backdrop fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Global Control Centre Search"
      onClick={onClose}
    >
      <div
        className="cc-glass-modal w-full max-w-[640px] overflow-hidden rounded-[12px]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Input bar */}
        <div className="flex items-center gap-3 px-4 h-12 cc-card-header">
          <Search className="h-4 w-4 text-[var(--cc-subtle)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search markets, accounts, orders, ledger, or jump to a workspace…"
            className="flex-1 bg-transparent border-0 text-[13px] text-[var(--cc-ink)] placeholder:text-[var(--cc-subtle)] focus:outline-none"
            style={{ backgroundColor: 'transparent' }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[11px] font-medium text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="p-1 text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results body */}
        <div className="max-h-[420px] overflow-y-auto py-2">
          {loading && (
            <div className="px-4 py-3 text-[12px] text-[var(--cc-subtle)]">
              Searching exchange records…
            </div>
          )}

          {error && (
            <div className="mx-3 my-2 px-3 py-2 cc-banner-error text-[12px]">
              {error}
            </div>
          )}

          {!loading && query.trim() && entityEntries.length === 0 && !error && (
            <div className="px-4 py-3 text-[12px] text-[var(--cc-subtle)]">
              No matching records found for{' '}
              <span className="cc-mono text-[var(--cc-ink)]">"{query.trim()}"</span>.
            </div>
          )}

          {allEntries.length === 0 && !loading && (
            <div className="px-4 py-6 text-center text-[12px] text-[var(--cc-subtle)]">
              No matching workspaces or records.
            </div>
          )}

          {allEntries.map((entry, idx) => {
            const prevGroup = idx > 0 ? allEntries[idx - 1].group : null;
            const showHeader = entry.group !== prevGroup;
            const isActive = idx === activeIndex;
            return (
              <div key={entry.key}>
                {showHeader && (
                  <div className="px-4 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--cc-subtle)]">
                    {entry.group}
                  </div>
                )}
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onNavigate(entry.path);
                    onClose();
                  }}
                  className={`w-full px-4 py-2 text-left flex items-center justify-between gap-3 cursor-pointer ${
                    isActive
                      ? 'bg-[var(--cc-surface-subtle)] text-[var(--cc-ink)]'
                      : 'text-[var(--cc-ink)] hover:bg-[var(--cc-surface-hover)]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium truncate">{entry.label}</div>
                    <div className="text-[11px] text-[var(--cc-subtle)] truncate">
                      {entry.subtitle}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {entry.status && (
                      <span className={`text-[11px] cc-mono font-medium ${statusTextTone(entry.status)}`}>
                        {entry.status}
                      </span>
                    )}
                    {isActive && <CornerDownLeft className="h-3.5 w-3.5 text-[var(--cc-primary)]" />}
                  </div>
                </button>
              </div>
            );
          })}
        </div>

        {/* Footer — permission transparency */}
        <div className="px-4 py-2.5 border-t border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--cc-subtle)]">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>Enter Open</span>
            <span>Esc Close</span>
            {truncated && (
              <span className="text-[var(--cc-warning)]">Showing top {results.length} matches</span>
            )}
          </div>
          {excludedTypes.length > 0 && (
            <div className="inline-flex items-center gap-1 text-[var(--cc-warning)]">
              <ShieldAlert className="h-3 w-3 shrink-0" />
              <span>Restricted by role: {excludedTypes.join(', ')}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
