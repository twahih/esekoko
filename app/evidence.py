"""Immutable evidence snapshot helpers with SHA-256 integrity digests and disk archival."""
import hashlib
import json
import os
import time
import uuid
from pathlib import Path

from . import db


MAX_ARTIFACT_BYTES = 10 * 1024 * 1024  # 10 MB

CONTENT_TYPE_TO_EXT = {
    "application/pdf": ".pdf",
    "text/html": ".html",
    "application/xhtml+xml": ".html",
    "application/json": ".json",
    "text/json": ".json",
    "text/plain": ".txt",
    "text/csv": ".csv",
    "application/csv": ".csv",
    "application/xml": ".xml",
    "text/xml": ".xml",
}

TEXT_CONTENT_TYPES = {
    "text/html",
    "application/xhtml+xml",
    "application/json",
    "text/json",
    "text/plain",
    "text/csv",
    "application/csv",
    "application/xml",
    "text/xml",
}


def default_archive_dir() -> Path:
    return Path(os.getenv("EVIDENCE_ARCHIVE_DIR", "evidence_archive"))


def normalize_content_type(content_type: str | None) -> str:
    raw = (content_type or "text/plain").split(";", 1)[0].strip().lower()
    return raw or "text/plain"


def sha256_digest(body):
    data = body if isinstance(body, (bytes, bytearray)) else str(body).encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def resolve_artifact_path(artifact_path: str | Path, archive_dir: str | Path | None = None) -> Path:
    root = Path(archive_dir or default_archive_dir()).resolve()
    candidate = Path(artifact_path)
    if not candidate.is_absolute():
        candidate = root / candidate
    resolved = candidate.resolve()
    if not resolved.is_relative_to(root):
        raise ValueError("Evidence artifact path escapes archive directory")
    return resolved


def save_evidence_artifact(
    raw_bytes: bytes,
    *,
    content_type: str = "application/pdf",
    archive_dir: str | Path | None = None,
) -> tuple[str, str, str]:
    if not isinstance(raw_bytes, (bytes, bytearray)):
        raise ValueError("Evidence artifact must be raw bytes")
    data = bytes(raw_bytes)
    if not data:
        raise ValueError("Evidence artifact cannot be empty")
    if len(data) > MAX_ARTIFACT_BYTES:
        raise ValueError(f"Evidence artifact exceeds {MAX_ARTIFACT_BYTES} byte limit")

    base_mime = normalize_content_type(content_type)
    ext = CONTENT_TYPE_TO_EXT.get(base_mime)
    if ext is None:
        raise ValueError(f"Unsupported evidence content type: {base_mime}")

    root = Path(archive_dir or default_archive_dir()).resolve()
    root.mkdir(parents=True, exist_ok=True)
    safe_name = f"{uuid.uuid4().hex}{ext}"
    target = (root / safe_name).resolve()
    if not target.is_relative_to(root):
        raise ValueError("Invalid evidence archive path")
    target.write_bytes(data)
    digest = sha256_digest(data)
    return safe_name, digest, base_mime


