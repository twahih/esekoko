import { useCallback, useEffect, useState } from 'react';

const DATA_SAVER_STORAGE_KEY = 'esekoko_data_saver';

function readInitialDataSaver(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(DATA_SAVER_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export interface FeedVideoManager {
  activeVideoKey: string | null;
  activateVideo: (key: string) => void;
  deactivateVideo: (key?: string) => void;
  dataSaver: boolean;
  setDataSaver: (enabled: boolean) => void;
  toggleDataSaver: () => void;
}

/**
 * Coordinates inline video playback in discovery feeds:
 * - Only one inline video can be active at a time.
 * - Persists the reader's Data Saver preference in localStorage.
 */
export function useFeedVideoManager(): FeedVideoManager {
  const [activeVideoKey, setActiveVideoKey] = useState<string | null>(null);
  const [dataSaver, setDataSaverState] = useState<boolean>(readInitialDataSaver);

  useEffect(() => {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      if (dataSaver) {
        window.localStorage.setItem(DATA_SAVER_STORAGE_KEY, '1');
      } else {
        window.localStorage.removeItem(DATA_SAVER_STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [dataSaver]);

  const activateVideo = useCallback((key: string) => {
    setActiveVideoKey(key);
  }, []);

  const deactivateVideo = useCallback((key?: string) => {
    setActiveVideoKey((prev) => {
      if (!key || prev === key) return null;
      return prev;
    });
  }, []);

  const setDataSaver = useCallback((enabled: boolean) => {
    setDataSaverState(enabled);
    if (enabled) {
      setActiveVideoKey(null);
    }
  }, []);

  const toggleDataSaver = useCallback(() => {
    setDataSaverState((prev) => {
      const next = !prev;
      if (next) setActiveVideoKey(null);
      return next;
    });
  }, []);

  return {
    activeVideoKey,
    activateVideo,
    deactivateVideo,
    dataSaver,
    setDataSaver,
    toggleDataSaver,
  };
}
