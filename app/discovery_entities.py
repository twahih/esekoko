"""Canonical discovery entity seeding and slug helpers (framework-free)."""
from __future__ import annotations

import json
import re
import time
from typing import Any


def slugify(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return cleaned or "entity"


_slugify = slugify


def _upsert_entity(
    con,
    *,
    entity_type: str,
    slug: str,
    name_en: str,
    name_fr: str = "",
    name_rw: str = "",
    category: str = "",
    logo_url: str | None = None,
    external_ref: str | None = None,
    metadata: dict[str, Any] | None = None,
    aliases: list[tuple[str, str]] | None = None,
    now: float | None = None,
) -> int:
    ts = time.time() if now is None else float(now)
    existing = con.execute("SELECT id FROM entities WHERE slug=?", (slug,)).fetchone()
    if existing:
        entity_id = int(existing["id"])
    else:
        entity_id = int(
            con.execute(
                "INSERT INTO entities "
                "(entity_type, slug, name_en, name_fr, name_rw, category, logo_url, external_ref, metadata_json, status, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)",
                (
                    entity_type,
                    slug,
                    name_en,
                    name_fr or name_en,
                    name_rw or name_en,
                    category,
                    logo_url,
                    external_ref,
                    json.dumps(metadata or {}, sort_keys=True, separators=(",", ":")),
                    ts,
                    ts,
                ),
            ).lastrowid
        )

    all_aliases: list[tuple[str, str]] = [(name_en, "en")]
    if name_fr and name_fr != name_en:
        all_aliases.append((name_fr, "fr"))
    if name_rw and name_rw != name_en:
        all_aliases.append((name_rw, "rw"))
    if aliases:
        all_aliases.extend(aliases)

    for alias_text, locale in all_aliases:
        cleaned = (alias_text or "").strip()
        if not cleaned:
            continue
        con.execute(
            "INSERT INTO entity_aliases (entity_id, alias, locale) VALUES (?, ?, ?) "
            "ON CONFLICT (entity_id, alias, locale) DO NOTHING",
            (entity_id, cleaned, locale or "any"),
        )
    return entity_id


def seed_initial_entities(con, *, now: float | None = None) -> int:
    """Idempotently seed entities & entity_aliases from Sports teams, leagues, Rwanda institutions, and RSE tickers."""
    ts = time.time() if now is None else float(now)
    count = 0

    static_entities: list[dict[str, Any]] = [
        {
            "entity_type": "league",
            "slug": "league-nba",
            "name_en": "NBA",
            "name_fr": "NBA",
            "name_rw": "NBA",
            "category": "Sports",
            "aliases": [("National Basketball Association", "en")],
        },
        {
            "entity_type": "league",
            "slug": "league-rpl",
            "name_en": "Rwanda Premier League",
            "name_fr": "Rwanda Premier League",
            "name_rw": "Shampiyona y'u Rwanda",
            "category": "Sports",
            "aliases": [("RPL", "any"), ("Primus National League", "en")],
        },
        {
            "entity_type": "institution",
            "slug": "inst-nisr",
            "name_en": "NISR",
            "name_fr": "NISR",
            "name_rw": "NISR",
            "category": "Economy",
            "aliases": [
                ("National Institute of Statistics of Rwanda", "en"),
                ("Institut National de la Statistique du Rwanda", "fr"),
                ("statistics.gov.rw", "any"),
            ],
        },
        {
            "entity_type": "institution",
            "slug": "inst-bnr",
            "name_en": "BNR",
            "name_fr": "BNR",
            "name_rw": "BNR",
            "category": "Finance",
            "aliases": [
                ("National Bank of Rwanda", "en"),
                ("Banque Nationale du Rwanda", "fr"),
                ("Banki Nkuru y'u Rwanda", "rw"),
                ("Central Bank of Rwanda", "en"),
                ("bnr.rw", "any"),
            ],
        },
        {
            "entity_type": "institution",
            "slug": "inst-ferwafa",
            "name_en": "FERWAFA",
            "name_fr": "FERWAFA",
            "name_rw": "FERWAFA",
            "category": "Sports",
            "aliases": [("Rwanda Football Federation", "en"), ("ferwafa.rw", "any")],
        },
        {
            "entity_type": "institution",
            "slug": "inst-rdb",
            "name_en": "Rwanda Development Board",
            "name_fr": "Rwanda Development Board",
            "name_rw": "RDB",
            "category": "Companies",
            "aliases": [("RDB", "any"), ("rdb.rw", "any")],
        },
        {
            "entity_type": "institution",
            "slug": "inst-meteo-rwanda",
            "name_en": "Meteo Rwanda",
            "name_fr": "Meteo Rwanda",
            "name_rw": "Meteo Rwanda",
            "category": "Weather & farming",
            "aliases": [("Rwanda Meteorology Agency", "en"), ("meteorwanda.gov.rw", "any")],
        },
        {
            "entity_type": "institution",
            "slug": "inst-rse",
            "name_en": "Rwanda Stock Exchange",
            "name_fr": "Bourse du Rwanda",
            "name_rw": "Isoko ry'Imari ry'u Rwanda",
            "category": "Companies",
            "aliases": [("RSE", "any"), ("rse.rw", "any")],
        },
        {
            "entity_type": "company",
            "slug": "company-bk-group",
            "name_en": "BK Group",
            "name_fr": "BK Group",
            "name_rw": "BK Group",
            "category": "Companies",
            "aliases": [("BOK", "any"), ("Bank of Kigali", "en")],
        },
        {
            "entity_type": "company",
            "slug": "company-mtn-rwanda",
            "name_en": "MTN Rwanda",
            "name_fr": "MTN Rwanda",
            "name_rw": "MTN Rwanda",
            "category": "Tech & business",
            "aliases": [("MTNR", "any"), ("MTN Rwandacell", "en")],
        },
        {
            "entity_type": "company",
            "slug": "company-bralirwa",
            "name_en": "Bralirwa",
            "name_fr": "Bralirwa",
            "name_rw": "Bralirwa",
            "category": "Companies",
            "aliases": [("BLR", "any")],
        },
        {
            "entity_type": "company",
            "slug": "company-im-bank-rwanda",
            "name_en": "I&M Bank Rwanda",
            "name_fr": "I&M Bank Rwanda",
            "name_rw": "I&M Bank Rwanda",
            "category": "Companies",
            "aliases": [("IMR", "any")],
        },
        {
            "entity_type": "company",
            "slug": "company-cimerwa",
            "name_en": "CIMERWA",
            "name_fr": "CIMERWA",
            "name_rw": "CIMERWA",
            "category": "Companies",
            "aliases": [("CMR", "any")],
        },
        {
            "entity_type": "metric",
            "slug": "metric-rwanda-urban-cpi",
            "name_en": "Urban CPI Inflation",
            "name_fr": "Indice des prix a la consommation urbain",
            "name_rw": "Ibiciro ku masoko yo mu mijyi (CPI)",
            "category": "Economy",
            "aliases": [("Urban CPI", "en"), ("CPI YoY", "en"), ("inflation", "en")],
        },
        {
            "entity_type": "metric",
            "slug": "metric-bnr-cbr",
            "name_en": "BNR Central Bank Rate",
            "name_fr": "Taux directeur de la BNR",
            "name_rw": "Inyungu fatizo ya BNR",
            "category": "Finance",
            "aliases": [("Central Bank Rate", "en"), ("CBR", "any"), ("MPC", "any")],
        },
        {
            "entity_type": "metric",
            "slug": "metric-bnr-usd-rwf",
            "name_en": "USD/RWF Official Exchange Rate",
            "name_fr": "Taux de change officiel USD/RWF",
            "name_rw": "Ivunjisha rya USD/RWF",
            "category": "Finance",
            "aliases": [("USD/RWF", "any"), ("exchange rate", "en")],
        },
    ]

    for spec in static_entities:
        _upsert_entity(con, now=ts, **spec)
        count += 1

    try:
        teams = con.execute("SELECT id, sport, code, name, short_name, logo_url FROM teams ORDER BY id").fetchall()
    except Exception:
        teams = []
    for team in teams:
        sport = (team["sport"] or "sports").lower()
        code = (team["code"] or "").strip()
        name = (team["name"] or code or f"Team {team['id']}").strip()
        short_name = (team["short_name"] or "").strip()
        slug = f"team-{slugify(sport)}-{slugify(code or name)}"
        aliases: list[tuple[str, str]] = []
        if code and len(code) >= 3:
            aliases.append((code, "any"))
        if short_name and short_name != name:
            aliases.append((short_name, "en"))
        _upsert_entity(
            con,
            entity_type="team",
            slug=slug,
            name_en=name,
            name_fr=name,
            name_rw=name,
            category="Sports",
            logo_url=team["logo_url"],
            external_ref=f"team:{team['id']}",
            metadata={"sport": sport, "code": code, "team_id": team["id"]},
            aliases=aliases,
            now=ts,
        )
        count += 1

    return count
