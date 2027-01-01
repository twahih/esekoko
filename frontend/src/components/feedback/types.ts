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
