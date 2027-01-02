import { formatMoney, translate, type Locale } from '../../i18n';
import type { PaymentMethod } from '../../types';
import type { ConfirmDetailRow, TransactionResultConfig, TransactionResultStatus } from './types';

export interface ReceiptCopy {
  status: Record<TransactionResultStatus, string>;
  done: string;
  tryAgain: string;
  viewWallet: string;
  viewPositions: string;
  reference: string;
  copied: string;
  method: string;
  account: string;
  fee: string;
  availableBalance: string;
  contracts: string;
  filled: string;
  resting: string;
  cancelled: string;
  limitPrice: string;
  side: string;
  cost: string;
  received: string;
  depositComplete: string;
  depositPending: string;
  depositFailed: string;
  withdrawComplete: string;
  withdrawPending: string;
  withdrawFailed: string;
  depositSubtitle: string;
  withdrawSubtitle: string;
  pendingSubtitle: string;
  orderComplete: string;
  orderPartial: string;
  orderResting: string;
  orderCancelled: string;
  orderFailed: string;
  orderSubtitle: string;
  restingSubtitle: string;
  cancelledSubtitle: string;
  cashoutComplete: string;
  sellLimitPlaced: string;
  sellOrderComplete: string;
  cashoutFailed: string;
  cashoutSubtitle: string;
}

const COPY: Record<Locale, ReceiptCopy> = {
  en: {
    status: {
      success: 'Completed',
      pending: 'Pending',
      error: 'Failed',
      info: 'Updated',
    },
    done: 'Done',
    tryAgain: 'Try again',
    viewWallet: 'View wallet',
    viewPositions: 'View positions',
    reference: 'Reference',
    copied: 'Copied',
    method: 'Method',
    account: 'Account',
    fee: 'Fee',
    availableBalance: 'Available balance',
    contracts: 'Contracts',
    filled: 'Filled now',
    resting: 'Resting order',
    cancelled: 'Unfilled cancelled',
    limitPrice: 'Limit price',
    side: 'Outcome',
    cost: 'Total paid',
    received: 'Net received',
    depositComplete: 'Deposit successful',
    depositPending: 'Deposit pending',
    depositFailed: 'Deposit failed',
    withdrawComplete: 'Withdrawal sent',
    withdrawPending: 'Withdrawal pending',
    withdrawFailed: 'Withdrawal failed',
    depositSubtitle: 'Your play-money balance is updated and ready to trade.',
    withdrawSubtitle: 'Your withdrawal has been processed from your wallet.',
    pendingSubtitle: 'We are confirming this transfer. Your balance will update automatically.',
    orderComplete: 'Order filled',
    orderPartial: 'Partially filled',
    orderResting: 'Limit order placed',
    orderCancelled: 'Order not filled',
    orderFailed: 'Order not placed',
    orderSubtitle: 'Your position is now updated in your portfolio.',
    restingSubtitle: 'Your limit order is open in the order book until matched.',
    cancelledSubtitle: 'No matching liquidity was available at your price.',
    cashoutComplete: 'Cash out complete',
    sellLimitPlaced: 'Sell limit placed',
    sellOrderComplete: 'Sell order filled',
    cashoutFailed: 'Cash out failed',
    cashoutSubtitle: 'Proceeds have been credited to your available balance.',
  },
  rw: {
    status: {
      success: 'Byakunze',
      pending: 'Bitegereje',
      error: 'Byanze',
      info: 'Byavuguruwe',
    },
    done: 'Byarangiye',
    tryAgain: 'Ongera ugerageze',
    viewWallet: 'Reba ikotomoni',
    viewPositions: 'Reba imyanya yawe',
    reference: 'Numero y’igikorwa',
    copied: 'Byakoporowe',
    method: 'Uburyo',
    account: 'Konti',
    fee: 'Ikiguzi',
    availableBalance: 'Ayari kuri konti',
    contracts: 'Kontaro',
    filled: 'Byaguzwe ubu',
    resting: 'Bitegereje',
    cancelled: 'Byahagaritswe',
    limitPrice: 'Igiciro ntarengwa',
    side: 'Icyerekezo',
    cost: 'Byose hamwe',
    received: 'Ayinjiye',
    depositComplete: 'Kubitsa byakunze',
    depositPending: 'Kubitsa birategereje',
    depositFailed: 'Kubitsa byanze',
    withdrawComplete: 'Kubikuza byakunze',
    withdrawPending: 'Kubikuza birategereje',
    withdrawFailed: 'Kubikuza byanze',
    depositSubtitle: 'Konti yawe yo kwitoza yavuguruwe, ushobora gutangira gucuruza.',
    withdrawSubtitle: 'Igikorwa cyo kubikuza cyarangiye ku ikotomoni yawe.',
    pendingSubtitle: 'Turimo kugenzura iki gikorwa. Konti yawe iravugururwa vuba.',
    orderComplete: 'Icyifuzo cyuzujwe',
    orderPartial: 'Cyuzujwe igice',
    orderResting: 'Icyifuzo cyashyizweho',
    orderCancelled: 'Icyifuzo ntikyuzujwe',
    orderFailed: 'Icyifuzo cyanze',
    orderSubtitle: 'Imyanya yawe yavuguruwe muri porotofoli.',
    restingSubtitle: 'Icyifuzo cyawe kiri ku rutonde kugeza kibonye uwo gicuruzanya.',
    cancelledSubtitle: 'Nta muntu wabonetse kuri icyo giciro.',
    cashoutComplete: 'Kuvamo byakunze',
    sellLimitPlaced: 'Kugurisha birategereje',
    sellOrderComplete: 'Kugurisha byakunze',
    cashoutFailed: 'Kuvamo byanze',
    cashoutSubtitle: 'Amafaranga yashyizwe kuri konti yawe iboneka.',
  },
  fr: {
    status: {
      success: 'Confirmé',
      pending: 'En attente',
      error: 'Échoué',
      info: 'Mis à jour',
    },
    done: 'Terminé',
    tryAgain: 'Réessayer',
    viewWallet: 'Voir le portefeuille',
    viewPositions: 'Voir les positions',
    reference: 'Référence',
    copied: 'Copié',
    method: 'Méthode',
    account: 'Compte',
    fee: 'Frais',
    availableBalance: 'Solde disponible',
    contracts: 'Contrats',
    filled: 'Exécutés',
    resting: 'En attente',
    cancelled: 'Annulés',
    limitPrice: 'Prix limite',
    side: 'Issue',
    cost: 'Total payé',
    received: 'Montant reçu',
    depositComplete: 'Dépôt réussi',
    depositPending: 'Dépôt en attente',
    depositFailed: 'Échec du dépôt',
    withdrawComplete: 'Retrait effectué',
    withdrawPending: 'Retrait en attente',
    withdrawFailed: 'Échec du retrait',
    depositSubtitle: 'Votre solde fictif est mis à jour et prêt pour le trading.',
    withdrawSubtitle: 'Votre retrait a été traité depuis votre portefeuille.',
    pendingSubtitle: 'Nous confirmons ce transfert. Votre solde se mettra à jour automatiquement.',
    orderComplete: 'Ordre exécuté',
    orderPartial: 'Partiellement exécuté',
    orderResting: 'Ordre limite placé',
    orderCancelled: 'Ordre non exécuté',
    orderFailed: 'Ordre refusé',
    orderSubtitle: 'Votre position est maintenant à jour dans votre portefeuille.',
    restingSubtitle: 'Votre ordre limite reste ouvert jusqu’à exécution.',
    cancelledSubtitle: 'Aucune liquidité disponible à votre prix.',
    cashoutComplete: 'Encaissement réussi',
    sellLimitPlaced: 'Vente limite placée',
    sellOrderComplete: 'Vente exécutée',
    cashoutFailed: 'Échec de l’encaissement',
    cashoutSubtitle: 'Le produit a été crédité sur votre solde disponible.',
  },
};

