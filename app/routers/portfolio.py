"""User portfolio, position detail, notifications, and Web Push subscription routes."""
from __future__ import annotations

import time
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Query

from .. import db_core as db, engine, push
from ..config import Settings
from ..container import get_current_user, get_db, get_settings
from ..market_views import evaluate_price_alerts, market_view
from ..schemas import MarkNotificationsRead, PushSubscriptionInput

router = APIRouter()


def build_unified_activity(con: Any, uid: int, fee_per_contract: int) -> list[dict[str, Any]]:
    """Reconstruct human-readable buy / cashout / cash-flow events without altering ledger rows."""
    fills = con.execute(
        "SELECT t.id, t.market_id, t.yes_price, t.qty, t.created,"
        "CASE WHEN o_t.user_id=? THEN 'taker' ELSE 'maker' END AS role,"
        "CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END AS side,"
        "CASE WHEN o_t.user_id=? THEN o_t.id ELSE o_m.id END AS order_id,"
        "CASE WHEN (CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END)='yes' "
        "  THEN t.yes_price ELSE (100 - t.yes_price) END AS exec_price,"
        "m.title,m.title_rw,m.title_en,m.title_fr,"
        "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,"
        "m.no_label_en,m.no_label_fr,m.no_label_rw,"
        "m.short_label_en,m.short_label_fr,m.short_label_rw "
        "FROM trades t "
        "JOIN orders o_t ON o_t.id=t.taker_order "
        "JOIN orders o_m ON o_m.id=t.maker_order "
        "JOIN markets m ON m.id=t.market_id "
        "WHERE o_t.user_id=? OR o_m.user_id=? "
        "ORDER BY t.id ASC",
        (uid, uid, uid, uid, uid, uid),
    ).fetchall()

    inv: dict[int, dict[str, int]] = {}
    trade_events: list[dict[str, Any]] = []
    grouped: dict[tuple[int, int, str, str], dict[str, Any]] = {}

    def _lbl(row: Any, s_name: str, loc: str) -> str:
        val = (
            (row[f"{s_name}_label_{loc}"] or "").strip()
            if f"{s_name}_label_{loc}" in row.keys()
            else ""
        )
        if val:
            return val
        return "Yes" if s_name == "yes" else "No"

    for f in fills:
        mid = int(f["market_id"])
        oid = int(f["order_id"])
        side = str(f["side"])
        opp = engine.other(side)
        qty = int(f["qty"])
        price = int(f["exec_price"])
        st = inv.setdefault(
            mid,
            {"yes": 0, "no": 0, "yes_cost": 0, "yes_fee": 0, "no_cost": 0, "no_fee": 0},
        )

        closed = min(st[opp], qty)
        opened = qty - closed

        if closed > 0:
            opp_qty_before = st[opp]
            closed_ex_cost = round(st[f"{opp}_cost"] * closed / opp_qty_before)
            closed_orig_fee = round(st[f"{opp}_fee"] * closed / opp_qty_before)
            cost_paid = closed_ex_cost + closed_orig_fee
            st[opp] -= closed
            if st[opp] == 0:
                st[f"{opp}_cost"] = 0
                st[f"{opp}_fee"] = 0
            else:
                st[f"{opp}_cost"] = max(0, st[f"{opp}_cost"] - closed_ex_cost)
                st[f"{opp}_fee"] = max(0, st[f"{opp}_fee"] - closed_orig_fee)

            sell_price = engine.PAYOUT - price
            gross = closed * sell_price
            close_fee = closed * fee_per_contract
            net_receive = gross - close_fee
            pnl = net_receive - cost_paid

            gkey = (mid, oid, "cashout", opp)
            if gkey not in grouped:
                out_en = _lbl(f, opp, "en")
                out_fr = _lbl(f, opp, "fr")
                out_rw = _lbl(f, opp, "rw")
                grouped[gkey] = {
                    "id": f"cashout:{mid}:{oid}",
                    "kind": "cashout",
                    "market_id": mid,
                    "order_id": oid,
                    "side": opp,
                    "closed_side": opp,
                    "role": f["role"],
                    "contracts": 0,
                    "gross_proceeds": 0,
                    "fee": 0,
                    "net_receive": 0,
                    "cost_paid": 0,
                    "pnl": 0,
                    "created": f["created"],
                    "title": f["title"],
                    "title_en": f["title_en"] or f["title"],
                    "title_fr": f["title_fr"] or f["title"],
                    "title_rw": f["title_rw"] or f["title"],
                    "outcome_label_en": out_en,
                    "outcome_label_fr": out_fr,
                    "outcome_label_rw": out_rw,
                }
                trade_events.append(grouped[gkey])
            ev = grouped[gkey]
            ev["contracts"] += closed
            ev["gross_proceeds"] += gross
            ev["fee"] += close_fee
            ev["net_receive"] += net_receive
            ev["cost_paid"] += cost_paid
            ev["pnl"] += pnl
            ev["created"] = max(ev["created"], f["created"])

        if opened > 0:
            open_cost = opened * price
            open_fee = opened * fee_per_contract
            st[side] += opened
            st[f"{side}_cost"] += open_cost
            st[f"{side}_fee"] += open_fee

            gkey = (mid, oid, "buy", side)
            if gkey not in grouped:
                out_en = _lbl(f, side, "en")
                out_fr = _lbl(f, side, "fr")
                out_rw = _lbl(f, side, "rw")
                grouped[gkey] = {
                    "id": f"buy:{mid}:{oid}",
                    "kind": "buy",
                    "market_id": mid,
                    "order_id": oid,
                    "side": side,
                    "role": f["role"],
                    "contracts": 0,
                    "cost": 0,
                    "fee": 0,
                    "total_paid": 0,
                    "created": f["created"],
                    "title": f["title"],
                    "title_en": f["title_en"] or f["title"],
                    "title_fr": f["title_fr"] or f["title"],
                    "title_rw": f["title_rw"] or f["title"],
                    "outcome_label_en": out_en,
                    "outcome_label_fr": out_fr,
                    "outcome_label_rw": out_rw,
                }
                trade_events.append(grouped[gkey])
            ev = grouped[gkey]
            ev["contracts"] += opened
            ev["cost"] += open_cost
            ev["fee"] += open_fee
            ev["total_paid"] += open_cost + open_fee
            ev["created"] = max(ev["created"], f["created"])

    for ev in trade_events:
        c = ev["contracts"]
        t_en = ev.get("title_en") or ev.get("title") or "Market"
        t_fr = ev.get("title_fr") or t_en
        t_rw = ev.get("title_rw") or t_en
        if ev["kind"] == "cashout":
            ev["avg_price"] = round(ev["gross_proceeds"] / c, 2) if c else 0
            net = ev["net_receive"]
            fee_v = ev["fee"]
            pnl_v = ev["pnl"]
            pnl_sign = "+" if pnl_v >= 0 else ""
            ev["amount"] = net
            ev["text_en"] = (
                f"Cashed out {c} {ev['outcome_label_en']} on {t_en} · "
                f"{net:,} RWF (after {fee_v:,} RWF fee, P/L {pnl_sign}{pnl_v:,} RWF)"
            )
            ev["text_fr"] = (
                f"Encaissé {c} {ev['outcome_label_fr']} sur {t_fr} · "
                f"{net:,} RWF (après {fee_v:,} RWF de frais, G/P {pnl_sign}{pnl_v:,} RWF)"
            )
            ev["text_rw"] = (
                f"Kwishyuza {c} {ev['outcome_label_rw']} kuri {t_rw} · "
                f"{net:,} RWF (nyuma y'ikiguzi {fee_v:,} RWF, inyungu/igihombo {pnl_sign}{pnl_v:,} RWF)"
            )
        else:
            ev["avg_price"] = round(ev["cost"] / c, 2) if c else 0
            tot = ev["total_paid"]
            fee_v = ev["fee"]
            ev["amount"] = -tot
            ev["text_en"] = (
                f"Bought {c} {ev['outcome_label_en']} on {t_en} @ {ev['avg_price']:g} RWF · "
                f"{tot:,} RWF incl. {fee_v:,} RWF fee"
            )
            ev["text_fr"] = (
                f"Acheté {c} {ev['outcome_label_fr']} sur {t_fr} à {ev['avg_price']:g} RWF · "
                f"{tot:,} RWF incl. {fee_v:,} RWF de frais"
            )
            ev["text_rw"] = (
                f"Waguze {c} {ev['outcome_label_rw']} kuri {t_rw} kuri {ev['avg_price']:g} RWF · "
                f"{tot:,} RWF harimo ikiguzi {fee_v:,} RWF"
            )

    non_trade_rows = con.execute(
        "SELECT l.id, l.amount, l.kind, l.ref, l.created "
        "FROM ledger l WHERE l.user_id=? AND l.account='user' "
        "AND l.kind NOT IN ('trade', 'netting', 'fee') "
        "ORDER BY l.id DESC",
        (uid,),
    ).fetchall()
    market_cache: dict[int, Any] = {}
    cash_events: list[dict[str, Any]] = []
    for lr in non_trade_rows:
        kind = str(lr["kind"])
        amt = int(lr["amount"])
        ref = str(lr["ref"] or "")
        mid = None
        if ref.startswith("market:"):
            try:
                mid = int(ref.split(":", 1)[1])
            except ValueError:
                mid = None
        elif ref.startswith("adjustment:"):
            try:
                aid = int(ref.split(":", 1)[1])
                sa = con.execute(
                    "SELECT market_id FROM settlement_adjustments WHERE id=?",
                    (aid,),
                ).fetchone()
                mid = int(sa["market_id"]) if sa else None
            except Exception:
                mid = None
        m_row = None
        if mid is not None:
            if mid not in market_cache:
                market_cache[mid] = con.execute(
                    "SELECT title,title_en,title_fr,title_rw FROM markets WHERE id=?",
                    (mid,),
                ).fetchone()
            m_row = market_cache[mid]

        t_en = m_row["title_en"] or m_row["title"] if m_row else kind.replace("-", " ").title()
        t_fr = m_row["title_fr"] or m_row["title"] if m_row else kind.replace("-", " ").title()
        t_rw = m_row["title_rw"] or m_row["title"] if m_row else kind.replace("-", " ").title()
        if kind == "deposit":
            txt_en, txt_fr, txt_rw = (
                f"Deposit · +{amt:,} RWF",
                f"Dépôt · +{amt:,} RWF",
                f"Kubitsa · +{amt:,} RWF",
            )
        elif kind in ("withdraw", "withdrawal"):
            txt_en, txt_fr, txt_rw = (
                f"Withdrawal · {amt:,} RWF",
                f"Retrait · {amt:,} RWF",
                f"Kubikuza · {amt:,} RWF",
            )
        elif kind == "signup":
            txt_en, txt_fr, txt_rw = (
                f"Play-money credit · +{amt:,} RWF",
                f"Crédit d'essai · +{amt:,} RWF",
                f"Amafaranga y'igerageza · +{amt:,} RWF",
            )
        elif kind == "settlement":
            if m_row:
                txt_en = f"Settlement payout on {t_en} · {amt:+,} RWF"
                txt_fr = f"Paiement de règlement sur {t_fr} · {amt:+,} RWF"
                txt_rw = f"Ubwishyu bw'isoko kuri {t_rw} · {amt:+,} RWF"
            else:
                txt_en, txt_fr, txt_rw = (
                    f"Settlement payout · {amt:+,} RWF",
                    f"Paiement de règlement · {amt:+,} RWF",
                    f"Ubwishyu bw'isoko · {amt:+,} RWF",
                )
        elif kind == "settlement-adjustment":
            if m_row:
                txt_en = f"Settlement adjustment on {t_en} · {amt:+,} RWF"
                txt_fr = f"Ajustement de règlement sur {t_fr} · {amt:+,} RWF"
                txt_rw = f"Ihinduka ry'ubwishyu kuri {t_rw} · {amt:+,} RWF"
            else:
                txt_en, txt_fr, txt_rw = (
                    f"Settlement adjustment · {amt:+,} RWF",
                    f"Ajustement de règlement · {amt:+,} RWF",
                    f"Ihinduka ry'ubwishyu · {amt:+,} RWF",
                )
        elif kind == "refund":
            if m_row:
                txt_en = f"Refund on {t_en} · +{amt:,} RWF"
                txt_fr = f"Remboursement sur {t_fr} · +{amt:,} RWF"
                txt_rw = f"Gusubizwa kuri {t_rw} · +{amt:,} RWF"
            else:
                txt_en, txt_fr, txt_rw = (
                    f"Refund · +{amt:,} RWF",
                    f"Remboursement · +{amt:,} RWF",
                    f"Gusubizwa · +{amt:,} RWF",
                )
        else:
            txt_en, txt_fr, txt_rw = (
                f"{kind} · {amt:+,} RWF",
                f"{kind} · {amt:+,} RWF",
                f"{kind} · {amt:+,} RWF",
            )
        cash_events.append(
            {
                "id": f"ledger:{lr['id']}",
                "kind": kind,
                "market_id": mid,
                "amount": amt,
                "created": lr["created"],
                "title": t_en,
                "title_en": t_en,
                "title_fr": t_fr,
                "title_rw": t_rw,
                "text_en": txt_en,
                "text_fr": txt_fr,
                "text_rw": txt_rw,
            }
        )

    activity = trade_events + cash_events
    activity.sort(key=lambda item: (float(item["created"]), str(item["id"])), reverse=True)
    return activity


