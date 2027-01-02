import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight, Search, X } from 'lucide-react';
import { useOptionalBackendBridge } from '../api/ExchangeServicesContext';
import { getAvailableCash } from '../shared/stateSelectors';
import { formatMoney, type Locale } from '../i18n';
import type { NbaComboLeg, NbaGame } from '../sports/nbaTypes';
import type { ExchangeState } from '../types';
import { ComboDiamondIcon } from './ComboLaunchButton';
import { getReceiptCopy, useOptionalFeedback } from './feedback';
import {
  buildComboEventCards,
  buildFeaturedCombos,
  computeLocalComboQuote,
  filterComboSections,
} from '../features/combos/catalog';
import { ComboCategoryStrip, FeaturedCombosStrip } from '../features/combos/ComboDiscoveryChrome';
import { ComboEventCard } from '../features/combos/ComboEventCard';
import { ComboSlipPanel } from '../features/combos/ComboSlipPanel';
import {
  MAX_COMBO_LEGS,
  type BuilderCategoryId,
  type BuilderOutcomeRow,
} from '../features/combos/types';

interface ComboBuilderModalProps {
  open: boolean;
  onClose: () => void;
  state: ExchangeState;
  locale: Locale;
  comboLegs: NbaComboLeg[];
  backendNbaGames?: NbaGame[];
  onChangeComboLegs: (legs: NbaComboLeg[]) => void;
  onNotify?: (message: string) => void;
}

