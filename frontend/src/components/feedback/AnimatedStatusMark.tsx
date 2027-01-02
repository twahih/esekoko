import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export type AnimatedStatus = 'success' | 'pending' | 'error' | 'info';
export type AnimatedStatusSize = 'sm' | 'md' | 'lg';

interface AnimatedStatusMarkProps {
  status: AnimatedStatus;
  size?: AnimatedStatusSize;
  className?: string;
}

const SIZE_CLASSES: Record<AnimatedStatusSize, string> = {
  sm: 'h-5 w-5',
  md: 'h-12 w-12',
  lg: 'h-[72px] w-[72px]',
};

const PALETTE: Record<
  AnimatedStatus,
  { stroke: string; fill: string; halo: string }
> = {
  success: {
    stroke: 'text-[#00875F] dark:text-[#2EE6A6]',
    fill: 'bg-[#00A870]/12 dark:bg-[#2EE6A6]/14',
    halo: 'bg-[#00A870]/25 dark:bg-[#2EE6A6]/25',
  },
  pending: {
    stroke: 'text-amber-600 dark:text-amber-400',
    fill: 'bg-amber-500/12 dark:bg-amber-400/14',
    halo: 'bg-amber-500/20 dark:bg-amber-400/20',
  },
  error: {
    stroke: 'text-[#D92D20] dark:text-[#F87171]',
    fill: 'bg-[#D92D20]/12 dark:bg-[#F87171]/14',
    halo: 'bg-[#D92D20]/22 dark:bg-[#F87171]/22',
  },
  info: {
    stroke: 'text-sky-600 dark:text-sky-400',
    fill: 'bg-sky-500/12 dark:bg-sky-400/14',
    halo: 'bg-sky-500/20 dark:bg-sky-400/20',
  },
};

/**
 * Reusable fintech-grade animated status mark (SVG path drawing + soft halo pulse).
 * Respects prefers-reduced-motion automatically.
 */
export const AnimatedStatusMark: React.FC<AnimatedStatusMarkProps> = ({
  status,
  size = 'lg',
  className = '',
}) => {
  const reduced = useReducedMotion();
  const palette = PALETTE[status];
  const isSmall = size === 'sm';
  const strokeWidth = isSmall ? 2.6 : 2.8;

  return (
    <motion.div
      aria-hidden="true"
      data-testid={`animated-status-${status}`}
      initial={reduced ? false : { scale: 0.72, opacity: 0 }}
      animate={
        reduced
          ? { scale: 1, opacity: 1 }
          : status === 'error'
            ? { scale: 1, opacity: 1, x: [0, -4, 4, -2, 0] }
            : { scale: 1, opacity: 1 }
      }
      transition={
        reduced
          ? { duration: 0.01 }
          : status === 'error'
            ? { duration: 0.42, ease: 'easeOut' }
            : { type: 'spring', stiffness: 420, damping: 24 }
      }
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${SIZE_CLASSES[size]} ${isSmall ? '' : palette.fill} ${palette.stroke} ${className}`}
    >
      {!isSmall && !reduced && status === 'success' && (
        <motion.span
          initial={{ scale: 0.85, opacity: 0.55 }}
          animate={{ scale: 1.48, opacity: 0 }}
          transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1], delay: 0.08 }}
          className={`pointer-events-none absolute inset-0 rounded-full ${palette.halo}`}
        />
      )}

      {!isSmall && !reduced && status === 'pending' && (
        <motion.span
          initial={{ scale: 0.92, opacity: 0.45 }}
          animate={{ scale: 1.28, opacity: 0 }}
          transition={{ duration: 1.4, ease: 'easeOut', repeat: Infinity }}
          className={`pointer-events-none absolute inset-0 rounded-full ${palette.halo}`}
        />
      )}

      <svg
        viewBox="0 0 36 36"
        fill="none"
        className={isSmall ? 'h-full w-full' : 'h-[78%] w-[78%]'}
      >
        <motion.circle
          cx="18"
          cy="18"
          r="15"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          initial={reduced ? false : { pathLength: 0, opacity: 0.4 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={
            reduced
              ? { duration: 0.01 }
              : { duration: isSmall ? 0.24 : 0.36, ease: [0.16, 1, 0.3, 1] }
          }
        />

        {status === 'success' && (
          <motion.path
            d="M11.5 18.5L16 23L25 13.5"
            stroke="currentColor"
            strokeWidth={strokeWidth + 0.3}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={reduced ? false : { pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={
              reduced
                ? { duration: 0.01 }
                : { duration: isSmall ? 0.2 : 0.32, delay: isSmall ? 0.08 : 0.16, ease: [0.22, 1, 0.36, 1] }
            }
          />
        )}

        {status === 'pending' && (
          <>
            <motion.path
              d="M18 11V18.5"
              stroke="currentColor"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              initial={reduced ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.24, delay: 0.12 }}
            />
            <motion.path
              d="M18 18.5L22.5 21"
              stroke="currentColor"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              initial={reduced ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.22, delay: 0.22 }}
            />
          </>
        )}

        {status === 'error' && (
          <>
            <motion.path
              d="M13 13L23 23"
              stroke="currentColor"
              strokeWidth={strokeWidth + 0.2}
              strokeLinecap="round"
              initial={reduced ? false : { pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={
                reduced
                  ? { duration: 0.01 }
                  : { duration: 0.22, delay: 0.12, ease: [0.22, 1, 0.36, 1] }
              }
            />
            <motion.path
              d="M23 13L13 23"
              stroke="currentColor"
              strokeWidth={strokeWidth + 0.2}
              strokeLinecap="round"
              initial={reduced ? false : { pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={
                reduced
                  ? { duration: 0.01 }
                  : { duration: 0.22, delay: 0.22, ease: [0.22, 1, 0.36, 1] }
              }
            />
          </>
        )}

        {status === 'info' && (
          <>
            <circle cx="18" cy="12.5" r="1.4" fill="currentColor" />
            <motion.path
              d="M18 16.5V23.5"
              stroke="currentColor"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              initial={reduced ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.24, delay: 0.14 }}
            />
          </>
        )}
      </svg>
    </motion.div>
  );
};
