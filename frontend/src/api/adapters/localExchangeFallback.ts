/**
 * Local/mock-only exchange state operations.
 *
 * In backend release builds (`VITE_API_MODE=backend`), Vite aliases this module
 * to `localExchangeStub.ts` so client-side matching and demo-account mutations
 * never enter the production bundle.
 */
export {
  cancelUserOrder,
  createInitialState,
  depositPlayFunds,
  loadState,
  placeOrder,
  quoteBuy,
  quoteCashout,
  registerAccount,
  saveState,
  signInAccount,
  signOutAccount,
  switchDemoAccount,
  withdrawPlayFunds,
} from '../../engine';
