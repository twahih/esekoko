"""Connector registry, secret handling, safe HTTP and connector execution."""
import base64
import hashlib
import hmac
import ipaddress
import json
import socket
import time
from urllib.parse import urlparse

import httpx
from cryptography.fernet import Fernet, InvalidToken

from . import db, evidence, sms


REGISTRY = {
    "generic_http_json": {
        "category": "data_source",
        "name": "Generic HTTP JSON",
        "description": "Fetch JSON, compare a value and propose a Yes/No result.",
        "status": "verified",
        "schema": [
            {"key": "url", "label": "URL", "type": "url", "required": True},
            {"key": "auth_header", "label": "Authorization header", "type": "secret",
             "required": False},
            {"key": "json_path", "label": "JSON path", "type": "text", "required": True},
            {"key": "comparison", "label": "Comparison", "type": "select",
             "options": [">", ">=", "<", "<=", "=="], "required": True},
            {"key": "threshold", "label": "Threshold", "type": "number", "required": True},
            {"key": "market_id", "label": "Market ID", "type": "number", "required": True},
            {"key": "schedule_seconds", "label": "Schedule seconds", "type": "number",
             "required": True},
        ],
        "secret_fields": ["auth_header"],
    },
    "payment_fake": {
        "category": "payments",
        "name": "Fake payment",
        "description": "Local play-money payment adapter.",
        "status": "verified",
        "schema": [],
        "secret_fields": [],
    },
    "payment_momo": {
        "category": "payments",
        "name": "MTN MoMo sandbox",
        "description": "Sandbox interface; provider behavior is still unverified.",
        "status": "unverified",
        "schema": [
            {"key": "base_url", "label": "Sandbox base URL", "type": "url", "required": True},
            {"key": "target_environment", "label": "Target environment", "type": "text",
             "required": True},
            {"key": "currency", "label": "Currency", "type": "text", "required": True},
            {"key": "subscription_key", "label": "Subscription key", "type": "secret",
             "required": True},
            {"key": "api_user", "label": "API user", "type": "secret", "required": True},
            {"key": "api_key", "label": "API key", "type": "secret", "required": True},
        ],
        "secret_fields": ["subscription_key", "api_user", "api_key"],
    },
    "payment_airtel": {
        "category": "payments",
        "name": "Airtel Money",
        "description": "Reserved for a future verified Airtel connector.",
        "status": "planned",
        "schema": [],
        "secret_fields": [],
    },
    "sms_fake": {
        "category": "sms",
        "name": "Fake SMS",
        "description": "Local demo SMS interface.",
        "status": "verified",
        "schema": [],
        "secret_fields": [],
    },
    "sms_real": {
        "category": "sms",
        "name": "Real SMS interface",
        "description": "Provider interface only; endpoint behavior is unverified.",
        "status": "unverified",
        "schema": [
            {"key": "provider_name", "label": "Provider name", "type": "text", "required": True},
            {"key": "api_url", "label": "Provider API URL", "type": "url", "required": True},
            {"key": "auth_header", "label": "Authorization header", "type": "secret",
             "required": True},
            {"key": "sender", "label": "Sender", "type": "text", "required": True},
        ],
        "secret_fields": ["auth_header"],
    },
    "identity_manual": {
        "category": "identity",
        "name": "Manual identity review",
        "description": "Review identity documents manually.",
        "status": "verified",
        "schema": [],
        "secret_fields": [],
    },
}


def registry():
    return [
        {"id": key, **{k: value[k] for k in (
            "category", "name", "description", "status", "schema", "secret_fields")}}
        for key, value in REGISTRY.items()
    ]


def fernet(secret_key):
    digest = hashlib.sha256(secret_key.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_config(config, secret_key):
    return fernet(secret_key).encrypt(json.dumps(config, sort_keys=True).encode()).decode()


def decrypt_config(config_encrypted, secret_key):
    try:
        return json.loads(fernet(secret_key).decrypt(config_encrypted.encode()).decode())
    except (InvalidToken, ValueError, TypeError):
        raise RuntimeError("Stored connector configuration could not be decrypted")


def redact_config(config, secret_fields):
    return {
        key: ("********" if key in secret_fields and value else value)
        for key, value in config.items()
    }


def validate_config(connector_type, config):
    definition = REGISTRY.get(connector_type)
    if not definition:
        raise ValueError("Unknown connector type")
    for field in definition["schema"]:
        if field["required"] and not str(config.get(field["key"], "")).strip():
            raise ValueError(f"Missing {field['label']}")
        if field["type"] == "select" and config.get(field["key"]) not in field["options"]:
            raise ValueError(f"Invalid {field['label']}")
        if field["type"] == "number":
            try:
                float(config[field["key"]])
            except (KeyError, TypeError, ValueError):
                raise ValueError(f"Invalid {field['label']}")
    if connector_type in ("generic_http_json", "payment_momo", "sms_real"):
        url_key = "url" if connector_type == "generic_http_json" else (
            "base_url" if connector_type == "payment_momo" else "api_url")
        safe_url(config[url_key])
    if connector_type == "generic_http_json":
        if float(config["schedule_seconds"]) < 1:
            raise ValueError("Schedule seconds must be at least 1")
        if int(config["market_id"]) < 1:
            raise ValueError("Market ID must be positive")


def safe_url(url):
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("URL must use HTTP or HTTPS")
    hostname = parsed.hostname.lower().rstrip(".")
    if hostname == "localhost" or hostname.endswith(".localhost") or hostname.endswith(".local"):
        raise ValueError("Private and local addresses are blocked")
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo(hostname, parsed.port or 443)}
    except socket.gaierror:
        raise ValueError("URL hostname could not be resolved")
    for address in addresses:
        ip = ipaddress.ip_address(address)
        if (ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast
                or ip.is_reserved or ip.is_unspecified):
            raise ValueError("Private and local addresses are blocked")
    return url