def store_raw_payload(
    con,
    run_id,
    url,
    body,
    *,
    artifact_path: str | None = None,
    http_status: int | None = None,
    content_type: str | None = None,
    http_meta: dict | None = None,
    archive_dir: str | Path | None = None,
    save_artifact: bool = False,
):
    is_bytes = isinstance(body, (bytes, bytearray))
    raw_bytes = bytes(body) if is_bytes else None
    base_mime = normalize_content_type(content_type) if content_type else None

    created_artifact = False
    if save_artifact and artifact_path is None:
        db.assert_not_in_transaction(con, "evidence.store_raw_payload(save_artifact=True)")
        artifact_bytes = raw_bytes if raw_bytes is not None else str(body).encode("utf-8")
        mime_for_file = base_mime or ("application/pdf" if artifact_bytes.startswith(b"%PDF") else "text/plain")
        artifact_path, digest, base_mime = save_evidence_artifact(
            artifact_bytes,
            content_type=mime_for_file,
            archive_dir=archive_dir,
        )
        created_artifact = True
        if base_mime in TEXT_CONTENT_TYPES:
            text = artifact_bytes.decode("utf-8", errors="replace")
        else:
            text = f"[binary artifact {len(artifact_bytes)} bytes; sha256={digest}]"
    else:
        if raw_bytes is not None:
            if artifact_path is not None:
                digest = sha256_digest(raw_bytes)
                text = (
                    raw_bytes.decode("utf-8", errors="replace")
                    if (base_mime or "") in TEXT_CONTENT_TYPES
                    else f"[binary artifact {len(raw_bytes)} bytes; sha256={digest}]"
                )
            else:
                text = raw_bytes.decode("utf-8", errors="replace")
                digest = sha256_digest(text)
        else:
            text = str(body)
            digest = sha256_digest(text)

    now = time.time()
    meta_json = json.dumps(http_meta, sort_keys=True, separators=(",", ":")) if http_meta is not None else None
    try:
        payload_id = con.execute(
            "INSERT INTO raw_payloads "
            "(run_id, url, hash, sha256, body, fetched, artifact_path, http_status, content_type, http_meta_json) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (run_id, str(url), digest, digest, text, now, artifact_path, http_status, base_mime, meta_json),
        ).lastrowid
    except BaseException:
        if created_artifact and artifact_path:
            try:
                resolve_artifact_path(artifact_path, archive_dir=archive_dir).unlink(missing_ok=True)
            except (ValueError, OSError):
                pass
        raise
    return {
        "id": payload_id,
        "url": str(url),
        "sha256": digest,
        "fetched": now,
        "artifact_path": artifact_path,
        "http_status": http_status,
        "content_type": base_mime,
    }


def verify_payload_hash(row, *, archive_dir: str | Path | None = None) -> bool:
    keys = set(row.keys())
    expected = row["sha256"] if "sha256" in keys and row["sha256"] else row["hash"]
    if not expected:
        return False
    artifact_path = row["artifact_path"] if "artifact_path" in keys else None
    if artifact_path:
        try:
            target = resolve_artifact_path(artifact_path, archive_dir=archive_dir)
            if not target.is_file():
                return False
            return sha256_digest(target.read_bytes()) == expected
        except (ValueError, OSError):
            return False
    return sha256_digest(row["body"]) == expected


def capture_url_snapshot(
    con,
    url: str,
    *,
    run_id: int | None = None,
    archive_dir: str | Path | None = None,
    fetcher=None,
) -> dict:
    from . import connectors

    db.assert_not_in_transaction(con, "evidence.capture_url_snapshot")
    response = fetcher(url) if fetcher is not None else connectors.fetch_safe(url)
    raw_bytes = getattr(response, "content", None)
    if raw_bytes is None:
        raw_bytes = str(getattr(response, "text", "")).encode("utf-8")
    if len(raw_bytes) > MAX_ARTIFACT_BYTES:
        raise ValueError(f"Captured snapshot exceeds {MAX_ARTIFACT_BYTES} byte limit")
    headers = getattr(response, "headers", {}) or {}
    content_type = headers.get("content-type") or headers.get("Content-Type") or "text/html"
    base_mime = normalize_content_type(content_type)
    if base_mime not in CONTENT_TYPE_TO_EXT:
        # Infer from PDF magic bytes or fall back to text/plain for HTML/text
        if raw_bytes.startswith(b"%PDF"):
            base_mime = "application/pdf"
        elif raw_bytes.lstrip().startswith((b"{", b"[")):
            base_mime = "application/json"
        elif raw_bytes.lstrip().startswith((b"<!", b"<html", b"<HTML")):
            base_mime = "text/html"
        else:
            base_mime = "text/plain"
    http_meta = {
        key: headers.get(key)
        for key in ("etag", "ETag", "last-modified", "Last-Modified", "content-type", "Content-Type")
        if headers.get(key) is not None
    }
    status_code = getattr(response, "status_code", 200)
    artifact_path, _digest, saved_mime = save_evidence_artifact(
        raw_bytes,
        content_type=base_mime,
        archive_dir=archive_dir,
    )
    resolved_url = str(getattr(response, "url", url) or url)
    try:
        with db.tx(con):
            return store_raw_payload(
                con,
                run_id,
                resolved_url,
                raw_bytes,
                artifact_path=artifact_path,
                http_status=int(status_code) if status_code is not None else None,
                content_type=saved_mime,
                http_meta=http_meta,
                archive_dir=archive_dir,
                save_artifact=False,
            )
    except BaseException:
        try:
            resolve_artifact_path(artifact_path, archive_dir=archive_dir).unlink(missing_ok=True)
        except (ValueError, OSError):
            pass
        raise
