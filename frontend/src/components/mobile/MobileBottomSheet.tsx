import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import { X } from 'lucide-react';
import { useScrollChrome } from './MobileScrollChrome';

export type BottomSheetSnap = 'auto' | 'half' | 'full';

export interface MobileBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  snap?: BottomSheetSnap;
  /** Allow dragging up from half to full snap point */
  expandable?: boolean;
  hideHandle?: boolean;
  hideClose?: boolean;
  bodyClassName?: string;
  sheetClassName?: string;
  zIndexClass?: string;
  ariaLabel?: string;
  testId?: string;
  children: React.ReactNode;
}

const SNAP_HEIGHT_CLASS: Record<BottomSheetSnap, string> = {
  auto: 'max-h-[85dvh]',
  half: 'h-[62dvh] max-h-[62dvh]',
  full: 'h-[92dvh] max-h-[92dvh]',
};

/**
 * Reusable mobile bottom sheet with drag handle, snap points, backdrop dim,
 * body scroll lock, Escape dismissal, and virtual keyboard offset.
 */
export const MobileBottomSheet: React.FC<MobileBottomSheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  footer,
  snap = 'auto',
  expandable = false,
  hideHandle = false,
  hideClose = false,
  bodyClassName = '',
  sheetClassName = '',
  zIndexClass = 'z-[55]',
  ariaLabel,
  testId,
  children,
}) => {
  const { pushOverlay, keyboardInset } = useScrollChrome();
  const [activeSnap, setActiveSnap] = useState<BottomSheetSnap>(snap);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setActiveSnap(snap);
  }, [snap, open]);

  useEffect(() => {
    if (!open) return;

    const releaseOverlay = pushOverlay();
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      releaseOverlay();
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
      window.removeEventListener('keydown', onKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        window.setTimeout(() => previousFocusRef.current?.focus(), 0);
      }
    };
  }, [open, onClose, pushOverlay]);

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const shouldDismiss = info.offset.y > 110 || info.velocity.y > 500;
    if (shouldDismiss) {
      if (expandable && activeSnap === 'full' && info.velocity.y < 800 && info.offset.y < 220) {
        setActiveSnap('half');
      } else {
        onClose();
      }
      return;
    }
    if (expandable && activeSnap === 'half' && (info.offset.y < -70 || info.velocity.y < -400)) {
      setActiveSnap('full');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className={`fixed inset-0 ${zIndexClass} flex items-end justify-center md:items-center md:p-4`}
          style={{ paddingBottom: keyboardInset > 0 ? keyboardInset : undefined }}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel ?? (typeof title === 'string' ? title : 'Sheet')}
          data-testid={testId}
        >
          {/* Dimmed backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="glass-backdrop fixed inset-0"
          />

          {/* Sheet surface */}
          <motion.div
            ref={sheetRef}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 38, mass: 0.9 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: expandable && activeSnap === 'half' ? 0.18 : 0.04, bottom: 0.55 }}
            onDragEnd={handleDragEnd}
            className={`glass-drawer relative z-10 flex w-full flex-col overflow-hidden rounded-t-[20px] border-t border-[var(--line)] shadow-2xl md:max-w-[520px] md:rounded-[20px] md:border ${SNAP_HEIGHT_CLASS[activeSnap]} ${sheetClassName}`}
          >
            {/* Drag handle */}
            {!hideHandle && (
              <div
                className="flex shrink-0 cursor-grab items-center justify-center pb-1 pt-2.5 active:cursor-grabbing md:hidden"
                aria-hidden="true"
              >
                <div className="h-1 w-9 rounded-full bg-[var(--muted)]/40" />
              </div>
            )}

            {/* Header */}
            {(title || headerActions || !hideClose) && (
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--line)] px-4 pb-3 pt-2 md:pt-4">
                <div className="min-w-0 flex-1">
                  {title && (
                    <div className="truncate text-[17px] font-extrabold leading-snug tracking-[-0.015em] text-[var(--text)]">
                      {title}
                    </div>
                  )}
                  {subtitle && (
                    <div className="mt-0.5 truncate text-xs font-medium text-[var(--muted)]">
                      {subtitle}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {headerActions}
                  {!hideClose && (
                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Close"
                      className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)] md:h-9 md:w-9"
                    >
                      <X className="h-5 w-5 md:h-4 md:w-4" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Scrollable body */}
            <div
              className={`min-h-0 flex-1 overflow-y-auto overscroll-contain ${bodyClassName}`}
            >
              {children}
            </div>

            {/* Pinned footer */}
            {footer && (
              <div className="shrink-0 border-t border-[var(--line)] bg-[var(--surface)]/95 px-4 py-3 pb-safe">
                {footer}
              </div>
            )}
            {!footer && <div className="shrink-0 pb-safe md:hidden" />}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
