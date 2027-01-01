import { useState, type FormEvent } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { ControlApi, formatApiError, type StepUpResponse } from '../controlApi';

interface StepUpModalProps {
  open: boolean;
  api: ControlApi;
  actionLabel: string;
  onClose: () => void;
  onVerified: (result: StepUpResponse) => void;
}

export function StepUpModal({
  open,
  api,
  actionLabel,
  onClose,
  onVerified,
}: StepUpModalProps) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = code.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.totpStepUp(cleaned);
      setCode('');
      onVerified(res);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="step-up-modal-title"
    >
      <div className="cc-glass-modal w-full max-w-[420px] rounded-[12px] p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[var(--cc-primary)]" />
            <h2 id="step-up-modal-title" className="text-[15px] font-bold text-[var(--cc-ink)]">
              Confirm two-factor code
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close confirmation modal"
            className="text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[12px] text-[var(--cc-muted)] leading-relaxed">
          Enter a fresh 6-digit code from your authenticator app to authorize{' '}
          <span className="font-semibold text-[var(--cc-ink)]">{actionLabel}</span>.
          Confirmation stays active for 5 minutes.
        </p>

        {error && (
          <div className="px-3 py-2 cc-banner-error text-[12px]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className="w-full h-9.5 px-3 cc-input text-[14px] cc-mono tracking-[0.2em] text-center"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Verifying…' : 'Verify & continue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
