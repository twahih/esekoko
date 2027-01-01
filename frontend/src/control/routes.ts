export type ControlDomainId =
  | 'overview'
  | 'discovery'
  | 'markets'
  | 'trading'
  | 'resolutions'
  | 'users'
  | 'suggestions'
  | 'moderation'
  | 'finance'
  | 'sources'
  | 'health'
  | 'governance';

export type ControlGroupId =
  | 'overview'
  | 'exchange'
  | 'customers'
  | 'integrity';

export interface ControlSubRoute {
  label: string;
  path: string;
}

export interface ControlDomainDefinition {
  id: ControlDomainId;
  group: ControlGroupId;
  label: string;
  path: string;
  description: string;
  milestone: 'M1' | 'M2' | 'M3' | 'M4' | 'M5';
  subRoutes: ControlSubRoute[];
  /** Informational hint only — real authorization is enforced server-side. */
  rolesHint: string;
}

export interface ControlNavGroup {
  id: ControlGroupId;
  label: string;
}

export const CONTROL_NAV_GROUPS: ControlNavGroup[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'exchange', label: 'Exchange operations' },
  { id: 'customers', label: 'Customers & community' },
  { id: 'integrity', label: 'Integrity & systems' },
];

export const CONTROL_DOMAINS: ControlDomainDefinition[] = [
  {
    id: 'overview',
    group: 'overview',
    label: 'Command Overview',
    path: '/control',
    description: 'Platform-wide operational snapshot, exception queues, and runtime status.',
    milestone: 'M1',
    subRoutes: [],
    rolesHint: 'owner, read_only',
  },
  {
    id: 'markets',
    group: 'exchange',
    label: 'Markets',
    path: '/control/markets',
    description: 'Market catalog, unified event catalogue, creation wizard, and reusable market templates.',
    milestone: 'M2',
    subRoutes: [
      { label: 'All markets', path: '/control/markets' },
      { label: 'Events', path: '/control/markets/events' },
      { label: 'Create market', path: '/control/markets/new' },
      { label: 'Templates', path: '/control/markets/templates' },
    ],
    rolesHint: 'market_creator, read_only, owner',
  },
  {
    id: 'trading',
    group: 'exchange',
    label: 'Trading',
    path: '/control/trading',
    description: 'Orders explorer, executed trades, exposure, risk limits, and liquidity bot.',
    milestone: 'M4',
    subRoutes: [
      { label: 'Orders', path: '/control/trading?tab=orders' },
      { label: 'Executed trades', path: '/control/trading?tab=trades' },
      { label: 'Exposure', path: '/control/trading?tab=exposure' },
      { label: 'Risk & emergency stop', path: '/control/trading?tab=risk' },
      { label: 'Liquidity bot', path: '/control/trading?tab=liquidity' },
    ],
    rolesHint: 'read_only, owner',
  },
  {
    id: 'resolutions',
    group: 'exchange',
    label: 'Resolutions & Disputes',
    path: '/control/resolutions',
    description: 'Dual-approval determinations, active disputes, and publication schedule.',
    milestone: 'M3',
    subRoutes: [
      { label: 'Awaiting approval', path: '/control/resolutions' },
      { label: 'Awaiting result', path: '/control/resolutions/awaiting' },
      { label: 'Open disputes', path: '/control/resolutions/disputes' },
      { label: 'Overdue publications', path: '/control/resolutions/overdue' },
    ],
    rolesHint: 'resolver, read_only, owner',
  },
  {
    id: 'users',
    group: 'customers',
    label: 'Users & Accounts',
    path: '/control/users',
    description: 'Account directory, KYC review queue, and user operational dossiers.',
    milestone: 'M4',
    subRoutes: [
      { label: 'Directory', path: '/control/users' },
      { label: 'KYC queue', path: '/control/users/kyc' },
    ],
    rolesHint: 'support, read_only, owner',
  },
  {
    id: 'discovery',
    group: 'customers',
    label: 'Discovery Desk',
    path: '/control/discovery',
    description: 'Editorial review queue, trilingual briefs, soft market links, Watch curation, and RSS/Official feeds.',
    milestone: 'M4',
    subRoutes: [
      { label: 'Editorial queue', path: '/control/discovery' },
      { label: 'Watch queue', path: '/control/discovery/watch-queue' },
      { label: 'RSS & feeds', path: '/control/discovery/feeds' },
      { label: 'AI & LLM setup', path: '/control/discovery/ai' },
    ],
    rolesHint: 'content_operator, read_only, owner',
  },
  {
    id: 'suggestions',
    group: 'customers',
    label: 'Suggestions',
    path: '/control/suggestions',
    description: 'Community market suggestion intake, clarification, and conversion queue.',
    milestone: 'M2',
    subRoutes: [
      { label: 'Intake queue', path: '/control/suggestions' },
    ],
    rolesHint: 'market_creator, read_only, owner',
  },
  {
    id: 'moderation',
    group: 'customers',
    label: 'Moderation & Support',
    path: '/control/moderation',
    description: 'Reported content queue, support inbox, and moderation action audit trail.',
    milestone: 'M4',
    subRoutes: [
      { label: 'Reported content', path: '/control/moderation' },
      { label: 'Support inbox', path: '/control/moderation/support' },
      { label: 'Moderation audit', path: '/control/moderation/audit' },
    ],
    rolesHint: 'support, read_only, owner',
  },
  {
    id: 'finance',
    group: 'integrity',
    label: 'Finance',
    path: '/control/finance',
    description: 'Reconciliation, double-entry ledger explorer, payments, and adjustments.',
    milestone: 'M3',
    subRoutes: [
      { label: 'Reconciliation', path: '/control/finance' },
      { label: 'Ledger explorer', path: '/control/finance/ledger' },
      { label: 'Payments', path: '/control/finance/payments' },
      { label: 'Adjustments', path: '/control/finance/adjustments' },
    ],
    rolesHint: 'finance, read_only, owner',
  },
  {
    id: 'sources',
    group: 'integrity',
    label: 'Data Sources',
    path: '/control/sources',
    description: 'Official feeds, imports, imported data, evidence archive, and automation controls.',
    milestone: 'M5',
    subRoutes: [
      { label: 'Sources', path: '/control/sources' },
      { label: 'Imported data', path: '/control/sources/observations' },
      { label: 'Evidence archive', path: '/control/sources/evidence' },
      { label: 'Automation', path: '/control/sources/gates' },
      { label: 'Connectors', path: '/control/sources/connectors' },
    ],
    rolesHint: 'resolver, read_only, owner',
  },
  {
    id: 'health',
    group: 'integrity',
    label: 'Platform Health',
    path: '/control/health',
    description: 'Runtime & database readiness, worker leases, push outbox, backups, and parity.',
    milestone: 'M5',
    subRoutes: [
      { label: 'Readiness', path: '/control/health' },
      { label: 'Workers & leases', path: '/control/health/workers' },
      { label: 'Push outbox', path: '/control/health/push' },
      { label: 'Backups', path: '/control/health/backups' },
    ],
    rolesHint: 'read_only, owner',
  },
  {
    id: 'governance',
    group: 'integrity',
    label: 'Governance',
    path: '/control/governance',
    description: 'Admin accounts, audit log explorer, webhooks, API keys, settings, and TOTP.',
    milestone: 'M5',
    subRoutes: [
      { label: 'Admin roles', path: '/control/governance' },
      { label: 'Audit log', path: '/control/governance/audit' },
      { label: 'Webhooks & API keys', path: '/control/governance/integrations' },
      { label: 'Settings & branding', path: '/control/governance/settings' },
      { label: 'My security & TOTP', path: '/control/governance/security' },
    ],
    rolesHint: 'read_only, owner',
  },
];

