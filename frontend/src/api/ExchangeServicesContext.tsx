import React, { createContext, useContext } from 'react';
import type { ExchangeServices } from './services';

export interface ExchangeBackendBridge {
  services: ExchangeServices;
  refreshAccount: () => Promise<string | null>;
  refreshMarkets: () => Promise<void>;
  notify: (message: string) => void;
}

const ExchangeServicesContext = createContext<ExchangeBackendBridge | null>(null);

export const ExchangeServicesProvider: React.FC<{
  value: ExchangeBackendBridge;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <ExchangeServicesContext.Provider value={value}>{children}</ExchangeServicesContext.Provider>
);

export function useOptionalBackendBridge(): ExchangeBackendBridge | null {
  return useContext(ExchangeServicesContext);
}
