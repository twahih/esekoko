export * from './types/core';
export * from './types/trading';
export * from './types/discovery';
export * from './errors';
export { ControlApiBase } from './baseClient';
export { ControlMarketsClient } from './marketsClient';
export { ControlOpsClient } from './opsClient';
export { ControlSourcesClient } from './sourcesClient';
export { ControlTradingClient } from './tradingClient';
export { ControlDiscoveryClient } from './discoveryClient';

import { ControlDiscoveryClient } from './discoveryClient';

export class ControlApi extends ControlDiscoveryClient {}
