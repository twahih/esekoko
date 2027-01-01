"""Stage 1 verification: sign-in gating, private data stripping, no phone gate, 34/33/33 pricing, and fee-inclusive no-arbitrage bounds."""
from __future__ import annotations

import itertools
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import db, engine, liquidity, main
from app.config import Settings


def _setup_app(tmp_path: Path, *, fee: int = 1, seed_demo: int = 1):
    db_path = str(tmp_path / "stage1.db")
    app = main.create_app(
        Settings(
            db_path=db_path,
            mode="play",
            csrf_required=0,
            seed_demo=seed_demo,
            fee_per_contract=fee,
        )
    )
    return app, db_path


def _register_user(app, phone: str, name: str = "Trader"):
    c = TestClient(app)
    r = c.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password1", "adult": True},
    )
    assert r.status_code == 200, r.text
    return c, r.json()


def _make_admin(app, db_path: str, phone: str, role: str = "owner", name: str = "Admin"):
    c, _ = _register_user(app, phone, name=name)
    con = db.connect(db_path)
    secret = main.totp_secret()
    norm_phone = main.normalise_phone(phone)
    with db.tx(con):
        con.execute(
            "UPDATE users SET is_admin=1, admin_role=?, totp_secret=?, totp_enabled=1 WHERE phone=?",
            (role, secret, norm_phone),
        )
    con.close()
    res = c.post(
        "/api/admin/login",
        json={"phone": phone, "password": "password1", "totp_code": main.totp_code(secret)},
    )
    assert res.status_code == 200, res.text
    return c


def _assert_no_guaranteed_profit(con, market_ids: list[int], fee: int):
    """Verify across executable order-book quotes that no Yes/No purchase bundle guarantees positive profit (including fees)."""
    books = [engine.book(con, mid) for mid in market_ids]
    n = len(books)

    # Best executable ask prices (cost to buy 1 contract excluding fee):
    # Buying YES crosses resting NO bids -> price = 100 - max_no_bid
    # Buying NO crosses resting YES bids -> price = 100 - max_yes_bid
    ask_yes_list = [
        (100 - int(b["no"][0][0])) if b["no"] else None
        for b in books
    ]
    ask_no_list = [
        (100 - int(b["yes"][0][0])) if b["yes"] else None
        for b in books
    ]

    # Algebraic no-arbitrage dual bounds across all legs (exact necessary & sufficient conditions when outcomes are exhaustive)
    # 1. Per-leg: buying YES + NO in same market must never guarantee >= 100 payout net of cost + 2*fee
    for i in range(n):
        if ask_yes_list[i] is not None and ask_no_list[i] is not None:
            assert ask_yes_list[i] + ask_no_list[i] + 2 * fee >= 100, (
                f"Per-leg arbitrage in market {market_ids[i]}: ask_yes={ask_yes_list[i]}, ask_no={ask_no_list[i]}, fee={fee}"
            )

    # 2. All-YES basket: buying 1 YES in every outcome guarantees 100 payout; total cost incl fee must be >= 100
    if all(a is not None for a in ask_yes_list):
        yes_basket_cost = sum(a + fee for a in ask_yes_list if a is not None)
        assert yes_basket_cost >= 100, (
            f"All-YES arbitrage: ask_yes={ask_yes_list}, fee={fee}, cost={yes_basket_cost}"
        )

    # 3. All-NO basket: buying 1 NO in every outcome pays 100*(n-1) regardless of which 1 outcome wins; cost must be >= 100*(n-1)
    if all(a is not None for a in ask_no_list):
        no_basket_cost = sum(a + fee for a in ask_no_list if a is not None)
        assert no_basket_cost >= 100 * (n - 1), (
            f"All-NO arbitrage: ask_no={ask_no_list}, fee={fee}, cost={no_basket_cost}"
        )

    # 4. Mixed exact exhaustive discrete search over small contract bundles (y_i, n_i) in {0, 1, 2}^n
    # Notice: If all legs can be bought cheaply, any (y, n) >= 0 arbitrage scales down or shows up in {0,1,2} for binary/3-outcome books,
    # and we can also check arbitrary combinations up to 2 contracts per leg.
    max_per_leg = 2 if n <= 3 else 1
    per_market_choices = []
    for i in range(n):
        choices = [(0, 0)]
        if ask_yes_list[i] is not None:
            for yq in range(1, max_per_leg + 1):
                choices.append((yq, 0))
        if ask_no_list[i] is not None:
            for nq in range(1, max_per_leg + 1):
                choices.append((0, nq))
        if ask_yes_list[i] is not None and ask_no_list[i] is not None:
            choices.append((1, 1))
        per_market_choices.append(choices)

    for bundle in itertools.product(*per_market_choices):
        if all(y == 0 and no_q == 0 for y, no_q in bundle):
            continue
        cost = 0
        for i, (y_q, n_q) in enumerate(bundle):
            if y_q:
                cost += y_q * (int(ask_yes_list[i]) + fee)
            if n_q:
                cost += n_q * (int(ask_no_list[i]) + fee)
        # Check minimum profit across every possible winning outcome k in 0..n-1
        min_profit = min(
            100 * bundle[k][0] + 100 * sum(bundle[j][1] for j in range(n) if j != k) - cost
            for k in range(n)
        )
        assert min_profit <= 0, (
            f"Guaranteed profit {min_profit} found for bundle={bundle}, ask_yes={ask_yes_list}, ask_no={ask_no_list}, fee={fee}"
        )


