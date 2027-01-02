/**
 * Release-build stub for local/mock exchange mutations.
 *
 * Backend API responses are the sole source of truth in production builds.
 */
import type {
  BuyQuote,
  CashoutQuote,
  ExchangeState,
  OrderResult,
  PaymentMethod,
  Side,
  TimeInForce,
} from '../../types';
import { createEmptyBackendState, PAYOUT } from '../../shared/stateSelectors';

function forbidden(name: string): never {
  throw new Error(
    `${name} is excluded from backend release builds. Backend APIs are the sole source of truth.`
  );
}

export function createInitialState(): ExchangeState {
  return createEmptyBackendState();
}

export function loadState(): ExchangeState {
  return createEmptyBackendState();
}

export function saveState(_state: ExchangeState): void {
  // No-op in backend release builds; server persists authoritative state.
}

export function cancelUserOrder(_state: ExchangeState, _orderId: string): ExchangeState {
  return forbidden('cancelUserOrder');
}

export function depositPlayFunds(
  _state: ExchangeState,
  _amount: number,
  _method: PaymentMethod = 'momo',
  _accountHint?: string
): { ok: boolean; error?: string; remaining?: number; state: ExchangeState } {
  return forbidden('depositPlayFunds');
}

export function withdrawPlayFunds(
  _state: ExchangeState,
  _amount: number,
  _method: PaymentMethod = 'momo',
  _accountHint?: string
): { ok: boolean; error?: string; state: ExchangeState } {
  return forbidden('withdrawPlayFunds');
}

export function placeOrder(
  _state: ExchangeState,
  _marketId: string,
  _side: Side,
  _price: number,
  _qty: number,
  _tif: TimeInForce = 'gtc'
): OrderResult {
  return forbidden('placeOrder');
}

export function quoteBuy(
  _state: ExchangeState,
  marketId: string,
  side: Side,
  amount: number,
  maxPrice?: number
): BuyQuote {
  return {
    marketId,
    side,
    amount,
    maxPrice: maxPrice ?? PAYOUT - 1,
    contracts: 0,
    averagePrice: null,
    estimatedCost: 0,
    maxCost: 0,
    fee: 0,
    payout: 0,
    profit: 0,
  };
}

export function quoteCashout(
  _state: ExchangeState,
  marketId: string,
  side: Side,
  qty: number
): CashoutQuote {
  return {
    marketId,
    side,
    requested: qty,
    contracts: 0,
    averagePrice: null,
    fee: 0,
    receive: 0,
    unfilled: qty,
  };
}

export function registerAccount(
  _state: ExchangeState,
  _name: string,
  _phone: string,
  _password: string
): { ok: boolean; error?: string; state: ExchangeState } {
  return forbidden('registerAccount');
}

export function signInAccount(
  _state: ExchangeState,
  _phone: string,
  _password: string
): { ok: boolean; error?: string; state: ExchangeState } {
  return forbidden('signInAccount');
}

export function signOutAccount(state: ExchangeState): ExchangeState {
  return { ...createEmptyBackendState(), markets: state.markets, events: state.events };
}

export function switchDemoAccount(_state: ExchangeState, _accountId: string): ExchangeState {
  return forbidden('switchDemoAccount');
}
