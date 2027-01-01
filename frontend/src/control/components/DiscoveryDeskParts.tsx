import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  Clock,
  Edit3,
  EyeOff,
  GitMerge,
  Link2,
  Lock,
  Newspaper,
  PauseCircle,
  RotateCcw,
  Scissors,
  Sparkles,
  TrendingUp,
  Undo2,
  XCircle,
} from 'lucide-react';
import type { DiscoveryClusterDetailResponse, DiscoveryLinkableMarketRow } from '../controlApi';
import { formatShortEpoch } from '../format';
import { ModalShell } from './ui';

export type RevisionEntry = DiscoveryClusterDetailResponse['revisions'][number];

export function cleanDeskAttribution(raw?: string | null, itemType?: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return 'Editorial';
  if (itemType === 'youtube_video') return s;
  return s
    .split('·')
    .map((p) => p.trim())
    .filter((p) => p && !/^youtube$/i.test(p))
    .join(' · ') || s;
}

export function publisherInitials(name?: string | null): string {
  const cleaned = String(name ?? '')
    .trim()
    .replace(/^(the|le|la|les)\s+/i, '');
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ES';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export function storyLifecycleBadge(status: string): {
  label: string;
  classes: string;
  dot: string;
} {
  switch (status) {
    case 'published':
    case 'approved':
      return {
        label: 'Live',
        classes: 'bg-[var(--cc-accent-bg)] text-[var(--cc-primary)] border-[var(--cc-accent-border)]',
        dot: 'bg-[var(--cc-primary)]',
      };
    case 'retracted':
      return {
        label: 'Retracted',
        classes: 'bg-[var(--cc-critical-bg)] text-[var(--cc-critical)] border-[var(--cc-critical-border)]',
        dot: 'bg-[var(--cc-critical)]',
      };
    case 'rejected':
      return {
        label: 'Rejected',
        classes: 'bg-[var(--cc-critical-bg)] text-[var(--cc-critical)] border-[var(--cc-critical-border)]',
        dot: 'bg-[var(--cc-critical)]',
      };
    case 'conflict':
      return {
        label: 'Conflict',
        classes: 'bg-[var(--cc-warning-bg)] text-[var(--cc-warning)] border-[var(--cc-warning-border)]',
        dot: 'bg-[var(--cc-warning)]',
      };
    case 'hold':
    case 'on_hold':
      return {
        label: 'On Hold',
        classes: 'bg-[var(--cc-warning-bg)] text-[var(--cc-warning)] border-[var(--cc-warning-border)]',
        dot: 'bg-[var(--cc-warning)]',
      };
    default:
      return {
        label: 'Needs Review',
        classes: 'bg-[var(--cc-surface-subtle)] text-[var(--cc-ink)] border-[var(--cc-border)]',
        dot: 'bg-[var(--cc-warning)]',
      };
  }
}

export type GuidedActionKind = 'retract' | 'reject' | 'withdraw_item' | 'withdraw_bulk';

const PRESET_REASONS: Record<GuidedActionKind, string[]> = {
  retract: [
    'Factual error or unverified claim',
    'Unrelated articles grouped together',
    'Outdated or superseded story',
    'Copyright or source takedown',
    'Editorial policy violation',
  ],
  reject: [
    'Duplicate of an existing story',
    'Insufficient or unreliable source',
    'Off-topic for esekoko readers',
    'Incomplete or low-value stub',
    'Editorial policy violation',
  ],
  withdraw_item: [
    'Wrong story — belongs elsewhere',
    'Duplicate of another source',
    'Inaccurate or retracted by publisher',
    'Broken or low-quality content',
  ],
  withdraw_bulk: [
    'Unrelated items grouped incorrectly',
    'Duplicate coverage removed',
    'Source takedown request',
  ],
};

interface GuidedDestructiveDialogProps {
  open: boolean;
  kind: GuidedActionKind;
  subjectTitle: string;
  count?: number;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}

