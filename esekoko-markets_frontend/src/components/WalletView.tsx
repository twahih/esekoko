import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { QUICK_DEPOSIT_AMOUNTS, RWANDA_BANKS } from '../constants/payments';
import { getAvailableCash, getReservedCash } from '../engine';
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
}

const METHODS: Array<{ id: PaymentMethod; labelKey: 'wallet.method.momo' | 'wallet.method.airtel' | 'wallet.method.bank' | 'wallet.method.card' }> = [
  { id: 'momo', labelKey: 'wallet.method.momo' },
  { id: 'airtel', labelKey: 'wallet.method.airtel' },
  { id: 'bank', labelKey: 'wallet.method.bank' },
  { id: 'card', labelKey: 'wallet.method.card' },
];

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
}) => {
  const [refreshingPaymentId, setRefreshingPaymentId] = useState<number | null>(null);
  const [direction, setDirection] = useState<'deposit' | 'withdraw'>('deposit');
  const [method, setMethod] = useState<PaymentMethod>('momo');
  const [amountStr, setAmountStr] = useState('10000');
  const [phoneInput, setPhoneInput] = useState(state.user.phone || '078 123 4567');
  const [bankName, setBankName] = useState<string>(RWANDA_BANKS[0]);
  const [bankAccount, setBankAccount] = useState('00040-00123456-78');
  const [cardNumber, setCardNumber] = useState('4242 •••• •••• 4242');
  const [cardExpiry, setCardExpiry] = useState('08/29');
  const [limitStr, setLimitStr] = useState(String(state.user.dailyDepositLimit));
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    setLimitStr(String(state.user.dailyDepositLimit));
  }, [state.user.dailyDepositLimit]);

  const available = getAvailableCash(state);
  const reserved = getReservedCash(state);
  const parsedAmount = Math.max(0, Math.floor(Number(amountStr.replace(/[^0-9]/g, '')) || 0));

  const paymentHistory = state.ledger
    .filter((entry) => entry.kind === 'deposit' || entry.kind === 'withdraw')
    .slice(0, 10);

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
    if (processing || parsedAmount < 100) return;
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

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto max-w-4xl space-y-6 pb-24 lg:pb-12"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[30px]">
            {translate(locale, 'wallet.title')}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {translate(locale, 'wallet.playExplainer')}
          </p>
        </div>
        <span className="text-xs font-medium text-[var(--muted)]">
          {translate(locale, 'wallet.simulatedTag')}
        </span>
      </div>

      {/* Balance strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'wallet.available')}
          </div>
          <div className="heading-tight mt-1 text-2xl text-[var(--text)]">
            {formatMoney(available, locale)}
          </div>
        </div>
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'portfolio.reserved')}
          </div>
          <div className="heading-tight mt-1 text-2xl text-[var(--text)]">
            {formatMoney(reserved, locale)}
          </div>
        </div>
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'wallet.depositedToday')}
          </div>
          <div className="heading-tight mt-1 text-2xl text-[var(--text)]">
            {formatMoney(state.user.depositedToday, locale)}
          </div>
        </div>
      </div>

      {/* Main transfer panel */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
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
                    ? 'bg-[var(--surface)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {translate(locale, dir === 'deposit' ? 'wallet.deposit' : 'wallet.withdraw')}
              </button>
            ))}
          </div>

          {/* Funding method selector with official-style logos */}
          <div className="mt-5">
            <div className="mb-2.5 text-xs font-bold text-[var(--muted)]">
              {translate(locale, 'wallet.selectMethod')}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {METHODS.map((item) => {
                const active = method === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMethod(item.id)}
                    className={`flex min-h-[68px] flex-col items-start justify-between rounded-[10px] border p-3 text-left transition-colors ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--field)]'
                        : 'border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--field)]/60'
                    }`}
                  >
                    <PaymentMethodBadge method={item.id} />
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
                  className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-medium text-[var(--text)] focus:outline-none"
                />
              </div>
            )}

            {method === 'bank' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="rail-bank" className="text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'wallet.bankName')}
                  </label>
                  <select
                    id="rail-bank"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-medium text-[var(--text)] focus:outline-none"
                  >
                    {RWANDA_BANKS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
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
                    className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-medium text-[var(--text)] focus:outline-none"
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
                    className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-medium text-[var(--text)] focus:outline-none"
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
                    onChange={(e) => setCardExpiry(e.target.value)}
                    className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-medium text-[var(--text)] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Amount */}
          <div className="mt-5">
            <label htmlFor="wallet-amount" className="text-xs font-bold text-[var(--muted)]">
              {translate(locale, 'trade.amount')} (RWF)
            </label>
            <input
              id="wallet-amount"
              type="text"
              inputMode="numeric"
              value={parsedAmount > 0 ? String(parsedAmount) : ''}
              onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9]/g, '').slice(0, 7))}
              className="mt-1.5 h-12 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-4 text-lg font-extrabold text-[var(--text)] focus:outline-none"
            />

            <div className="mt-3 grid grid-cols-4 gap-2">
              {QUICK_DEPOSIT_AMOUNTS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setAmountStr(String(amt))}
                  className={`h-10 rounded-[8px] border text-xs font-bold transition-colors ${
                    parsedAmount === amt
                      ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
                  }`}
                >
                  {formatNumber(amt, locale)}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={processing || parsedAmount < 100}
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

        {/* Right column: Recent transfers + Responsible play */}
        <div className="space-y-5">
          {/* Transfer History */}
          <div className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="border-b border-[var(--line)] px-4 py-3 text-sm font-extrabold tracking-[-0.01em] text-[var(--text)]">
              {translate(locale, 'wallet.ledger')}
            </div>
            {paymentHistory.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[var(--muted)]">
                {translate(locale, 'portfolio.ledgerEmpty')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {paymentHistory.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        {item.method && <PaymentMethodBadge method={item.method} compact />}
                        <span className="text-xs font-bold text-[var(--text)]">
                          {translate(locale, item.kind === 'deposit' ? 'ledger.deposit' : 'ledger.withdraw')}
                        </span>
                      </div>
                      <div className="truncate text-[11px] text-[var(--muted)]">
                        {formatKigaliDate(item.createdAt, locale)} · {formatKigaliTime(item.createdAt)}
                        {item.accountHint ? ` · ${item.accountHint}` : ''}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-bold tabular-nums whitespace-nowrap ${
                        item.amount >= 0 ? 'text-[var(--primary)]' : 'text-[var(--text)]'
                      }`}
                    >
                      {item.amount > 0 ? '+' : ''}
                      {formatMoney(item.amount, locale)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live Backend Payment Status & Refresh */}
          {isBackendMode && payments.length > 0 && (
            <div className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              <div className="border-b border-[var(--line)] px-4 py-3 text-sm font-extrabold tracking-[-0.01em] text-[var(--text)]">
                Payment status
              </div>
              <div className="divide-y divide-[var(--line)]">
                {payments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold capitalize text-[var(--text)]">
                        {p.direction} · #{p.id}
                      </div>
                      <div className="mt-0.5 text-[11px] font-semibold uppercase text-[var(--muted)]">
                        {p.status}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span
                        className={`font-bold tabular-nums whitespace-nowrap ${
                          p.direction === 'deposit' ? 'text-[var(--primary)]' : 'text-[var(--text)]'
                        }`}
                      >
                        {formatMoney(p.amount, locale)}
                      </span>
                      {p.status === 'pending' && onRefreshPayment && (
                        <button
                          type="button"
                          disabled={refreshingPaymentId === p.id}
                          onClick={() => {
                            setRefreshingPaymentId(p.id);
                            void onRefreshPayment(p.id).finally(() => setRefreshingPaymentId(null));
                          }}
                          className="h-7 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[11px] font-bold text-[var(--text)] hover:bg-[var(--field)] disabled:opacity-50"
                        >
                          {refreshingPaymentId === p.id ? '...' : 'Refresh'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Responsible play controls */}
          <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
            <h2 className="text-sm font-extrabold tracking-[-0.01em] text-[var(--text)]">
              {translate(locale, 'limits.title')}
            </h2>

            <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-end">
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
                  className="mt-1.5 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-bold tabular-nums text-[var(--text)] focus:outline-none"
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
