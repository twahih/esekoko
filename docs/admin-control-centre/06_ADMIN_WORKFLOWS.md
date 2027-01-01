# 06 — Administrative Workflow Designs

Every workflow below specifies: **Starting point → Required context → Actions → Permissions & approvals → Validation → Success/Failure states → Audit record → Follow-up**.

---

## Workflow 1: Market Suggestion Arrives & Gets Reviewed
- **Start:** Exception counter on Command Overview or `/control/suggestions?status=submitted`.
- **Required info:** Proposed question, category (including `Tech & business`), submitter link, community interest count, proposed source URL, duplicate check candidates, clarification/note history.
- **Actions:** Move to `under_review`, request clarification (`needs_clarification`), add internal note, `approve`, `reject` (with reason), or `Create draft market` (never auto-publishes).
- **Permissions:** Any admin currently via `/api/suggestions/{id}` PATCH; target `market_ops` / `owner`.
- **Validation:** Mandatory reason for `reject` / `needs_clarification`.
- **Success / Failure:** Transitions status + appends `suggestion_history` row; concurrent status change returns `409` with refresh prompt.
- **Audit:** `suggestion_history` + `admin_audit`.
- **Follow-up:** Clicking `Create draft market` opens `/control/markets/new?fromSuggestion={id}` pre-filling title, category, and source.

## Workflow 2: Create a Market with Proper Resolution Criteria
- **Start:** `/control/markets/new` (or from approved suggestion / clone existing market).
- **Required info:** Category, trilingual question & rules (`en`/`fr`/`rw`), exact inequality wording, authoritative source + URL, open/close timestamps (CAT + UTC), expected publication timestamp, void horizon (e.g., `+15 days`), delay/revision/cancellation policy, optional event group & mutual exclusivity.
- **Actions:** Save Draft, Preview how market displays on eSokoko Market, Validate schema.
- **Permissions:** `market_creator` / `owner`.
- **Validation:** `title` 10–160 chars, `rules` 20–2000 chars, close precedes expected publication, no mirror FX domains.
- **Success / Failure:** Creates `draft` market (`real_money_eligible = 0`); validation errors highlight exact fields without losing input.
- **Audit:** `market_audit` (`market-created`) + `admin_audit`.
- **Follow-up:** Opens `/control/markets/:id` for review & scheduling.

## Workflow 3: Market Reviewed, Scheduled & Opened
- **Start:** `/control/markets?status=draft` → `/control/markets/:id`.
- **Required info:** Full trilingual rules, sibling event buckets, order-book emptiness warning, schedule timestamps.
- **Actions:** `Schedule` (sets `open_at`/`closes_at`), `Open now`, `Pause` (with open-order cancellation count preview!), `Resume`, `Close early`, `Add Clarification`.
- **Permissions:** `market_creator` / `owner`.
- **Validation:** Confirmation modal shows exact count of resting orders that will be cancelled if pausing/closing.
- **Success / Failure:** Status updated atomically by backend; worker automatically opens scheduled markets at `open_at` and closes at `closes_at`.
- **Audit:** `market_audit` with `from_status`, `to_status`, actor, and reason.

