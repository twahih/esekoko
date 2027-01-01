# 05 — Administrative Permission Matrix (RBAC)

## 1. Current Backend Authorization Model (Verified in Code)

From `app/main.py:749-768` and `app/social.py:751-913`:

- **Mandatory baseline for EVERY admin route:** `is_admin == 1`, `totp_enabled == 1`, `totp_secret IS NOT NULL`, and session `admin_2fa_verified == 1`.
- **Current 6 roles (`users.admin_role`):** `owner`, `market_creator`, `resolver`, `support`, `finance`, `read_only`.
- **Superuser bypass:** `if role != "owner" and role not in roles: raise HTTPException(403)`.
- **Independence checks already enforced in backend logic:**
  - Two-admin determination approval checks `proposer_id != user["id"]`.
  - Non-trader rule blocks proposing/approving if the admin traded or holds a position in the market.
  - Owner self-demotion guard prevents removing the last `owner`.
- **Current gaps vs ideal exchange governance:**
  1. `resolver` can both **propose** and **approve** (no separate maker/checker role).
  2. No dedicated `moderator` role (`app/social.py` uses `("support", "owner")`).
  3. No dedicated `system_operator` role (`owner` is required for data-source config, webhooks, API keys, automation gates, risk limits, liquidity bot, and emergency stop).
  4. No dedicated `auditor` role distinct from `read_only` (and `read_only` currently cannot read moderation queue or support messages).
  5. No step-up re-authentication or break-glass reason logging for high-risk `owner` actions.

---

## 2. Target Role Matrix (10 Candidate Roles)

Legend:
- **V** = View
- **C** = Create / Propose
- **M** = Modify / Execute
- **A** = Approve (independent / 2nd admin)
- **E** = Export (bounded CSV, audited)
- **—** = Denied (`403`)
- **(2A)** = Requires independent second admin
- **(R)** = Mandatory explicit reason recorded in `admin_audit`

| Capability / Resource | Current Backend Role | Owner | Platform Admin* | Market Ops | Res. Operator* | Res. Approver* | User Support | Moderator* | Financial Auditor* | System Operator* | Read-Only |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Command Overview & Metrics | `read_only` | V | V | V | V | V | V | V | V | V | V |
| Market Catalog & Detail | `read_only` | V | V | V | V | V | V | V | V | V | V |
| Create / Edit / Clone / Import Markets | `market_creator` | C/M | C/M | C/M | — | — | — | — | — | — | — |
| Schedule / Open / Pause / Resume / Close | `market_creator` | M (R) | M (R) | M (R) | — | — | — | — | — | — | — |
| Publish NBA / Add Clarification | `market_creator` | C/M | C/M | C/M | — | — | — | — | — | — | — |
| Orders / Trades / Exposure (view) | `read_only` | V/E | V | V | V | V | V | — | V/E | V | V |
| Risk Limits & Emergency Stop | `owner` | M (R) | M (R) | — | — | — | — | — | — | M (R) | — |
| Liquidity Bot Config & Kill | `owner` | M (R) | M (R) | — | — | — | — | — | — | — | — |
| Users Directory (basic profile) | `support`, `read_only` | V/E | V | V | — | — | V | V | V | — | V |
| Sensitive User PII (phone, nid_last4) | `support`, `read_only` | V | V | — | — | — | V | — | V (masked) | — | — |
| KYC Approve / Reject | `support` | A (R) | A (R) | — | — | — | A (R) | — | — | — | — |
| Set User Deposit Limit / Suspend | `support` | M (R) | M (R) | — | — | — | M (R) | — | — | — | — |
| Suggestions Queue (view / triage) | `is_admin` | V/M | V/M | V/M | — | — | V | — | — | — | V |
| Moderation Queue (hide/restore/dismiss) | `support`, `owner` | V/M | V/M | — | — | — | V/M | V/M (R) | — | — | V* |
| Support Inbox (view / resolve) | `support`, `owner` | V/M | V/M | — | — | — | V/M | — | — | — | V* |
| Run Operator Data Sources / Evidence | `resolver` | C/M | C/M | V | C/M | V | — | — | V | C/M | V |
| Propose Determination (Maker) | `resolver` | C (R) | — | — | C (R) | — | — | — | — | — | — |
| Approve / Reject Determination (Checker) | `resolver` (2A) | A (2A,R) | — | — | — | A (2A,R) | — | — | — | — | — |
| Resolve Disputes (uphold / dismiss) | `resolver` | A (R) | — | — | — | A (2A,R) | — | — | V | — | — |
| Pre-MPC Trading Halt | `resolver`, `owner` | M (R) | M (R) | M (R) | M (R) | — | — | — | — | M (R) | — |
| Ledger / Payments / Reconciliation View | `finance`, `read_only` | V/E | V | — | — | — | — | — | V/E | — | V |
| Run Reconciliation | `finance` | M | — | — | — | — | — | — | M | — | — |
| Propose / Approve Settlement Adjustment | `resolver` (2A) | C/A (2A,R) | — | — | — | C/A (2A,R) | — | — | C/A (2A,R) | — | — |
| Data Sources / Connectors CRUD | `owner` | C/M | M | — | — | — | — | — | — | C/M (R) | — |
| Automation Gate Toggle | `owner` | M (R) | — | — | — | — | — | — | — | M (R) | — |
| Platform Health / Workers / Backups | *(new API)* | V | V | — | — | — | — | — | V | V | V |
| Webhooks / API Keys | `owner` | C/M/D | — | — | — | — | — | — | — | C/M | — |
| Assign Admin Roles | `owner` | M (R) | — | — | — | — | — | — | — | — | — |
| Global Audit Log Explorer | `read_only` | V/E | V | V | V | V | V | V (mod) | V/E | V | V |