def test_signin_required_across_all_read_endpoints_and_private_data_protected(tmp_path: Path):
    app, db_path = _setup_app(tmp_path, seed_demo=1)
    anon = TestClient(app)

    admin = _make_admin(app, db_path, "0783000001", role="owner", name="SecretAdmin")
    resolver = _make_admin(app, db_path, "0783000002", role="resolver", name="SecretResolver")
    user1, _ = _register_user(app, "0781000011", name="PublicUserOne")
    user2, _ = _register_user(app, "0781000012", name="PublicUserTwo")

    # Find a real open market ID and event ID using authenticated user1
    markets = user1.get("/api/markets").json()
    assert markets
    mid = markets[0]["id"]
    events = user1.get("/api/events").json()
    assert events
    eid = events[0]["id"]

    # Every content/market/social/sports endpoint rejects unauthenticated requests with 401
    gated_gets = [
        "/api/markets",
        "/api/markets/browse",
        f"/api/markets/{mid}",
        f"/api/markets/{mid}/constraints",
        "/api/events",
        f"/api/events/{eid}",
        "/api/nba/games",
        "/api/nba/games/1",
        "/api/nba/standings",
        "/api/rpl/matches",
        "/api/suggestions",
        "/api/social/gifs",
        "/api/social/posts",
        "/api/social/profiles/1",
        "/api/social/activity",
        "/api/social/chat",
        "/api/social/chat/rooms",
        "/api/social/leaderboard",
    ]
    for path in gated_gets:
        res = anon.get(path)
        assert res.status_code == 401, f"Expected 401 for anonymous GET {path}, got {res.status_code}"

    # Health and config remain available as non-PII system endpoints
    assert anon.get("/api/health").status_code == 200
    assert anon.get("/api/config").status_code == 200

    # Authenticated user1 reads markets, events, sports, suggestions, social cleanly
    for ok_path in [
        "/api/markets",
        "/api/markets/browse",
        f"/api/markets/{mid}",
        "/api/events",
        f"/api/events/{eid}",
        "/api/nba/games",
        "/api/rpl/matches",
        "/api/suggestions",
        "/api/social/posts",
        "/api/social/chat",
        "/api/social/leaderboard",
    ]:
        r = user1.get(ok_path)
        assert r.status_code == 200, f"Authenticated GET {ok_path} failed: {r.status_code} {r.text}"

    # Private-data protection on Market Detail (clarifications + determination proposer/approver IDs/names)
    custom_m = admin.post(
        "/api/admin/markets",
        json={
            "category": "Economy",
            "title": "Custom Privacy Check Market",
            "title_rw": "Isoko ryo kugenzura ibanga",
            "title_fr": "Marché test confidentialité",
            "rules": "YES if official notice published.",
            "rules_rw": "Yego niba itangazo ryemewe risohotse.",
            "rules_fr": "OUI si l'avis officiel est publié.",
            "source": "Official Gazette Notice",
            "closes_at": time.time() + 3600,
        },
    )
    assert custom_m.status_code == 200, custom_m.text
    priv_mid = custom_m.json()["id"]
    assert admin.post(
        f"/api/admin/markets/{priv_mid}/clarifications",
        json={
            "text": "Official clarification text",
            "text_rw": "Ibisobanuro byemewe",
            "text_fr": "Clarification officielle",
        },
    ).status_code == 200
    assert admin.post(f"/api/admin/markets/{priv_mid}/close").status_code == 200
    prop = admin.post(
        f"/api/admin/markets/{priv_mid}/determine",
        json={
            "outcome": "yes",
            "observed_value": "Confirmed",
            "source_url": "https://example.org/official",
            "evidence_copy": "Confirmed official evidence copy text",
        },
    )
    assert prop.status_code == 200, prop.text
    det_id = prop.json()["id"]
    assert resolver.post(f"/api/admin/markets/{priv_mid}/determinations/{det_id}/approve").status_code == 200

    detail_user = user1.get(f"/api/markets/{priv_mid}").json()
    assert "author_id" not in detail_user["clarifications"][0]
    assert detail_user["clarifications"][0]["author_name"] == "Exchange Operator"
    det = detail_user["determination"]
    assert "proposer_id" not in det
    assert "approver_id" not in det
    assert "proposer_name" not in det
    assert "approver_name" not in det

    # Private-data protection on Suggestions (masks other users & staff IDs/names)
    sug = user1.post(
        "/api/suggestions",
        json={
            "question": "Will Kigali daily rainfall exceed 10mm?",
            "description": "Based on Meteo Rwanda Kigali airport gauge daily report.",
            "category": "Weather",
            "determination_criteria": "YES if official daily gauge exceeds 10mm.",
            "resolution_source": "Meteo Rwanda",
            "target_close_at": time.time() + 86400 * 5,
        },
    )
    assert sug.status_code == 200, sug.text
    sug_id = sug.json()["id"]
    assert admin.patch(
        f"/api/suggestions/{sug_id}",
        json={
            "status": "under_review",
            "admin_note": "Reviewing official Meteo link.",
            "note_visibility": "public",
        },
    ).status_code == 200

    # User2 must NOT see User1's user_id/author_name or Admin's author_id/author_name
    other_view = next(item for item in user2.get("/api/suggestions").json()["items"] if item["id"] == sug_id)
    assert other_view["user_id"] is None
    assert other_view["author_name"] == "Community"
    assert other_view["notes"][0]["author_id"] is None
    assert other_view["notes"][0]["author_name"] == "Admin"
    assert all(h["actor_id"] is None for h in other_view["history"])

    # Owner of suggestion sees their own author attribution, while admin actor IDs remain hidden
    owner_view = next(item for item in user1.get("/api/suggestions").json()["items"] if item["id"] == sug_id)
    assert owner_view["user_id"] is not None
    assert owner_view["notes"][0]["author_id"] is None
    assert owner_view["notes"][0]["author_name"] == "Admin"

    # Private-data protection on Social Profiles: admins & bots are excluded (404 & not in recommended); joined hidden for others
    con = db.connect(db_path)
    admin_row = con.execute("SELECT id FROM users WHERE phone=?", (main.normalise_phone("0783000001"),)).fetchone()
    bot_row = con.execute("SELECT id FROM users WHERE is_bot=1 LIMIT 1").fetchone()
    u1_row = con.execute("SELECT id FROM users WHERE phone=?", (main.normalise_phone("0781000011"),)).fetchone()
    con.close()

    assert user2.get(f"/api/social/profiles/{admin_row['id']}").status_code == 404
    if bot_row:
        assert user2.get(f"/api/social/profiles/{bot_row['id']}").status_code == 404

    u1_from_u2 = user2.get(f"/api/social/profiles/{u1_row['id']}")
    assert u1_from_u2.status_code == 200
    assert u1_from_u2.json()["joined"] is None
    rec_ids = {r["user_id"] for r in u1_from_u2.json()["recommended"]}
    assert admin_row["id"] not in rec_ids
    if bot_row:
        assert bot_row["id"] not in rec_ids

    u1_self = user1.get(f"/api/social/profiles/{u1_row['id']}").json()
    assert u1_self["joined"] is not None