## Workflow 4: Investigate Unusual Trading Activity
- **Start:** `/control/trading?tab=trades` (or alert/drill-down from a market's volume spike).
- **Required info:** Executed trade tape with explicit **human vs bot tag**, order book depth before/after, top positions, market close proximity.
- **Actions:** Pivot directly to `/control/markets/:id?tab=orderbook`, `/control/users/:takerId`, `/control/users/:makerId`, set per-user/market position limit, pause market, or trigger Emergency Stop.
- **Permissions:** View `read_only`; limits / stop `owner` (target `system_operator` / `platform_admin`).
- **Safety:** Do not label signals as "confirmed manipulation" — present factual order/trade records only.
- **Audit:** `admin_audit` on limit change, pause, or stop.

## Workflow 5: User Reports an Account Problem
- **Start:** `/control/moderation/support?status=open`.
- **Required info:** Ticket topic, subject, body, locale (`en`/`fr`/`rw`), one-click link to `/control/users/:id`.
- **Actions:** Review user's recent orders, ledger entries, payments, and limits; add resolution note; mark `resolved` or escalate to Finance/Owner.
- **Permissions:** `support` / `owner`.
- **Success / Failure:** Updates `support_messages.status` + `admin_note`; shows server error if stale.
- **Audit:** Support resolution timestamp + actor recorded.

## Workflow 6: Investigate an Account's Trading History
- **Start:** `Ctrl+K` lookup by name/phone/ID or `/control/users/:id`.
- **Required info:** Ledger balance vs available funds vs locked collateral, KYC status, deposit limit, self-exclusion, open positions, orders, ledger entries, community/suggestion activity.
- **Actions:** Approve/reject KYC, adjust deposit limit, suspend account (days + reason), revoke active sessions (future API).
- **Permissions:** View `support` / `read_only`; mutations `support` / `owner` with mandatory reason.
- **Audit:** `admin_audit` with target user ID and reason.

## Workflow 7: Market Closes & Awaits Resolution
- **Start:** `/control/resolutions` (filtered to `closed` / `overdue`).
- **Required info:** Close timestamp, expected publication time, void deadline (`void_due`), linked source/game (`market_links`), open interest & affected traders count.
- **Actions:** Navigate to `/control/sources/*` to run operator ingest (e.g., NISR CPI HTML/PDF, RPL fixtures) or open `/control/resolutions/:id` directly.
- **Audit:** Automatic `market-close-time-reached` / `latest-determination-date-missed` entries from worker.

## Workflow 8: Admin 1 Proposes an Outcome (Maker)
- **Start:** `/control/resolutions/:id`.
- **Required info:** Official source URL (validated against domain rules), archived `raw_payload_id` + SHA-256 checksum, observed value (exact family format, e.g. `Home: 1; Away: 1` for RPL), HTML/PDF cross-check status, family verification checklist.
- **Actions:** Capture URL snapshot or upload PDF/HTML → complete every checklist box → select `Yes` / `No` / `Void` → `Propose determination`.
- **Permissions:** `resolver` (must NOT have traded in the market).
- **Validation:** Rejects missing evidence, incomplete checklist, mirror FX URLs, World Bank monthly CPI, or mismatched HTML/PDF without override reason.
- **Success / Failure:** Market transitions to awaiting 2nd admin (`status='proposed'` determination).
- **Audit:** `determinations` row linked to `raw_payload_id` + `market_audit`.

## Workflow 9: Independent Admin 2 Reviews & Approves (Checker)
- **Start:** `/control/resolutions?tab=pending-approval` → `/control/resolutions/:id`.
- **Required info:** Side-by-side Proposer identity & timestamp, Independence Check (`approver != proposer`, `non-trader verified`), observed value, downloadable evidence file + SHA-256 hash, checklist responses.
- **Actions:** `Approve (2nd admin)` (starts 24h dispute window) or `Reject` (with mandatory reason, returns market to `closed`).
- **Permissions:** `resolver` (must differ from `proposer_id` and not hold trades/positions in market).
- **Success / Failure:** Transitions determination to `approved` and sets `dispute_until = now + dispute_window_seconds`; self-approval returns `403`.
- **Audit:** `market_audit` (`determination-approved` / `determination-rejected`).

## Workflow 10 & 11: User Disputes Resolution & Admin Investigates
- **Start:** `/control/resolutions/disputes` (global banner count if any dispute freezes settlement).
- **Required info:** Disputing user, reason text, determination snapshot, original archived evidence, `dispute_until` countdown, `dispute-settlement-frozen` flag.
- **Actions:** Investigate source & evidence → `Uphold dispute` (rejects determination, returns market to `closed` for fresh proposal) or `Dismiss dispute` (allows settlement to proceed once window expires).
- **Permissions:** `resolver` / `owner` (non-trader check applies).
- **Safety:** Worker (`app/lifecycle.py:127`) refuses to settle while `status='disputed'` or open disputes exist.
- **Audit:** `disputes.resolved_by`, `resolved_at`, `market_audit`.

## Workflow 12: Investigate a Ledger Inconsistency
- **Start:** Command Overview `Ledger Zero-Sum` alert or `/control/finance`.
- **Required info:** Zero-sum delta (`SUM(amount)`), user mismatch count, system account mismatch count, latest `reconcile` run output.
- **Actions:** Click mismatch count → inspect affected user/system account → filter Ledger Explorer by `user_id` or `account` + `ref` → open slide-over linking trade/payment/settlement → escalate or propose two-admin **Settlement Adjustment** (NEVER edit DB rows directly).
- **Permissions:** View `finance` / `read_only`; reconcile `finance`; adjustments `resolver` (2-admin).
- **Audit:** Append-only `ledger` + `settlement_adjustments` + `admin_audit`.

## Workflow 13: Data Source Stops Updating
- **Start:** Command Overview `Data Source Error` queue or `/control/sources`.
- **Required info:** Source role (settlement vs discovery), last successful run vs last attempt, HTTP status / error text, affected open/closed markets, `consecutive_errors` (`x/3`), feature flag state.
- **Actions:** Inspect recent runs → execute `Dry run` → if remote site changed/blocked (e.g. HTTP 403 on BNR FX), switch to **manual snapshot upload** → keep circuit breaker tripped until fix verified.
- **Permissions:** View `read_only`; operator run `resolver`; config/gate toggle `owner`.
- **Audit:** `sync_runs` + `source_automation_gates` + `admin_audit`.

## Workflow 14: Background Worker Fails
- **Start:** Command Overview health warning or `/control/health/workers` *(requires new backend endpoint)*.
- **Required info:** `worker_leases` owner & expiry, last lifecycle/connector/push/backup tick, overdue scheduled opens/closes, pending `push_outbox` count.
- **Actions:** Verify whether standalone worker or embedded worker (`WORKER_EMBEDDED=1`) is expected; inspect server logs outside UI; escalate to engineering; verify overdue market closes manually if critical.
- **Permissions:** View `system_operator` / `owner` / `read_only`.

## Workflow 15: Moderation Report Submitted & Resolved
- **Start:** `/control/moderation?status=open`.
- **Required info:** Reported post/comment text + GIF preview (validated HTTPS), target market/profile link, reporter handle, author history & suspension state, reason.
- **Actions:** `Hide post`, `Restore post`, `Dismiss report`, or `Suspend author` (reason + duration).
- **Permissions:** `support` / `owner` (target `moderator`).
- **Success / Failure:** Updates report/post status atomically via typed adapter and appends to server moderation audit trail *(backend gap to persist read-back log)*.