export function getReceiptCopy(locale: Locale): ReceiptCopy {
  return COPY[locale] ?? COPY.en;
}

export function getPaymentMethodLabel(locale: Locale, method: PaymentMethod): string {
  return translate(locale, `wallet.method.${method}` as
    | 'wallet.method.momo'
    | 'wallet.method.airtel'
    | 'wallet.method.bank'
    | 'wallet.method.card');
}

export interface BuildOrderResultOptions {
  locale: Locale;
  action: 'buy' | 'sell';
  outcomeLabel: string;
  /** Short 1-2 word label for hero amount display (e.g. "Yes", "No", "LAL") when outcomeLabel is a full sentence. */
  sideLabel?: string;
  ok: boolean;
  isLimit?: boolean;
  filled?: number;
  resting?: number;
  cancelled?: number;
  requestedQty?: number;
  limitPrice?: number;
  totalSpent?: number;
  totalFees?: number;
  netReceived?: number;
  availableBalance?: number;
  referenceId?: string | number;
  errorMessage?: string;
  onViewPositions?: () => void;
}

/**
 * Shared receipt builder so every buy, sell, cash-out, and limit order flow
 * across desktop and mobile displays the same crisp animated confirmation modal.
 */
export function buildOrderResultConfig(opts: BuildOrderResultOptions): TransactionResultConfig {
  const copy = getReceiptCopy(opts.locale);
  const trimmedOutcome = opts.outcomeLabel.trim();
  const heroOutcome =
    opts.sideLabel && opts.sideLabel.trim().length > 0
      ? opts.sideLabel.trim()
      : trimmedOutcome.length <= 16
        ? trimmedOutcome
        : copy.contracts.toLowerCase();
  const secondaryAction = opts.onViewPositions
    ? { label: copy.viewPositions, onClick: opts.onViewPositions }
    : undefined;
  const refStr =
    opts.referenceId !== undefined && opts.referenceId !== null && String(opts.referenceId).trim()
      ? String(opts.referenceId)
      : undefined;

  if (!opts.ok) {
    return {
      status: 'error',
      statusLabel: copy.status.error,
      title: opts.action === 'sell' && !opts.isLimit ? copy.cashoutFailed : copy.orderFailed,
      subtitle: opts.errorMessage ?? translate(opts.locale, 'state.error'),
      details: [{ label: copy.side, value: trimmedOutcome }],
      primaryLabel: copy.tryAgain,
    };
  }

  const filled = opts.filled ?? 0;
  const resting = opts.resting ?? 0;
  const cancelled = opts.cancelled ?? 0;
  const totalQty = filled + resting || opts.requestedQty || 0;

  if (filled === 0 && resting === 0 && cancelled > 0) {
    return {
      status: 'error',
      statusLabel: copy.status.error,
      title: copy.orderCancelled,
      amount: `${cancelled} ${heroOutcome}`,
      subtitle: copy.cancelledSubtitle,
      details: [
        { label: copy.side, value: trimmedOutcome },
        { label: copy.cancelled, value: String(cancelled) },
        ...(typeof opts.limitPrice === 'number'
          ? [{ label: copy.limitPrice, value: formatMoney(opts.limitPrice, opts.locale) }]
          : []),
      ],
      referenceId: refStr,
      referenceLabel: copy.reference,
      copiedLabel: copy.copied,
      primaryLabel: copy.tryAgain,
    };
  }

  const isRestingOnly = filled === 0 && resting > 0;
  const isPartial = filled > 0 && resting > 0;

  const details: ConfirmDetailRow[] = [
    { label: copy.side, value: trimmedOutcome },
  ];
  if (filled > 0) {
    details.push({ label: copy.filled, value: String(filled) });
  }
  if (resting > 0) {
    details.push({ label: copy.resting, value: String(resting), emphasis: 'warning' });
  }
  if (cancelled > 0) {
    details.push({ label: copy.cancelled, value: String(cancelled), emphasis: 'muted' });
  }
  if (opts.isLimit && typeof opts.limitPrice === 'number') {
    details.push({ label: copy.limitPrice, value: formatMoney(opts.limitPrice, opts.locale) });
  }
  if (opts.action === 'buy' && typeof opts.totalSpent === 'number' && opts.totalSpent > 0) {
    details.push({ label: copy.cost, value: formatMoney(opts.totalSpent, opts.locale) });
  }
  if (typeof opts.totalFees === 'number' && opts.totalFees > 0) {
    details.push({ label: copy.fee, value: formatMoney(opts.totalFees, opts.locale) });
  }
  if (typeof opts.availableBalance === 'number') {
    details.push({
      label: copy.availableBalance,
      value: formatMoney(opts.availableBalance, opts.locale),
      emphasis: 'primary',
    });
  }

  let title: string;
  let subtitle: string;
  let amount: string;
  let status: TransactionResultStatus;

  if (opts.action === 'sell') {
    if (isRestingOnly) {
      status = 'pending';
      title = copy.sellLimitPlaced;
      subtitle = copy.restingSubtitle;
      amount = `${totalQty} ${heroOutcome}`;
    } else if (opts.isLimit) {
      status = 'success';
      title = isPartial ? copy.orderPartial : copy.sellOrderComplete;
      subtitle = isPartial ? copy.restingSubtitle : copy.cashoutSubtitle;
      amount =
        typeof opts.netReceived === 'number' && opts.netReceived > 0
          ? `+${formatMoney(opts.netReceived, opts.locale)}`
          : `${filled} ${heroOutcome}`;
    } else {
      status = 'success';
      title = copy.cashoutComplete;
      subtitle = copy.cashoutSubtitle;
      amount =
        typeof opts.netReceived === 'number'
          ? `+${formatMoney(opts.netReceived, opts.locale)}`
          : `${filled} ${heroOutcome}`;
    }
  } else {
    if (isRestingOnly) {
      status = 'pending';
      title = copy.orderResting;
      subtitle = copy.restingSubtitle;
      amount = `${totalQty} ${heroOutcome}`;
    } else if (isPartial) {
      status = 'success';
      title = copy.orderPartial;
      subtitle = copy.restingSubtitle;
      amount = `${filled + resting} ${heroOutcome}`;
    } else {
      status = 'success';
      title = copy.orderComplete;
      subtitle = copy.orderSubtitle;
      amount = `${totalQty} ${heroOutcome}`;
    }
  }

  return {
    status,
    statusLabel: copy.status[status],
    title,
    amount,
    subtitle,
    details,
    referenceId: refStr,
    referenceLabel: copy.reference,
    copiedLabel: copy.copied,
    primaryLabel: copy.done,
    secondaryAction: opts.action === 'sell' && !opts.isLimit ? undefined : secondaryAction,
  };
}