export const CONTROL_LOGIN_PATH = '/control/login';

export interface ParsedControlRoute {
  isLogin: boolean;
  domain: ControlDomainId;
  pathname: string;
  segments: string[];
  query: URLSearchParams;
  entityId: string | null;
  section: string | null;
  notFound: boolean;
}

export interface BreadcrumbItem {
  label: string;
  path: string;
}

const DOMAIN_BY_ID = new Map<ControlDomainId, ControlDomainDefinition>(
  CONTROL_DOMAINS.map((d) => [d.id, d])
);

const KNOWN_SECTIONS = new Set([
  'new',
  'events',
  'templates',
  'nba',
  'rpl',
  'awaiting',
  'disputes',
  'overdue',
  'kyc',
  'support',
  'audit',
  'ledger',
  'payments',
  'adjustments',
  'nisr-cpi',
  'rwanda',
  'observations',
  'evidence',
  'gates',
  'connectors',
  'watch-queue',
  'feeds',
  'ai',
  'workers',
  'push',
  'backups',
  'integrations',
  'settings',
  'security',
]);

export function getDomainDefinition(id: ControlDomainId): ControlDomainDefinition {
  return DOMAIN_BY_ID.get(id) ?? CONTROL_DOMAINS[0];
}

export function normalizeControlPath(rawPathname: string): string {
  const cleaned = rawPathname.replace(/\/+$/, '');
  return cleaned === '' ? '/' : cleaned;
}

