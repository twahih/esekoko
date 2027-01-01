import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Check, ChevronDown, ChevronRight, X, Zap } from 'lucide-react';
import { QUICK_DEPOSIT_AMOUNTS, RWANDA_BANKS } from '../constants/payments';
import { formatMoney, formatNumber, translate, type Locale } from '../i18n';
import type { ExchangeState, PaymentMethod } from '../types';
import {
  AirtelMoneyLogo,
  BankTransferLogo,
  CardLogos,
  MoMoLogo,
} from './PaymentLogos';

interface DepositModalProps {
  state: ExchangeState;
  availableCash: number;
  locale: Locale;
  onClose: () => void;
  onDeposit: (amount: number, method: PaymentMethod, accountHint?: string) => boolean | Promise<boolean>;
  onWithdraw: (amount: number, method: PaymentMethod, accountHint?: string) => boolean | Promise<boolean>;
  onOpenFullWallet: () => void;
}

export const DepositModal: React.FC<DepositModalProps> = ({
  state,
  availableCash,
  locale,
  onClose,
  onDeposit,
  onWithdraw,
  onOpenFullWallet,
}) => {
  const [direction, setDirection] = useState<'deposit' | 'withdraw'>('deposit');
  const [selected, setSelected] = useState<PaymentMethod | null>(null);
  const [amountStr, setAmountStr] = useState('5000');
  const [phone, setPhone] = useState(state.user.phone || '078 000 0000');
  const [bank, setBank] = useState<string>(RWANDA_BANKS[0]);
  const [bankMenuOpen, setBankMenuOpen] = useState(false);
  const [accountNo, setAccountNo] = useState('');
  const [cardNo, setCardNo] = useState('');
  const [expiry, setExpiry] = useState('');
  const [processing, setProcessing] = useState(false);
  const bankMenuRef = useRef<HTMLDivElement>(null);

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

  const isWithdraw = direction === 'withdraw';
  const remaining = Math.max(0, state.user.dailyDepositLimit - state.user.depositedToday);
  const parsedAmount = Math.max(0, Math.floor(Number(amountStr.replace(/[^0-9]/g, '')) || 0));
  const exceedsAvailable = isWithdraw && parsedAmount > availableCash;

  const methods: Array<{
    id: PaymentMethod;
    title: string;
    subtitle: string;
    tag?: string;
    disabled?: boolean;
    Logo: React.ReactNode;
  }> = [
    {
      id: 'momo',
      title: translate(locale, 'wallet.method.momo'),
      subtitle: translate(locale, 'deposit.momoSub'),
      tag: translate(locale, 'deposit.mostPopular'),
      Logo: <MoMoLogo className="h-7 w-12" />,
    },
    {
      id: 'airtel',
      title: translate(locale, 'wallet.method.airtel'),
      subtitle: 'Instant Airtel Money RW transfer',
      Logo: <AirtelMoneyLogo className="h-7 w-12" />,
    },
    {
      id: 'card',
      title: translate(locale, 'wallet.method.card'),
      subtitle: 'Visa & Mastercard checkout',
      Logo: <CardLogos className="h-7 w-auto" />,
    },
    {
      id: 'bank',
      title: translate(locale, 'wallet.method.bank'),
      subtitle: 'Local Rwandan bank transfer',
      Logo: <BankTransferLogo className="h-7 w-12" />,
    },
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || parsedAmount < 100 || exceedsAvailable || processing) return;

    let hint = '';
    if (selected === 'momo' || selected === 'airtel') hint = phone.trim();
    else if (selected === 'bank') hint = `${bank.split(' ')[0]} · ${accountNo.slice(-4) || 'demo'}`;
    else if (selected === 'card') hint = `•••• ${cardNo.replace(/\s+/g, '').slice(-4) || '4242'}`;

    setProcessing(true);
    window.setTimeout(() => {
      void (async () => {
        try {
          const ok = await (isWithdraw
            ? onWithdraw(parsedAmount, selected, hint)
            : onDeposit(parsedAmount, selected, hint));
          if (ok) onClose();
        } finally {
          setProcessing(false);
        }
      })();
    }, 250);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        onClick={onClose}
        className="glass-backdrop fixed inset-0"
      />
      <motion.div
        initial={{ y: '100%', opacity: 0.9 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: '100%', opacity: 0.9 }}
        transition={{ type: 'spring', stiffness: 400, damping: 38 }}
        role="dialog"
        aria-modal="true"
        aria-label={
          isWithdraw ? translate(locale, 'wallet.withdraw') : translate(locale, 'wallet.deposit')
        }
        className="glass-modal relative z-10 w-full overflow-hidden rounded-t-[20px] sm:max-w-[460px] sm:rounded-[16px]"
      >
        {/* Top bar with Deposit / Withdraw segmented toggle */}
        <div className="relative flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
          {selected ? (
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-label="Back to payment methods"
              className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          ) : (
            <span className="w-8" />
          )}

          <div
            role="tablist"
            aria-label="Transfer direction"
            className="inline-flex rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isWithdraw}
              onClick={() => setDirection('deposit')}
              className={`rounded-[6px] px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.04em] transition-colors ${
                !isWithdraw
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {translate(locale, 'wallet.deposit')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isWithdraw}
              onClick={() => setDirection('withdraw')}
              className={`rounded-[6px] px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.04em] transition-colors ${
                isWithdraw
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {translate(locale, 'wallet.withdraw')}
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close transfer modal"
            className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step 1: Payment rail selector list (matching Kalshi screenshot!) */}
        {!selected ? (
          <div className="p-5 pb-safe">
            <div className="mb-4 flex items-center gap-2 text-xs text-[var(--muted)]">
              <Zap className="h-3.5 w-3.5 text-[var(--primary)]" />
              <span>{translate(locale, 'wallet.simulatedTag')}</span>
            </div>

            <div className="space-y-2.5">
              {methods.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={m.disabled}
                  aria-disabled={m.disabled ? 'true' : undefined}
                  onClick={m.disabled ? undefined : () => setSelected(m.id)}
                  className={`group flex w-full items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] px-4 py-3.5 text-left transition-colors ${
                    m.disabled
                      ? 'cursor-not-allowed bg-[var(--surface-subtle)] opacity-55'
                      : 'bg-[var(--surface)] hover:border-[var(--muted)]/60 hover:bg-[var(--field)]/45'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className={`flex shrink-0 items-center justify-center ${m.disabled ? 'grayscale' : ''}`}>
                      {m.Logo}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-extrabold text-[var(--text)]">
                        {m.title}
                      </div>
                      <div className="truncate text-[11px] text-[var(--muted)]">{m.subtitle}</div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {m.tag && (
                      <span
                        className={
                          m.disabled
                            ? 'rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)] whitespace-nowrap'
                            : 'hidden text-[11px] font-bold text-[var(--primary)] sm:inline'
                        }
                      >
                        {m.tag}
                      </span>
                    )}
                    {!m.disabled && (
                      <ChevronRight className="h-4 w-4 text-[var(--muted)] transition-transform group-hover:translate-x-0.5" />
                    )}
                  </div>
                </button>
              ))}
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-[var(--line)] pt-4 text-xs">
              <span className="tabular-nums text-[var(--muted)]">
                {isWithdraw
                  ? `${translate(locale, 'wallet.available')}: ${formatMoney(availableCash, locale)}`
                  : translate(locale, 'deposit.remainingToday', {
                      remaining: formatMoney(remaining, locale),
                    })}
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullWallet();
                }}
                className="font-bold text-[var(--primary)] hover:underline"
              >
                {translate(locale, 'wallet.title')} →
              </button>
            </div>
          </div>
        ) : (
          /* Step 2: Amount & rail details form */
          <form onSubmit={handleSubmit} className="space-y-4 p-5 pb-safe">
            <div className="flex items-center justify-between rounded-[10px] bg-[var(--field)]/70 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5">
                {methods.find((m) => m.id === selected)?.Logo}
                <span className="text-sm font-extrabold text-[var(--text)]">
                  {methods.find((m) => m.id === selected)?.title}
                </span>
              </div>
              <span className="text-[11px] font-medium text-[var(--muted)]">
                {translate(locale, 'deposit.playMoney')}
              </span>
            </div>

            {/* Amount input */}
            <div className="space-y-2">
              <div className="flex h-12 items-center justify-between rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-3.5 focus-within:border-[var(--primary)]">
                <label htmlFor="dep-modal-amount" className="text-xs font-bold text-[var(--muted)]">
                  {translate(locale, 'trade.amount')}
                </label>
                <div className="flex items-center gap-1">
                  {locale !== 'fr' && (
                    <span className="text-sm font-bold text-[var(--muted)]">RWF</span>
                  )}
                  <input
                    id="dep-modal-amount"
                    type="text"
                    inputMode="numeric"
                    value={parsedAmount > 0 ? formatNumber(parsedAmount, locale) : ''}
                    onChange={(e) =>
                      setAmountStr(e.target.value.replace(/[^0-9]/g, '').slice(0, 7))
                    }
                    placeholder="0"
                    className="w-28 bg-transparent text-right text-lg font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                  />
                  {locale === 'fr' && (
                    <span className="text-sm font-bold text-[var(--muted)]">RWF</span>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {QUICK_DEPOSIT_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setAmountStr(String(amt))}
                    className={`h-8 rounded-[6px] border text-[11px] font-bold tabular-nums transition-colors ${
                      parsedAmount === amt
                        ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                        : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
                    }`}
                  >
                    {formatNumber(amt, locale)}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between text-[11px] tabular-nums">
                <span className="text-[var(--muted)]">
                  {isWithdraw
                    ? `${translate(locale, 'wallet.available')}: ${formatMoney(availableCash, locale)}`
                    : translate(locale, 'deposit.remainingToday', {
                        remaining: formatMoney(remaining, locale),
                      })}
                </span>
                {exceedsAvailable && (
                  <span className="font-bold text-[var(--no-text)]">
                    {translate(locale, 'error.balance')}
                  </span>
                )}
              </div>
            </div>

            {/* Rail-specific fields */}
            {(selected === 'momo' || selected === 'airtel') && (
              <div>
                <label
                  htmlFor="dep-modal-phone"
                  className="mb-1 block text-xs font-bold text-[var(--muted)]"
                >
                  {translate(locale, 'wallet.phoneHint')}
                </label>
                <input
                  id="dep-modal-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-bold text-[var(--text)] focus:outline-none"
                />
              </div>
            )}

            {selected === 'bank' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div ref={bankMenuRef} className="relative">
                  <span className="mb-1 block text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'wallet.bankName')}
                  </span>
                  <button
                    id="dep-modal-bank"
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={bankMenuOpen}
                    onClick={() => setBankMenuOpen((v) => !v)}
                    className={`flex h-11 w-full items-center justify-between gap-2 rounded-[8px] border bg-[var(--field)] px-3 text-left text-xs font-bold text-[var(--text)] transition-colors ${
                      bankMenuOpen ? 'border-[var(--primary)]' : 'border-[var(--line)]'
                    }`}
                  >
                    <span className="truncate">{bank}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 text-[var(--muted)] transition-transform ${
                        bankMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {bankMenuOpen && (
                    <div
                      role="listbox"
                      aria-label={translate(locale, 'wallet.bankName')}
                      className="glass-popover absolute bottom-full left-0 right-0 z-30 mb-1.5 max-h-48 overflow-y-auto rounded-[10px] py-1"
                    >
                      {RWANDA_BANKS.map((b) => {
                        const active = bank === b;
                        return (
                          <button
                            key={b}
                            type="button"
                            role="option"
                            aria-selected={active}
                            onClick={() => {
                              setBank(b);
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
                  <label
                    htmlFor="dep-modal-acct"
                    className="mb-1 block text-xs font-bold text-[var(--muted)]"
                  >
                    {translate(locale, 'wallet.accountNumber')}
                  </label>
                  <input
                    id="dep-modal-acct"
                    type="text"
                    value={accountNo}
                    onChange={(e) => setAccountNo(e.target.value)}
                    placeholder="00040-00123456"
                    className="h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {selected === 'card' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_110px]">
                <div>
                  <label
                    htmlFor="dep-modal-card"
                    className="mb-1 block text-xs font-bold text-[var(--muted)]"
                  >
                    {translate(locale, 'wallet.cardNumber')}
                  </label>
                  <input
                    id="dep-modal-card"
                    type="text"
                    inputMode="numeric"
                    value={cardNo}
                    onChange={(e) => setCardNo(e.target.value.slice(0, 19))}
                    placeholder="4242 •••• •••• 4242"
                    className="h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm tabular-nums text-[var(--text)] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="dep-modal-exp"
                    className="mb-1 block text-xs font-bold text-[var(--muted)]"
                  >
                    {translate(locale, 'wallet.cardExpiry')}
                  </label>
                  <input
                    id="dep-modal-exp"
                    type="text"
                    value={expiry}
                    onChange={(e) => setExpiry(e.target.value.slice(0, 5))}
                    placeholder="08/29"
                    className="h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm tabular-nums text-[var(--text)] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={parsedAmount < 100 || exceedsAvailable || processing}
              className="flex h-11 w-full items-center justify-center rounded-[8px] bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-45"
            >
              {processing
                ? '...'
                : `${translate(locale, isWithdraw ? 'wallet.withdraw' : 'wallet.deposit')} ${formatMoney(parsedAmount, locale)}`}
            </button>

            <p className="text-center text-[11px] text-[var(--muted)]">
              {translate(locale, 'wallet.playExplainer')}
            </p>
          </form>
        )}
      </motion.div>
    </div>
  );
};