def test_no_phone_verification_gate_for_trading_or_deposits(tmp_path: Path):
    app, db_path = _setup_app(tmp_path, seed_demo=1)
    trader, _ = _register_user(app, "0781000021", name="UnverifiedTrader")

    me = trader.get("/api/me").json()
    assert me["phone_verified"] == 0

    dep = trader.post("/api/deposit", json={"amount": 5000})
    assert dep.status_code == 200, dep.text

    # Pick an open market and place quote + order without any phone verification
    open_market = next(m for m in trader.get("/api/markets").json() if m["status"] == "open")
    q = trader.post("/api/quote", json={"market_id": open_market["id"], "side": "yes", "amount": 500, "max_price": 80})
    assert q.status_code == 200, q.text

    order = trader.post(
        "/api/orders",
        json={"market_id": open_market["id"], "side": "yes", "price": 55, "qty": 5},
    )
    assert order.status_code == 200, order.text


@pytest.mark.parametrize("fee", [1, 0])
def test_three_outcome_default_34_33_33_and_no_arbitrage_executable_quotes(tmp_path: Path, fee: int):
    app, db_path = _setup_app(tmp_path, fee=fee, seed_demo=0)
    admin = _make_admin(app, db_path, "0783000099", role="owner", name="Owner")
    trader, _ = _register_user(app, "0781000088", name="ArbHunter")

    con = db.connect(db_path)
    maker_id = con.execute("SELECT id FROM users WHERE is_bot=1").fetchone()
    if not maker_id:
        with db.tx(con):
            maker_id = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, created, is_bot) VALUES (?,?,?,?,?,1)",
                ("0000000000", "Liquidity Bot", "!", 0, time.time()),
            ).lastrowid
    else:
        maker_id = maker_id["id"]
    with db.tx(con):
        liquidity.seed_default_profiles(con)
        liquidity.ensure_maker_bankroll(con, maker_id, db.post)
        con.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('liquidity_bot_enabled', '1')")
        # 1) Create a 3-way football game and generate markets via Control Centre
        gid = con.execute(
            "INSERT INTO games (sport, league, provider_ref, status, start_time, home_team_name, away_team_name, last_updated, freshness, updated, source_key) "
            "VALUES ('football','rwanda-premier-league','rpl:stage1-3way','upcoming',?,'APR FC','Rayon Sports',?,'fresh',?,'rpl_official')",
            (time.time() + 86400 * 3, time.time(), time.time()),
        ).lastrowid
    con.close()

    # Check Control Centre 3-way event market creation defaults to 34/33/33
    cc_res = admin.post(
        f"/api/admin/v2/events/fixture/{gid}/create-markets",
        json={"template_key": "football_3way_90m", "creation_mode": "auto"},
    )
    assert cc_res.status_code == 200, cc_res.text
    created_sports = cc_res.json()["created"]
    sports_ids = [c["id"] for c in created_sports]
    assert len(sports_ids) == 3

    con = db.connect(db_path)
    sports_fairs = [
        int(con.execute("SELECT fair_price FROM market_makers WHERE market_id=?", (mid,)).fetchone()["fair_price"])
        for mid in sports_ids
    ]
    assert sorted(sports_fairs, reverse=True) == [34, 33, 33], f"Expected 34/33/33 for 3-way game, got {sports_fairs}"
    assert sum(sports_fairs) == 100
    _assert_no_guaranteed_profit(con, sports_ids, fee)
    con.close()

    # 2) Generic 3-outcome mutually exclusive event assigned via Liquidity Profile defaults to 34/33/33
    now = time.time()
    ev_res = admin.post(
        "/api/admin/v2/events/create-with-markets",
        json={
            "category": "Economy",
            "event_title_en": "Q4 Inflation Bracket",
            "mutually_exclusive": True,
            "source": "NISR Official",
            "open_at": now - 60,
            "closes_at": now + 86400 * 10,
            "initial_status": "open",
            "outcomes": [
                {
                    "short_label_en": "Below 5%",
                    "title_en": "CPI Below 5% Official Rate",
                    "rules_en": "Resolves YES if NISR official Urban CPI prints strictly below 5%.",
                },
                {
                    "short_label_en": "5% to 7%",
                    "title_en": "CPI 5% to 7% Official Rate",
                    "rules_en": "Resolves YES if NISR official Urban CPI prints from 5% to 7%.",
                },
                {
                    "short_label_en": "Above 7%",
                    "title_en": "CPI Above 7% Official Rate",
                    "rules_en": "Resolves YES if NISR official Urban CPI prints strictly above 7%.",
                },
            ],
        },
    )
    assert ev_res.status_code == 200, ev_res.text
    econ_ids = [m["id"] for m in ev_res.json()["created"]]
    assert len(econ_ids) == 3

    profiles = admin.get("/api/admin/v2/liquidity/profiles").json()["profiles"]
    general_prof = next(p for p in profiles if p["profile_key"] == "general_binary")
    assign_res = admin.post(
        "/api/admin/v2/liquidity/profiles/assign",
        json={
            "profile_id": general_prof["id"],
            "scope": "market_ids",
            "market_ids": econ_ids,
            "reason": "Seed 3-outcome event",
        },
    )
    assert assign_res.status_code == 200, assign_res.text

    con = db.connect(db_path)
    econ_fairs = [
        int(con.execute("SELECT fair_price FROM market_makers WHERE market_id=?", (mid,)).fetchone()["fair_price"])
        for mid in econ_ids
    ]
    assert econ_fairs == [34, 33, 33], f"Expected [34, 33, 33] on 3-outcome assign, got {econ_fairs}"
    _assert_no_guaranteed_profit(con, econ_ids, fee)
    con.close()

    # 3) Explicit admin override changes fair prices and STILL guarantees no arbitrage (over-sum 45/40/35 and under-sum 25/25/25)
    for custom_fairs in ([45, 40, 35], [25, 25, 25]):
        for mid, fp in zip(econ_ids, custom_fairs):
            cfg = admin.post(
                f"/api/admin/v2/liquidity/markets/{mid}",
                json={
                    "fair_price": fp,
                    "spread": 4,
                    "size": 20,
                    "inventory_cap": 100,
                    "max_loss": 2000,
                    "mode": "automated",
                    "enabled": True,
                    "paused": False,
                    "override_profile": True,
                    "reason": f"Test override {custom_fairs}",
                },
            )
            assert cfg.status_code == 200, cfg.text
        # Refresh all siblings so earlier siblings see later siblings' bounds if order matters
        con = db.connect(db_path)
        with db.tx(con):
            for mid in econ_ids:
                engine.refresh_liquidity(con, mid, fee)
        actual_fairs = [
            int(con.execute("SELECT fair_price FROM market_makers WHERE market_id=?", (mid,)).fetchone()["fair_price"])
            for mid in econ_ids
        ]
        assert actual_fairs == custom_fairs
        _assert_no_guaranteed_profit(con, econ_ids, fee)
        con.close()

    # 4) After live taker fills shift maker inventory & skew quotes, executable quotes still remain arbitrage-free
    assert trader.post("/api/deposit", json={"amount": 20_000}).status_code == 200
    for mid in econ_ids[:2]:
        b = trader.get(f"/api/markets/{mid}").json()
        if b.get("ask_yes"):
            res = trader.post(
                "/api/orders",
                json={"market_id": mid, "side": "yes", "price": b["ask_yes"], "qty": 15},
            )
            assert res.status_code == 200, res.text

    con = db.connect(db_path)
    _assert_no_guaranteed_profit(con, econ_ids, fee)
    con.close()

    # 5) 4-outcome mutually exclusive event also enforces 25/25/25/25 and fee-inclusive no-arbitrage
    ev4_res = admin.post(
        "/api/admin/v2/events/create-with-markets",
        json={
            "category": "Culture",
            "event_title_en": "Best Film Award",
            "mutually_exclusive": True,
            "source": "Academy Official",
            "open_at": now - 60,
            "closes_at": now + 86400 * 10,
            "initial_status": "open",
            "outcomes": [
                {
                    "short_label_en": "Film A",
                    "title_en": "Film A wins Best Film",
                    "rules_en": "Resolves YES if Film A is announced official winner of Best Film.",
                },
                {
                    "short_label_en": "Film B",
                    "title_en": "Film B wins Best Film",
                    "rules_en": "Resolves YES if Film B is announced official winner of Best Film.",
                },
                {
                    "short_label_en": "Film C",
                    "title_en": "Film C wins Best Film",
                    "rules_en": "Resolves YES if Film C is announced official winner of Best Film.",
                },
                {
                    "short_label_en": "Film D",
                    "title_en": "Film D wins Best Film",
                    "rules_en": "Resolves YES if Film D is announced official winner of Best Film.",
                },
            ],
        },
    )
    assert ev4_res.status_code == 200, ev4_res.text
    ids4 = [m["id"] for m in ev4_res.json()["created"]]
    assert admin.post(
        "/api/admin/v2/liquidity/profiles/assign",
        json={
            "profile_id": general_prof["id"],
            "scope": "market_ids",
            "market_ids": ids4,
            "reason": "Seed 4-outcome event",
        },
    ).status_code == 200
    con = db.connect(db_path)
    fairs4 = [
        int(con.execute("SELECT fair_price FROM market_makers WHERE market_id=?", (mid,)).fetchone()["fair_price"])
        for mid in ids4
    ]
    assert fairs4 == [25, 25, 25, 25]
    _assert_no_guaranteed_profit(con, ids4, fee)
    con.close()