export function parseControlRoute(rawPathname: string, rawSearch = ''): ParsedControlRoute {
  const pathname = normalizeControlPath(rawPathname);
  const query = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch);

  if (pathname === CONTROL_LOGIN_PATH) {
    return {
      isLogin: true,
      domain: 'overview',
      pathname,
      segments: ['login'],
      query,
      entityId: null,
      section: null,
      notFound: false,
    };
  }

  if (pathname === '/control') {
    return {
      isLogin: false,
      domain: 'overview',
      pathname,
      segments: [],
      query,
      entityId: null,
      section: null,
      notFound: false,
    };
  }

  if (!pathname.startsWith('/control/')) {
    return {
      isLogin: false,
      domain: 'overview',
      pathname,
      segments: [],
      query,
      entityId: null,
      section: null,
      notFound: true,
    };
  }

  const segments = pathname.slice('/control/'.length).split('/').filter(Boolean);
  const first = segments[0] as ControlDomainId;
  const domain = DOMAIN_BY_ID.has(first) ? first : null;

  if (!domain) {
    return {
      isLogin: false,
      domain: 'overview',
      pathname,
      segments,
      query,
      entityId: null,
      section: null,
      notFound: true,
    };
  }

  const second = segments[1] ?? null;
  const isSection = second !== null && KNOWN_SECTIONS.has(second);
  return {
    isLogin: false,
    domain,
    pathname,
    segments,
    query,
    section: isSection ? second : null,
    entityId: second && !isSection ? second : null,
    notFound: false,
  };
}

function humanizeSegment(segment: string): string {
  const special: Record<string, string> = {
    nba: 'NBA schedule',
    rpl: 'RPL matchday',
    kyc: 'KYC queue',
    'nisr-cpi': 'NISR CPI operator',
    rwanda: 'Rwanda supply',
    new: 'Create market',
    integrations: 'Webhooks & API keys',
    settings: 'Settings & branding',
    security: 'My security & TOTP',
    ai: 'AI & LLM setup',
    awaiting: 'Awaiting result',
  };
  if (special[segment]) return special[segment];
  return segment
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ');
}

export function buildBreadcrumbs(route: ParsedControlRoute): BreadcrumbItem[] {
  const crumbs: BreadcrumbItem[] = [{ label: 'Control Centre', path: '/control' }];
  if (route.isLogin) {
    crumbs.push({ label: 'Sign in', path: CONTROL_LOGIN_PATH });
    return crumbs;
  }
  if (route.notFound) {
    crumbs.push({ label: 'Page not found', path: route.pathname });
    return crumbs;
  }
  if (route.domain === 'overview') {
    crumbs.push({ label: 'Command Overview', path: '/control' });
    return crumbs;
  }

  const def = getDomainDefinition(route.domain);
  crumbs.push({ label: def.label, path: def.path });

  if (route.section) {
    crumbs.push({
      label: humanizeSegment(route.section),
      path: `${def.path}/${route.section}`,
    });
  } else if (route.entityId) {
    crumbs.push({
      label: `#${route.entityId}`,
      path: `${def.path}/${encodeURIComponent(route.entityId)}`,
    });
  }

  const tab = route.query.get('tab');
  if (tab && !route.section) {
    crumbs.push({
      label: humanizeSegment(tab),
      path: `${route.pathname}?tab=${encodeURIComponent(tab)}`,
    });
  }
  return crumbs;
}

export function searchEntityToControlPath(entityType: string, id: string | number): string {
  const encoded = encodeURIComponent(String(id));
  switch (entityType) {
    case 'users':
      return `/control/users/${encoded}`;
    case 'markets':
      return `/control/markets/${encoded}`;
    case 'orders':
      return `/control/trading?tab=orders&q=${encoded}`;
    case 'trades':
      return `/control/trading?tab=trades&q=${encoded}`;
    case 'disputes':
      return `/control/resolutions/disputes?q=${encoded}`;
    case 'determinations':
      return `/control/resolutions?q=${encoded}`;
    case 'ledger':
      return `/control/finance/ledger?q=${encoded}`;
    case 'payments':
      return `/control/finance/payments?q=${encoded}`;
    case 'suggestions':
      return `/control/suggestions/${encoded}`;
    case 'audit':
      return `/control/governance/audit?q=${encoded}`;
    default:
      return '/control';
  }
}
