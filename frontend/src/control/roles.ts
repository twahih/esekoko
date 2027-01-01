import type { AdminProfile } from './controlApi';

export interface RoleDefinitionMeta {
  id: string;
  label: string;
  group: string;
  description: string;
  is_legacy: boolean;
  maker_checker: 'maker' | 'checker' | 'dual_legacy' | null;
  pii_access: 'full' | 'masked' | 'none';
}

export const DEFAULT_ROLE_DEFINITIONS: RoleDefinitionMeta[] = [
  {
    id: 'owner',
    label: 'Owner',
    group: 'Governance',
    description: 'Full platform oversight. Cannot remove last owner or self-approve two-admin items.',
    is_legacy: false,
    maker_checker: null,
    pii_access: 'full',
  },
  {
    id: 'platform_admin',
    label: 'Platform Admin',
    group: 'Operations',
    description: 'Operational lead for markets, risk limits, liquidity bot, KYC, support, moderation, and connectors.',
    is_legacy: false,
    maker_checker: null,
    pii_access: 'full',
  },
  {
    id: 'market_creator',
    label: 'Market Operations',
    group: 'Markets',
    description: 'Authors trilingual markets, schedules/opens/pauses/closes markets, manages NBA and clarifications.',
    is_legacy: false,
    maker_checker: null,
    pii_access: 'none',
  },
  {
    id: 'resolution_operator',
    label: 'Resolution Operator (Maker)',
    group: 'Resolutions',
    description: 'Runs operator data sources, archives evidence, halts markets pre-MPC, and proposes determinations. Cannot approve.',
    is_legacy: false,
    maker_checker: 'maker',
    pii_access: 'none',
  },
  {
    id: 'resolution_approver',
    label: 'Resolution Approver (Checker)',
    group: 'Resolutions',
    description: 'Independently approves/rejects determinations (2A), resolves disputes, and approves settlement adjustments. Cannot propose.',
    is_legacy: false,
    maker_checker: 'checker',
    pii_access: 'none',
  },
  {
    id: 'resolver',
    label: 'Resolver (Legacy)',
    group: 'Resolutions',
    description: 'Transition role permitting both proposal and independent second-admin approval (maker != checker enforced server-side).',
    is_legacy: true,
    maker_checker: 'dual_legacy',
    pii_access: 'none',
  },
  {
    id: 'support',
    label: 'User Support & KYC',
    group: 'Users',
    description: 'Reviews KYC, handles user support inbox, moderates content, and manages deposit limits/suspensions.',
    is_legacy: false,
    maker_checker: null,
    pii_access: 'full',
  },
  {
    id: 'moderator',
    label: 'Community Moderator',
    group: 'Trust & Safety',
    description: 'Reviews reported posts/comments, hides/restores content, dismisses reports, and views moderation audit logs.',
    is_legacy: false,
    maker_checker: null,
    pii_access: 'none',
  },
  {
    id: 'finance',
    label: 'Financial Auditor',
    group: 'Finance',
    description: 'Inspects ledger/payments/exposure, runs reconciliation, and participates in two-admin settlement adjustments.',
    is_legacy: false,
    maker_checker: null,
    pii_access: 'masked',
  },
  {
    id: 'system_operator',
    label: 'System Operator',
    group: 'Platform',
    description: 'Manages risk limits, emergency stop, data sources/connectors, automation gates, webhooks, API keys, and platform health.',
    is_legacy: false,
    maker_checker: null,
    pii_access: 'none',
  },
  {
    id: 'content_operator',
    label: 'Editorial Operator',
    group: 'Discovery',
    description: 'Reviews ingested news, official releases, and YouTube clips, edits trilingual briefs, curates Watch, and approves soft content links. Cannot create or settle markets.',
    is_legacy: false,
    maker_checker: null,
    pii_access: 'none',
  },
  {
    id: 'read_only',
    label: 'Read-Only Analyst',
    group: 'Oversight',
    description: 'Read-only visibility across dashboards, markets, trading, finance, and audit logs with masked PII.',
    is_legacy: false,
    maker_checker: null,
    pii_access: 'masked',
  },
];

const FALLBACK_CAPABILITIES: Record<string, string[]> = {
  market_write: ['owner', 'platform_admin', 'market_creator'],
  suggestions_write: ['owner', 'platform_admin', 'market_creator'],
  risk_write: ['owner', 'platform_admin', 'system_operator'],
  emergency_stop: ['owner', 'platform_admin', 'system_operator'],
  liquidity_write: ['owner', 'platform_admin'],
  kyc_write: ['owner', 'platform_admin', 'support'],
  user_restrictions_write: ['owner', 'platform_admin', 'support'],
  users_pii: ['owner', 'platform_admin', 'support'],
  moderation_read: ['owner', 'platform_admin', 'support', 'moderator', 'read_only'],
  moderation_write: ['owner', 'platform_admin', 'support', 'moderator'],
  support_inbox_read: ['owner', 'platform_admin', 'support', 'read_only'],
  support_inbox_write: ['owner', 'platform_admin', 'support'],
  sources_run: ['owner', 'platform_admin', 'resolution_operator', 'resolver', 'system_operator'],
  sources_config: ['owner', 'platform_admin', 'system_operator'],
  automation_gates_write: ['owner', 'system_operator'],
  pre_mpc_halt: ['owner', 'platform_admin', 'market_creator', 'resolution_operator', 'resolver', 'system_operator'],
  determination_propose: ['owner', 'resolution_operator', 'resolver'],
  determination_approve: ['owner', 'resolution_approver', 'resolver'],
  dispute_resolve: ['owner', 'resolution_approver', 'resolver'],
  finance_read: ['owner', 'platform_admin', 'finance', 'read_only'],
  reconcile_run: ['owner', 'finance'],
  adjustment_propose: ['owner', 'resolution_approver', 'resolver', 'finance'],
  adjustment_approve: ['owner', 'resolution_approver', 'resolver', 'finance'],
  health_read: ['owner', 'platform_admin', 'finance', 'system_operator', 'read_only'],
  webhooks_write: ['owner', 'system_operator'],
  api_keys_manage: ['owner', 'system_operator'],
  roles_assign: ['owner'],
  settings_write: ['owner'],
  discovery_read: ['owner', 'platform_admin', 'content_operator', 'market_creator', 'read_only'],
  discovery_review: ['owner', 'platform_admin', 'content_operator'],
  discovery_escalate: ['owner', 'platform_admin', 'content_operator'],
  discovery_allowlist_write: ['owner', 'platform_admin', 'system_operator'],
};

export function hasCapability(admin: Pick<AdminProfile, 'role' | 'permissions'>, capability: string): boolean {
  if (admin.role === 'owner') return true;
  if (Array.isArray(admin.permissions) && admin.permissions.length > 0) {
    return admin.permissions.includes(capability);
  }
  const allowed = FALLBACK_CAPABILITIES[capability];
  return Boolean(allowed && allowed.includes(admin.role));
}

export function roleLabel(role: string, definitions: RoleDefinitionMeta[] = DEFAULT_ROLE_DEFINITIONS): string {
  const match = definitions.find((d) => d.id === role);
  return match ? match.label : role.replace(/_/g, ' ');
}

export function isStepUpActive(admin: Pick<AdminProfile, 'step_up_valid' | 'step_up_expires_at'>): boolean {
  if (admin.step_up_expires_at != null) {
    return admin.step_up_expires_at > Date.now() / 1000;
  }
  return Boolean(admin.step_up_valid);
}
