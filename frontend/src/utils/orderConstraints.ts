export interface OrderConstraintSnapshot {
  maxOrderSize: number | null;
  availableLiquidity: number;
  makerQuoteSize: number;
  traderLiquidity: number;
  mmConfiguredSize: number | null;
  bestAsk: number | null;
  totalBookDepth: number;
}

export type ExecutionConstraintKind =
  | 'none'
  | 'max_order_size'
  | 'maker_quote_limit'
  | 'insufficient_liquidity'
  | 'partial_counterparty_fill'
  | 'no_immediate_liquidity';

export interface ExecutionConstraintAssessment {
  kind: ExecutionConstraintKind;
  requiresConfirmation: boolean;
  canSubmitOriginalQty: boolean;
  canRestRemainder: boolean;
  requestedQty: number;
  eligibleQty: number;
  estimatedImmediateFill: number;
  restingRemainder: number;
  cancelledRemainder: number;
  title: string;
  message: string;
  reasonDetail: string;
}

export function evaluateOrderConstraints(params: {
  requestedQty: number;
  tif: 'gtc' | 'ioc' | 'fok';
  postOnly?: boolean;
  isQuickOrder?: boolean;
  constraints: OrderConstraintSnapshot | null;
}): ExecutionConstraintAssessment {
  const { requestedQty, tif, postOnly = false, isQuickOrder = false, constraints } = params;
  const qty = Math.max(0, Math.floor(requestedQty));

  if (!constraints || qty <= 0) {
    return {
      kind: 'none',
      requiresConfirmation: false,
      canSubmitOriginalQty: qty > 0,
      canRestRemainder: tif === 'gtc',
      requestedQty: qty,
      eligibleQty: qty,
      estimatedImmediateFill: qty,
      restingRemainder: 0,
      cancelledRemainder: 0,
      title: '',
      message: '',
      reasonDetail: '',
    };
  }

  const {
    maxOrderSize,
    availableLiquidity,
    makerQuoteSize,
    traderLiquidity,
    mmConfiguredSize,
  } = constraints;

  // 1. Hard maximum permitted order size cap (distinct from liquidity)
  if (maxOrderSize !== null && maxOrderSize > 0 && qty > maxOrderSize) {
    const eligibleQty = maxOrderSize;
    const immediateFill = Math.min(eligibleQty, availableLiquidity);
    const remainder = Math.max(0, eligibleQty - immediateFill);
    const canRest = tif === 'gtc' && !isQuickOrder;
    return {
      kind: 'max_order_size',
      requiresConfirmation: true,
      canSubmitOriginalQty: false,
      canRestRemainder: canRest,
      requestedQty: qty,
      eligibleQty,
      estimatedImmediateFill: postOnly ? 0 : immediateFill,
      restingRemainder: canRest ? (postOnly ? eligibleQty : remainder) : 0,
      cancelledRemainder: canRest ? 0 : remainder,
      title: 'Maximum order size reached',
      message: `This market limits each order to ${maxOrderSize.toLocaleString('en-US')} contracts. Your requested ${qty.toLocaleString('en-US')} contracts cannot be submitted in one order.`,
      reasonDetail: canRest
        ? immediateFill < eligibleQty
          ? `Up to ${immediateFill.toLocaleString('en-US')} can fill immediately and ${remainder.toLocaleString('en-US')} will rest as an open limit order.`
          : `Confirming submits an adjusted order for ${eligibleQty.toLocaleString('en-US')} contracts.`
        : `Confirming submits an adjusted order for ${eligibleQty.toLocaleString('en-US')} contracts${
            remainder > 0 ? ` (${immediateFill.toLocaleString('en-US')} expected to fill now, ${remainder.toLocaleString('en-US')} cancelled)` : ''
          }.`,
    };
  }

  // Post-only orders intentionally rest on the book rather than taking liquidity
  if (postOnly) {
    return {
      kind: 'none',
      requiresConfirmation: false,
      canSubmitOriginalQty: true,
      canRestRemainder: true,
      requestedQty: qty,
      eligibleQty: qty,
      estimatedImmediateFill: 0,
      restingRemainder: qty,
      cancelledRemainder: 0,
      title: '',
      message: '',
      reasonDetail: '',
    };
  }

  // 2. Requested quantity exceeds currently available opposite-side liquidity
  if (availableLiquidity < qty) {
    const canRest = tif === 'gtc' && !isQuickOrder;
    const immediateFill = Math.max(0, availableLiquidity);
    const remainder = qty - immediateFill;
    const primarilyMakerLimited =
      makerQuoteSize > 0 &&
      traderLiquidity === 0 &&
      (mmConfiguredSize === null || availableLiquidity <= mmConfiguredSize);

    if (immediateFill === 0) {
      if (canRest) {
        return {
          kind: 'no_immediate_liquidity',
          requiresConfirmation: true,
          canSubmitOriginalQty: true,
          canRestRemainder: true,
          requestedQty: qty,
          eligibleQty: qty,
          estimatedImmediateFill: 0,
          restingRemainder: qty,
          cancelledRemainder: 0,
          title: 'No matching sellers at this price',
          message: `There are currently 0 contracts available to match right away at your price. Your full order of ${qty.toLocaleString('en-US')} contracts will rest open on the order book until another trader matches it.`,
          reasonDetail: 'You can cancel resting contracts at any time to release reserved funds.',
        };
      }
      return {
        kind: 'no_immediate_liquidity',
        requiresConfirmation: true,
        canSubmitOriginalQty: false,
        canRestRemainder: false,
        requestedQty: qty,
        eligibleQty: 0,
        estimatedImmediateFill: 0,
        restingRemainder: 0,
        cancelledRemainder: qty,
        title: 'No liquidity available right now',
        message: 'There are no matching contracts available at or below your price right now.',
        reasonDetail: 'Switch to a Limit order (GTC) to post your bid and wait for a counterparty.',
      };
    }

    if (primarilyMakerLimited) {
      return {
        kind: 'maker_quote_limit',
        requiresConfirmation: true,
        canSubmitOriginalQty: canRest,
        canRestRemainder: canRest,
        requestedQty: qty,
        eligibleQty: canRest ? qty : immediateFill,
        estimatedImmediateFill: immediateFill,
        restingRemainder: canRest ? remainder : 0,
        cancelledRemainder: canRest ? 0 : remainder,
        title: 'Partial fill — limited quote size',
        message: `The active market maker currently quotes ${makerQuoteSize.toLocaleString('en-US')} contracts at this price, which is below your requested ${qty.toLocaleString('en-US')}.`,
        reasonDetail: canRest
          ? `${immediateFill.toLocaleString('en-US')} contracts can fill now and ${remainder.toLocaleString('en-US')} will rest as an open limit order.`
          : tif === 'fok'
            ? 'Fill-or-Kill requires the full quantity immediately, so this order will be declined unless reduced.'
            : `Only ${immediateFill.toLocaleString('en-US')} contracts can fill immediately. The remaining ${remainder.toLocaleString('en-US')} will be cancelled unless you use a Limit (GTC) order.`,
      };
    }

    if (traderLiquidity > 0) {
      return {
        kind: 'partial_counterparty_fill',
        requiresConfirmation: true,
        canSubmitOriginalQty: canRest,
        canRestRemainder: canRest,
        requestedQty: qty,
        eligibleQty: canRest ? qty : immediateFill,
        estimatedImmediateFill: immediateFill,
        restingRemainder: canRest ? remainder : 0,
        cancelledRemainder: canRest ? 0 : remainder,
        title: 'Partial fill expected',
        message: `Only ${immediateFill.toLocaleString('en-US')} of your ${qty.toLocaleString('en-US')} requested contracts can match against current counterparties at this price.`,
        reasonDetail: canRest
          ? `${immediateFill.toLocaleString('en-US')} will fill immediately and ${remainder.toLocaleString('en-US')} will stay open as a resting limit order.`
          : tif === 'fok'
            ? 'Fill-or-Kill requires the full quantity immediately, so reduce your quantity to proceed.'
            : `Only ${immediateFill.toLocaleString('en-US')} will fill now; the remaining ${remainder.toLocaleString('en-US')} will be cancelled.`,
      };
    }

    return {
      kind: 'insufficient_liquidity',
      requiresConfirmation: true,
      canSubmitOriginalQty: canRest,
      canRestRemainder: canRest,
      requestedQty: qty,
      eligibleQty: canRest ? qty : immediateFill,
      estimatedImmediateFill: immediateFill,
      restingRemainder: canRest ? remainder : 0,
      cancelledRemainder: canRest ? 0 : remainder,
      title: 'Limited available liquidity',
      message: `Only ${immediateFill.toLocaleString('en-US')} contracts are currently available at this price for your ${qty.toLocaleString('en-US')} contract request.`,
      reasonDetail: canRest
        ? `${immediateFill.toLocaleString('en-US')} will fill now and ${remainder.toLocaleString('en-US')} will rest as an open limit order.`
        : tif === 'fok'
          ? 'Fill-or-Kill requires all requested contracts to fill immediately.'
          : `Only ${immediateFill.toLocaleString('en-US')} can execute immediately; the remaining ${remainder.toLocaleString('en-US')} will be cancelled.`,
    };
  }

  return {
    kind: 'none',
    requiresConfirmation: false,
    canSubmitOriginalQty: true,
    canRestRemainder: tif === 'gtc' && !isQuickOrder,
    requestedQty: qty,
    eligibleQty: qty,
    estimatedImmediateFill: qty,
    restingRemainder: 0,
    cancelledRemainder: 0,
    title: '',
    message: '',
    reasonDetail: '',
  };
}

