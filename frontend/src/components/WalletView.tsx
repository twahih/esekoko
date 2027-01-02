import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { QUICK_DEPOSIT_AMOUNTS, RWANDA_BANKS } from '../constants/payments';
import { getAvailableCash, getReservedCash } from '../shared/stateSelectors';
import {
  formatKigaliDate,
  formatKigaliTime,
  formatMoney,
  formatNumber,
  translate,
  type Locale,
} from '../i18n';
import type { ExchangeState, PaymentMethod } from '../types';
import type { BackendMeResponse } from '../api/contracts';
import { PaymentMethodBadge } from './PaymentLogos';
import { toTimestampMs } from '../utils/time';

interface WalletViewProps {
  state: ExchangeState;
  locale: Locale;
  isBackendMode?: boolean;
  payments?: BackendMeResponse['payments'];
  onRefreshPayment?: (paymentId: number) => Promise<void>;
  onDeposit: (amount: number, method: PaymentMethod, accountHint: string) => void | Promise<void>;
  onWithdraw: (amount: number, method: PaymentMethod, accountHint: string) => void | Promise<void>;
  onUpdateLimit: (newLimit: number) => void | Promise<void>;
  onToggleBreak: () => void | Promise<void>;
  onResetDemo: () => void;
  onOpenPortfolioOrders?: () => void;
  onOpenAccount?: () => void;
}

const METHODS: Array<{
  id: PaymentMethod;
  labelKey:
    | 'wallet.method.momo'
    | 'wallet.method.airtel'
    | 'wallet.method.bank'
    | 'wallet.method.card';
}> = [
  { id: 'momo', labelKey: 'wallet.method.momo' },
  { id: 'airtel', labelKey: 'wallet.method.airtel' },
  { id: 'bank', labelKey: 'wallet.method.bank' },
  { id: 'card', labelKey: 'wallet.method.card' },
];

const LIMIT_PRESETS = [50000, 100000, 250000, 500000];

const WALLET_COPY: Record<
  Locale,
  {
    totalCash: string;
    committedInOrders: string;
    readyToTrade: string;
    heldInOrders: string;
    dailyLimitUsed: string;
    remaining: string;
    viewOrders: string;
    kycNeededTitle: string;
    kycPendingTitle: string;
    verifyNow: string;
    feeBadge: string;
    maxBtn: string;
    minAmountErr: string;
    limitExceededErr: string;
    insufficientWithdrawErr: string;
    filterAll: string;
    filterDeposits: string;
    filterWithdrawals: string;
    statusCompleted: string;
    statusPending: string;
    statusFailed: string;
    checkStatus: string;
  }
