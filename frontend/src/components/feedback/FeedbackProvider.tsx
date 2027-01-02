import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { ConfirmModal } from './ConfirmModal';
import { ToastViewport } from './ToastViewport';
import { TransactionResultModal } from './TransactionResultModal';
import type {
  ConfirmDialogConfig,
  ToastInput,
  ToastItem,
  TransactionResultConfig,
} from './types';

export interface FeedbackContextValue {
  notify: (input: string | ToastInput) => void;
  confirm: (config: ConfirmDialogConfig) => Promise<boolean>;
  showResult: (config: TransactionResultConfig) => void;
  dismissResult: () => void;
  dismissToast: (id: string) => void;
}

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

let toastSeq = 0;

function inferTone(text: string): ToastItem['tone'] {
  const lower = text.toLowerCase();
  if (/(failed|error|rejected|could not|unable|denied|insufficient|invalid|blocked)/.test(lower)) {
    return 'error';
  }
  if (/(partial|paused|warning|exceeds|limit|unfilled|reduced|skipped)/.test(lower)) {
    return 'warning';
  }
  if (/(executed|filled|placed|saved|created|published|cancelled|canceled|updated|signed in|enabled|approved|copied|re-armed|deleted)/.test(lower)) {
    return 'success';
  }
  return 'info';
}

export const FeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const [confirmState, setConfirmState] = useState<{
    config: ConfirmDialogConfig;
    resolve: (value: boolean) => void;
  } | null>(null);
  const [resultState, setResultState] = useState<TransactionResultConfig | null>(null);

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer != null) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (input: string | ToastInput) => {
      const normalized: ToastInput =
        typeof input === 'string'
          ? { title: input, tone: inferTone(input) }
          : input;
      const tone = normalized.tone ?? inferTone(normalized.title);
      const durationMs =
        normalized.durationMs ?? (tone === 'error' || tone === 'warning' ? 5600 : 3800);
      const id = `toast_${++toastSeq}`;
      const item: ToastItem = {
        id,
        tone,
        title: normalized.title,
        description: normalized.description,
        durationMs,
      };
      setToasts((prev) => [...prev.slice(-2), item]);
      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  const confirm = useCallback((config: ConfirmDialogConfig) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState((prev) => {
        if (prev) prev.resolve(false);
        return { config, resolve };
      });
    });
  }, []);

  const handleConfirmChoice = useCallback((accepted: boolean) => {
    setConfirmState((prev) => {
      if (prev) prev.resolve(accepted);
      return null;
    });
  }, []);

  const showResult = useCallback((config: TransactionResultConfig) => {
    setResultState(config);
  }, []);

  const dismissResult = useCallback(() => {
    setResultState(null);
  }, []);

  const value = useMemo(
    () => ({ notify, confirm, showResult, dismissResult, dismissToast }),
    [notify, confirm, showResult, dismissResult, dismissToast]
  );

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      <ConfirmModal
        open={confirmState !== null}
        config={confirmState?.config ?? null}
        onConfirm={() => handleConfirmChoice(true)}
        onCancel={() => handleConfirmChoice(false)}
      />
      <TransactionResultModal
        open={resultState !== null}
        config={resultState}
        onClose={dismissResult}
      />
    </FeedbackContext.Provider>
  );
};

export function useFeedback(): FeedbackContextValue {
  const ctx = useContext(FeedbackContext);
  if (!ctx) {
    throw new Error('useFeedback must be used within FeedbackProvider');
  }
  return ctx;
}

export function useOptionalFeedback(): FeedbackContextValue | null {
  return useContext(FeedbackContext);
}
