import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

const TOP_ZONE_PX = 64;
const HIDE_DELTA_PX = 48;
const REVEAL_DELTA_PX = 28;
const DEADBAND_PX = 8;
const DETAIL_COLLAPSE_PX = 110;

export interface MobileScrollChromeState {
  chromeVisible: boolean;
  isCollapsedDetail: boolean;
  scrollY: number;
  overlayCount: number;
  focusedDetailCount: number;
  inputFocused: boolean;
  keyboardInset: number;
  pushOverlay: () => () => void;
  pushFocusedDetail: () => () => void;
  setInputFocused: (focused: boolean) => void;
  resetChrome: () => void;
}

const defaultState: MobileScrollChromeState = {
  chromeVisible: true,
  isCollapsedDetail: false,
  scrollY: 0,
  overlayCount: 0,
  focusedDetailCount: 0,
  inputFocused: false,
  keyboardInset: 0,
  pushOverlay: () => () => {},
  pushFocusedDetail: () => () => {},
  setInputFocused: () => {},
  resetChrome: () => {},
};

export const MobileScrollChromeContext = createContext<MobileScrollChromeState>(defaultState);

/**
 * Tracks mobile virtual keyboard height via window.visualViewport
 * so bottom sheets and pinned submit CTAs stay cleanly above the keyboard.
 */
export function useVisualViewportInset(active = true): number {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    if (!active || typeof window === 'undefined' || !window.visualViewport) {
      setInset(0);
      return;
    }
    const vv = window.visualViewport;
    const update = () => {
      const diff = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setInset(diff > 60 ? diff : 0);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, [active]);

  return inset;
}

export const MobileScrollChromeProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [chromeVisible, setChromeVisible] = useState(true);
  const [scrollY, setScrollY] = useState(0);
  const [overlayCount, setOverlayCount] = useState(0);
  const [focusedDetailCount, setFocusedDetailCount] = useState(0);
  const [inputFocused, setInputFocused] = useState(false);

  const lastScrollYRef = useRef(0);
  const downAccumRef = useRef(0);
  const upAccumRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const overlayCountRef = useRef(0);
  const inputFocusedRef = useRef(false);

  const keyboardInset = useVisualViewportInset(true);

  useEffect(() => {
    overlayCountRef.current = overlayCount;
  }, [overlayCount]);

  useEffect(() => {
    inputFocusedRef.current = inputFocused;
  }, [inputFocused]);

  // Automatically track text input focus on mobile to hide floating pills/dock safely
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isTextControl = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA') return true;
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type;
        return !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes(type);
      }
      return el.isContentEditable;
    };
    const onFocusIn = (e: FocusEvent) => {
      if (window.innerWidth < 768 && isTextControl(e.target)) {
        setInputFocused(true);
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      if (isTextControl(e.target)) {
        window.setTimeout(() => {
          if (!isTextControl(document.activeElement)) {
            setInputFocused(false);
          }
        }, 60);
      }
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const y = Math.max(0, window.scrollY || window.pageYOffset || 0);
        setScrollY(y);

        // Freeze chrome state while overlays/sheets or mobile keyboard are active
        if (overlayCountRef.current > 0 || inputFocusedRef.current) {
          lastScrollYRef.current = y;
          return;
        }

        if (y <= TOP_ZONE_PX) {
          setChromeVisible(true);
          downAccumRef.current = 0;
          upAccumRef.current = 0;
          lastScrollYRef.current = y;
          return;
        }

        const delta = y - lastScrollYRef.current;
        lastScrollYRef.current = y;

        if (Math.abs(delta) < DEADBAND_PX) return;

        if (delta > 0) {
          downAccumRef.current += delta;
          upAccumRef.current = 0;
          if (downAccumRef.current >= HIDE_DELTA_PX) {
            setChromeVisible(false);
          }
        } else {
          upAccumRef.current += Math.abs(delta);
          downAccumRef.current = 0;
          if (upAccumRef.current >= REVEAL_DELTA_PX) {
            setChromeVisible(true);
          }
        }
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const pushOverlay = useCallback(() => {
    setOverlayCount((c) => c + 1);
    return () => {
      setOverlayCount((c) => Math.max(0, c - 1));
    };
  }, []);

  const pushFocusedDetail = useCallback(() => {
    setFocusedDetailCount((c) => c + 1);
    setChromeVisible(true);
    downAccumRef.current = 0;
    upAccumRef.current = 0;
    lastScrollYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;
    return () => {
      setFocusedDetailCount((c) => Math.max(0, c - 1));
    };
  }, []);

  const resetChrome = useCallback(() => {
    setChromeVisible(true);
    downAccumRef.current = 0;
    upAccumRef.current = 0;
    lastScrollYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;
  }, []);

  const isCollapsedDetail = scrollY > DETAIL_COLLAPSE_PX;

  const value = useMemo<MobileScrollChromeState>(
    () => ({
      chromeVisible,
      isCollapsedDetail,
      scrollY,
      overlayCount,
      focusedDetailCount,
      inputFocused,
      keyboardInset,
      pushOverlay,
      pushFocusedDetail,
      setInputFocused,
      resetChrome,
    }),
    [
      chromeVisible,
      isCollapsedDetail,
      scrollY,
      overlayCount,
      focusedDetailCount,
      inputFocused,
      keyboardInset,
      pushOverlay,
      pushFocusedDetail,
      resetChrome,
    ]
  );

  return (
    <MobileScrollChromeContext.Provider value={value}>
      {children}
    </MobileScrollChromeContext.Provider>
  );
};

export function useScrollChrome(): MobileScrollChromeState {
  return useContext(MobileScrollChromeContext);
}