> = {
  en: {
    totalCash: 'Total cash',
    committedInOrders: 'Committed in orders',
    readyToTrade: 'Ready to trade or withdraw',
    heldInOrders: 'Held in open orders',
    dailyLimitUsed: '24h deposit limit',
    remaining: 'left',
    viewOrders: 'View open orders',
    kycNeededTitle: 'Verify your national ID in Account before requesting a live withdrawal.',
    kycPendingTitle: 'Your ID verification is under review. Withdrawals unlock once approved.',
    verifyNow: 'Go to verification',
    feeBadge: 'Instant · RWF 0 fee',
    maxBtn: 'Max available',
    minAmountErr: 'Minimum transfer is RWF 100.',
    limitExceededErr: 'Exceeds your remaining 24h deposit limit',
    insufficientWithdrawErr: 'Exceeds your available withdrawable cash',
    filterAll: 'All',
    filterDeposits: 'Deposits',
    filterWithdrawals: 'Withdrawals',
    statusCompleted: 'Completed',
    statusPending: 'Pending',
    statusFailed: 'Failed',
    checkStatus: 'Refresh',
  },
  fr: {
    totalCash: 'Espèces totales',
    committedInOrders: 'Engagé dans les ordres',
    readyToTrade: 'Prêt à trader ou retirer',
    heldInOrders: 'Bloqué dans des ordres',
    dailyLimitUsed: 'Plafond 24h',
    remaining: 'restant',
    viewOrders: 'Voir les ordres',
    kycNeededTitle: 'Vérifiez votre pièce d’identité dans Compte avant un retrait réel.',
    kycPendingTitle: 'Vérification d’identité en cours. Les retraits seront débloqués après validation.',
    verifyNow: 'Vérifier mon compte',
    feeBadge: 'Instantané · 0 RWF de frais',
    maxBtn: 'Max disponible',
    minAmountErr: 'Le montant minimum est de 100 RWF.',
    limitExceededErr: 'Dépasse votre plafond de dépôt restant sur 24h',
    insufficientWithdrawErr: 'Dépasse votre solde disponible pour retrait',
    filterAll: 'Tout',
    filterDeposits: 'Dépôts',
    filterWithdrawals: 'Retraits',
    statusCompleted: 'Confirmé',
    statusPending: 'En attente',
    statusFailed: 'Échoué',
    checkStatus: 'Actualiser',
  },
  rw: {
    totalCash: 'Amafaranga yose',
    committedInOrders: 'Afashwe mu mabwiriza',
    readyToTrade: 'Ayateguye gukoreshwa cyangwa kubikuzwa',
    heldInOrders: 'Abitswe mu mabwiriza afunguye',
    dailyLimitUsed: 'Umupaka w’amasaha 24',
    remaining: 'asigaye',
    viewOrders: 'Reba amabwiriza',
    kycNeededTitle: 'Emeza indangamuntu yawe muri Konti mbere yo kubikuza amafaranga.',
    kycPendingTitle: 'Indangamuntu yawe irimo gusuzumwa. Kubikuza bizafunguka nimara kwemezwa.',
    verifyNow: 'Jya kwemeza konti',
    feeBadge: 'Ako kanya · Ikiguzi 0 RWF',
    maxBtn: 'Ayishoboka yose',
    minAmountErr: 'Umutungo muto ushobora gukoreshwa ni 100 RWF.',
    limitExceededErr: 'Birenze umupaka wawe wo kubitsa w’amasaha 24',
    insufficientWithdrawErr: 'Birenze amafaranga ahari ushobora kubikuza',
    filterAll: 'Byose',
    filterDeposits: 'Kubitsa',
    filterWithdrawals: 'Kubikuza',
    statusCompleted: 'Byakunze',
    statusPending: 'Bitegereje',
    statusFailed: 'Byanze',
    checkStatus: 'Vugurura',
  },
};

function normalizeRail(rail?: string): PaymentMethod {
  const r = (rail ?? 'momo').toLowerCase();
  if (r.includes('airtel')) return 'airtel';
  if (r.includes('bank')) return 'bank';
  if (r.includes('card') || r.includes('visa') || r.includes('master')) return 'card';
  return 'momo';
}

