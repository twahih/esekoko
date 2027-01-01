import React, { useEffect, useState } from 'react';
import { MobileBottomSheet } from './MobileBottomSheet';

export interface ResponsivePopoverSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  align?: 'left' | 'right';
  desktopWidthClass?: string;
  children: React.ReactNode;
}

/**
 * Renders an anchored floating popover on desktop (>=768px) and automatically
 * upgrades to a MobileBottomSheet (auto snap) on narrow mobile screens (<768px).
 */
export const ResponsivePopoverSheet: React.FC<ResponsivePopoverSheetProps> = ({
  open,
  onClose,
  title,
  align = 'left',
  desktopWidthClass = 'w-60',
  children,
}) => {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  if (isMobile) {
    return (
      <MobileBottomSheet
        open={open}
        onClose={onClose}
        title={title}
        snap="auto"
        bodyClassName="p-2"
      >
        {children}
      </MobileBottomSheet>
    );
  }

  if (!open) return null;

  return (
    <div
      role="menu"
      className={`glass-popover absolute top-full z-40 mt-2 ${desktopWidthClass} rounded-[12px] border border-[var(--line)] p-1.5 shadow-xl ${
        align === 'right' ? 'right-0' : 'left-0'
      }`}
    >
      {children}
    </div>
  );
};
