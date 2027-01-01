import { useState, type FormEvent } from 'react';
import { ArrowUpRight, Check, Copy, Lock } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  type AdminProfile,
  type TotpSetupResponse,
} from '../controlApi';
import type { ControlTheme } from '../theme';
import { ThemeToggle } from './ui';

interface LoginGateProps {
  api: ControlApi;
  initialNotice?: string | null;
  theme: ControlTheme;
  onToggleTheme: () => void;
  onAuthenticated: (profile: AdminProfile) => void;
}

type Stage = 'credentials' | 'totp_setup';

export function LoginGate({
  api,
  initialNotice,
  theme,
  onToggleTheme,
  onAuthenticated,
}: LoginGateProps) {
  const [stage, setStage] = useState<Stage>('credentials');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpRequired, setTotpRequired] = useState(false);
  const [setupData, setSetupData] = useState<TotpSetupResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialNotice ?? null);

  async function handleCredentialsSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!phone.trim() || !password) {
      setError('Enter your operator phone number and password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.login({
        phone: phone.trim(),
        password,
        ...(totpCode.trim() ? { totp_code: totpCode.trim() } : {}),
      });

      if (res.totp_setup_required) {
        const setup = await api.totpSetup();
        setSetupData(setup);
        setTotpCode('');
        setStage('totp_setup');
        return;
      }

      const me = await api.getAdminMe();
      onAuthenticated(me);
    } catch (err) {
      const msg = formatApiError(err);
      if (/totp code required/i.test(msg)) {
        setTotpRequired(true);
      }
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTotpEnable(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!totpCode.trim()) {
      setError('Enter the 6-digit verification code from your authenticator app.');
      return;
    }
    setSubmitting(true);
    try {
      await api.totpEnable(totpCode.trim());
      const me = await api.getAdminMe();
      onAuthenticated(me);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopySecret() {
    if (!setupData?.secret) return;
    try {
      await navigator.clipboard.writeText(setupData.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  }

  return (
    <div className="min-h-screen text-[var(--cc-ink)] flex flex-col lg:flex-row">
      {/* Left institutional Esekoko Ink panel */}
      <aside
        className="cc-glass-rail lg:w-[420px] lg:min-h-screen px-4 py-3.5 lg:px-8 lg:py-9 flex flex-col justify-between shrink-0 border-b lg:border-b-0 lg:border-r"
        style={{
          borderColor: 'var(--cc-rail-border)',
          color: 'var(--cc-rail-text)',
        }}
      >
        <div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <img src="/logo/lockup-dark.svg" alt="eSokoko" className="h-6 w-auto" />
              <span
                className="text-[11px] font-semibold uppercase tracking-[0.08em] pl-2.5 border-l"
                style={{
                  color: 'var(--cc-rail-accent)',
                  borderColor: 'var(--cc-rail-border)',
                }}
              >
                Control
              </span>
            </div>
            <div className="lg:hidden">
              <ThemeToggle theme={theme} onToggle={onToggleTheme} compact />
            </div>
          </div>

          <div className="hidden lg:block">
            <p
              className="mt-10 text-[11px] font-semibold uppercase tracking-[0.1em]"
              style={{ color: 'var(--cc-rail-accent)' }}
            >
              Exchange Operations Centre
            </p>
            <h1 className="mt-2 text-[26px] font-bold tracking-[-0.02em] leading-[1.2] text-white">
              Market oversight, risk control, and settlement operations.
            </h1>
            <p className="mt-4 text-[13px] leading-[1.6]" style={{ color: 'var(--cc-rail-text)' }}>
              Dedicated operational desk for eSokoko prediction markets—built for continuous market
              monitoring, liquidity supervision, participant compliance, and verified outcome settlement.
            </p>

            <dl
              className="mt-10 space-y-3 border-t pt-6 text-[12px]"
              style={{ borderColor: 'var(--cc-rail-border)' }}
            >
              <div className="flex items-center justify-between gap-4">
                <dt style={{ color: 'var(--cc-rail-muted)' }}>Operator access</dt>
                <dd className="text-white font-medium">Role-scoped desk</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt style={{ color: 'var(--cc-rail-muted)' }}>Authentication</dt>
                <dd className="text-white font-medium">Credentials & 2FA</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt style={{ color: 'var(--cc-rail-muted)' }}>Settlement control</dt>
                <dd className="text-white font-medium">Dual-approval sign-off</dd>
              </div>
            </dl>
          </div>
        </div>

        <div
          className="hidden lg:block mt-10 pt-6 border-t"
          style={{ borderColor: 'var(--cc-rail-border)' }}
        >
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-[12px] font-medium hover:text-white cc-transition"
            style={{ color: 'var(--cc-rail-text)' }}
          >
            Return to public marketplace
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </aside>

      {/* Right authentication desk */}
      <main className="flex-1 flex flex-col justify-between p-4 sm:p-8 lg:p-10">
        <div className="hidden lg:flex justify-end">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>

        <div className="flex-1 flex items-center justify-center py-2 lg:py-6">
          <div className="cc-glass-modal w-full max-w-[420px] rounded-[12px] p-7 sm:p-8">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--cc-primary)]">
              <Lock className="h-3.5 w-3.5" />
              <span>{stage === 'credentials' ? 'Operator sign-in' : 'Authenticator setup'}</span>
            </div>

            <h2 className="mt-2 text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
              {stage === 'credentials' ? 'Sign in to Control Centre' : 'Link your authenticator'}
            </h2>

            <p className="mt-1.5 text-[13px] text-[var(--cc-muted)]">
              {stage === 'credentials'
                ? 'Enter your authorized exchange operator credentials to continue.'
                : 'Save this setup key in your authenticator app, then confirm with the 6-digit code.'}
            </p>

            {error && (
              <div role="alert" className="mt-5 px-3.5 py-2.5 cc-banner-error text-[12px]">
                {error}
              </div>
            )}

            {stage === 'credentials' ? (
              <form onSubmit={handleCredentialsSubmit} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="cc-login-phone"
                    className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1.5"
                  >
                    Phone number
                  </label>
                  <input
                    id="cc-login-phone"
                    name="phone"
                    type="tel"
                    autoComplete="username"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+25078..."
                    className="w-full h-9.5 px-3 cc-input text-[13px] cc-mono"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="cc-login-password"
                    className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1.5"
                  >
                    Password
                  </label>
                  <input
                    id="cc-login-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full h-9.5 px-3 cc-input text-[13px]"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="cc-login-totp"
                    className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1.5"
                  >
                    {totpRequired ? 'Authenticator code (required)' : 'Authenticator code'}
                  </label>
                  <input
                    id="cc-login-totp"
                    name="totp_code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\s+/g, ''))}
                    placeholder="••••••"
                    required={totpRequired}
                    className="w-full h-9.5 px-3 cc-input text-[13px] cc-mono tracking-[0.14em]"
                    style={totpRequired ? { borderColor: 'var(--cc-warning)' } : undefined}
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-9.5 px-4 cc-btn-primary text-[13px] disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed cc-transition"
                >
                  {submitting ? 'Verifying credentials…' : 'Sign in'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleTotpEnable} className="mt-6 space-y-4">
                {setupData && (
                  <div className="p-3.5 cc-card-subtle space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[var(--cc-muted)]">
                        Manual entry key
                      </span>
                      <button
                        type="button"
                        onClick={handleCopySecret}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
                      >
                        {copied ? (
                          <Check className="h-3 w-3 text-[var(--cc-nominal)]" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copied ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <div className="cc-mono text-[13px] font-semibold text-[var(--cc-ink)] break-all select-all">
                      {setupData.secret}
                    </div>
                    <div className="text-[11px] text-[var(--cc-subtle)] break-all cc-mono">
                      {setupData.uri}
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="cc-setup-code"
                    className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1.5"
                  >
                    Confirm 6-digit code
                  </label>
                  <input
                    id="cc-setup-code"
                    name="code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\s+/g, ''))}
                    placeholder="••••••"
                    required
                    className="w-full h-9.5 px-3 cc-input text-[13px] cc-mono tracking-[0.14em]"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 h-9.5 px-4 cc-btn-primary text-[13px] disabled:opacity-60 cursor-pointer cc-transition"
                  >
                    {submitting ? 'Activating 2FA…' : 'Activate & continue'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStage('credentials');
                      setSetupData(null);
                      setTotpCode('');
                      setError(null);
                    }}
                    className="h-9.5 px-3 cc-btn-secondary text-[13px] cursor-pointer"
                  >
                    Back
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        <div className="text-center text-[11px] text-[var(--cc-subtle)]">
          eSokoko Exchange Operations · Authorized personnel only
        </div>
      </main>
    </div>
  );
}