*\* = Proposed new role not yet in the backend's 6-role enum. Must be added via backward-compatible backend migration/update before enforcing separately.*

---

## 3. Sensitive Record Scoping & Segregation of Duties

1. **Non-Trader Segregation:** No admin may propose, approve, or resolve a dispute on any market where their user account has placed an order or holds a position (already enforced server-side).
2. **Proposer != Approver:** For determinations and settlement adjustments, `approver_id != proposer_id` is mandatory regardless of role. Even `owner` cannot self-approve their own proposal.
3. **PII Minimization:** Mask phone numbers (`+250 ••• ••• 42`) and `nid_last4` in list views; reveal full phone only inside `/control/users/:id` for `support`, `owner`, or `platform_admin` (logging sensitive view if required by policy).
4. **Always-Manual Lock:** `bnr_cbr` automation gate cannot be enabled by **any** role, including `owner`.

---

## 4. Incremental Role Migration Path (Zero Breaking Changes)

| Phase | Action | Backend Change Required |
| :--- | :--- | :--- |
| **Phase 1 (Launch Control Centre — DONE)** | Reused the original 6 roles (`owner`, `market_creator`, `resolver`, `support`, `finance`, `read_only`) with disabled unauthorized controls and explanation text. | None. |
| **Phase 2 (Institutional Split — DONE, M7)** | Implemented 10 target roles (`owner`, `platform_admin`, `market_creator`, `resolution_operator`, `resolution_approver`, `support`, `moderator`, `finance`, `system_operator`, `read_only`) plus legacy dual-capable `resolver` in `app/rbac.py`, wired across `app/main.py`, `app/control_centre.py`, and `app/social.py`, with UI matrix in Governance. | `app/rbac.py` + `tests/test_control_centre_m7_rbac.py`. |
| **Phase 3 (Step-Up Governance — DONE, M7)** | Requires fresh TOTP re-verification (`admin_step_up_ttl_seconds`, default 300s) before `emergency_stop`, `role_assignment`, `api_key_create`, `automation_gate_enable`, or `adjustment_approve`. | Migration 25 (`sessions.admin_2fa_verified_at`), `POST /api/admin/totp/step-up`, `require_step_up`, and `StepUpModal.tsx`. |