@router.get("/api/portfolio")
def portfolio(
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    uid = user["id"]
    if user["is_admin"]:
        return {
            "balance": 0,
            "available": 0,
            "value": 0,
            "marked_value": 0,
            "equity": 0,
            "profit_loss": 0,
            "cashout_value": 0,
            "cost_paid_total": 0,
            "cashout_pnl": 0,
            "counts": {
                "open_positions": 0,
                "open_position_sides": 0,
                "open_orders": 0,
                "orders_total": 0,
                "trades_total": 0,
                "ledger_total": 0,
                "settled_total": 0,
                "activity_total": 0,
            },
            "positions": [],
            "orders": [],
            "settled": [],
            "history": [],
            "activity": [],
        }
    fee = settings.fee_per_contract
    orders = con.execute(
        "SELECT o.id,o.market_id,o.side,o.price,o.qty,o.remaining,o.status,"
        "o.time_in_force,o.post_only,o.created,"
        "m.title,m.title_rw,m.title_en,m.title_fr,m.status AS market_status,"
        "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,m.no_label_en,m.no_label_fr,m.no_label_rw,"
        "m.short_label_en,m.short_label_fr,m.short_label_rw "
        "FROM orders o JOIN markets m ON m.id=o.market_id "
        "WHERE o.user_id=? AND o.status='open' ORDER BY o.id DESC",
        (uid,),
    ).fetchall()
    reserved_sell_map: dict[tuple[int, str], int] = {}
    enriched_orders = []
    for row in orders:
        od = dict(row)
        od["filled"] = int(row["qty"]) - int(row["remaining"])
        od["post_only"] = bool(row["post_only"])
        od["reserved_estimate"] = int(row["remaining"]) * (int(row["price"]) + fee)
        enriched_orders.append(od)
        contra = engine.other(row["side"])
        key = (row["market_id"], contra)
        reserved_sell_map[key] = reserved_sell_map.get(key, 0) + int(row["remaining"])

    position_rows = con.execute(
        "SELECT p.*,m.* FROM positions p JOIN markets m ON m.id=p.market_id "
        "WHERE p.user_id=? AND (p.yes>0 OR p.no>0) ORDER BY m.closes_at",
        (uid,),
    ).fetchall()
    positions = []
    marked_value = 0
    now_ts = time.time()
    for row in position_rows:
        row_keys = set(row.keys())
        market = market_view(con, row)
        if market["midpoint_yes"] is not None:
            chance = market["midpoint_yes"]
        elif market["last"] is not None:
            chance = market["last"]
        elif market["ask_yes"] is not None:
            chance = market["ask_yes"]
        elif market["ask_no"] is not None:
            chance = 100 - market["ask_no"]
        else:
            chance = None
        mark_value = row["yes"] * chance + row["no"] * (100 - chance) if chance is not None else None
        if mark_value is not None:
            marked_value += mark_value
        reserved_yes = min(row["yes"], reserved_sell_map.get((row["market_id"], "yes"), 0))
        reserved_no = min(row["no"], reserved_sell_map.get((row["market_id"], "no"), 0))
        avail_yes = max(0, row["yes"] - reserved_yes)
        avail_no = max(0, row["no"] - reserved_no)

        cashout = None
        held_qty = row["yes"] + row["no"]
        if row["status"] == "open" and row["closes_at"] > now_ts:
            side = "yes" if row["yes"] else "no"
            quantity = row[side]
            cashout = engine.quote_cashout(con, uid, row["market_id"], side, quantity, fee)
        yes_cost_total = row["yes_cost_total"]
        no_cost_total = row["no_cost_total"]
        yes_fee_total = row["yes_fee_total"] if "yes_fee_total" in row_keys else None
        no_fee_total = row["no_fee_total"] if "no_fee_total" in row_keys else None
        yes_cost_incl_fee = (
            0
            if row["yes"] == 0
            else (yes_cost_total + yes_fee_total)
            if (yes_cost_total is not None and yes_fee_total is not None)
            else yes_cost_total
        )
        no_cost_incl_fee = (
            0
            if row["no"] == 0
            else (no_cost_total + no_fee_total)
            if (no_cost_total is not None and no_fee_total is not None)
            else no_cost_total
        )
        cost_available = True
        cost_total: int | None = 0
        cost_paid_total: int | None = 0
        if row["yes"] > 0:
            if yes_cost_total is None or yes_cost_incl_fee is None:
                cost_available = False
            else:
                cost_total = (cost_total or 0) + yes_cost_total
                cost_paid_total = (cost_paid_total or 0) + yes_cost_incl_fee
        if row["no"] > 0:
            if no_cost_total is None or no_cost_incl_fee is None:
                cost_available = False
            else:
                cost_total = (cost_total or 0) + no_cost_total
                cost_paid_total = (cost_paid_total or 0) + no_cost_incl_fee
        if not cost_available:
            cost_total = None
            cost_paid_total = None
        unrealized_pnl = (
            mark_value - cost_paid_total
            if (cost_paid_total is not None and mark_value is not None)
            else None
        )

        cashout_contracts = cashout["contracts"] if cashout else 0
        cashout_value = cashout["receive"] if (cashout and cashout_contracts > 0) else None
        cashout_partial = bool(cashout and 0 < cashout_contracts < held_qty)
        if cashout_value is not None and cost_paid_total is not None:
            if cashout_contracts < held_qty and held_qty > 0:
                basis_for_cashout = round(cost_paid_total * cashout_contracts / held_qty)
                cashout_pnl = cashout_value - basis_for_cashout
            else:
                cashout_pnl = cashout_value - cost_paid_total
        else:
            cashout_pnl = None

        positions.append(
            {
                **market,
                "yes": row["yes"],
                "no": row["no"],
                "yes_cost_total": yes_cost_total,
                "no_cost_total": no_cost_total,
                "yes_fee_total": yes_fee_total,
                "no_fee_total": no_fee_total,
                "yes_cost_incl_fee": yes_cost_incl_fee,
                "no_cost_incl_fee": no_cost_incl_fee,
                "cost_total": cost_total,
                "cost_paid_total": cost_paid_total,
                "unrealized_pnl": unrealized_pnl,
                "chance": chance,
                "mark_value": mark_value,
                "cashout": cashout,
                "cashout_value": cashout_value,
                "cashout_pnl": cashout_pnl,
                "cashout_partial": cashout_partial,
                "reserved_yes": reserved_yes,
                "reserved_no": reserved_no,
                "available_yes_to_sell": avail_yes,
                "available_no_to_sell": avail_no,
            }
        )

    flow_rows = con.execute(
        "SELECT o.market_id,SUM(l.amount) AS amount FROM ledger l "
        "JOIN orders o ON l.ref='order:' || o.id "
        "WHERE l.user_id=? AND l.account='user' AND l.kind IN ('trade','netting','fee') "
        "GROUP BY o.market_id "
        "UNION ALL "
        "SELECT CAST(substr(l.ref,8) AS INTEGER),SUM(l.amount) FROM ledger l "
        "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement' "
        "AND l.ref LIKE 'market:%' GROUP BY l.ref "
        "UNION ALL "
        "SELECT sa.market_id,SUM(l.amount) AS amount FROM ledger l "
        "JOIN settlement_adjustments sa ON l.ref='adjustment:' || sa.id "
        "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement-adjustment' "
        "GROUP BY sa.market_id",
        (uid, uid, uid),
    ).fetchall()
    market_flows: dict[int, int] = {}
    for row in flow_rows:
        market_flows[row[0]] = market_flows.get(row[0], 0) + row[1]
    settled_rows = con.execute(
        "SELECT m.* FROM markets m WHERE m.status IN ('settled','voided') AND ("
        "EXISTS ("
        "SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
        "WHERE o.user_id=? AND o.market_id=m.id) "
        "OR EXISTS ("
        "SELECT 1 FROM settlement_adjustments sa "
        "WHERE sa.user_id=? AND sa.market_id=m.id AND sa.status='approved')) "
        "ORDER BY m.id DESC",
        (uid, uid),
    ).fetchall()
    settled = []
    for row in settled_rows:
        determination = con.execute(
            "SELECT outcome,observed_value,source_url,evidence_copy,approved_at "
            "FROM determinations WHERE market_id=? AND status IN ('approved','disputed','settled') "
            "ORDER BY id DESC LIMIT 1",
            (row["id"],),
        ).fetchone()
        payout = con.execute(
            "SELECT COALESCE(SUM(amount),0) FROM ledger "
            "WHERE user_id=? AND account='user' AND kind='settlement' AND ref=?",
            (uid, f"market:{row['id']}"),
        ).fetchone()[0]
        adjustments_total = con.execute(
            "SELECT COALESCE(SUM(l.amount),0) FROM ledger l "
            "JOIN settlement_adjustments sa ON l.ref='adjustment:' || sa.id "
            "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement-adjustment' "
            "AND sa.market_id=?",
            (uid, row["id"]),
        ).fetchone()[0]
        settled.append(
            {
                **market_view(con, row),
                "profit_loss": market_flows.get(row["id"], 0),
                "payout": payout,
                "adjustments": adjustments_total,
                "determination": dict(determination) if determination else None,
            }
        )
    order_history = con.execute(
        "SELECT o.id,o.market_id,o.side,o.price,o.qty,o.remaining,o.status,"
        "o.time_in_force,o.post_only,o.created,"
        "m.title,m.title_rw,m.title_en,m.title_fr,m.status AS market_status,"
        "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,m.no_label_en,m.no_label_fr,m.no_label_rw,"
        "m.short_label_en,m.short_label_fr,m.short_label_rw "
        "FROM orders o JOIN markets m ON m.id=o.market_id "
        "WHERE o.user_id=? ORDER BY o.id DESC LIMIT 100",
        (uid,),
    ).fetchall()
    order_history_out = [
        {
            **dict(r),
            "filled": int(r["qty"]) - int(r["remaining"]),
            "post_only": bool(r["post_only"]),
        }
        for r in order_history
    ]
    trade_history = con.execute(
        "SELECT t.id,t.market_id,t.yes_price,t.qty,t.created,"
        "CASE WHEN o_t.user_id=? THEN 'taker' ELSE 'maker' END AS role,"
        "CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END AS side,"
        "CASE WHEN o_t.user_id=? THEN o_t.id ELSE o_m.id END AS order_id,"
        "CASE WHEN (CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END)='yes' "
        "  THEN t.yes_price ELSE (100 - t.yes_price) END AS exec_price,"
        "m.title,m.title_rw,m.title_en,m.title_fr,m.status AS market_status,"
        "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,m.no_label_en,m.no_label_fr,m.no_label_rw,"
        "m.short_label_en,m.short_label_fr,m.short_label_rw "
        "FROM trades t "
        "JOIN orders o_t ON o_t.id=t.taker_order "
        "JOIN orders o_m ON o_m.id=t.maker_order "
        "JOIN markets m ON m.id=t.market_id "
        "WHERE o_t.user_id=? OR o_m.user_id=? "
        "ORDER BY t.id DESC LIMIT 100",
        (uid, uid, uid, uid, uid, uid),
    ).fetchall()
    history = con.execute(
        "SELECT id,amount,kind,ref,created FROM ledger "
        "WHERE user_id=? AND account='user' ORDER BY id DESC LIMIT 60",
        (uid,),
    ).fetchall()
    activity = build_unified_activity(con, uid, fee)
    reserved_cash = engine.reserved(con, uid, fee)
    cost_basis_complete = all(p["cost_total"] is not None for p in positions)
    total_deposits = con.execute(
        "SELECT COALESCE(SUM(amount),0) FROM ledger "
        "WHERE user_id=? AND account='user' AND kind IN ('signup','deposit','withdraw','withdrawal')",
        (uid,),
    ).fetchone()[0]
    fees_paid = con.execute(
        "SELECT COALESCE(SUM(-amount),0) FROM ledger "
        "WHERE user_id=? AND account='user' AND kind='fee'",
        (uid,),
    ).fetchone()[0]
    pending_deposits = con.execute(
        "SELECT COALESCE(SUM(amount),0) FROM payments "
        "WHERE user_id=? AND direction='deposit' AND status='pending'",
        (uid,),
    ).fetchone()[0]
    pending_withdrawals = con.execute(
        "SELECT COALESCE(SUM(amount),0) FROM payments "
        "WHERE user_id=? AND direction='withdrawal' AND status='pending'",
        (uid,),
    ).fetchone()[0]
    flow_excl_fees_rows = con.execute(
        "SELECT o.market_id,SUM(l.amount) AS amount FROM ledger l "
        "JOIN orders o ON l.ref='order:' || o.id "
        "WHERE l.user_id=? AND l.account='user' AND l.kind IN ('trade','netting') "
        "GROUP BY o.market_id "
        "UNION ALL "
        "SELECT CAST(substr(l.ref,8) AS INTEGER),SUM(l.amount) FROM ledger l "
        "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement' "
        "AND l.ref LIKE 'market:%' GROUP BY l.ref "
        "UNION ALL "
        "SELECT sa.market_id,SUM(l.amount) AS amount FROM ledger l "
        "JOIN settlement_adjustments sa ON l.ref='adjustment:' || sa.id "
        "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement-adjustment' "
        "GROUP BY sa.market_id",
        (uid, uid, uid),
    ).fetchall()
    market_flows_excl_fees: dict[int, int] = {}
    for row in flow_excl_fees_rows:
        market_flows_excl_fees[row[0]] = market_flows_excl_fees.get(row[0], 0) + row[1]
    settled_ids = {item["id"] for item in settled}
    settled_realized_pnl = sum(market_flows_excl_fees.get(mid, 0) for mid in settled_ids)
    open_flows_excl_fees = sum(
        amt for mid, amt in market_flows_excl_fees.items() if mid not in settled_ids
    )
    if cost_basis_complete:
        total_open_cost = sum(p["cost_total"] for p in positions)
        netting_realized_pnl = open_flows_excl_fees + total_open_cost
        unrealized_pnl = (
            sum(p["unrealized_pnl"] for p in positions)
            if all(p["unrealized_pnl"] is not None for p in positions)
            else None
        )
        realized_pnl = settled_realized_pnl + netting_realized_pnl
    else:
        netting_realized_pnl = None
        unrealized_pnl = None
        realized_pnl = settled_realized_pnl

    total_cost_paid = (
        sum(p["cost_paid_total"] for p in positions)
        if all(p["cost_paid_total"] is not None for p in positions)
        else None
    )
    if not positions:
        total_cashout_value: int | None = 0
        total_cashout_pnl: int | None = 0
    else:
        cashable = [p["cashout_value"] for p in positions if p["cashout_value"] is not None]
        total_cashout_value = sum(cashable) if cashable else None
        total_cashout_pnl = (
            sum(p["cashout_pnl"] for p in positions)
            if all(p["cashout_pnl"] is not None for p in positions)
            else None
        )

    equity = user["balance"] + marked_value
    equity_change = equity - total_deposits
    profit_loss = sum(market_flows.values()) + marked_value

    orders_total = con.execute("SELECT COUNT(*) FROM orders WHERE user_id=?", (uid,)).fetchone()[0]
    trades_total = con.execute(
        "SELECT COUNT(*) FROM trades t "
        "JOIN orders o_t ON o_t.id=t.taker_order "
        "JOIN orders o_m ON o_m.id=t.maker_order "
        "WHERE o_t.user_id=? OR o_m.user_id=?",
        (uid, uid),
    ).fetchone()[0]
    ledger_total = con.execute(
        "SELECT COUNT(*) FROM ledger WHERE user_id=? AND account='user'",
        (uid,),
    ).fetchone()[0]
    open_position_sides = sum(
        (1 if p["yes"] > 0 else 0) + (1 if p["no"] > 0 else 0) for p in positions
    )
    counts = {
        "open_positions": len(positions),
        "open_position_sides": open_position_sides,
        "open_orders": len(enriched_orders),
        "orders_total": orders_total,
        "trades_total": trades_total,
        "ledger_total": ledger_total,
        "settled_total": len(settled),
        "activity_total": len(activity),
    }

    return {
        "balance": user["balance"],
        "reserved": reserved_cash,
        "available": user["balance"] - reserved_cash,
        "marked_value": marked_value,
        "value": equity,
        "equity": equity,
        "total_deposits": total_deposits,
        "net_deposits": total_deposits,
        "pending_deposits": pending_deposits,
        "pending_withdrawals": pending_withdrawals,
        "equity_change": equity_change,
        "fees_paid": fees_paid,
        "profit_loss": profit_loss,
        "cashout_value": total_cashout_value,
        "cost_paid_total": total_cost_paid,
        "cashout_pnl": total_cashout_pnl,
        "settled_realized_pnl": settled_realized_pnl,
        "netting_realized_pnl": netting_realized_pnl,
        "realized_pnl": realized_pnl,
        "unrealized_pnl": unrealized_pnl,
        "cost_basis_complete": cost_basis_complete,
        "counts": counts,
        "positions": positions,
        "orders": enriched_orders,
        "order_history": order_history_out,
        "trade_history": [dict(row) for row in trade_history],
        "settled": settled,
        "history": [dict(row) for row in history],
        "activity": activity,
    }


@router.get("/api/positions/{market_id}")
def position_detail(
    market_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    uid = user["id"]
    market_row = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market_row:
        raise HTTPException(404, "Market not found")
    market = market_view(con, market_row)
    pos_row = con.execute(
        "SELECT * FROM positions WHERE user_id=? AND market_id=?",
        (uid, market_id),
    ).fetchone()
    yes_qty = int(pos_row["yes"]) if pos_row else 0
    no_qty = int(pos_row["no"]) if pos_row else 0
    yes_cost = pos_row["yes_cost_total"] if pos_row else None
    no_cost = pos_row["no_cost_total"] if pos_row else None
    pos_keys = set(pos_row.keys()) if pos_row else set()
    yes_fee = pos_row["yes_fee_total"] if (pos_row and "yes_fee_total" in pos_keys) else None
    no_fee = pos_row["no_fee_total"] if (pos_row and "no_fee_total" in pos_keys) else None
    yes_cost_incl_fee = (
        0
        if yes_qty == 0
        else (yes_cost + yes_fee)
        if (yes_cost is not None and yes_fee is not None)
        else yes_cost
    )
    no_cost_incl_fee = (
        0
        if no_qty == 0
        else (no_cost + no_fee)
        if (no_cost is not None and no_fee is not None)
        else no_cost
    )
    cashout = None
    if (
        (yes_qty > 0 or no_qty > 0)
        and market_row["status"] == "open"
        and market_row["closes_at"] > time.time()
    ):
        side = "yes" if yes_qty else "no"
        cashout = engine.quote_cashout(
            con,
            uid,
            market_id,
            side,
            yes_qty if side == "yes" else no_qty,
            settings.fee_per_contract,
        )
    orders = con.execute(
        "SELECT id,side,price,qty,remaining,status,time_in_force,post_only,created "
        "FROM orders WHERE user_id=? AND market_id=? ORDER BY id DESC LIMIT 100",
        (uid, market_id),
    ).fetchall()
    trades = con.execute(
        "SELECT t.id,t.yes_price,t.qty,t.created,"
        "CASE WHEN o_t.user_id=? THEN 'taker' ELSE 'maker' END AS role,"
        "CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END AS side,"
        "CASE WHEN o_t.user_id=? THEN o_t.id ELSE o_m.id END AS order_id,"
        "CASE WHEN (CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END)='yes' "
        "  THEN t.yes_price ELSE (100 - t.yes_price) END AS exec_price "
        "FROM trades t "
        "JOIN orders o_t ON o_t.id=t.taker_order "
        "JOIN orders o_m ON o_m.id=t.maker_order "
        "WHERE t.market_id=? AND (o_t.user_id=? OR o_m.user_id=?) "
        "ORDER BY t.id DESC LIMIT 100",
        (uid, uid, uid, uid, market_id, uid, uid),
    ).fetchall()
    ledger_rows = con.execute(
        "SELECT id,amount,kind,ref,created FROM ledger "
        "WHERE user_id=? AND account='user' AND ("
        "  ref=? OR ref IN (SELECT 'order:' || id FROM orders WHERE user_id=? AND market_id=?)"
        ") ORDER BY id DESC LIMIT 100",
        (uid, f"market:{market_id}", uid, market_id),
    ).fetchall()
    return {
        "market": market,
        "yes": yes_qty,
        "no": no_qty,
        "yes_cost_total": yes_cost,
        "no_cost_total": no_cost,
        "yes_fee_total": yes_fee,
        "no_fee_total": no_fee,
        "yes_cost_incl_fee": yes_cost_incl_fee,
        "no_cost_incl_fee": no_cost_incl_fee,
        "avg_yes_cost": round(yes_cost / yes_qty, 2)
        if (yes_qty > 0 and yes_cost is not None)
        else None,
        "avg_no_cost": round(no_cost / no_qty, 2)
        if (no_qty > 0 and no_cost is not None)
        else None,
        "cashout": cashout,
        "orders": [
            {
                **dict(r),
                "filled": int(r["qty"]) - int(r["remaining"]),
                "post_only": bool(r["post_only"]),
            }
            for r in orders
        ],
        "trades": [dict(r) for r in trades],
        "ledger": [dict(r) for r in ledger_rows],
    }


@router.get("/api/push/config")
def push_config():
    config = push.vapid_config()
    return {
        "enabled": bool(config),
        "public_key": config["public_key"] if config else None,
    }


@router.post("/api/push/subscriptions")
def register_push_subscription(
    body: PushSubscriptionInput,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    if not push.vapid_config():
        raise HTTPException(503, "Web Push is not configured")
    parsed_endpoint = urlparse(body.endpoint)
    allowed_push_hosts = {
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "web.push.apple.com",
    }
    if (
        parsed_endpoint.scheme != "https"
        or parsed_endpoint.hostname not in allowed_push_hosts
        or parsed_endpoint.username is not None
        or parsed_endpoint.password is not None
        or parsed_endpoint.port not in (None, 443)
    ):
        raise HTTPException(400, "Push endpoint must use a supported HTTPS push service")
    if body.locale not in ("rw", "en", "fr"):
        raise HTTPException(400, "Unsupported notification language")
    expiration = body.expiration_time / 1000 if body.expiration_time else None
    now = time.time()
    with db.tx(con):
        con.execute(
            "INSERT INTO push_subscriptions "
            "(user_id,endpoint,p256dh,auth,locale,expires,active,created,updated) "
            "VALUES (?,?,?,?,?,?,1,?,?) "
            "ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,"
            "p256dh=excluded.p256dh,auth=excluded.auth,locale=excluded.locale,"
            "expires=excluded.expires,active=1,updated=excluded.updated",
            (
                user["id"],
                body.endpoint,
                body.keys.p256dh,
                body.keys.auth,
                body.locale,
                expiration,
                now,
                now,
            ),
        )
    return {"ok": True}


@router.delete("/api/push/subscriptions")
def remove_push_subscription(
    endpoint: str = Query(min_length=16, max_length=2048),
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        con.execute(
            "DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?",
            (user["id"], endpoint),
        )
    return {"ok": True}


@router.get("/api/notifications")
def notifications(
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    uid = user["id"]
    fills = con.execute(
        "SELECT t.id,t.market_id,t.qty,t.yes_price,t.created,m.title,m.title_rw,m.title_en,m.title_fr "
        "FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
        "JOIN markets m ON m.id=t.market_id WHERE o.user_id=? "
        "GROUP BY t.id ORDER BY t.id DESC LIMIT 20",
        (uid,),
    ).fetchall()
    items: list[dict[str, Any]] = [
        {
            "id": f"fill:{row['id']}",
            "type": "filled",
            "market_id": row["market_id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "quantity": row["qty"],
            "price": row["yes_price"],
            "created": row["created"],
        }
        for row in fills
    ]
    now = time.time()
    closing = con.execute(
        "SELECT m.id,m.title,m.title_rw,m.title_en,m.title_fr,m.closes_at FROM markets m "
        "WHERE m.status='open' AND m.closes_at>? AND m.closes_at<=? AND EXISTS ("
        "SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
        "WHERE o.user_id=? AND o.market_id=m.id) ORDER BY m.closes_at",
        (now, now + 86400, uid),
    ).fetchall()
    items.extend(
        {
            "id": f"closing:{row['id']}",
            "type": "closing_soon",
            "market_id": row["id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "created": row["closes_at"],
        }
        for row in closing
    )
    settled = con.execute(
        "SELECT m.id,m.title,m.title_rw,m.title_en,m.title_fr,m.outcome,m.evidence,m.status,m.closes_at "
        "FROM markets m WHERE m.status IN ('settled','voided') AND EXISTS ("
        "SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
        "WHERE o.user_id=? AND o.market_id=m.id) ORDER BY m.id DESC LIMIT 20",
        (uid,),
    ).fetchall()
    items.extend(
        {
            "id": f"settled:{row['id']}",
            "type": "settled",
            "market_id": row["id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "outcome": row["outcome"],
            "evidence": row["evidence"],
            "status": row["status"],
            "created": row["closes_at"],
        }
        for row in settled
    )
    with db.tx(con):
        evaluate_price_alerts(con, user_id=uid)
    triggered_alerts = con.execute(
        "SELECT a.id,a.market_id,a.side,a.direction,a.target_probability,a.triggered_price,"
        "a.triggered_at,m.title,m.title_rw,m.title_en,m.title_fr "
        "FROM price_alerts a JOIN markets m ON m.id=a.market_id "
        "WHERE a.user_id=? AND a.status='triggered' ORDER BY a.triggered_at DESC LIMIT 20",
        (uid,),
    ).fetchall()
    items.extend(
        {
            "id": f"alert:{row['id']}",
            "type": "price_alert",
            "market_id": row["market_id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "side": row["side"],
            "direction": row["direction"],
            "target_probability": row["target_probability"],
            "price": row["triggered_price"],
            "created": row["triggered_at"] or 0,
        }
        for row in triggered_alerts
    )

    reply_rows = con.execute(
        "SELECT c.id, c.target_type, c.target_id, c.body, c.created, c.author_id, u.name AS author_name "
        "FROM social_posts c JOIN social_posts p ON p.id=c.parent_id JOIN users u ON u.id=c.author_id "
        "WHERE p.author_id=? AND c.author_id!=? AND c.status='active' "
        "ORDER BY c.id DESC LIMIT 15",
        (uid, uid),
    ).fetchall()
    cluster_ids_for_replies = sorted(
        {
            int(r["target_id"])
            for r in reply_rows
            if r["target_type"] == "cluster" and str(r["target_id"]).isdigit()
        }
    )
    reply_clusters: dict[int, Any] = {}
    if cluster_ids_for_replies:
        ph = ",".join("?" for _ in cluster_ids_for_replies)
        for cr in con.execute(
            f"SELECT id, title_en, title_fr, title_rw FROM story_clusters WHERE id IN ({ph})",
            tuple(cluster_ids_for_replies),
        ).fetchall():
            reply_clusters[int(cr["id"])] = cr
    for r in reply_rows:
        cid = (
            int(r["target_id"])
            if r["target_type"] == "cluster" and str(r["target_id"]).isdigit()
            else None
        )
        sc = reply_clusters.get(cid) if cid else None
        items.append(
            {
                "id": f"reply:{r['id']}",
                "type": "comment_reply",
                "target_type": r["target_type"],
                "target_id": r["target_id"],
                "cluster_id": cid,
                "market_id": (
                    int(r["target_id"])
                    if r["target_type"] == "market" and str(r["target_id"]).isdigit()
                    else None
                ),
                "title": (sc["title_en"] if sc else r["body"])[:140],
                "title_en": (sc["title_en"] if sc else r["body"])[:140],
                "title_fr": ((sc["title_fr"] or sc["title_en"]) if sc else r["body"])[:140],
                "title_rw": ((sc["title_rw"] or sc["title_en"]) if sc else r["body"])[:140],
                "reply_body": str(r["body"] or "")[:160],
                "author_handle": r["author_name"] or f"trader.{r['author_id']}",
                "created": float(r["created"] or 0),
            }
        )

    report_rows = con.execute(
        "SELECT id, target_type, cluster_id, post_id, reason, status, note, resolved_at, created "
        "FROM social_reports WHERE reporter_id=? AND status IN ('resolved','dismissed') "
        "ORDER BY COALESCE(resolved_at, created) DESC LIMIT 10",
        (uid,),
    ).fetchall()
    for rr in report_rows:
        items.append(
            {
                "id": f"report:{rr['id']}",
                "type": "report_resolved",
                "target_type": rr["target_type"] or "post",
                "cluster_id": int(rr["cluster_id"]) if rr["cluster_id"] is not None else None,
                "post_id": int(rr["post_id"]) if rr["post_id"] is not None else None,
                "status": rr["status"],
                "title": str(rr["note"] or rr["reason"] or "")[:140],
                "created": float(rr["resolved_at"] or rr["created"] or 0),
            }
        )

    follow_rows = con.execute(
        "SELECT target_type, target_id FROM user_follows WHERE user_id=?",
        (uid,),
    ).fetchall()
    f_cats = [r["target_id"] for r in follow_rows if r["target_type"] == "category"]
    f_ents = [
        int(r["target_id"])
        for r in follow_rows
        if r["target_type"] == "entity" and str(r["target_id"]).isdigit()
    ]
    f_wes = [
        int(r["target_id"])
        for r in follow_rows
        if r["target_type"] == "world_event" and str(r["target_id"]).isdigit()
    ]
    if f_cats or f_ents or f_wes:
        match_clauses: list[str] = []
        match_params: list[Any] = [now - 7 * 86400]
        if f_cats:
            ph = ",".join("?" for _ in f_cats)
            match_clauses.append(f"sc.category IN ({ph})")
            match_params.extend(f_cats)
        if f_wes:
            ph = ",".join("?" for _ in f_wes)
            match_clauses.append(f"sc.world_event_id IN ({ph})")
            match_params.extend(f_wes)
        if f_ents:
            ph = ",".join("?" for _ in f_ents)
            match_clauses.append(
                f"EXISTS (SELECT 1 FROM content_links cl WHERE cl.source_type='cluster' "
                f"AND cl.source_id=sc.id AND cl.target_type='entity' AND cl.status='approved' AND cl.target_id IN ({ph}))"
            )
            match_params.extend(f_ents)
        f_stories = con.execute(
            "SELECT sc.id, sc.category, sc.title_en, sc.title_fr, sc.title_rw, sc.published_at, sc.last_updated_at "
            "FROM story_clusters sc "
            "WHERE sc.status='published' AND sc.merged_into_cluster_id IS NULL "
            f"AND COALESCE(sc.published_at, sc.last_updated_at) >= ? AND ({' OR '.join(match_clauses)}) "
            "ORDER BY COALESCE(sc.published_at, sc.last_updated_at) DESC, sc.id DESC LIMIT 5",
            tuple(match_params),
        ).fetchall()
        for fs in f_stories:
            items.append(
                {
                    "id": f"story:{fs['id']}",
                    "type": "followed_story",
                    "cluster_id": int(fs["id"]),
                    "category": fs["category"],
                    "title": fs["title_en"],
                    "title_en": fs["title_en"],
                    "title_fr": fs["title_fr"] or fs["title_en"],
                    "title_rw": fs["title_rw"] or fs["title_en"],
                    "created": float(fs["published_at"] or fs["last_updated_at"] or 0),
                }
            )

    items.sort(key=lambda item: item["created"], reverse=True)
    read_ids = {
        row[0]
        for row in con.execute(
            "SELECT notification_id FROM notification_reads WHERE user_id=?",
            (uid,),
        ).fetchall()
    }
    for item in items:
        item["read"] = item["id"] in read_ids
    return items


@router.post("/api/notifications/read")
def mark_notifications_read(
    body: MarkNotificationsRead,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    uid = user["id"]
    now = time.time()
    raw_ids = body.notification_ids
    mark_all = bool(body.all) or not raw_ids
    if mark_all:
        target_ids = []
        for row in con.execute(
            "SELECT t.id FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "WHERE o.user_id=? GROUP BY t.id ORDER BY t.id DESC LIMIT 100",
            (uid,),
        ).fetchall():
            target_ids.append(f"fill:{row[0]}")
        for row in con.execute(
            "SELECT m.id FROM markets m WHERE m.status='open' AND m.closes_at>? AND m.closes_at<=? "
            "AND EXISTS (SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "WHERE o.user_id=? AND o.market_id=m.id)",
            (now, now + 86400, uid),
        ).fetchall():
            target_ids.append(f"closing:{row[0]}")
        for row in con.execute(
            "SELECT m.id FROM markets m WHERE m.status IN ('settled','voided') "
            "AND EXISTS (SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "WHERE o.user_id=? AND o.market_id=m.id) ORDER BY m.id DESC LIMIT 100",
            (uid,),
        ).fetchall():
            target_ids.append(f"settled:{row[0]}")
        for row in con.execute(
            "SELECT id FROM price_alerts WHERE user_id=? AND status='triggered' "
            "ORDER BY triggered_at DESC LIMIT 100",
            (uid,),
        ).fetchall():
            target_ids.append(f"alert:{row[0]}")
        for row in con.execute(
            "SELECT c.id FROM social_posts c JOIN social_posts p ON p.id=c.parent_id "
            "WHERE p.author_id=? AND c.author_id!=? AND c.status='active' ORDER BY c.id DESC LIMIT 100",
            (uid, uid),
        ).fetchall():
            target_ids.append(f"reply:{row[0]}")
        for row in con.execute(
            "SELECT id FROM social_reports WHERE reporter_id=? AND status IN ('resolved','dismissed') "
            "ORDER BY id DESC LIMIT 50",
            (uid,),
        ).fetchall():
            target_ids.append(f"report:{row[0]}")
        for row in con.execute(
            "SELECT sc.id FROM story_clusters sc WHERE sc.status='published' "
            "AND sc.merged_into_cluster_id IS NULL AND COALESCE(sc.published_at, sc.last_updated_at) >= ? "
            "ORDER BY COALESCE(sc.published_at, sc.last_updated_at) DESC LIMIT 20",
            (now - 7 * 86400,),
        ).fetchall():
            target_ids.append(f"story:{row[0]}")
    else:
        target_ids = [
            nid.strip()[:120]
            for nid in raw_ids[:200]
            if isinstance(nid, str) and nid.strip()
        ]
    marked = 0
    with db.tx(con):
        for nid in set(target_ids):
            cur = con.execute(
                "INSERT INTO notification_reads (user_id, notification_id, read_at) "
                "VALUES (?,?,?) ON CONFLICT(user_id, notification_id) DO NOTHING",
                (uid, nid, now),
            )
            marked += max(0, cur.rowcount or 0)
    return {"ok": True, "marked": marked}
