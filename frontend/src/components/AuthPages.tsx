import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, KeyRound, LockKeyhole, LogOut, ShieldCheck, UserPlus } from 'lucide-react';
import { translate, type Locale } from '../i18n';

export type AuthPageKind = 'login' | 'signup' | 'logout' | 'admin-login';

interface AuthPagesProps {
  kind: AuthPageKind;
  locale: Locale;
  isDark: boolean;
  signedIn: boolean;
  isAdmin: boolean;
  onNavigate: (path: string) => void;
  onSignIn: (phone: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onSignUp: (name: string, phone: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onAdminSignIn: (
    phone: string,
    password: string,
    totpCode?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  onSignOut: () => Promise<void>;
}

export const AuthPages: React.FC<AuthPagesProps> = ({
  kind,
  locale,
  isDark,
  signedIn,
  isAdmin,
  onNavigate,
  onSignIn,
  onSignUp,
  onAdminSignIn,
  onSignOut,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [adult, setAdult] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    if (kind === 'admin-login' && isAdmin) {
      onNavigate('/admin');
    } else if (kind === 'login' || kind === 'signup') {
      onNavigate('/');
    }
  }, [signedIn, isAdmin, kind, onNavigate]);

  if (kind === 'logout') {
    const confirmSignOut = async () => {
      setPending(true);
      await onSignOut();
      setPending(false);
      setSignedOut(true);
    };
    return (
      <main className="min-h-[calc(100vh-64px)] bg-[var(--bg)] px-4 py-10 md:py-16">
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="mx-auto w-full max-w-md rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-sm md:p-8"
        >
          <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-[12px] bg-[var(--no-bg)] text-[var(--no)]">
            <LogOut className="h-6 w-6" />
          </div>
          {signedOut ? (
            <>
              <h1 className="heading-tight text-2xl">Signed out</h1>
              <p className="mt-2 text-sm text-[var(--muted)]">Your session ended successfully.</p>
              <button
                type="button"
                onClick={() => onNavigate('/')}
                className="mt-6 h-11 w-full rounded-[8px] bg-[var(--primary)] text-sm font-bold text-[var(--on-primary)]"
              >
                Return to markets
              </button>
            </>
          ) : (
            <>
              <h1 className="heading-tight text-2xl">Sign out</h1>
              <p className="mt-2 text-sm text-[var(--muted)]">
                {signedIn ? 'End this session and return to the public markets.' : 'No active session was found.'}
              </p>
              <div className="mt-6 grid gap-3">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => void confirmSignOut()}
                  className="h-11 rounded-[8px] bg-[var(--no)] text-sm font-bold text-white disabled:opacity-60"
                >
                  {pending ? 'Signing out…' : 'Confirm sign out'}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/')}
                  className="h-11 rounded-[8px] border border-[var(--line)] text-sm font-bold"
                >
                  Cancel
                </button>
              </div>
            </>
          )}
        </motion.section>
      </main>
    );
  }

  const admin = kind === 'admin-login';
  const signup = kind === 'signup';
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      if (signup) {
        if (!adult) {
          setError(translate(locale, 'auth.ageError'));
          return;
        }
        const result = await onSignUp(name, phone, password);
        if (!result.ok) {
          setError(result.error ?? translate(locale, 'state.error'));
          return;
        }
        onNavigate('/');
        return;
      }
      const result = admin
        ? await onAdminSignIn(phone, password, totpCode || undefined)
        : await onSignIn(phone, password);
      if (!result.ok) {
        setError(result.error ?? translate(locale, 'state.error'));
        return;
      }
      onNavigate(admin ? '/admin' : '/');
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="min-h-[calc(100vh-64px)] bg-[var(--bg)] px-4 py-8 md:py-16">
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-[18px] border border-[var(--line)] bg-[var(--surface)] shadow-sm md:grid-cols-[1fr_1.15fr]"
      >
        <aside className="hidden min-h-[560px] flex-col justify-between bg-[var(--ink)] p-10 text-white md:flex">
          <img
            src={isDark ? '/logo/lockup-dark.svg' : '/logo/lockup-light.svg'}
            alt="Esekoko"
            className="h-7 w-auto"
          />
          <div>
            {admin ? <ShieldCheck className="mb-5 h-10 w-10 text-[var(--mint)]" /> :
              signup ? <UserPlus className="mb-5 h-10 w-10 text-[var(--mint)]" /> :
                <LockKeyhole className="mb-5 h-10 w-10 text-[var(--mint)]" />}
            <h2 className="heading-tight text-3xl">
              {admin ? 'Secure admin access' : signup ? 'Create your account' : 'Welcome back'}
            </h2>
            <p className="mt-3 max-w-sm text-sm text-white/70">
              Play-money only. This is a demonstration, not real-money trading.
            </p>
          </div>
        </aside>
        <div className="p-6 md:p-10">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="mb-8 flex items-center gap-2 text-xs font-bold text-[var(--muted)]"
          >
            <ArrowLeft className="h-4 w-4" /> Back to markets
          </button>
          <h1 className="heading-tight text-3xl">
            {admin ? 'Admin sign in' : signup ? 'Sign up' : 'Sign in'}
          </h1>
          <p className="mt-2 text-sm text-[var(--muted)]">
            {admin ? 'Use an authorised admin account. TOTP is required when enabled.' :
              signup ? 'Create a play-money account in under a minute.' :
                'Sign in to trade, manage positions and use your account.'}
          </p>
          {isAdmin && admin && (
            <p className="mt-3 text-xs font-bold text-[var(--primary)]">Current session: admin</p>
          )}
          <form onSubmit={(event) => void submit(event)} className="mt-8 space-y-4">
            {signup && (
              <label className="grid gap-1.5 text-xs font-bold text-[var(--muted)]">
                Full name
                <input
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className="h-11 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)]"
                />
              </label>
            )}
            <label className="grid gap-1.5 text-xs font-bold text-[var(--muted)]">
              Phone number
              <input
                required
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="078 123 4567"
                className="h-11 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)]"
              />
            </label>
            <label className="grid gap-1.5 text-xs font-bold text-[var(--muted)]">
              Password
              <input
                required
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="h-11 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)]"
              />
            </label>
            {admin && (
              <label className="grid gap-1.5 text-xs font-bold text-[var(--muted)]">
                TOTP code (if enabled)
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(event) => setTotpCode(event.target.value)}
                  className="h-11 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)]"
                />
              </label>
            )}
            {signup && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} />
                I am 18 or older
              </label>
            )}
            {error && (
              <div role="alert" className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-sm font-medium text-[var(--no)]">
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={pending}
              className="h-11 w-full rounded-[8px] bg-[var(--primary)] text-sm font-bold text-[var(--on-primary)] disabled:opacity-60"
            >
              {pending ? 'Please wait…' : admin ? 'Sign in as admin' : signup ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <div className="mt-6 flex flex-wrap gap-4 text-sm font-bold text-[var(--muted)]">
            {!signup && (
              <button type="button" onClick={() => onNavigate('/signup')}>Create account</button>
            )}
            {signup && (
              <button type="button" onClick={() => onNavigate('/login')}>Already have an account?</button>
            )}
            {!admin && (
              <button type="button" onClick={() => onNavigate('/admin/login')}>Admin sign in</button>
            )}
          </div>
        </div>
      </motion.section>
    </main>
  );
};
