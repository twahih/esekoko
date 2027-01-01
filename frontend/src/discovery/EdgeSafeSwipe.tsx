import React, { useRef, useState } from 'react';

export interface EdgeSafeSwipeProps {
  enabled?: boolean;
  edgeExclusionPx?: number;
  thresholdPx?: number;
  leftHintLabel?: string;
  rightHintLabel?: string;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  className?: string;
  children: React.ReactNode;
}

function isInsideNestedScroller(target: EventTarget | null): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el) {
    if (el.dataset.swipeIgnore === 'true') return true;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'IFRAME') {
      return true;
    }
    const overflowX =
      typeof window !== 'undefined' ? window.getComputedStyle(el).overflowX : '';
    if ((overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 4) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Mobile horizontal swipe container implementing connected surface transitions:
 * - Excludes touches starting within 24px of left/right viewport edges (protects iOS Back).
 * - Locks out immediately on vertical/diagonal scroll so vertical scrolling never triggers nav.
 * - Ignores nested horizontal carousels/strips, video iframes, and form controls.
 * - Provides smooth compositor-only drag feedback + directional edge peek when reduced motion is off.
 */
export const EdgeSafeSwipe: React.FC<EdgeSafeSwipeProps> = ({
  enabled = true,
  edgeExclusionPx = 24,
  thresholdPx = 72,
  leftHintLabel,
  rightHintLabel,
  onSwipeLeft,
  onSwipeRight,
  className = '',
  children,
}) => {
  const startRef = useRef<{ x: number; y: number; active: boolean; lockedHorizontal: boolean } | null>(
    null
  );
  const [dragOffset, setDragOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const resetGesture = () => {
    startRef.current = null;
    setIsDragging(false);
    setDragOffset(0);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!enabled || e.touches.length !== 1) {
      resetGesture();
      return;
    }
    const touch = e.touches[0];
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    if (touch.clientX < edgeExclusionPx || touch.clientX > vw - edgeExclusionPx) {
      resetGesture();
      return;
    }
    if (isInsideNestedScroller(e.target)) {
      resetGesture();
      return;
    }
    startRef.current = { x: touch.clientX, y: touch.clientY, active: true, lockedHorizontal: false };
    setIsDragging(false);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = startRef.current;
    if (!start || !start.active || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;

    if (!start.lockedHorizontal) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx) * 0.95) {
        resetGesture();
        return;
      }
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        // Check if requested swipe direction actually has a handler
        if ((dx < 0 && !onSwipeLeft) || (dx > 0 && !onSwipeRight)) {
          resetGesture();
          return;
        }
        start.lockedHorizontal = true;
      }
    }

    if (start.lockedHorizontal && !prefersReducedMotion()) {
      setIsDragging(true);
      const damped = dx * 0.42;
      const clamped = Math.max(-108, Math.min(108, damped));
      setDragOffset(clamped);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = startRef.current;
    setIsDragging(false);
    setDragOffset(0);
    startRef.current = null;

    if (!start || !start.active || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dy) > Math.abs(dx) * 0.7) return;
    if (dx <= -thresholdPx) {
      onSwipeLeft?.();
    } else if (dx >= thresholdPx) {
      onSwipeRight?.();
    }
  };

  const hintProgress = Math.min(1, Math.abs(dragOffset) / 56);

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={resetGesture}
      data-edge-safe-swipe="true"
      data-edge-exclusion={String(edgeExclusionPx)}
      style={
        dragOffset !== 0 || !isDragging
          ? {
              transform: dragOffset !== 0 ? `translate3d(${dragOffset}px, 0, 0)` : undefined,
              transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            }
          : undefined
      }
      className={`relative ${className}`}
    >
      {dragOffset > 16 && rightHintLabel && (
        <div
          aria-hidden="true"
          style={{ opacity: hintProgress }}
          className="pointer-events-none fixed left-3 top-1/2 z-50 -translate-y-1/2 rounded-full border border-[var(--primary)]/40 bg-[var(--surface)] px-3 py-1.5 text-xs font-extrabold text-[var(--primary)] shadow-md"
        >
          ← {rightHintLabel}
        </div>
      )}
      {dragOffset < -16 && leftHintLabel && (
        <div
          aria-hidden="true"
          style={{ opacity: hintProgress }}
          className="pointer-events-none fixed right-3 top-1/2 z-50 -translate-y-1/2 rounded-full border border-[var(--primary)]/40 bg-[var(--surface)] px-3 py-1.5 text-xs font-extrabold text-[var(--primary)] shadow-md"
        >
          {leftHintLabel} →
        </div>
      )}
      {children}
    </div>
  );
};
