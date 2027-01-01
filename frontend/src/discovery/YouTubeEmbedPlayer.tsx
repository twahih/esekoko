import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ExternalLink, Maximize2, Play, Volume2, VolumeX, WifiOff } from 'lucide-react';
import type { Locale } from '../i18n';
import { formatDurationSeconds, getDiscoveryCopy } from './predictionMath';

export interface YouTubeEmbedPlayerProps {
  videoId?: string | null;
  title: string;
  channelName?: string;
  canonicalUrl: string;
  durationSeconds?: number | null;
  thumbnailUrl?: string | null;
  locale: Locale;
  /** Render the official interactive iframe immediately (default true on Story/Watch). */
  autoEmbed?: boolean;
  /** Whether publisher allows embedding this video. False renders fallback directly. */
  embeddable?: boolean;
  /** Optional start offset in seconds for Watch handoff. */
  startSeconds?: number;
  /** When true, shows tap-to-load poster until user clicks Play. */
  dataSaver?: boolean;
  /** Inline feed card mode: frameless 16:9 slot with Video badge & Watch in full handoff. */
  inlineMode?: boolean;
  /** Controlled active playback state when coordinated by useFeedVideoManager. */
  active?: boolean;
  onActivate?: () => void;
  onPlayClick?: () => void;
  onWatchInFull?: (currentSeconds: number) => void;
  testId?: string;
}

const VALID_YT_ID = /^[A-Za-z0-9_-]{6,20}$/;

const FALLBACK_GRADIENTS = [
  'from-[#163457] via-[#122a47] to-[#0a1829]',
  'from-[#3d1f3e] via-[#2b152c] to-[#170c18]',
  'from-[#0d4a3a] via-[#0a382c] to-[#061f18]',
  'from-[#4a2e14] via-[#34200e] to-[#1b1108]',
];

function pickFallbackGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return FALLBACK_GRADIENTS[Math.abs(hash) % FALLBACK_GRADIENTS.length];
}

/**
 * Official YouTube IFrame Player wrapper.
 * Compliance guardrails:
 * - Zero ad overlays on top of the iframe.
 * - Zero video/audio file downloading or caching.
 * - Preserves YouTube branding and canonical link back to youtube.com.
 * - Gracefully handles non-embeddable videos and YouTube IFrame API errors (100/101/150).
 */
