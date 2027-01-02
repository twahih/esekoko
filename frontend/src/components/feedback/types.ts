import React from 'react';

export type FeedbackTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastInput {
  tone?: FeedbackTone;
  title: string;
  description?: string;
  durationMs?: number;
}

export interface ToastItem extends Required<Pick<ToastInput, 'tone' | 'title'>> {
  id: string;
  description?: string;
  durationMs: number;
}

export interface ConfirmDetailRow {
  label: string;
  value: React.ReactNode;
  emphasis?: 'primary' | 'muted' | 'warning';
}

export interface ConfirmDialogConfig {
  tone?: FeedbackTone;
  title: string;
  description?: React.ReactNode;
  details?: ConfirmDetailRow[];
  callout?: {
    tone: FeedbackTone;
    text: React.ReactNode;
  };
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

export type TransactionResultStatus = 'success' | 'pending' | 'error' | 'info';

export interface TransactionResultAction {
  label: string;
  onClick: () => void;
}

export interface TransactionResultConfig {
  status: TransactionResultStatus;
  /** Explicit accessible text label paired with status color (e.g. "Completed", "Pending", "Failed"). */
  statusLabel: string;
  title: string;
  /** Large tabular hero value shown prominently below the animated icon (e.g. "+RWF 5,000", "10 Yes"). */
  amount?: string;
  /** Concise supporting line below title/amount. */
  subtitle?: string;
  /** Clean key-value receipt ledger rows (method, fee, updated balance, etc.). */
  details?: ConfirmDetailRow[];
  /** Optional copyable reference identifier. */
  referenceId?: string;
  referenceLabel?: string;
  copiedLabel?: string;
  primaryLabel?: string;
  onPrimaryAction?: () => void;
  secondaryAction?: TransactionResultAction;
}