export function GuidedDestructiveDialog({
  open,
  kind,
  subjectTitle,
  count = 1,
  busy = false,
  onClose,
  onConfirm,
}: GuidedDestructiveDialogProps) {
  const [reason, setReason] = useState(PRESET_REASONS[kind][0]);

  const meta =
    kind === 'retract'
      ? {
          title: 'Retract Live Story',
          description:
            'This removes the story immediately from Today, Following, Watch, and Search. All source evidence and revision history stay archived, and you can restore or republish later.',
          confirmLabel: 'Confirm Retraction',
          placeholder: 'Explain why this story is being retracted…',
        }
      : kind === 'reject'
      ? {
          title: 'Reject Story',
          description:
            'This keeps the story out of public feeds and moves it to the Rejected queue with your reason recorded in the editorial journal.',
          confirmLabel: 'Confirm Rejection',
          placeholder: 'Explain why this story is being rejected…',
        }
      : kind === 'withdraw_bulk'
      ? {
          title: `Withdraw ${count} Source${count === 1 ? '' : 's'}`,
          description:
            'Selected items will be hidden from readers and will not be republished automatically on future feed refreshes. You can restore them at any time.',
          confirmLabel: `Withdraw ${count} Source${count === 1 ? '' : 's'}`,
          placeholder: 'Explain why these sources are being withdrawn…',
        }
      : {
          title: 'Withdraw Source Item',
          description:
            'This hides this source from readers and prevents feed refreshes from re-adding it. You can restore it later from the Sources tab.',
          confirmLabel: 'Withdraw Source',
          placeholder: 'Explain why this source is being withdrawn…',
        };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = reason.trim();
    if (!cleaned) return;
    void onConfirm(cleaned);
  };

  return (
    <ModalShell open={open} title={meta.title} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-[10px] border border-[var(--cc-critical-border)] bg-[var(--cc-critical-bg)] p-3 flex items-start gap-2.5">
          <AlertTriangle className="h-4 w-4 text-[var(--cc-critical)] shrink-0 mt-0.5" />
          <div className="space-y-1 text-[12px]">
            <div className="font-semibold text-[var(--cc-ink)] line-clamp-2">{subjectTitle}</div>
            <p className="text-[var(--cc-muted)] leading-relaxed">{meta.description}</p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Choose a reason
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PRESET_REASONS[kind].map((preset) => {
              const selected = reason.trim() === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReason(preset)}
                  className={`px-2.5 py-1.5 rounded-[8px] text-[11.5px] font-medium border cursor-pointer cc-transition ${
                    selected
                      ? 'border-[var(--cc-critical)] bg-[var(--cc-critical-bg)] text-[var(--cc-critical)] font-semibold'
                      : 'border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] text-[var(--cc-muted)] hover:text-[var(--cc-ink)]'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-[11.5px] font-semibold text-[var(--cc-ink)]">
            Journal note (recorded in Activity History)
          </span>
          <textarea
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={meta.placeholder}
            required
            className="w-full p-2.5 cc-input text-[12.5px]"
          />
        </label>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="h-9 px-3.5 cc-btn-secondary text-[12px] cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || !reason.trim()}
            data-testid="confirm-destructive-action"
            className="h-9 px-4 cc-btn-danger text-[12px] font-semibold cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Working…' : meta.confirmLabel}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface StoryCardLivePreviewProps {
  lang: 'en' | 'fr' | 'rw';
  headline: string;
  summary: string;
  category: string;
  publisherName: string;
  sourceCount: number;
  summaryOrigin?: string | null;
  previewImageUrl?: string | null;
  linkedMarket?: DiscoveryLinkableMarketRow | null;
  linkedMarketLabel?: string | null;
}

export function StoryCardLivePreview({
  lang,
  headline,
  summary,
  category,
  publisherName,
  sourceCount,
  summaryOrigin,
  previewImageUrl,
  linkedMarket,
  linkedMarketLabel,
}: StoryCardLivePreviewProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
          Reader Card Preview ({lang.toUpperCase()})
        </span>
        <span className="text-[var(--cc-muted)]">
          {sourceCount > 1 ? `Swipeable · ${sourceCount} sources` : 'Single article'}
        </span>
      </div>

      <div className="overflow-hidden rounded-[12px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)]">
        <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-[var(--cc-border)]/70">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-6 w-6 rounded-full bg-[var(--cc-accent-bg)] border border-[var(--cc-accent-border)] text-[var(--cc-primary)] text-[10px] font-bold flex items-center justify-center shrink-0">
              {publisherInitials(publisherName)}
            </span>
            <div className="min-w-0">
              <div className="text-[11.5px] font-bold text-[var(--cc-ink)] truncate">
                {publisherName}
              </div>
              <div className="text-[10px] text-[var(--cc-muted)] truncate">
                {category || 'Uncategorised'} · {lang.toUpperCase()}
                {sourceCount > 1 ? ` · ${sourceCount} sources` : ''}
              </div>
            </div>
          </div>
          {sourceCount > 1 && (
            <span className="text-[10px] font-bold cc-mono px-1.5 py-0.5 rounded-full bg-black/50 text-white shrink-0">
              1 / {sourceCount}
            </span>
          )}
        </div>

        {previewImageUrl && !imgFailed ? (
          <div className="aspect-video w-full bg-[var(--cc-surface)] overflow-hidden">
            <img
              src={previewImageUrl}
              alt={headline || 'Preview'}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          </div>
        ) : (
          <div className="aspect-video w-full bg-gradient-to-br from-[#0d3b2d] to-[#071f18] flex flex-col items-center justify-center gap-1.5 px-4 text-center">
            <Newspaper className="h-5 w-5 text-[#2EE6A6]" />
            <span className="text-[11px] font-bold text-white/90">{publisherName}</span>
            <span className="text-[10px] text-white/60">{category || 'News'}</span>
          </div>
        )}

        <div className="p-3 space-y-1.5">
          <div className="text-[14px] font-extrabold leading-snug text-[var(--cc-ink)] line-clamp-2">
            {headline.trim() || 'Add a headline to preview…'}
          </div>
          <p className="text-[11.5px] leading-relaxed text-[var(--cc-muted)] line-clamp-2">
            {summary.trim() || 'Add a short summary readers will see below the headline.'}
          </p>
          {summaryOrigin === 'ai_assisted' && (
            <div className="text-[10px] font-semibold text-[var(--cc-primary)]">
              Summary assisted · Source verified
            </div>
          )}

          {sourceCount > 1 && (
            <div className="flex items-center justify-center gap-1 pt-1">
              <span className="h-1 w-3.5 rounded-full bg-[var(--cc-primary)]" />
              {Array.from({ length: Math.min(sourceCount - 1, 4) }).map((_, i) => (
                <span key={i} className="h-1 w-1 rounded-full bg-[var(--cc-muted)]/40" />
              ))}
            </div>
          )}

          {(linkedMarketLabel || linkedMarket) && (
            <div className="pt-2 mt-1 border-t border-[var(--cc-border)] space-y-1">
              <div className="text-[10.5px] font-bold text-[var(--cc-ink)] flex items-center gap-1">
                <TrendingUp className="h-3 w-3 text-[var(--cc-primary)]" />
                <span>Attached market card</span>
              </div>
              <div className="rounded-full bg-[var(--cc-surface)] border border-[var(--cc-border)] px-3 py-1.5 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[var(--cc-ink)] truncate pr-2">
                  {linkedMarketLabel || linkedMarket?.title}
                </span>
                <span className="text-[10px] font-semibold text-[var(--cc-primary)] shrink-0">
                  Live odds
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

type JournalFilter = 'all' | 'decisions' | 'edits' | 'sources' | 'links';

function classifyRevision(action: string): {
  group: Exclude<JournalFilter, 'all'>;
  label: string;
  tone: string;
  Icon: typeof Clock;
} {
  const a = action.toLowerCase();
  if (a.includes('link') || a.includes('market') || a.includes('escalat')) {
    const label = a.includes('approve')
      ? 'Approved link'
      : a.includes('reject')
      ? 'Rejected link'
      : a.includes('create') || a.includes('attach')
      ? 'Attached link'
      : a.includes('escalat')
      ? 'Escalated market opportunity'
      : action.replace(/_/g, ' ');
    return {
      group: 'links',
      label,
      tone: a.includes('reject')
        ? 'text-[var(--cc-critical)] bg-[var(--cc-critical-bg)] border-[var(--cc-critical-border)]'
        : 'text-[var(--cc-primary)] bg-[var(--cc-accent-bg)] border-[var(--cc-accent-border)]',
      Icon: Link2,
    };
  }
  if (a.includes('approve') || a.includes('publish')) {
    return { group: 'decisions', label: 'Published story', tone: 'text-[var(--cc-primary)] bg-[var(--cc-accent-bg)] border-[var(--cc-accent-border)]', Icon: CheckCircle2 };
  }
  if (a.includes('retract')) {
    return { group: 'decisions', label: 'Retracted story', tone: 'text-[var(--cc-critical)] bg-[var(--cc-critical-bg)] border-[var(--cc-critical-border)]', Icon: RotateCcw };
  }
  if (a.includes('reject')) {
    return { group: 'decisions', label: 'Rejected story', tone: 'text-[var(--cc-critical)] bg-[var(--cc-critical-bg)] border-[var(--cc-critical-border)]', Icon: XCircle };
  }
  if (a.includes('hold')) {
    return { group: 'decisions', label: 'Placed on hold', tone: 'text-[var(--cc-warning)] bg-[var(--cc-warning-bg)] border-[var(--cc-warning-border)]', Icon: PauseCircle };
  }
  if (a.includes('withdraw')) {
    return { group: 'sources', label: 'Withdrew source', tone: 'text-[var(--cc-warning)] bg-[var(--cc-warning-bg)] border-[var(--cc-warning-border)]', Icon: EyeOff };
  }
  if (a.includes('restore')) {
    return { group: 'sources', label: 'Restored source', tone: 'text-[var(--cc-primary)] bg-[var(--cc-accent-bg)] border-[var(--cc-accent-border)]', Icon: ArchiveRestore };
  }
  if (a.includes('split')) {
    return { group: 'sources', label: 'Split source into new story', tone: 'text-[var(--cc-info)] bg-[var(--cc-info-bg)] border-[var(--cc-info-border)]', Icon: Scissors };
  }
  if (a.includes('merge')) {
    return { group: 'sources', label: 'Merged story cluster', tone: 'text-[var(--cc-info)] bg-[var(--cc-info-bg)] border-[var(--cc-info-border)]', Icon: GitMerge };
  }
  if (a.includes('lock')) {
    return { group: 'sources', label: 'Updated source lock', tone: 'text-[var(--cc-info)] bg-[var(--cc-info-bg)] border-[var(--cc-info-border)]', Icon: Lock };
  }
  if (a.includes('revert')) {
    return { group: 'edits', label: 'Reverted to source excerpt', tone: 'text-[var(--cc-warning)] bg-[var(--cc-warning-bg)] border-[var(--cc-warning-border)]', Icon: Undo2 };
  }
  if (a.includes('ai') || a.includes('draft')) {
    return { group: 'edits', label: 'AI draft update', tone: 'text-[var(--cc-primary)] bg-[var(--cc-accent-bg)] border-[var(--cc-accent-border)]', Icon: Sparkles };
  }
  return { group: 'edits', label: action.replace(/_/g, ' '), tone: 'text-[var(--cc-ink)] bg-[var(--cc-surface-subtle)] border-[var(--cc-border)]', Icon: Edit3 };
}

export function EditorialJournalTimeline({ revisions }: { revisions: RevisionEntry[] }) {
  const [filter, setFilter] = useState<JournalFilter>('all');

  const filtered = revisions.filter((rev) => {
    if (filter === 'all') return true;
    return classifyRevision(rev.action).group === filter;
  });

  const filters: Array<{ id: JournalFilter; label: string }> = [
    { id: 'all', label: `All (${revisions.length})` },
    { id: 'decisions', label: 'Decisions' },
    { id: 'edits', label: 'Edits' },
    { id: 'sources', label: 'Sources' },
    { id: 'links', label: 'Links' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[13px] font-bold text-[var(--cc-ink)]">Editorial Journal</h3>
          <p className="text-[11.5px] text-[var(--cc-muted)]">
            Complete history of who published, edited, split, linked, or retracted this story.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`h-7 px-2.5 rounded-[6px] text-[11px] font-medium cursor-pointer cc-transition ${
                filter === f.id ? 'cc-tab-active' : 'cc-tab-idle'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[10px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] p-6 text-center text-[12px] text-[var(--cc-muted)]">
          No journal entries match this filter yet.
        </div>
      ) : (
        <ol className="relative space-y-0 border-l border-[var(--cc-border)] ml-3.5 pl-5">
          {filtered.map((rev) => {
            const meta = classifyRevision(rev.action);
            const Icon = meta.Icon;
            const actor = rev.actor_name || (rev.actor_type === 'system' ? 'Automated system' : rev.actor_type);
            return (
              <li key={rev.id} className="relative pb-4 last:pb-1">
                <span
                  className={`absolute -left-[31px] top-0.5 flex h-5.5 w-5.5 items-center justify-center rounded-full border ${meta.tone}`}
                >
                  <Icon className="h-3 w-3" />
                </span>
                <div className="rounded-[10px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] px-3.5 py-2.5 space-y-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="text-[12.5px] text-[var(--cc-ink)]">
                      <span className="font-bold">{actor}</span>{' '}
                      <span className="text-[var(--cc-muted)]">·</span>{' '}
                      <span className="font-medium capitalize">{meta.label}</span>
                    </div>
                    <span className="text-[11px] cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatShortEpoch(rev.created_at)}
                    </span>
                  </div>
                  {rev.reason && (
                    <p className="text-[11.5px] text-[var(--cc-muted)] leading-relaxed">
                      “{rev.reason}”
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