export const ComboBuilderModal: React.FC<ComboBuilderModalProps> = ({
  open,
  onClose,
  state,
  locale,
  comboLegs,
  backendNbaGames = [],
  onChangeComboLegs,
  onNotify,
}) => {
  const bridge = useOptionalBackendBridge();
  const feedback = useOptionalFeedback();
  const isBackendMode = bridge?.services.core.kind === 'backend';
  const availableCash = useMemo(() => getAvailableCash(state), [state]);
  const feePerContract = state.feePerContract ?? 1;

  const [activeCategory, setActiveCategory] = useState<BuilderCategoryId>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [helpOpen, setHelpOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [qtyStr, setQtyStr] = useState('10');
  const [tif, setTif] = useState<'gtc' | 'ioc' | 'fok'>('gtc');
  const [postOnly, setPostOnly] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const [serverQuote, setServerQuote] = useState<{
    total_cost: number;
    total_fee: number;
    max_payout: number;
  } | null>(null);
  const [recentCombos, setRecentCombos] = useState<Array<Record<string, unknown>>>([]);
  const [showRecent, setShowRecent] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Lock body scroll & handle Escape while modal is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mobileDrawerOpen) setMobileDrawerOpen(false);
        else if (helpOpen) setHelpOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, mobileDrawerOpen, helpOpen]);

  useEffect(() => {
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [searchOpen]);

  // Fetch recent combos when opened
  useEffect(() => {
    if (!open || !bridge?.services.core.listCombos || !state.user.signedIn) return;
    let active = true;
    void bridge.services.core.listCombos().then((res) => {
      if (active && res.ok && Array.isArray(res.data)) {
        setRecentCombos(res.data.slice(0, 6));
      }
    });
    return () => {
      active = false;
    };
  }, [open, bridge, state.user.signedIn]);

  const eventCards = useMemo(
    () => buildComboEventCards({ backendNbaGames, state, locale, isBackendMode }),
    [backendNbaGames, state, locale, isBackendMode]
  );

  const featuredCombos = useMemo(() => buildFeaturedCombos(eventCards), [eventCards]);

  const filteredSections = useMemo(
    () => filterComboSections(eventCards, activeCategory, searchQuery),
    [eventCards, activeCategory, searchQuery]
  );

  const qty = Math.max(1, Math.min(10000, Math.floor(Number(qtyStr.replace(/[^0-9]/g, '')) || 1)));

  const tradableLegs = useMemo(
    () => comboLegs.filter((l) => Boolean(l.backendMarketId)),
    [comboLegs]
  );
  const hasSampleLeg = tradableLegs.length < comboLegs.length;

  const localQuote = useMemo(
    () => computeLocalComboQuote(comboLegs, qty, feePerContract),
    [comboLegs, qty, feePerContract]
  );

  // Call backend/mock quoteCombo API whenever tradable legs or qty change
  useEffect(() => {
    if (!open || tradableLegs.length < 2 || tradableLegs.length !== comboLegs.length) {
      setServerQuote(null);
      return;
    }
    const quoteFn = bridge?.services.core.quoteCombo;
    if (!quoteFn || !state.user.signedIn) {
      setServerQuote(null);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void quoteFn(
        tradableLegs.map((l) => ({
          marketId: l.backendMarketId!,
          side: l.side,
          price: Math.max(1, Math.min(99, l.prob)),
          qty,
          tif,
          postOnly: tif === 'gtc' ? postOnly : false,
          contractType: l.contractType ?? 'moneyline',
        }))
      ).then((res) => {
        if (active && res.ok && res.data) {
          setServerQuote({
            total_cost: res.data.total_cost,
            total_fee: res.data.total_fee,
            max_payout: res.data.max_payout,
          });
        } else if (active) {
          setServerQuote(null);
        }
      });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, bridge, state.user.signedIn, tradableLegs, comboLegs.length, qty, tif, postOnly]);

  const effectiveTotalCost = serverQuote
    ? serverQuote.total_cost + serverQuote.total_fee
    : localQuote.totalCost;
  const effectiveFees = serverQuote ? serverQuote.total_fee : localQuote.fees;
  const effectiveMaxPayout = serverQuote ? serverQuote.max_payout : localQuote.maxPayout;
  const insufficientBalance = comboLegs.length >= 2 && effectiveTotalCost > availableCash;

  const toggleOutcome = (row: BuilderOutcomeRow, pickNo: boolean) => {
    setSubmitError(null);
    setSubmitSuccess(null);
    const chosenSide = pickNo ? row.noSide : row.yesSide;
    const chosenProb = pickNo ? row.noProb : row.yesProb;
    const chosenSelectionId = `${row.selectionId}:${pickNo ? 'no' : 'yes'}`;
    const existingExact = comboLegs.find((l) => l.selectionId === chosenSelectionId);

    if (existingExact) {
      onChangeComboLegs(comboLegs.filter((l) => l.selectionId !== chosenSelectionId));
      return;
    }

    // Replace any existing leg targeting the SAME underlying market (distinct-market combo rule)
    const withoutSameMarket = comboLegs.filter((l) => {
      if (row.backendMarketId && l.backendMarketId) {
        return l.backendMarketId !== row.backendMarketId;
      }
      return l.eventTitle !== row.eventTitle;
    });

    if (withoutSameMarket.length >= MAX_COMBO_LEGS) {
      setSubmitError(`Maximum ${MAX_COMBO_LEGS} legs allowed in one combo.`);
      return;
    }

    const nextLeg: NbaComboLeg = {
      selectionId: chosenSelectionId,
      eventTitle: row.eventTitle,
      outcomeLabel: pickNo ? `No · ${row.outcomeLabel}` : row.outcomeLabel,
      teamCode: row.teamCode,
      logoSrc: row.logoSrc,
      logoPad: row.logoPad,
      color: row.color,
      side: chosenSide,
      prob: chosenProb,
      subtitle: row.subtitle,
      contractType: row.contractType,
      backendMarketId: row.backendMarketId,
    };
    onChangeComboLegs([...withoutSameMarket, nextLeg]);
  };

  const isSelected = (row: BuilderOutcomeRow, pickNo: boolean) => {
    const id = `${row.selectionId}:${pickNo ? 'no' : 'yes'}`;
    return comboLegs.some((l) => l.selectionId === id);
  };

  const canPlaceCombo =
    !submitting &&
    state.user.signedIn &&
    comboLegs.length >= 2 &&
    comboLegs.length <= MAX_COMBO_LEGS &&
    !hasSampleLeg &&
    !insufficientBalance &&
    typeof bridge?.services.core.placeCombo === 'function';

  const handlePlaceCombo = async () => {
    const placeComboFn = bridge?.services.core.placeCombo;
    if (!canPlaceCombo || !placeComboFn || !bridge) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmitting(true);
    const effectiveTif: 'gtc' | 'ioc' | 'fok' = tif === 'gtc' && !postOnly ? 'ioc' : tif;
    const res = await placeComboFn(
      tradableLegs.map((leg) => ({
        marketId: leg.backendMarketId!,
        side: leg.side,
        price: Math.max(1, Math.min(99, leg.prob)),
        qty,
        tif: effectiveTif,
        postOnly: effectiveTif === 'gtc' ? postOnly : false,
        contractType: leg.contractType ?? 'moneyline',
      }))
    );
    setSubmitting(false);

    if (!res.ok) {
      const errMsg = res.error ?? 'Combo order rejected';
      const copy = getReceiptCopy(locale);
      setSubmitError(errMsg);
      feedback?.showResult({
        status: 'error',
        statusLabel: copy.status.error,
        title: copy.orderFailed,
        subtitle: errMsg,
        primaryLabel: copy.tryAgain,
      });
      return;
    }

    await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
    const comboId = res.data?.combo_id ?? '';
    const copy = getReceiptCopy(locale);
    const msg = `Combo${comboId ? ` #${comboId}` : ''} placed — ${tradableLegs.length} legs (${qty} contracts/leg)`;
    setSubmitSuccess(msg);
    if (feedback) {
      feedback.showResult({
        status: 'success',
        statusLabel: copy.status.success,
        title: 'Combo placed',
        amount: `${tradableLegs.length} legs`,
        subtitle: `${qty} contracts per leg`,
        referenceId: comboId ? `CMB-${comboId}` : undefined,
        referenceLabel: copy.reference,
        copiedLabel: copy.copied,
        primaryLabel: copy.done,
      });
    } else {
      onNotify?.(msg);
    }
    onChangeComboLegs([]);
    setMobileDrawerOpen(false);
    if (bridge.services.core.listCombos) {
      const updated = await bridge.services.core.listCombos();
      if (updated.ok && Array.isArray(updated.data)) {
        setRecentCombos(updated.data.slice(0, 6));
      }
    }
  };

  const slipProps = {
    locale,
    signedIn: state.user.signedIn,
    comboLegs,
    availableCash,
    qty,
    qtyStr,
    tif,
    postOnly,
    helpOpen,
    submitting,
    submitError,
    submitSuccess,
    hasSampleLeg,
    insufficientBalance,
    canPlaceCombo,
    combinedProbPct: localQuote.combinedProbPct,
    multiplier: localQuote.multiplier,
    effectiveFees,
    effectiveTotalCost,
    effectiveMaxPayout,
    recentCombos,
    showRecent,
    onToggleHelp: () => setHelpOpen((v) => !v),
    onCloseDrawer: () => setMobileDrawerOpen(false),
    onChangeComboLegs,
    onClearError: () => setSubmitError(null),
    onChangeQtyStr: setQtyStr,
    onChangeTif: setTif,
    onChangePostOnly: setPostOnly,
    onPlaceCombo: () => void handlePlaceCombo(),
    onToggleShowRecent: () => setShowRecent((v) => !v),
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Combo builder"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--bg)] text-[var(--text)]"
        >
          {/* STICKY TOP BAR */}
          <header className="glass-bar sticky top-0 z-20 shrink-0">
            <div className="mx-auto flex h-14 max-w-[1260px] items-center justify-between px-4 sm:px-6">
              <div className="w-20" />
              <h1 className="heading-tight text-base font-extrabold tracking-tight text-[var(--text)] sm:text-[17px]">
                Combo builder
              </h1>
              <div className="flex w-20 items-center justify-end gap-2">
                <button
                  type="button"
                  aria-label="Search markets in combo builder"
                  onClick={() => setSearchOpen((v) => !v)}
                  className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                    searchOpen
                      ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
                  }`}
                >
                  <Search className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Close combo builder"
                  onClick={onClose}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {searchOpen && (
              <div className="border-t border-[var(--line)] bg-[var(--surface)]/80 px-4 py-2.5">
                <div className="mx-auto flex max-w-[680px] items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2">
                  <Search className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search NBA, economy, finance, soccer, weather..."
                    className="w-full bg-transparent text-xs font-medium text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-[var(--muted)] hover:text-[var(--text)]"
                      aria-label="Clear search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </header>

          {/* SCROLLABLE MAIN BODY */}
          <div className="min-h-0 flex-1 overflow-y-auto pb-28 lg:pb-12">
            <ComboCategoryStrip
              activeCategory={activeCategory}
              onSelectCategory={setActiveCategory}
            />

            <div className="mx-auto max-w-[1260px] space-y-6 px-4 pt-5 sm:px-6">
              <FeaturedCombosStrip
                ideas={featuredCombos}
                locale={locale}
                onApplyIdea={(legs) => {
                  setSubmitError(null);
                  setSubmitSuccess(null);
                  onChangeComboLegs(legs);
                }}
              />

              {/* 2-Column Main Workspace */}
              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
                {/* LEFT COLUMN: Grouped Market Sections */}
                <div className="min-w-0 space-y-7">
                  {filteredSections.length === 0 ? (
                    <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-14 text-center">
                      <p className="text-sm font-semibold text-[var(--muted)]">
                        No markets match your filter.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCategory('all');
                          setSearchQuery('');
                        }}
                        className="mt-3 rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-1.5 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                      >
                        Show all markets
                      </button>
                    </div>
                  ) : (
                    filteredSections.map((section) => (
                      <section key={section.id} className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="heading-tight text-[17px] font-extrabold text-[var(--text)]">
                            {section.title}
                          </h2>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveCategory(activeCategory === section.id ? 'all' : section.id)
                            }
                            aria-label={`Filter ${section.title}`}
                            className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="space-y-3">
                          {section.cards.map((card) => (
                            <ComboEventCard
                              key={card.id}
                              card={card}
                              locale={locale}
                              expanded={Boolean(expandedCards[card.id])}
                              isSelected={isSelected}
                              onToggleOutcome={toggleOutcome}
                              onExpand={() =>
                                setExpandedCards((prev) => ({ ...prev, [card.id]: true }))
                              }
                            />
                          ))}
                        </div>
                      </section>
                    ))
                  )}
                </div>

                {/* RIGHT COLUMN: Sticky YOUR COMBO Panel */}
                <aside
                  className={`hidden lg:sticky lg:top-6 lg:block lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:pr-1 lg:pb-4 ${
                    searchOpen
                      ? 'lg:max-h-[calc(100dvh-164px)]'
                      : 'lg:max-h-[calc(100dvh-104px)]'
                  }`}
                >
                  <ComboSlipPanel {...slipProps} />
                </aside>
              </div>
            </div>
          </div>

          {/* MOBILE STICKY BOTTOM BAR */}
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--line)] bg-[var(--surface)]/95 px-4 py-3 backdrop-blur-md lg:hidden">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="flex h-11 w-full items-center justify-between rounded-full bg-[#006B47] px-5 text-xs font-extrabold text-white"
            >
              <span className="flex items-center gap-2">
                <ComboDiamondIcon className="h-4 w-4" />
                <span>
                  YOUR COMBO · {comboLegs.length} {comboLegs.length === 1 ? 'leg' : 'legs'}
                </span>
              </span>
              <span className="tabular-nums">
                {comboLegs.length >= 2
                  ? `Payout ${formatMoney(effectiveMaxPayout, locale)}`
                  : 'Pick 2+ markets'}
              </span>
            </button>
          </div>

          {/* MOBILE DRAWER */}
          <AnimatePresence>
            {mobileDrawerOpen && (
              <div className="fixed inset-0 z-40 flex items-end lg:hidden">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setMobileDrawerOpen(false)}
                  className="glass-backdrop fixed inset-0"
                />
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', stiffness: 360, damping: 34 }}
                  className="relative z-10 max-h-[86vh] w-full overflow-y-auto rounded-t-[20px] bg-[var(--bg)] p-4 pb-8"
                >
                  <ComboSlipPanel {...slipProps} inDrawer />
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
