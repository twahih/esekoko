"""Centralized Institutional RBAC & Step-Up Auth policy for eSokoko Control Centre.

Target 10-role institutional matrix (from docs/admin-control-centre/05_ADMIN_PERMISSION_MATRIX.md)
plus backward-compatible transition support for the legacy dual-capable `resolver` role:

  - owner               Full superuser (cannot remove last owner; cannot self-approve 2A items)
  - platform_admin      Market ops, risk limits, liquidity bot, KYC/support, moderation, connectors, health
  - market_creator      Market Operations (create/edit/clone/import/schedule/open/pause/resume/close/NBA/clarifications)
  - resolution_operator Resolution Maker (run operator data sources, archive evidence, propose determinations, pre-MPC halt)
  - resolution_approver Resolution Checker (approve/reject determinations 2A, resolve disputes, propose/approve adjustments 2A)
  - resolver            Legacy dual-capable transition role (maker + checker with mandatory 2A & non-trader checks)
  - support             User Support & KYC (users dir, PII, KYC approve/reject, limits/suspend, moderation, support inbox)
  - moderator           Community Moderator (reported content hide/restore/dismiss, moderation audit, basic user view)
  - finance             Financial Auditor / Controller (ledger, payments, reconcile, adjustments 2A, masked PII)
  - system_operator     System / Data Operator (risk limits, emergency stop, data sources, connectors, gates, webhooks, API keys, pre-MPC halt)
  - read_only           Read-Only Analyst (view-only across domains, masked PII)
"""
from __future__ import annotations

from typing import Any

TARGET_ROLES: tuple[str, ...] = (
    "owner",
    "platform_admin",
    "market_creator",
    "resolution_operator",
    "resolution_approver",
    "support",
    "moderator",
    "finance",
    "system_operator",
    "content_operator",
    "read_only",
)

LEGACY_ROLES: tuple[str, ...] = ("resolver",)

ALL_ADMIN_ROLES: tuple[str, ...] = (
    "owner",
    "platform_admin",
    "market_creator",
    "resolution_operator",
    "resolution_approver",
    "resolver",
    "support",
    "moderator",
    "finance",
    "system_operator",
    "content_operator",
    "read_only",
)

ALL_ADMIN_ROLES_SET: frozenset[str] = frozenset(ALL_ADMIN_ROLES)

# Actions requiring fresh TOTP step-up verification (within admin_step_up_ttl_seconds).
STEP_UP_ACTIONS: tuple[str, ...] = (
    "emergency_stop",
    "role_assignment",
    "api_key_create",
    "automation_gate_enable",
    "adjustment_approve",
    "discovery_source_allowlist",
)

ALL_SEARCH_TYPES: tuple[str, ...] = (
    "users",
    "markets",
    "orders",
    "trades",
    "disputes",
    "determinations",
    "ledger",
    "payments",
    "suggestions",
    "audit",
)

