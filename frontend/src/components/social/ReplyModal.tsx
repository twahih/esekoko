import React, { useEffect, useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import type { SocialGifItem, SocialPost } from '../../social/socialTypes';
import { SOCIAL_MAX_POST_LEN } from '../../social/socialTypes';
import { formatRelativeTime } from '../../social/socialStore';
import { GifPicker } from './GifPicker';

interface ReplyModalProps {
  open: boolean;
  parentPost: SocialPost | null;
  targetTitle: string;
  targetBadgeLabel?: string;
  onSubmit: (body: string, gif: SocialGifItem | null) => Promise<boolean>;
  onClose: () => void;
  searchGifs?: (query: string) => Promise<SocialGifItem[]>;
}

/** Matches Screenshot 4 (Reply modal with back arrow, market context, parent preview, GIF, 800 left). */
export const ReplyModal: React.FC<ReplyModalProps> = ({
  open,
  parentPost,
  targetTitle,
  targetBadgeLabel,
  onSubmit,
  onClose,
  searchGifs,
}) => {
  const [body, setBody] = useState('');
  const [selectedGif, setSelectedGif] = useState<SocialGifItem | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setBody('');
      setSelectedGif(null);
      setGifOpen(false);
    }
  }, [open, parentPost?.id]);

  if (!open || !parentPost) return null;

  const remaining = SOCIAL_MAX_POST_LEN - body.length;
  const canSubmit = (body.trim().length > 0 || Boolean(selectedGif)) && remaining >= 0 && !submitting;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    const ok = await onSubmit(body, selectedGif);
    setSubmitting(false);
    if (ok) onClose();
  };

  return (
    <div
      className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Reply to comment"
      onClick={onClose}
    >
      <div
        className="glass-modal relative w-full max-w-[460px] rounded-[20px] p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="rounded-full p-1 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        </div>

        {/* Market context */}
        <div className="mb-4 flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#00A870]/15 text-xs font-extrabold text-[#00875F] dark:text-[#2EE6A6]">
            {targetTitle.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="truncate text-xs font-extrabold text-[#00875F] dark:text-[#2EE6A6]">
              {targetTitle}
            </div>
            {targetBadgeLabel && (
              <div className="text-[11px] font-bold text-[#00875F]/90 dark:text-[#2EE6A6]/90">
                {targetBadgeLabel}
              </div>
            )}
          </div>
        </div>

        {/* Parent comment */}
        <div className="mb-4 flex gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold text-[var(--text)]">
            {parentPost.authorHandle.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-extrabold text-[var(--text)]">{parentPost.authorHandle}</span>
              <span className="text-[var(--muted)]">{formatRelativeTime(parentPost.createdAt)}</span>
            </div>
            <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--text)]/90">
              {parentPost.body}
            </p>
            <div className="text-[11px] text-[var(--muted)]">
              Replying to{' '}
              <span className="font-bold text-[#00875F] dark:text-[#2EE6A6]">
                @{parentPost.authorHandle}
              </span>
            </div>
          </div>
        </div>

        <div className="my-3 h-px bg-[var(--line)]" />

        <form onSubmit={(e) => void handleSend(e)} className="space-y-3">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value.slice(0, SOCIAL_MAX_POST_LEN))}
            placeholder="Post your reply"
            rows={3}
            className="w-full resize-none bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
            autoFocus
          />

          {selectedGif && (
            <div className="relative inline-block overflow-hidden rounded-[10px] border border-[var(--line)]">
              <img src={selectedGif.previewUrl} alt={selectedGif.title} className="h-24 w-auto object-cover" />
              <button
                type="button"
                onClick={() => setSelectedGif(null)}
                aria-label="Remove GIF"
                className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1 text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          {gifOpen && (
            <div className="pt-1">
              <GifPicker
                searchEndpoint={searchGifs}
                onSelect={(gif) => {
                  setSelectedGif(gif);
                  setGifOpen(false);
                }}
                onClose={() => setGifOpen(false)}
              />
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setGifOpen((v) => !v)}
              className="px-2 py-1 text-[11px] font-extrabold text-[var(--muted)] hover:text-[var(--text)]"
            >
              GIF
            </button>
            <div className="flex items-center gap-3">
              <span className="text-[11px] tabular-nums text-[var(--muted)]">{remaining} left</span>
              <button
                type="submit"
                disabled={!canSubmit}
                className="h-8 rounded-full bg-[var(--field)] px-4 text-xs font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--primary)] hover:text-[var(--on-primary)] disabled:opacity-45"
              >
                {submitting ? 'Sending…' : 'Reply'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
