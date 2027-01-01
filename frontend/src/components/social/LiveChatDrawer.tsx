import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, ArrowUp, BarChart2, Share2, Smile, X } from 'lucide-react';
import type {
  AttachablePositionOption,
  SocialChatMessage,
  SocialGifItem,
  SocialTargetType,
} from '../../social/socialTypes';
import { SOCIAL_MAX_CHAT_LEN } from '../../social/socialTypes';
import { formatRelativeTime } from '../../social/socialStore';
import { GifPicker } from './GifPicker';
import { PositionBadgeButton } from './PositionEmbedCard';

const QUICK_EMOJIS = ['🔥', '🚀', '💎', '😂', '👏', '🏀', '⚽', '🙏', '📈', '📉', '😅', '💪'];

interface LiveChatDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  targetType: SocialTargetType;
  targetId: string;
  messages: SocialChatMessage[];
  membersCount: number;
  positions: AttachablePositionOption[];
  onSend: (input: {
    scopeType: SocialTargetType;
    scopeId: string;
    body: string;
    gif: SocialGifItem | null;
    attachMarketIds: string[];
  }) => Promise<boolean>;
  onSwitchRoom?: (scopeType: SocialTargetType, scopeId: string) => void;
  onShare?: () => void;
  onOpenProfile?: (userId: string, handle: string) => void;
  onOpenPosition?: (marketId: string, label?: string, authorId?: string, authorHandle?: string) => void;
  searchGifs?: (query: string) => Promise<SocialGifItem[]>;
}

