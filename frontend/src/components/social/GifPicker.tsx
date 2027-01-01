import React, { useEffect, useState } from 'react';
import { Link2, Search, X } from 'lucide-react';
import type { SocialGifItem } from '../../social/socialTypes';
import { buildDirectGifItem, searchLocalGifs } from '../../social/gifCatalog';

interface GifPickerProps {
  onSelect: (gif: SocialGifItem) => void;
  onClose: () => void;
  searchEndpoint?: (query: string) => Promise<SocialGifItem[]>;
}

export const GifPicker: React.FC<GifPickerProps> = ({ onSelect, onClose, searchEndpoint }) => {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<SocialGifItem[]>(() => searchLocalGifs('', 12));
  const [loading, setLoading] = useState(false);
  const [urlMode, setUrlMode] = useState(false);
  const [directUrl, setDirectUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (searchEndpoint) {
        setLoading(true);
        void searchEndpoint(query)
          .then((res) => {
            if (active) setItems(res);
          })
          .catch(() => {
            if (active) setItems(searchLocalGifs(query, 12));
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      } else {
        setItems(searchLocalGifs(query, 12));
      }
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, searchEndpoint]);

  const handleAttachUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const item = buildDirectGifItem(directUrl);
    if (!item) {
      setUrlError('Use a valid HTTPS URL from KLIPY, Tenor, or Giphy.');
      return;
    }
    setUrlError(null);
    onSelect(item);
  };

  return (
    <div
      className="glass-popover w-full max-w-[360px] rounded-[12px] p-3"
      role="dialog"
      aria-label="Choose a GIF"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="text-xs font-extrabold uppercase tracking-wide text-[var(--muted)]">
          GIFs
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setUrlMode((v) => !v);
              setUrlError(null);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted)] hover:text-[var(--text)]"
          >
            <Link2 className="h-3 w-3" />
            <span>{urlMode ? 'Browse' : 'Paste URL'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close GIF picker"
            className="rounded-full p-1 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {urlMode ? (
        <form onSubmit={handleAttachUrl} className="space-y-2 py-1">
          <input
            type="url"
            value={directUrl}
            onChange={(e) => setDirectUrl(e.target.value)}
            placeholder="https://media.tenor.com/... or media.giphy.com/..."
            className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
            autoFocus
          />
          {urlError && <div className="text-[11px] font-semibold text-[#EF4444]">{urlError}</div>}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-[var(--muted)]">
              Allowed: KLIPY, Tenor, Giphy
            </span>
            <button
              type="submit"
              className="h-7 rounded-full bg-[var(--primary)] px-3 text-[11px] font-extrabold text-[var(--on-primary)]"
            >
              Attach GIF
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="relative mb-2.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search reactions..."
              className="h-8 w-full rounded-full border border-[var(--line)] bg-[var(--field)] pl-8 pr-3 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              autoFocus
            />
          </div>
          {loading ? (
            <div className="py-6 text-center text-xs text-[var(--muted)]">Loading GIFs…</div>
          ) : items.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--muted)]">No matching GIFs found.</div>
          ) : (
            <div className="grid max-h-[240px] grid-cols-2 gap-2 overflow-y-auto pr-0.5">
              {items.map((gif) => (
                <button
                  key={gif.id}
                  type="button"
                  onClick={() => onSelect(gif)}
                  className="group overflow-hidden rounded-[8px] border border-[var(--line)] bg-[var(--bg)] text-left transition-colors hover:border-[var(--primary)]"
                  title={gif.title}
                >
                  <img
                    src={gif.previewUrl}
                    alt={gif.title}
                    className="aspect-video w-full object-cover transition-transform group-hover:scale-[1.03]"
                  />
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