def fetch_safe(url, headers=None, timeout=15, method="GET", content=None):
    current = safe_url(url)
    request_headers = dict(headers or {})
    request_method = method.upper()
    request_content = content
    for _ in range(5):
        response = httpx.request(
            request_method, current, headers=request_headers, content=request_content,
            timeout=timeout, follow_redirects=False)
        if response.status_code in (301, 302, 303, 307, 308):
            location = response.headers.get("location")
            if not location:
                raise RuntimeError("Redirect has no location")
            next_url = safe_url(str(httpx.URL(current).join(location)))
            if urlparse(next_url).netloc != urlparse(current).netloc:
                request_headers.pop("Authorization", None)
                request_headers.pop("X-Esekoko-Signature", None)
            if response.status_code in (301, 302, 303) and request_method != "GET":
                request_method = "GET"
                request_content = None
                request_headers.pop("Content-Type", None)
                request_headers.pop("Content-Length", None)
            current = next_url
            continue
        response.raise_for_status()
        return response
    raise RuntimeError("Too many redirects")


def extract_json_path(payload, path):
    value = payload
    normalized = path.strip()
    if normalized.startswith("$."):
        normalized = normalized[2:]
    for part in normalized.split("."):
        if not part:
            continue
        if "[" in part and part.endswith("]"):
            key, index = part[:-1].split("[", 1)
            if key:
                value = value[key]
            value = value[int(index)]
        else:
            value = value[part]
    return value


def compare_value(value, comparison, threshold):
    numeric = float(value)
    target = float(threshold)
    return {
        ">": numeric > target,
        ">=": numeric >= target,
        "<": numeric < target,
        "<=": numeric <= target,
        "==": numeric == target,
    }[comparison]


def run_generic(config):
    headers = {}
    if config.get("auth_header"):
        headers["Authorization"] = config["auth_header"]
    response = fetch_safe(config["url"], headers=headers)
    raw = response.text
    payload = response.json()
    value = extract_json_path(payload, config["json_path"])
    outcome = "yes" if compare_value(
        value, config["comparison"], config["threshold"]) else "no"
    return {
        "outcome": outcome,
        "observed_value": str(value),
        "raw_response": raw,
        "source_url": config["url"],
    }


def test_connector(connector_type, config):
    if connector_type == "generic_http_json":
        result = run_generic(config)
        return {"ok": True, "value": result["observed_value"],
                "proposed_outcome": result["outcome"]}
    if connector_type == "payment_fake":
        return {"ok": True, "status": "Fake payment adapter is ready"}
    if connector_type == "sms_fake":
        result = sms.provider(connector_type).send("250700000000", "Demo")
        return {"ok": True, "status": result["status"]}
    if connector_type == "identity_manual":
        return {"ok": True, "status": "Manual review is ready"}
    if connector_type in ("payment_momo", "sms_real"):
        if connector_type == "sms_real":
            try:
                sms.provider(connector_type, config).send("250700000000", "Demo")
            except RuntimeError as exc:
                return {"ok": False, "status": "Unverified interface", "detail": str(exc)}
        return {"ok": False, "status": "Unverified interface",
                "detail": "Provider behavior has not been verified against primary documentation"}
    if connector_type == "payment_airtel":
        return {"ok": False, "status": "Planned",
                "detail": "Airtel Money is reserved for a future implementation"}
    raise ValueError("Unknown connector type")


def connector_config(con, connector_id, secret_key):
    row = con.execute(
        "SELECT * FROM connectors WHERE id=?", (connector_id,)).fetchone()
    if not row:
        raise ValueError("No such connector")
    config = decrypt_config(row["config_encrypted"], secret_key)
    return row, config