# Canonical capability groups used by FastAPI route dependencies and /api/admin/me.
# Any route requiring e.g. "market_creator" also accepts roles mapped in ROLE_IMPLICATIONS
# (while preserving strict maker/checker separation between resolution_operator and resolution_approver).
CAPABILITY_ROLES: dict[str, frozenset[str]] = {
    "overview_read": ALL_ADMIN_ROLES_SET,
    "market_read": ALL_ADMIN_ROLES_SET,
    "market_write": frozenset({"owner", "platform_admin", "market_creator"}),
    "trading_read": frozenset({
        "owner", "platform_admin", "market_creator", "resolution_operator",
        "resolution_approver", "resolver", "support", "finance",
        "system_operator", "read_only",
    }),
    "risk_write": frozenset({"owner", "platform_admin", "system_operator"}),
    "emergency_stop": frozenset({"owner", "platform_admin", "system_operator"}),
    "liquidity_write": frozenset({"owner", "platform_admin"}),
    "users_read": frozenset({
        "owner", "platform_admin", "market_creator", "support",
        "moderator", "read_only",
    }),
    "users_pii": frozenset({"owner", "platform_admin", "support"}),
    "kyc_write": frozenset({"owner", "platform_admin", "support"}),
    "user_restrictions_write": frozenset({"owner", "platform_admin", "support"}),
    "suggestions_read": frozenset({
        "owner", "platform_admin", "market_creator", "support", "read_only",
    }),
    "suggestions_write": frozenset({"owner", "platform_admin", "market_creator"}),
    "moderation_read": frozenset({"owner", "platform_admin", "support", "moderator", "read_only"}),
    "moderation_write": frozenset({"owner", "platform_admin", "support", "moderator"}),
    "support_inbox_read": frozenset({"owner", "platform_admin", "support", "read_only"}),
    "support_inbox_write": frozenset({"owner", "platform_admin", "support"}),
    "sources_read": ALL_ADMIN_ROLES_SET,
    "sources_run": frozenset({"owner", "platform_admin", "resolution_operator", "resolver", "system_operator"}),
    "sources_config": frozenset({"owner", "platform_admin", "system_operator"}),
    "automation_gates_write": frozenset({"owner", "system_operator"}),
    "pre_mpc_halt": frozenset({"owner", "platform_admin", "market_creator", "resolution_operator", "resolver", "system_operator"}),
    "determination_read": frozenset({
        "owner", "resolution_operator", "resolution_approver", "resolver", "read_only",
    }),
    "determination_propose": frozenset({"owner", "resolution_operator", "resolver"}),
    "determination_approve": frozenset({"owner", "resolution_approver", "resolver"}),
    "dispute_read": frozenset({
        "owner", "resolution_operator", "resolution_approver", "resolver", "finance", "read_only",
    }),
    "dispute_resolve": frozenset({"owner", "resolution_approver", "resolver"}),
    "finance_read": frozenset({"owner", "platform_admin", "finance", "read_only"}),
    "reconcile_run": frozenset({"owner", "finance"}),
    "adjustment_propose": frozenset({"owner", "resolution_approver", "resolver", "finance"}),
    "adjustment_approve": frozenset({"owner", "resolution_approver", "resolver", "finance"}),
    "health_read": frozenset({"owner", "platform_admin", "finance", "system_operator", "read_only"}),
    "webhooks_write": frozenset({"owner", "system_operator"}),
    "api_keys_manage": frozenset({"owner", "system_operator"}),
    "roles_assign": frozenset({"owner"}),
    "settings_write": frozenset({"owner"}),
    "audit_read": ALL_ADMIN_ROLES_SET,
    "discovery_read": frozenset({"owner", "platform_admin", "content_operator", "market_creator", "read_only"}),
    "discovery_review": frozenset({"owner", "platform_admin", "content_operator"}),
    "discovery_escalate": frozenset({"owner", "platform_admin", "content_operator"}),
    "discovery_allowlist_write": frozenset({"owner", "platform_admin", "system_operator"}),
}

# Human-readable metadata returned by GET /api/admin/roles for Control Centre Governance UI.
ROLE_DEFINITIONS: list[dict[str, Any]] = [
    {
        "id": "owner",
        "label": "Owner",
        "group": "Governance",
        "description": "Full platform oversight. Cannot remove last owner or self-approve two-admin items.",
        "is_legacy": False,
        "maker_checker": None,
        "pii_access": "full",
    },
    {
        "id": "platform_admin",
        "label": "Platform Admin",
        "group": "Operations",
        "description": "Operational lead for markets, risk limits, liquidity bot, KYC, support, moderation, and connectors.",
        "is_legacy": False,
        "maker_checker": None,
        "pii_access": "full",
    },
    {
        "id": "market_creator",
        "label": "Market Operations",
        "group": "Markets",
        "description": "Authors trilingual markets, schedules/opens/pauses/closes markets, manages NBA and clarifications.",
        "is_legacy": False,
        "maker_checker": None,
        "pii_access": "none",
    },
    {
        "id": "resolution_operator",
        "label": "Resolution Operator (Maker)",
        "group": "Resolutions",
        "description": "Runs operator data sources, archives evidence, halts markets pre-MPC, and proposes determinations. Cannot approve.",
        "is_legacy": False,
        "maker_checker": "maker",
        "pii_access": "none",
    },
    {
        "id": "resolution_approver",
        "label": "Resolution Approver (Checker)",
        "group": "Resolutions",
        "description": "Independently approves/rejects determinations (2A), resolves disputes, and approves settlement adjustments. Cannot propose determinations.",
        "is_legacy": False,
        "maker_checker": "checker",
        "pii_access": "none",
    },
    {
        "id": "resolver",
        "label": "Resolver (Legacy)",
        "group": "Resolutions",
        "description": "Transition role permitting both proposal and independent second-admin approval (maker != checker enforced server-side).",
        "is_legacy": True,
        "maker_checker": "dual_legacy",
        "pii_access": "none",
    },
    {
        "id": "support",
        "label": "User Support & KYC",
        "group": "Users",
        "description": "Reviews KYC, handles user support inbox, moderates content, and manages deposit limits/suspensions.",
        "is_legacy": False,
        "maker_checker": None,
        "pii_access": "full",
    },
    {
        "id": "moderator",
        "label": "Community Moderator",
        "group": "Trust & Safety",
        "description": "Reviews reported posts/comments, hides/restores content, dismisses reports, and views moderation audit logs.",
        "is_legacy": False,
        "maker_checker": None,
        "pii_access": "none",
    },
    {
        "id": "finance",
        "label": "Financial Auditor",
        "group": "Finance",
        "description": "Inspects ledger/payments/exposure, runs reconciliation, and participates in two-admin settlement adjustments.",
        "is_legacy": False,
        "maker_checker": None,
        "pii_access": "masked",
    },
    {
        "id": "system_operator",
        "label": "System Operator",
        "group": "Platform",
        "description": "Manages risk limits, emergency stop, data sources/connectors, automation gates, webhooks, API keys, and platform health.",
        "is_legacy": False,
        "maker_checker": None,
        "pii_access": "none",
    },
    {
        "id": "content_operator",
        "label": "Editorial Operator",
        "group": "Discovery",
        "description": "Reviews ingested news, official releases, and YouTube clips, edits trilingual briefs, curates Watch, and approves soft content links. Cannot create or settle markets.",
        "is_legacy": False,
        "maker_checker": None,
        "pii_access": "none",
    },
    {
        "id": "read_only",
        "label": "Read-Only Analyst",
        "group": "Oversight",
        "description": "Read-only visibility across dashboards, markets, trading, finance, and audit logs with masked PII.",
        "is_legacy": False,
        "maker_checker": None,
        "pii_access": "masked",
    },
]