export const WalletView: React.FC<WalletViewProps> = ({
  state,
  locale,
  isBackendMode = false,
  payments = [],
  onRefreshPayment,
  onDeposit,
  onWithdraw,
  onUpdateLimit,
  onToggleBreak,
  onResetDemo,
  onOpenPortfolioOrders,
  onOpenAccount,
}) => {
  const c = WALLET_COPY[locale];
  const [refreshingPaymentId, setRefreshingPaymentId] = useState<number | null>(null);
  const [direction, setDirection] = useState<'deposit' | 'withdraw'>('deposit');
  const [method, setMethod] = useState<PaymentMethod>('momo');
  const [amountStr, setAmountStr] = useState('10000');
  const [phoneInput, setPhoneInput] = useState(state.user.phone || '078 123 4567');
  const [bankName, setBankName] = useState<string>(RWANDA_BANKS[0]);
  const [bankMenuOpen, setBankMenuOpen] = useState(false);
  const [bankAccount, setBankAccount] = useState('00040-00123456-78');
  const [cardNumber, setCardNumber] = useState('4242 •••• •••• 4242');
  const [cardExpiry, setCardExpiry] = useState('08/29');
  const [limitStr, setLimitStr] = useState(String(state.user.dailyDepositLimit));
  const [transferFilter, setTransferFilter] = useState<'all' | 'deposit' | 'withdraw'>('all');
  const [processing, setProcessing] = useState(false);

  const bankMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLimitStr(String(state.user.dailyDepositLimit));
  }, [state.user.dailyDepositLimit]);

  useEffect(() => {
    if (!bankMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (bankMenuRef.current && !bankMenuRef.current.contains(e.target as Node)) {
        setBankMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBankMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [bankMenuOpen]);

  const available = getAvailableCash(state);
  const reserved = getReservedCash(state);
  const totalCash = available + reserved;
  const availablePct = totalCash > 0 ? Math.round((available / totalCash) * 100) : 100;
  const reservedPct = totalCash > 0 ? Math.max(0, 100 - availablePct) : 0;
  const remainingDailyLimit = Math.max(0, state.user.dailyDepositLimit - state.user.depositedToday);
  const limitUsedPct = Math.min(
    100,
    Math.round((state.user.depositedToday / Math.max(1, state.user.dailyDepositLimit)) * 100)
  );
  const parsedAmount = Math.max(0, Math.floor(Number(amountStr.replace(/[^0-9]/g, '')) || 0));

  const belowMinimum = parsedAmount > 0 && parsedAmount < 100;
  const exceedsAvailable = direction === 'withdraw' && parsedAmount > available;
  const exceedsDailyLimit =
    direction === 'deposit' && parsedAmount > remainingDailyLimit;
  const canSubmit =
    !processing && parsedAmount >= 100 && !exceedsAvailable && !exceedsDailyLimit;

  // Unified transfer timeline: backend real payments first, else ledger deposits/withdrawals
  const unifiedTransfers = useMemo(() => {
    if (isBackendMode && payments.length > 0) {
      return payments
        .map((p) => {
          const dir: 'deposit' | 'withdraw' = p.direction === 'withdrawal' ? 'withdraw' : 'deposit';
          return {
            id: `pay-${p.id}`,
            paymentId: p.id,
            direction: dir,
            method: normalizeRail(p.rail),
            amount: dir === 'deposit' ? p.amount : -p.amount,
            absAmount: p.amount,
            status: p.status,
            accountHint: p.account_hint || '',
            ts: toTimestampMs(p.created) ?? 0,
          };
        })
        .filter((row) => transferFilter === 'all' || row.direction === transferFilter);
    }

    return state.ledger
      .filter((entry) => entry.kind === 'deposit' || entry.kind === 'withdraw')
      .map((entry) => ({
        id: entry.id,
        paymentId: null as number | null,
        direction: (entry.kind === 'deposit' ? 'deposit' : 'withdraw') as 'deposit' | 'withdraw',
        method: entry.method ?? ('momo' as PaymentMethod),
        amount: entry.amount,
        absAmount: Math.abs(entry.amount),
        status: 'success' as const,
        accountHint: entry.accountHint ?? '',
        ts: toTimestampMs(entry.createdAt) ?? 0,
      }))
      .filter((row) => transferFilter === 'all' || row.direction === transferFilter)
      .slice(0, 15);
  }, [isBackendMode, payments, state.ledger, transferFilter]);

  const buildAccountHint = (): string => {
    if (method === 'momo' || method === 'airtel') return phoneInput.trim();
    if (method === 'bank') {
      const tail = bankAccount.replace(/\s+/g, '').slice(-4);
      return tail ? `${bankName} · ••${tail}` : bankName;
    }
    const digits = cardNumber.replace(/[^0-9]/g, '');
    const tail = digits.slice(-4) || '4242';
    return `•••• ${tail}`;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setProcessing(true);
    const hint = buildAccountHint();
    void (async () => {
      try {
        if (direction === 'deposit') {
          await onDeposit(parsedAmount, method, hint);
        } else {
          await onWithdraw(parsedAmount, method, hint);
        }
      } finally {
        setProcessing(false);
      }
    })();
  };

  const kycStatus = state.user.kycStatus;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto max-w-5xl space-y-5 pb-28 pt-2 lg:space-y-6 lg:pb-12 lg:pt-0"
      data-testid="wallet-view"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="hidden heading-tight text-[30px] text-[var(--text)] md:block">
            {translate(locale, 'wallet.title')}
          </h1>
          <p className="text-xs leading-relaxed text-[var(--muted)] sm:text-sm">
            {translate(locale, 'wallet.playExplainer')}
          </p>
        </div>
        <span className="hidden text-xs font-medium text-[var(--muted)] sm:inline">
          {translate(locale, 'wallet.simulatedTag')}
        </span>
      </div>

      {/* Unified Banking Hero Balance Card */}
      <section
        aria-label={c.totalCash}
        data-testid="wallet-hero-card"
        className="surface-crystal-static rounded-[16px] p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="text-xs font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
            {c.totalCash}
          </div>
          <span className="text-[11px] font-semibold text-[var(--muted)]">
            {translate(locale, 'wallet.simulatedTag')}
          </span>
        </div>
        <div className="heading-tight mt-1 whitespace-nowrap text-[28px] leading-none tabular-nums text-[var(--text)] sm:text-[34px]">
          {formatMoney(totalCash, locale)}
        </div>

        {/* Proportional Available vs Committed cash bar */}
        <div className="mt-3.5 flex h-2 w-full overflow-hidden rounded-full bg-[var(--field)]">
          <div
            style={{ width: `${availablePct}%` }}
            className="bg-[var(--primary)] transition-all duration-300"
          />
          {reservedPct > 0 && (
            <div
              style={{ width: `${reservedPct}%` }}
              className="bg-[#D97706] transition-all duration-300"
            />
          )}
        </div>

        {/* 2-Column Plain-English Breakdown */}
        <div className="mt-3.5 grid grid-cols-2 divide-x divide-[var(--line)] border-t border-[var(--line)] pt-3.5">
          <div className="pr-3 sm:pr-4">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--muted)]">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--primary)]" />
              <span>{translate(locale, 'wallet.available')}</span>
            </div>
            <div className="heading-tight mt-1 text-lg tabular-nums text-[var(--primary)] sm:text-xl">
              {formatMoney(available, locale)}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--muted)]">{c.readyToTrade}</div>
          </div>

          <div className="pl-3 sm:pl-4">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--muted)]">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#D97706]" />
              <span>{c.committedInOrders}</span>
            </div>
            <div className="heading-tight mt-1 text-lg tabular-nums text-[var(--text)] sm:text-xl">
              {formatMoney(reserved, locale)}
            </div>
            <div className="mt-0.5 text-[11px]">
              {reserved > 0 && onOpenPortfolioOrders ? (
                <button
                  type="button"
                  onClick={onOpenPortfolioOrders}
                  className="font-bold text-[var(--primary)] hover:underline"
                >
                  {c.viewOrders} →
                </button>
              ) : (
                <span className="text-[var(--muted)]">{c.heldInOrders}</span>
              )}
            </div>
          </div>
        </div>

        {/* Compact 24h Deposit Limit Footer */}
        <div className="mt-3.5 border-t border-[var(--line)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px]">
            <span className="whitespace-nowrap font-semibold text-[var(--muted)]">
              {c.dailyLimitUsed}:{' '}
              <span className="font-bold tabular-nums text-[var(--text)]">
                {formatMoney(state.user.depositedToday, locale)}
              </span>{' '}
              / {formatMoney(state.user.dailyDepositLimit, locale)}
            </span>
            <span className="shrink-0 whitespace-nowrap font-bold tabular-nums text-[var(--muted)]">
              {formatMoney(remainingDailyLimit, locale)} {c.remaining} ({limitUsedPct}%)
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--field)]">
            <div
              style={{ width: `${limitUsedPct}%` }}
              className={`h-full transition-all ${
                limitUsedPct >= 90 ? 'bg-[#D97706]' : 'bg-[var(--primary)]'
              }`}
            />
          </div>
        </div>
      </section>

      {/* Main transfer panel */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <form
          onSubmit={handleSubmit}
          className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
        >
          {/* Deposit / Withdraw segmented tabs */}
          <div className="grid grid-cols-2 gap-1 rounded-[8px] bg-[var(--field)] p-1">
            {(['deposit', 'withdraw'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setDirection(dir)}
                className={`h-10 rounded-[6px] text-sm font-bold transition-colors ${
                  direction === dir
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {translate(locale, dir === 'deposit' ? 'wallet.deposit' : 'wallet.withdraw')}
              </button>
            ))}
          </div>

          {/* KYC Readiness Notice (shown when withdrawing with unverified ID) */}
          {direction === 'withdraw' && kycStatus && kycStatus !== 'verified' && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs">
              <div className="flex min-w-0 flex-1 items-center gap-2 text-[var(--text)]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#D97706]" />
                <span>
                  {kycStatus === 'pending' ? c.kycPendingTitle : c.kycNeededTitle}
                </span>
              </div>
              {onOpenAccount && (
                <button
                  type="button"
                  onClick={onOpenAccount}
                  className="shrink-0 font-bold text-[var(--primary)] hover:underline"
                >
                  {c.verifyNow} →
                </button>
              )}
            </div>
          )}

          {/* Funding method selector with official-style logos */}
          <div className="mt-5">
            <div className="mb-2.5 flex items-center justify-between text-xs font-bold text-[var(--muted)]">
              <span>{translate(locale, 'wallet.selectMethod')}</span>
              <span className="font-semibold text-[var(--primary)]">{c.feeBadge}</span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {METHODS.map((item) => {
                const active = method === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMethod(item.id)}
                    className={`flex min-h-[76px] flex-col items-start justify-between rounded-[10px] border p-3 text-left transition-colors ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--field)]'
                        : 'border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--field)]/60'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <PaymentMethodBadge method={item.id} />
                      {active && (
                        <Check className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                      )}
                    </div>
                    <span className="mt-1.5 text-xs font-bold text-[var(--text)]">
                      {translate(locale, item.labelKey)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Rail-specific details */}
          <div className="mt-5 space-y-3">
            {(method === 'momo' || method === 'airtel') && (
              <div>
                <label htmlFor="rail-phone" className="text-xs font-bold text-[var(--muted)]">
                  {translate(locale, 'wallet.phoneHint')}
                </label>
                <input
                  id="rail-phone"
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder={method === 'momo' ? '078 123 4567' : '073 123 4567'}
                  className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-medium text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
            )}

            {method === 'bank' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div ref={bankMenuRef} className="relative">
                  <span className="text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'wallet.bankName')}
                  </span>
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={bankMenuOpen}
                    onClick={() => setBankMenuOpen((v) => !v)}
                    className={`mt-1.5 flex h-11 w-full items-center justify-between gap-2 rounded-[8px] border bg-[var(--field)] px-3 text-left text-sm font-medium text-[var(--text)] transition-colors ${
                      bankMenuOpen ? 'border-[var(--primary)]' : 'border-[var(--line)]'
                    }`}
                  >
                    <span className="truncate">{bankName}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[var(--muted)] transition-transform ${
                        bankMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {bankMenuOpen && (
                    <div
                      role="listbox"
                      aria-label={translate(locale, 'wallet.bankName')}
                      className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-56 overflow-y-auto rounded-[10px] border border-[var(--line)] bg-[var(--surface)] py-1 shadow-xl dark:bg-[#242725]"
                    >
                      {RWANDA_BANKS.map((b) => {
                        const active = bankName === b;
                        return (
                          <button
                            key={b}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onClick={() => {
                              setBankName(b);
                              setBankMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold transition-colors ${
                              active
                                ? 'bg-[var(--field)] text-[var(--text)]'
                                : 'text-[var(--text)]/90 hover:bg-[var(--field)]/70'
                            }`}
                          >
                            <span className="truncate">{b}</span>
                            {active && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="rail-acct" className="text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'wallet.accountNumber')}
                  </label>
                  <input
                    id="rail-acct"
                    type="text"
                    value={bankAccount}
                    onChange={(e) => setBankAccount(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-medium text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {method === 'card' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
                <div>
                  <label htmlFor="rail-card" className="text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'wallet.cardNumber')}
                  </label>
                  <input
                    id="rail-card"
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-medium tabular-nums text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="rail-exp" className="text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'wallet.cardExpiry')}
                  </label>
                  <input
                    id="rail-exp"
                    type="text"
                    value={cardExpiry}
                    onChange={(e) => setCardExpiry(e.target.value.slice(0, 5))}
                    className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-medium tabular-nums text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Amount */}
          <div className="mt-5">
            <div className="flex items-center justify-between">
              <label htmlFor="wallet-amount" className="text-xs font-bold text-[var(--muted)]">
                {translate(locale, 'trade.amount')} (RWF)
              </label>
              {direction === 'withdraw' && available >= 100 && (
                <button
                  type="button"
                  onClick={() => setAmountStr(String(available))}
                  className="text-xs font-bold text-[var(--primary)] hover:underline"
                >
                  {c.maxBtn}: {formatMoney(available, locale)}
                </button>
              )}
            </div>
            <div className="mt-1.5 flex h-12 items-center justify-between rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-4 focus-within:border-[var(--primary)]">
              <span className="text-xs font-bold text-[var(--muted)]">RWF</span>
              <input
                id="wallet-amount"
                type="text"
                inputMode="numeric"
                value={parsedAmount > 0 ? formatNumber(parsedAmount, locale) : ''}
                onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9]/g, '').slice(0, 7))}
                placeholder="0"
                className="w-full bg-transparent text-right text-lg font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
              />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {QUICK_DEPOSIT_AMOUNTS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setAmountStr(String(amt))}
                  className={`h-10 rounded-[8px] border text-xs font-bold tabular-nums transition-colors ${
                    parsedAmount === amt
                      ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
                  }`}
                >
                  {formatNumber(amt, locale)}
                </button>
              ))}
            </div>

            {(belowMinimum || exceedsAvailable || exceedsDailyLimit) && (
              <div className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--no-text)]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {belowMinimum
                    ? c.minAmountErr
                    : exceedsAvailable
                      ? `${c.insufficientWithdrawErr} (${formatMoney(available, locale)}).`
                      : `${c.limitExceededErr} (${formatMoney(remainingDailyLimit, locale)}).`}
                </span>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={!canSubmit}
            className="mt-5 flex h-12 w-full items-center justify-center rounded-[8px] bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {processing
              ? translate(locale, 'state.loading')
              : `${translate(locale, direction === 'deposit' ? 'wallet.deposit' : 'wallet.withdraw')} ${formatMoney(parsedAmount, locale)}`}
          </button>

          <div className="mt-4 space-y-1 border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">
            <div>{translate(locale, 'wallet.feeNote')}</div>
            <div>{translate(locale, 'wallet.collateralNote')}</div>
          </div>
        </form>

        {/* Right column: Unified Transfers & Settlement + Responsible play */}
        <div className="space-y-5">
          {/* Unified Transfer Activity (merges real payment rails + statuses + timestamps cleanly) */}
          <div className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
              <span className="text-sm font-extrabold tracking-[-0.01em] text-[var(--text)]">
                {translate(locale, 'wallet.ledger')}
              </span>
              <div className="inline-flex rounded-[7px] border border-[var(--line)] bg-[var(--field)] p-0.5 text-[11px] font-bold">
                {(
                  [
                    ['all', c.filterAll],
                    ['deposit', c.filterDeposits],
                    ['withdraw', c.filterWithdrawals],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTransferFilter(key)}
                    className={`rounded-[5px] px-2 py-0.5 transition-colors whitespace-nowrap ${
                      transferFilter === key
                        ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {unifiedTransfers.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[var(--muted)]">
                {translate(locale, 'portfolio.ledgerEmpty')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)] max-h-[380px] overflow-y-auto">
                {unifiedTransfers.map((item) => {
                  const statusTone =
                    item.status === 'success'
                      ? 'text-[var(--primary)]'
                      : item.status === 'failed'
                        ? 'text-[var(--no)]'
                        : 'text-[#B45309] dark:text-[#FBBF24]';
                  const statusLabel =
                    item.status === 'success'
                      ? c.statusCompleted
                      : item.status === 'failed'
                        ? c.statusFailed
                        : c.statusPending;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <PaymentMethodBadge method={item.method} compact />
                          <span className="text-xs font-bold text-[var(--text)]">
                            {translate(
                              locale,
                              item.direction === 'deposit' ? 'ledger.deposit' : 'ledger.withdraw'
                            )}
                          </span>
                          <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${statusTone}`}>
                            {item.status === 'success' ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : item.status === 'failed' ? (
                              <XCircle className="h-3 w-3" />
                            ) : (
                              <Clock className="h-3 w-3" />
                            )}
                            <span>{statusLabel}</span>
                          </span>
                        </div>
                        <div className="truncate text-[11px] tabular-nums text-[var(--muted)]">
                          {item.ts > 0
                            ? `${formatKigaliDate(item.ts, locale)} · ${formatKigaliTime(item.ts)}`
                            : item.paymentId !== null
                              ? `#${item.paymentId}`
                              : ''}
                          {item.accountHint ? `${item.ts > 0 || item.paymentId !== null ? ' · ' : ''}${item.accountHint}` : ''}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                            item.direction === 'deposit' ? 'text-[var(--primary)]' : 'text-[var(--text)]'
                          }`}
                        >
                          {item.direction === 'deposit' ? '+' : '−'}
                          {formatMoney(item.absAmount, locale)}
                        </span>
                        {item.status === 'pending' && item.paymentId !== null && onRefreshPayment && (
                          <button
                            type="button"
                            disabled={refreshingPaymentId === item.paymentId}
                            onClick={() => {
                              const pid = item.paymentId!;
                              setRefreshingPaymentId(pid);
                              void onRefreshPayment(pid).finally(() => setRefreshingPaymentId(null));
                            }}
                            title={c.checkStatus}
                            className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-2 text-[11px] font-bold text-[var(--text)] hover:bg-[var(--field)] disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`h-3 w-3 ${
                                refreshingPaymentId === item.paymentId ? 'animate-spin' : ''
                              }`}
                            />
                            <span>{c.checkStatus}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Responsible play controls */}
          <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
            <h2 className="text-sm font-extrabold tracking-[-0.01em] text-[var(--text)]">
              {translate(locale, 'limits.title')}
            </h2>

            <div className="mt-3 flex flex-wrap gap-1.5">
              {LIMIT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setLimitStr(String(preset))}
                  className={`rounded-[6px] border px-2.5 py-1 text-[11px] font-bold tabular-nums transition-colors ${
                    Number(limitStr) === preset
                      ? 'border-[var(--primary)] bg-[var(--field)] text-[var(--text)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {preset >= 1000 ? `${preset / 1000}k` : preset}
                </button>
              ))}
            </div>

            <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="daily-limit-input" className="text-xs font-medium text-[var(--muted)]">
                  {translate(locale, 'limits.deposit')} (RWF)
                </label>
                <input
                  id="daily-limit-input"
                  type="number"
                  min={1000}
                  step={1000}
                  value={limitStr}
                  onChange={(e) => setLimitStr(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-bold tabular-nums text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => onUpdateLimit(Math.max(1000, Number(limitStr) || 100000))}
                className="h-10 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-4 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] whitespace-nowrap"
              >
                {translate(locale, 'trade.confirm')}
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
              <div className="text-xs text-[var(--muted)]">
                {state.user.onBreak
                  ? translate(locale, 'limits.breakActive')
                  : translate(locale, 'limits.pauseHint')}
              </div>
              <button
                type="button"
                disabled={isBackendMode && state.user.onBreak}
                onClick={() => void onToggleBreak()}
                className={`h-9 rounded-[8px] px-3.5 text-xs font-bold transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-55 ${
                  state.user.onBreak
                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                    : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
                }`}
              >
                {state.user.onBreak
                  ? isBackendMode
                    ? translate(locale, 'limits.breakActive')
                    : translate(locale, 'limits.resume')
                  : translate(locale, 'limits.break')}
              </button>
            </div>

            {!isBackendMode && (
              <div className="mt-4 border-t border-[var(--line)] pt-3.5">
                <button
                  type="button"
                  onClick={onResetDemo}
                  className="text-xs font-bold text-[var(--no)] hover:underline"
                >
                  {translate(locale, 'wallet.resetDemo')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
};