/** Matches Screenshot 6 (Live chat popover/drawer with red dot, member count, Rooms switcher, GIF & emoji). */
export const LiveChatDrawer: React.FC<LiveChatDrawerProps> = ({
  open,
  onClose,
  title,
  targetType,
  targetId,
  messages,
  membersCount,
  positions,
  onSend,
  onSwitchRoom,
  onShare,
  onOpenProfile,
  onOpenPosition,
  searchGifs,
}) => {
  const [draft, setDraft] = useState('');
  const [room, setRoom] = useState<'event' | 'global'>('event');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [gifOpen, setGifOpen] = useState(false);
  const [selectedGif, setSelectedGif] = useState<SocialGifItem | null>(null);
  const [attachPos, setAttachPos] = useState(false);
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  }, [open, messages.length]);

  if (!open) return null;

  const activeScopeType: SocialTargetType = room === 'global' ? 'global' : targetType;
  const activeScopeId = room === 'global' ? 'global' : targetId;
  const attachMarketIds =
    attachPos && positions.length > 0 ? [positions[0].marketId] : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!draft.trim() && !selectedGif) || sending) return;
    setSending(true);
    const ok = await onSend({
      scopeType: activeScopeType,
      scopeId: activeScopeId,
      body: draft,
      gif: selectedGif,
      attachMarketIds,
    });
    setSending(false);
    if (ok) {
      setDraft('');
      setSelectedGif(null);
      setAttachPos(false);
      setEmojiOpen(false);
      setGifOpen(false);
    }
  };

  return (
    <div
      className="glass-drawer fixed bottom-4 right-4 z-50 flex h-[540px] max-h-[82vh] w-[calc(100vw-2rem)] max-w-[380px] flex-col overflow-hidden rounded-[20px] border"
      role="dialog"
      aria-label="Live chat"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
            <span className="text-sm font-extrabold text-[var(--text)]">Live chat</span>
          </div>
          <div className="truncate text-[11px] text-[var(--muted)] tabular-nums">
            {membersCount} members · {room === 'global' ? 'All markets' : title}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              const next = room === 'event' ? 'global' : 'event';
              setRoom(next);
              onSwitchRoom?.(next === 'global' ? 'global' : targetType, next === 'global' ? 'global' : targetId);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] px-2.5 py-1 text-[11px] font-bold text-[var(--text)] hover:bg-[var(--field)]"
          >
            <ArrowLeftRight className="h-3 w-3" />
            <span>Rooms</span>
          </button>
          {onShare && (
            <button
              type="button"
              onClick={onShare}
              aria-label="Share chat"
              className="rounded-full p-1.5 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <Share2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close live chat"
            className="rounded-full p-1.5 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-[var(--muted)]">
            No messages in this room yet. Say hello!
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="flex items-start gap-2.5">
              <button
                type="button"
                onClick={() => onOpenProfile?.(m.authorId, m.authorHandle)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold text-[var(--text)] hover:opacity-80"
              >
                {m.authorHandle.slice(0, 2).toUpperCase()}
              </button>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(m.authorId, m.authorHandle)}
                    className="font-extrabold text-[var(--text)] hover:underline"
                  >
                    {m.authorHandle}
                  </button>
                  <span className="text-[var(--muted)]">{formatRelativeTime(m.createdAt)}</span>
                  {m.positions.map((pos) => (
                    <PositionBadgeButton
                      key={`${m.id}-${pos.marketId}-${pos.label}`}
                      badge={pos}
                      compact
                      onClick={(b) => {
                        if (onOpenPosition) onOpenPosition(b.marketId, b.label, m.authorId, m.authorHandle);
                        else onOpenProfile?.(m.authorId, m.authorHandle);
                      }}
                    />
                  ))}
                </div>
                {m.body && (
                  <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--text)]/90">
                    {m.body}
                  </p>
                )}
                {m.gifUrl && (
                  <img
                    src={m.gifUrl}
                    alt={m.gifTitle ?? 'GIF'}
                    className="mt-1 max-h-28 rounded-[8px] border border-[var(--line)] object-cover"
                  />
                )}
              </div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {/* Overlays */}
      {gifOpen && (
        <div className="border-t border-[var(--line)] bg-[var(--surface)] p-2">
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

      {emojiOpen && (
        <div className="flex flex-wrap gap-1.5 border-t border-[var(--line)] px-3 py-2">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => setDraft((prev) => `${prev}${emoji}`.slice(0, SOCIAL_MAX_CHAT_LEN))}
              className="rounded-md p-1 text-base hover:bg-[var(--field)]"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {selectedGif && (
        <div className="flex items-center justify-between border-t border-[var(--line)] px-3 py-1.5">
          <span className="truncate text-[11px] font-bold text-[var(--primary)]">
            GIF attached: {selectedGif.title}
          </span>
          <button
            type="button"
            onClick={() => setSelectedGif(null)}
            className="text-[var(--muted)] hover:text-[var(--text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Composer */}
      <form onSubmit={(e) => void handleSubmit(e)} className="border-t border-[var(--line)] p-3">
        <div className="flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--field)]/60 px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setAttachPos((v) => !v)}
            disabled={positions.length === 0}
            title={positions.length > 0 ? 'Attach position badge' : 'No positions to attach'}
            className={`rounded-full p-1 transition-colors ${
              attachPos
                ? 'bg-[#00A870]/20 text-[#2EE6A6]'
                : 'text-[var(--muted)] hover:text-[var(--text)] disabled:opacity-40'
            }`}
          >
            <BarChart2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setEmojiOpen((v) => !v);
              setGifOpen(false);
            }}
            aria-label="Emoji"
            className="rounded-full p-1 text-[var(--muted)] hover:text-[var(--text)]"
          >
            <Smile className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setGifOpen((v) => !v);
              setEmojiOpen(false);
            }}
            className="px-1 text-[10px] font-extrabold text-[var(--muted)] hover:text-[var(--text)]"
          >
            GIF
          </button>
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, SOCIAL_MAX_CHAT_LEN))}
            placeholder="What's on your mind?"
            className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={(!draft.trim() && !selectedGif) || sending}
            aria-label="Send message"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--text)] text-[var(--bg)] transition-opacity disabled:opacity-35"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
};