def normalize_role(role: str | None) -> str:
    value = (role or "").strip().lower()
    if value in ALL_ADMIN_ROLES_SET:
        return value
    return "owner"


def expand_allowed_roles(required_roles: tuple[str, ...]) -> frozenset[str]:
    """Expand a legacy `admin_roles(...)` role list with the matching institutional roles.

    Preserves strict maker/checker separation:
    - Route checks using `"cap:<capability>"` use `CAPABILITY_ROLES[capability]` directly.
    - Legacy role strings expand only to equivalent institutional roles (e.g., `"read_only"`
      grants read access to every institutional role; `"market_creator"` includes `"platform_admin"`;
      `"resolver"` alone expands to dual-legacy + both resolution roles ONLY on shared read routes,
      never bypassing explicit `determination_propose` / `determination_approve` capability checks).
    """
    allowed: set[str] = {"owner"}
    for item in required_roles:
        if item.startswith("cap:"):
            cap = item[4:]
            allowed.update(CAPABILITY_ROLES.get(cap, frozenset({"owner"})))
            continue
        allowed.add(item)
        if item == "read_only":
            allowed.update(ALL_ADMIN_ROLES_SET)
        elif item == "market_creator":
            allowed.add("platform_admin")
        elif item == "support":
            allowed.add("platform_admin")
        elif item == "resolver":
            allowed.update({"resolution_operator", "resolution_approver"})
    return frozenset(allowed)


def role_allows(role: str | None, *required_roles: str) -> bool:
    norm = normalize_role(role)
    if norm == "owner":
        return True
    return norm in expand_allowed_roles(required_roles)


def can_view_pii(role: str | None) -> bool:
    return normalize_role(role) in CAPABILITY_ROLES["users_pii"]


def role_capabilities(role: str | None) -> list[str]:
    norm = normalize_role(role)
    if norm == "owner":
        return sorted(CAPABILITY_ROLES.keys())
    return sorted(cap for cap, roles in CAPABILITY_ROLES.items() if norm in roles)


def allowed_search_types(role: str | None) -> set[str]:
    norm = normalize_role(role)
    if norm in ("owner", "read_only"):
        return set(ALL_SEARCH_TYPES)
    if norm == "platform_admin":
        return {"markets", "suggestions", "users", "orders", "trades", "audit"}
    if norm == "support":
        return {"markets", "suggestions", "users"}
    if norm == "moderator":
        return {"markets", "users", "audit"}
    if norm == "finance":
        return {"markets", "suggestions", "ledger", "payments", "orders", "trades", "audit"}
    if norm in ("resolution_operator", "resolution_approver", "resolver"):
        return {"markets", "suggestions", "determinations", "disputes", "audit"}
    if norm == "system_operator":
        return {"markets", "orders", "trades", "audit"}
    if norm == "content_operator":
        return {"markets", "suggestions"}
    # market_creator default
    return {"markets", "suggestions"}


def role_definitions_payload() -> dict[str, Any]:
    return {
        "roles": list(ALL_ADMIN_ROLES),
        "target_roles": list(TARGET_ROLES),
        "legacy_roles": list(LEGACY_ROLES),
        "role_definitions": ROLE_DEFINITIONS,
        "step_up_actions": list(STEP_UP_ACTIONS),
    }