def run_connector(con, connector_id, secret_key):
    if con.in_transaction:
        raise RuntimeError("run_connector must not be called inside a database transaction")
    with db.tx(con):
        row, config = connector_config(con, connector_id, secret_key)
        if not row["enabled"]:
            raise ValueError("Connector is disabled")
        started = time.time()
        run_id = con.execute(
            "INSERT INTO connector_runs (connector_id,status,started_at,completed_at,last_error,result)"
            " VALUES (?, 'running', ?, NULL, NULL, NULL)",
            (connector_id, started)).lastrowid
    try:
        if row["type"] == "generic_http_json":
            result = run_generic(config)
        elif row["type"] == "payment_fake":
            result = {"status": "Fake payment adapter ready"}
        elif row["type"] == "sms_fake":
            result = {"status": "Fake SMS adapter ready"}
        elif row["type"] == "identity_manual":
            result = {"status": "Manual identity review ready"}
        else:
            raise ValueError("This connector has no runnable implementation")
        with db.tx(con):
            if row["type"] == "generic_http_json":
                payload_meta = evidence.store_raw_payload(
                    con,
                    None,
                    result["source_url"],
                    result["raw_response"],
                    http_status=200,
                    content_type="application/json",
                )
                result["raw_payload_id"] = payload_meta["id"]
                result["evidence_sha256"] = payload_meta["sha256"]
                con.execute(
                    "INSERT INTO connector_proposals "
                    "(connector_id,market_id,proposed_outcome,observed_value,raw_response,"
                    "source_url,status,created,raw_payload_id) VALUES (?,?,?,?,?,?,?,?,?)",
                    (connector_id, int(config["market_id"]), result["outcome"],
                     result["observed_value"], result["raw_response"], result["source_url"],
                     "proposed", time.time(), payload_meta["id"]))
            con.execute(
                "UPDATE connector_runs SET status='success',completed_at=?,result=? WHERE id=?",
                (time.time(), json.dumps(result), run_id))
            con.execute(
                "UPDATE connectors SET last_run_at=?,last_error=NULL,next_run_at=? WHERE id=?",
                (time.time(), time.time() + float(config.get("schedule_seconds", 0)), connector_id))
        return result
    except Exception as exc:
        err_text = str(exc)
        def _record_err(c):
            now_err = time.time()
            c.execute(
                "UPDATE connector_runs SET status='error',completed_at=?,last_error=? WHERE id=?",
                (now_err, err_text, run_id))
            c.execute(
                "UPDATE connectors SET last_run_at=?,last_error=? WHERE id=?",
                (now_err, err_text, connector_id))
        db.tx_retry(con, _record_err)
        raise


def process_due(con, secret_key):
    if con.in_transaction:
        raise RuntimeError("process_due must not be called inside a database transaction")
    now = time.time()
    rows = con.execute(
        "SELECT id FROM connectors WHERE enabled=1 AND next_run_at<=? "
        "AND type='generic_http_json'", (now,)).fetchall()
    for row in rows:
        try:
            run_connector(con, row["id"], secret_key)
        except Exception:
            pass


def create_webhook_delivery(con, webhook_id, event, payload):
    con.execute(
        "INSERT INTO webhook_deliveries "
        "(webhook_id,event,payload,status,attempts,created,next_attempt_at) "
        "VALUES (?,?,?,?,?,?,?)",
        (webhook_id, event, json.dumps(payload), "pending", 0, time.time(), time.time()))


def process_webhook_deliveries(con, secret_key):
    if con.in_transaction:
        raise RuntimeError("process_webhook_deliveries must not be called inside a database transaction")
    now = time.time()
    rows = con.execute(
        "SELECT d.*,w.url,w.secret_encrypted,w.enabled FROM webhook_deliveries d "
        "JOIN webhooks w ON w.id=d.webhook_id "
        "WHERE d.status='pending' AND d.next_attempt_at<=? AND w.enabled=1 "
        "ORDER BY d.id LIMIT 20", (now,)).fetchall()
    for row in rows:
        attempts = row["attempts"] + 1
        try:
            secret = decrypt_config(row["secret_encrypted"], secret_key)["secret"]
            body = row["payload"].encode()
            signature = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
            response = fetch_safe(
                row["url"],
                headers={
                    "Content-Type": "application/json",
                    "X-Esekoko-Signature": f"sha256={signature}",
                },
                method="POST",
                content=body,
            )
            with db.tx(con):
                con.execute(
                    "UPDATE webhook_deliveries SET status='delivered',attempts=?,"
                    "response_code=?,completed_at=? WHERE id=?",
                    (attempts, response.status_code, time.time(), row["id"]))
        except Exception as exc:
            status = "failed" if attempts >= 5 else "pending"
            err_text = str(exc)
            def _record_wh_err(c):
                c.execute(
                    "UPDATE webhook_deliveries SET status=?,attempts=?,last_error=?,"
                    "next_attempt_at=? WHERE id=?",
                    (status, attempts, err_text, time.time() + 2 ** attempts, row["id"]))
            db.tx_retry(con, _record_wh_err)
