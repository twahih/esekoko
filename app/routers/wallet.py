"""Wallet deposit, withdrawal, payment webhook, and status-refresh routes."""
from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from .. import payments
from ..config import Settings
from ..container import AppContainer, get_container, get_current_user, get_db, get_settings
from ..payment_flows import begin_payment, check_payment, settle_payment, validate_supported_rail
from ..schemas import Amount

router = APIRouter()


@router.post("/api/deposit")
def deposit(
    body: Amount,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    rail = validate_supported_rail(body)
    if user["is_admin"]:
        raise HTTPException(403, "Admin accounts cannot hold or deposit funds")
    return begin_payment(
        con,
        user,
        "deposit",
        body.amount,
        settings=settings,
        pay=container.pay,
        rail=rail,
        account_hint=body.account_hint.strip(),
    )


@router.post("/api/withdraw")
def withdraw(
    body: Amount,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    rail = validate_supported_rail(body)
    if user["is_admin"]:
        raise HTTPException(403, "Admin accounts cannot hold or withdraw funds")
    return begin_payment(
        con,
        user,
        "withdrawal",
        body.amount,
        settings=settings,
        pay=container.pay,
        rail=rail,
        account_hint=body.account_hint.strip(),
    )


@router.post("/api/payments/webhook/{provider_name}")
async def payment_webhook(
    provider_name: str,
    request: Request,
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    rail = provider_name.strip().lower()
    if rail not in payments.SUPPORTED_RAILS:
        raise HTTPException(404, "Unknown payment provider")
    raw = await request.body()
    sig = request.headers.get("X-Esekoko-Signature") or request.headers.get("X-Signature") or ""
    if not settings.payment_webhook_secret or not payments.verify_webhook_signature(
        raw, sig, settings.payment_webhook_secret
    ):
        raise HTTPException(401, "Invalid webhook signature")
    try:
        payload = json.loads(raw.decode("utf-8"))
    except Exception:
        raise HTTPException(400, "Invalid JSON payload")
    reference = str(
        payload.get("reference") or payload.get("tx_ref") or payload.get("externalId") or ""
    ).strip()
    raw_status = str(payload.get("status") or "").strip().lower()
    mapped = {
        "success": "success",
        "successful": "success",
        "completed": "success",
        "settled": "success",
        "ts": "success",
        "failed": "failed",
        "rejected": "failed",
        "tf": "failed",
    }.get(raw_status)
    if not reference or not mapped:
        raise HTTPException(400, "Missing reference or final status")
    p = con.execute("SELECT id FROM payments WHERE reference=?", (reference,)).fetchone()
    if not p:
        raise HTTPException(404, "Payment reference not found")
    settle_payment(con, p["id"], mapped)
    return {"ok": True, "reference": reference, "status": mapped}


@router.post("/api/payments/{payment_id}/refresh")
def refresh(
    payment_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    p = con.execute(
        "SELECT * FROM payments WHERE id=? AND user_id=?",
        (payment_id, user["id"]),
    ).fetchone()
    if not p:
        raise HTTPException(404, "No such payment")
    return {"status": check_payment(con, container.pay, p) if p["status"] == "pending" else p["status"]}