export function formatExecutionSummary(params: {
  action: 'buy' | 'sell';
  side: 'yes' | 'no';
  outcomeLabel?: string;
  requestedQty: number;
  filledQty: number;
  restingQty: number;
  cancelledQty?: number;
  limitPrice?: number;
}): { tone: 'success' | 'warning' | 'info'; title: string; description?: string } {
  const {
    action,
    side,
    outcomeLabel,
    requestedQty,
    filledQty,
    restingQty,
    cancelledQty = 0,
    limitPrice,
  } = params;
  const sideLabel = side === 'yes' ? 'Yes' : 'No';
  const verb = action === 'buy' ? 'Bought' : 'Sold';
  const context = outcomeLabel ? ` · ${outcomeLabel}` : '';

  if (filledQty > 0 && restingQty === 0 && cancelledQty === 0) {
    return {
      tone: 'success',
      title: `${verb} ${filledQty.toLocaleString('en-US')} ${sideLabel} contracts`,
      description: outcomeLabel || undefined,
    };
  }

  if (filledQty > 0 && restingQty > 0) {
    return {
      tone: 'warning',
      title: `Partial fill: ${filledQty.toLocaleString('en-US')} of ${requestedQty.toLocaleString('en-US')} ${sideLabel} filled`,
      description: `${restingQty.toLocaleString('en-US')} remaining resting open${
        limitPrice ? ` at ${limitPrice} RWF` : ''
      }${context}`,
    };
  }

  if (filledQty > 0 && cancelledQty > 0) {
    return {
      tone: 'warning',
      title: `Partial fill: ${filledQty.toLocaleString('en-US')} of ${requestedQty.toLocaleString('en-US')} ${sideLabel} filled`,
      description: `${cancelledQty.toLocaleString('en-US')} unfilled contract${cancelledQty === 1 ? '' : 's'} cancelled (limited immediate liquidity)${context}`,
    };
  }

  if (filledQty === 0 && restingQty > 0) {
    return {
      tone: 'info',
      title: `Order placed: ${restingQty.toLocaleString('en-US')} ${sideLabel} resting open`,
      description: `${limitPrice ? `Limit price ${limitPrice} RWF` : 'Waiting for a matching order'}${context}`,
    };
  }

  return {
    tone: 'warning',
    title: 'Order did not fill',
    description: `No matching ${side === 'yes' ? 'sellers' : 'buyers'} were available at your price${context}`,
  };
}