export const YouTubeEmbedPlayer: React.FC<YouTubeEmbedPlayerProps> = ({
  videoId,
  title,
  channelName,
  canonicalUrl,
  durationSeconds,
  thumbnailUrl,
  locale,
  autoEmbed = true,
  embeddable = true,
  startSeconds = 0,
  dataSaver = false,
  inlineMode = false,
  active,
  onActivate,
  onPlayClick,
  onWatchInFull,
  testId = 'youtube-embed-player',
}) => {
  const copy = getDiscoveryCopy(locale);
  const reactId = useId();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const currentTimeRef = useRef<number>(Math.max(0, Math.floor(startSeconds || 0)));

  const safeId = videoId && VALID_YT_ID.test(videoId) ? videoId : null;
  const durationLabel = formatDurationSeconds(durationSeconds);
  const safeStart = Math.max(0, Math.floor(startSeconds || 0));

  const safeOutboundUrl =
    canonicalUrl && /^https?:\/\//i.test(canonicalUrl)
      ? canonicalUrl
      : safeId
        ? `https://www.youtube.com/watch?v=${safeId}${safeStart > 0 ? `&t=${safeStart}s` : ''}`
        : '#';

  const [internalPlaying, setInternalPlaying] = useState(false);
  const [embedError, setEmbedError] = useState(false);
  const [muted, setMuted] = useState(inlineMode);
  const [thumbFailed, setThumbFailed] = useState(false);

  const isControlled = active !== undefined;
  const shouldEmbed = useMemo(() => {
    if (!embeddable || embedError || !safeId) return false;
    if (inlineMode) {
      if (isControlled) return active;
      return internalPlaying;
    }
    if (dataSaver && !internalPlaying && !(isControlled && active)) return false;
    return autoEmbed || internalPlaying || Boolean(isControlled && active);
  }, [embeddable, embedError, safeId, inlineMode, isControlled, active, internalPlaying, dataSaver, autoEmbed]);

  useEffect(() => {
    setEmbedError(false);
  }, [safeId]);

  // Listen to YouTube IFrame postMessage API for error codes (100/101/150) & playback time.
  useEffect(() => {
    if (!shouldEmbed || typeof window === 'undefined') return;
    const handleMessage = (event: MessageEvent) => {
      if (
        typeof event.origin !== 'string' ||
        (!event.origin.includes('youtube.com') && !event.origin.includes('youtube-nocookie.com'))
      ) {
        return;
      }
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) {
        return;
      }
      let payload: Record<string, unknown> | null = null;
      if (typeof event.data === 'string') {
        try {
          payload = JSON.parse(event.data) as Record<string, unknown>;
        } catch {
          return;
        }
      } else if (event.data && typeof event.data === 'object') {
        payload = event.data as Record<string, unknown>;
      }
      if (!payload) return;
      if (payload.event === 'onError') {
        const code = Number(payload.info);
        if (code === 100 || code === 101 || code === 150 || code === 2 || code === 5) {
          setEmbedError(true);
        }
      } else if (payload.event === 'infoDelivery' && payload.info && typeof payload.info === 'object') {
        const info = payload.info as { currentTime?: unknown };
        if (typeof info.currentTime === 'number' && Number.isFinite(info.currentTime)) {
          currentTimeRef.current = Math.max(0, Math.floor(info.currentTime));
        }
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [shouldEmbed]);

  // Ask the YouTube iframe to start sending infoDelivery events once loaded.
  const handleIframeLoad = useCallback(() => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(
        JSON.stringify({ event: 'listening', id: reactId, channel: 'widget' }),
        '*'
      );
    } catch {
      // Ignore cross-origin postMessage restrictions
    }
  }, [reactId]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      try {
        iframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({ event: 'command', func: next ? 'mute' : 'unMute', args: [] }),
          '*'
        );
      } catch {
        // Ignore postMessage failure
      }
      return next;
    });
  }, []);

  const embedSrc = useMemo(() => {
    if (!safeId) return null;
    const qs = new URLSearchParams({
      rel: '0',
      modestbranding: '1',
      playsinline: '1',
      enablejsapi: '1',
    });
    if (safeStart > 0) qs.set('start', String(safeStart));
    if (inlineMode) {
      qs.set('autoplay', '1');
      if (muted) qs.set('mute', '1');
    } else if (internalPlaying && dataSaver) {
      qs.set('autoplay', '1');
    }
    if (typeof window !== 'undefined' && window.location?.origin) {
      qs.set('origin', window.location.origin);
    }
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(safeId)}?${qs.toString()}`;
  }, [safeId, safeStart, inlineMode, muted, internalPlaying, dataSaver]);

  const handleActivate = () => {
    setInternalPlaying(true);
    onActivate?.();
    onPlayClick?.();
  };

  const hasValidThumb = Boolean(
    thumbnailUrl &&
      (/^(https:\/\/|\/api\/discovery\/|data:image\/)/i.test(thumbnailUrl)) &&
      !thumbFailed &&
      !dataSaver
  );
  const gradientClass = pickFallbackGradient(safeId || title);

  const renderUnavailableFallback = () => (
    <div
      className={`flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-br ${gradientClass} px-5 text-center text-white`}
      data-testid={`${testId}-fallback`}
    >
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15">
        <WifiOff className="h-5 w-5" />
      </span>
      <p className="max-w-xs text-sm font-semibold leading-snug text-white/95">
        {copy.cannotEmbed}
      </p>
      {safeOutboundUrl !== '#' && (
        <a
          href={safeOutboundUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/95 px-4 text-xs font-bold text-[#0b1f18] transition-opacity hover:opacity-90"
        >
          <span>{copy.watchOnYoutube}</span>
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      )}
    </div>
  );

  const renderPreviewPoster = () => (
    <button
      type="button"
      onClick={handleActivate}
      aria-label={`${dataSaver ? copy.loadVideo : copy.watch}: ${title}`}
      data-testid={`${testId}-poster`}
      className="group relative flex h-full w-full items-center justify-center overflow-hidden text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-inset"
    >
      {hasValidThumb ? (
        <img
          src={thumbnailUrl!}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setThumbFailed(true)}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
        />
      ) : (
        <div className={`absolute inset-0 h-full w-full bg-gradient-to-br ${gradientClass}`} />
      )}
      <div className="pointer-events-none absolute inset-0 bg-black/15 transition-colors group-hover:bg-black/25" />

      <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-[#09131d]/85 text-white ring-1 ring-white/25 transition-transform group-hover:scale-105">
        <Play className="ml-0.5 h-6 w-6 fill-current" />
      </span>

      <span className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-[#09131d]/85 px-3 py-1 text-[11px] font-bold tracking-[0.01em] text-white">
        {copy.videoBadge}
        {durationLabel && <span className="font-semibold tabular-nums text-white/80">{durationLabel}</span>}
      </span>

      {dataSaver && (
        <span className="pointer-events-none absolute bottom-3 right-3 rounded-full bg-[#09131d]/85 px-2.5 py-1 text-[11px] font-semibold text-white/90">
          {copy.dataSaver}
        </span>
      )}
    </button>
  );

  return (
    <div
      className={
        inlineMode
          ? 'overflow-hidden bg-[#050C09]'
          : 'overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]'
      }
      data-testid={testId}
    >
      <div className="relative aspect-video w-full bg-[#050C09]">
        {!embeddable || embedError || !safeId ? (
          renderUnavailableFallback()
        ) : shouldEmbed && embedSrc ? (
          <iframe
            ref={iframeRef}
            src={embedSrc}
            title={title}
            onLoad={handleIframeLoad}
            className="h-full w-full border-0"
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          />
        ) : (
          renderPreviewPoster()
        )}
      </div>

      {/* Controls bar: kept BELOW the iframe (never overlaid on top of YouTube player chrome) */}
      {inlineMode ? (
        shouldEmbed && safeId && embeddable && !embedError ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={toggleMute}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] px-2.5 font-semibold text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                aria-label={muted ? copy.unmute : copy.mute}
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                <span>{muted ? copy.unmute : copy.mute}</span>
              </button>
              {onWatchInFull && (
                <button
                  type="button"
                  onClick={() => onWatchInFull(currentTimeRef.current)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] px-2.5 font-semibold text-[var(--primary)] hover:bg-[var(--field)]"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span>{copy.watchInFull}</span>
                </button>
              )}
            </div>
            {safeOutboundUrl !== '#' && (
              <a
                href={safeOutboundUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] items-center gap-1 px-2 font-semibold text-[var(--muted)] hover:text-[var(--text)] hover:underline"
              >
                <span>{copy.watchOnYoutube}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        ) : null
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs text-[var(--muted)]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 font-bold text-[var(--text)]">{copy.youtubeBadge}</span>
            {channelName && <span className="truncate">{channelName}</span>}
            {durationLabel && (
              <span className="shrink-0 tabular-nums">· {durationLabel}</span>
            )}
          </div>
          {safeOutboundUrl !== '#' && (
            <a
              href={safeOutboundUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1 font-semibold text-[var(--primary)] hover:underline"
            >
              <span>{copy.watchOnYoutube}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}
    </div>
  );
};
