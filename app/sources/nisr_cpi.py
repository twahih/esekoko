"""Operator-triggered NISR Consumer Price Index (CPI-URBAN-YOY) parser & cross-checker.

Strict operational invariants:
- Operator-triggered only (CLI or explicit admin action). Zero scheduled polling.
- Canonical non-www host only (`https://statistics.gov.rw`); rejects `www.statistics.gov.rw`.
- Checks `robots.txt`, sends descriptive User-Agent, and fetches at most once per trigger.
- Stores raw HTML/PDF bytes in `raw_payloads` with SHA-256 archival before parsing.
- Parses `Urban CPI` YoY % (and MoM % for cross-check); refuses Rural or Overall CPI.
- Cross-checks HTML headline/table vs official English PDF; blocks determination proposal on mismatch.
- Never auto-settles; proposals still require an independent 2nd admin + 24h dispute window.
"""

from __future__ import annotations

import io
import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from html import unescape
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import httpx
from pypdf import PdfReader

from .. import connectors, db_core as db, evidence
from . import crosscheck, runner

SOURCE_KEY = "nisr_cpi"
CANONICAL_HOST = "statistics.gov.rw"
SERIES_URBAN_YOY = "RWA.CPI.URBAN.YOY"
SERIES_URBAN_MOM = "RWA.CPI.URBAN.MOM"
USER_AGENT = "EsekokoMarkets/1.0 (+https://esekoko.rw)"
ROBOTS_URL = "https://statistics.gov.rw/robots.txt"

MONTH_NAMES = (
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december",
)
MONTH_ABBREV_TO_NUM = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "sept": 9, "oct": 10, "nov": 11, "dec": 12,
}

CPI_CHECKLIST_KEYS = (
    "urban_index_confirmed",
    "base_year_confirmed",
    "html_pdf_parity_confirmed",
    "threshold_inequality_confirmed",
    "first_release_confirmed",
)


class NisrCpiError(ValueError):
    """Raised when NISR source validation, parsing, or safety checks fail."""


def parse_period(period: str) -> tuple[int, int, str]:
    raw = str(period or "").strip()
    m = re.fullmatch(r"(\d{4})-(0[1-9]|1[0-2])", raw)
    if not m:
        raise NisrCpiError("Period must be YYYY-MM (e.g. 2026-12)")
    year = int(m.group(1))
    month = int(m.group(2))
    return year, month, MONTH_NAMES[month - 1]


def canonical_cpi_url(period: str) -> str:
    year, _month, month_name = parse_period(period)
    return (
        f"https://{CANONICAL_HOST}/statistical-publications/"
        f"price-indices-cpi-ppi/consumer-price-index-cpi-{month_name}-{year}"
    )


def validate_nisr_url(url: str) -> str:
    raw = str(url or "").strip()
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https":
        raise NisrCpiError("NISR CPI source URL must use HTTPS")
    if host == f"www.{CANONICAL_HOST}":
        raise NisrCpiError(
            "Rejecting www.statistics.gov.rw (TLS hostname mismatch); use canonical https://statistics.gov.rw"
        )
    if host != CANONICAL_HOST:
        raise NisrCpiError(f"NISR CPI URL host must be {CANONICAL_HOST}, got '{host}'")
    return raw


def check_robots_allowed(url: str, *, robots_text: str | None = None, fetcher=None) -> bool:
    validate_nisr_url(url)
    if robots_text is None:
        call = fetcher or (lambda u: connectors.fetch_safe(u, headers={"User-Agent": USER_AGENT}, timeout=15.0))
        resp = call(ROBOTS_URL)
        status = int(getattr(resp, "status_code", 200) or 200)
        if status >= 400:
            raise NisrCpiError(f"Failed to verify robots.txt (HTTP {status})")
        body = getattr(resp, "text", None)
        if body is None:
            raw_bytes = getattr(resp, "content", b"") or b""
            body = raw_bytes.decode("utf-8", errors="replace")
        robots_text = str(body)
    rp = RobotFileParser()
    rp.parse(robots_text.splitlines())
    if not rp.can_fetch(USER_AGENT, url):
        raise NisrCpiError(f"robots.txt disallows fetching {url} for {USER_AGENT}")
    return True


def validate_cpi_checklist(checklist: dict[str, Any] | None) -> dict[str, bool]:
    if not isinstance(checklist, dict):
        raise NisrCpiError("CPI determinations require the CPI-specific verification checklist")
    normalized: dict[str, bool] = {}
    missing = []
    for key in CPI_CHECKLIST_KEYS:
        val = bool(checklist.get(key))
        normalized[key] = val
        if not val:
            missing.append(key)
    if missing:
        raise NisrCpiError(
            "Complete all CPI verification checklist items before proposing: " + ", ".join(missing)
        )
    return normalized


class _NisrHtmlExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title_parts: list[str] = []
        self._in_title = False
        self._in_main = False
        self._main_depth = 0
        self.main_parts: list[str] = []
        self.body_parts: list[str] = []
        self._skip_depth = 0
        self.links: list[tuple[str, str]] = []
        self._cur_href: str | None = None
        self._cur_link_text: list[str] = []
        self.tables: list[list[list[str]]] = []
        self._cur_table: list[list[str]] | None = None
        self._cur_row: list[str] | None = None
        self._cur_cell: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        if t in ("script", "style", "noscript"):
            self._skip_depth += 1
            return
        if t == "title":
            self._in_title = True
        if t == "main":
            self._in_main = True
            self._main_depth += 1
        if t == "a":
            self._cur_href = attr_map.get("href", "").strip()
            self._cur_link_text = []
        if t == "table" and self._cur_table is None:
            self._cur_table = []
        elif t == "tr" and self._cur_table is not None:
            self._cur_row = []
        elif t in ("td", "th") and self._cur_row is not None:
            self._cur_cell = []

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in ("script", "style", "noscript"):
            self._skip_depth = max(0, self._skip_depth - 1)
            return
        if t == "title":
            self._in_title = False
        if t == "main" and self._in_main:
            self._main_depth = max(0, self._main_depth - 1)
            if self._main_depth == 0:
                self._in_main = False
        if t == "a" and self._cur_href is not None:
            self.links.append((self._cur_href, " ".join(self._cur_link_text).strip()))
            self._cur_href = None
            self._cur_link_text = []
        if t in ("td", "th") and self._cur_cell is not None and self._cur_row is not None:
            cell_text = re.sub(r"\s+", " ", "".join(self._cur_cell)).strip()
            self._cur_row.append(cell_text)
            self._cur_cell = None
        elif t == "tr" and self._cur_row is not None and self._cur_table is not None:
            if any(self._cur_row):
                self._cur_table.append(self._cur_row)
            self._cur_row = None
        elif t == "table" and self._cur_table is not None:
            if self._cur_table:
                self.tables.append(self._cur_table)
            self._cur_table = None

    def handle_data(self, data: str) -> None:
        if self._skip_depth > 0:
            return
        text = unescape(data)
        if self._in_title:
            self.title_parts.append(text)
        if self._cur_href is not None:
            self._cur_link_text.append(text)
        if self._cur_cell is not None:
            self._cur_cell.append(text)
        if self._in_main:
            self.main_parts.append(text)
        self.body_parts.append(text)


def _parse_table_month(label: str) -> str | None:
    text = re.sub(r"\s+", " ", label or "").strip().lower()
    # Formats observed on statistics.gov.rw: "26-Nov", "Nov-26", "2026-11"
    m = re.fullmatch(r"(\d{2})[-/\s]([a-z]{3,4})\.?", text)
    if m and m.group(2) in MONTH_ABBREV_TO_NUM:
        return f"20{m.group(1)}-{MONTH_ABBREV_TO_NUM[m.group(2)]:02d}"
    m = re.fullmatch(r"([a-z]{3,4})\.?[-/\s](\d{2})", text)
    if m and m.group(1) in MONTH_ABBREV_TO_NUM:
        return f"20{m.group(2)}-{MONTH_ABBREV_TO_NUM[m.group(1)]:02d}"
    m = re.fullmatch(r"(\d{4})-(0[1-9]|1[0-2])", text)
    if m:
        return text
    return None


def _prior_year_period(period: str) -> str:
    year, month, _ = parse_period(period)
    return f"{year - 1}-{month:02d}"


def _prior_month_period(period: str) -> str:
    year, month, _ = parse_period(period)
    if month == 1:
        return f"{year - 1}-12"
    return f"{year}-{month - 1:02d}"


def _select_english_pdf_url(links: list[tuple[str, str]], base_url: str) -> str | None:
    candidates: list[tuple[int, str]] = []
    for href, anchor_text in links:
        if ".pdf" not in href.lower():
            continue
        full_url = urljoin(base_url, href)
        parsed = urlparse(full_url)
        if parsed.scheme != "https" or (parsed.hostname or "").lower() != CANONICAL_HOST:
            continue
        combined = f"{href} {anchor_text}".lower()
        if re.search(r"\b(igipimo|kinyarwanda|indice|french|francais|français)\b", combined):
            continue
        score = 0
        if "english" in combined:
            score += 10
        if "cpi" in combined or "consumer price index" in combined:
            score += 5
        candidates.append((score, full_url))
    if not candidates:
        return None
    candidates.sort(key=lambda item: item[0], reverse=True)
    return candidates[0][1]


def _extract_signed_pct(direction: str, number_str: str) -> Decimal:
    val = Decimal(number_str)
    if direction.lower().startswith("decreas"):
        val = -val
    return val.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP) if val != val.quantize(Decimal("0.1")) else val


def parse_nisr_html(html_text: str, period: str, *, page_url: str | None = None) -> dict[str, Any]:
    year, _month, month_name = parse_period(period)
    base_url = page_url or canonical_cpi_url(period)
    parser = _NisrHtmlExtractor()
    parser.feed(html_text or "")
    parser.close()

    title_text = re.sub(r"\s+", " ", "".join(parser.title_parts)).strip()
    main_text = re.sub(r"\s+", " ", "".join(parser.main_parts or parser.body_parts)).strip()
    combined_text = f"{title_text} {main_text}".strip()

    if month_name not in combined_text.lower() or str(year) not in combined_text:
        raise NisrCpiError(f"HTML page does not reference target period {month_name.title()} {year}")

    english_pdf_url = _select_english_pdf_url(parser.links, base_url)

    # Headline extraction — refuse Rural or Overall sentences
    headline_yoy: Decimal | None = None
    headline_patterns = [
        rf"Consumer Price Index\s*\(CPI\),?\s*main gauge of inflation\s+(increased|decreased)\s+by\s+([0-9]+(?:\.[0-9]+)?)\s*(?:percent|pct|%)\s+year\s+on\s+year\s+in\s+{month_name}\s+{year}",
        rf"Urban\s+CPI\s+(increased|decreased)\s+by\s+([0-9]+(?:\.[0-9]+)?)\s*(?:percent|pct|%)\s+(?:year\s+on\s+year|on\s+annual\s+basis)\s+in\s+{month_name}\s+{year}",
        rf"Rwanda['’]s\s+inflation\s+(?:is|up|down)?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:pct|percent|%)\s+(?:year\s+on\s+year\s+)?in\s+{month_name}\s+{year}",
    ]
    for idx, pat in enumerate(headline_patterns):
        m = re.search(pat, combined_text, re.IGNORECASE)
        if m:
            if idx == 2:
                direction = "decreased" if "down" in m.group(0).lower() else "increased"
                headline_yoy = _extract_signed_pct(direction, m.group(1))
            else:
                headline_yoy = _extract_signed_pct(m.group(1), m.group(2))
            break
    if headline_yoy is None:
        m_unch = re.search(
            rf"Consumer Price Index\s*\(CPI\),?\s*main gauge of inflation\s+(?:remained\s+unchanged|was\s+unchanged)\s+year\s+on\s+year\s+in\s+{month_name}\s+{year}",
            combined_text,
            re.IGNORECASE,
        )
        if m_unch:
            headline_yoy = Decimal("0.0")

    # Embedded index table extraction (optional in historical months Dec 2025..Jul 2026)
    urban_table_indices: dict[str, Decimal] = {}
    table_present = False
    for tbl in parser.tables:
        header = [c.strip().lower() for c in tbl[0]]
        if any("rural cpi" in h or "rwanda cpi" in h for h in header) and not any("urban cpi" in h for h in header):
            raise NisrCpiError("HTML table contains Rural/Overall CPI without an Urban CPI column")
        urban_col = next((i for i, h in enumerate(header) if "urban cpi" in h), None)
        if urban_col is None:
            continue
        table_present = True
        for row in tbl[1:]:
            if len(row) <= urban_col:
                continue
            row_period = _parse_table_month(row[0])
            if row_period:
                try:
                    urban_table_indices[row_period] = Decimal(row[urban_col].replace(",", "").strip())
                except InvalidOperation as exc:
                    raise NisrCpiError(f"Non-numeric Urban CPI index '{row[urban_col]}' for {row_period}") from exc
        break

    if parser.tables and not table_present and headline_yoy is None:
        raise NisrCpiError("HTML table missing required 'Urban CPI' column")

    table_yoy: Decimal | None = None
    table_mom: Decimal | None = None
    if table_present:
        prev_y = _prior_year_period(period)
        prev_m = _prior_month_period(period)
        if period not in urban_table_indices:
            raise NisrCpiError(f"Urban CPI HTML table missing row for target period {period}")
        cur_idx = urban_table_indices[period]
        if prev_y in urban_table_indices and urban_table_indices[prev_y] > 0:
            table_yoy = ((cur_idx / urban_table_indices[prev_y]) - Decimal("1")) * Decimal("100")
        if prev_m in urban_table_indices and urban_table_indices[prev_m] > 0:
            table_mom = ((cur_idx / urban_table_indices[prev_m]) - Decimal("1")) * Decimal("100")

    return {
        "period": period,
        "title": title_text,
        "english_pdf_url": english_pdf_url,
        "headline_urban_yoy": str(headline_yoy) if headline_yoy is not None else None,
        "table_present": table_present,
        "urban_index": str(urban_table_indices[period]) if period in urban_table_indices else None,
        "table_computed_yoy": str(table_yoy.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)) if table_yoy is not None else None,
        "table_computed_mom": str(table_mom.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)) if table_mom is not None else None,
    }


def parse_nisr_pdf(pdf_bytes: bytes, period: str) -> dict[str, Any]:
    if not pdf_bytes or not pdf_bytes.lstrip().startswith(b"%PDF"):
        raise NisrCpiError("Uploaded/fetched English CPI file is not a valid PDF")
    year, month, month_name = parse_period(period)
    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        pages_text = [page.extract_text() or "" for page in reader.pages]
    except Exception as exc:
        raise NisrCpiError(f"Failed to read NISR English PDF: {exc}") from exc

    full_text = "\n".join(pages_text)
    if not full_text.strip():
        raise NisrCpiError("NISR English PDF contains no extractable text")
    if month_name not in full_text.lower() or str(year) not in full_text:
        raise NisrCpiError(f"PDF does not reference target period {month_name.title()} {year}")
    if "urban" not in full_text.lower():
        raise NisrCpiError("PDF missing required 'Urban' CPI section")

    # Isolate Section 1.1 (Urban Index) cleanly away from TOC entries, 1.2 Rural, and 1.3 Overall
    sec11_candidates = [
        re.sub(r"\s+", " ", m.group("body")).strip()
        for m in re.finditer(
            r"1\.1\.?\s*Urban\s+Index(?P<body>[\s\S]*?)(?=1\.2\.?\s*Rural\s+Index|TABLE\s*1|$)",
            full_text,
            re.IGNORECASE,
        )
    ]
    sec11_text = next(
        (cand for cand in sec11_candidates if "urban cpi" in cand.lower()),
        "",
    )
    if not sec11_text:
        if not sec11_candidates:
            raise NisrCpiError("PDF missing Section '1.1. Urban Index' (refusing Rural/Overall fallback)")
        sec11_text = max(sec11_candidates, key=len)

    yoy_match = re.search(
        r"Urban\s+CPI\s+(increased|decreased)\s+by\s+([0-9]+(?:\.[0-9]+)?)\s*(?:percent|%)\s+on\s+annual\s+basis",
        sec11_text,
        re.IGNORECASE,
    )
    if yoy_match:
        urban_yoy = _extract_signed_pct(yoy_match.group(1), yoy_match.group(2))
    elif re.search(r"Urban\s+CPI\s+(?:remained\s+unchanged|was\s+stable)\s+on\s+annual\s+basis", sec11_text, re.IGNORECASE):
        urban_yoy = Decimal("0.0")
    else:
        raise NisrCpiError("Could not extract Urban CPI annual percentage change from Section 1.1")

    mom_match = re.search(
        r"(?:and\s+(?:it\s+)?)?(increased|decreased)\s+by\s+([0-9]+(?:\.[0-9]+)?)\s*(?:percent|%)\s+on\s+monthly\s+basis",
        sec11_text,
        re.IGNORECASE,
    )
    urban_mom: Decimal | None = None
    if mom_match:
        urban_mom = _extract_signed_pct(mom_match.group(1), mom_match.group(2))
    elif re.search(r"(?:remained\s+unchanged|was\s+stable)\s+on\s+monthly\s+basis", sec11_text, re.IGNORECASE):
        urban_mom = Decimal("0.0")

    # Cross-check TABLE 1 rows ("Urban CPI Annual change ..." and "Urban CPI Monthly change ...")
    t1_yoy_match = re.search(
        r"Urban\s+CPI\s+Annual\s+change\s+([^\n\r]+)",
        full_text,
        re.IGNORECASE,
    )
    table1_yoy: Decimal | None = None
    if t1_yoy_match:
        nums = re.findall(r"-?\d+(?:\.\d+)?", t1_yoy_match.group(1))
        if nums:
            table1_yoy = Decimal(nums[-1])
            if table1_yoy != urban_yoy:
                raise NisrCpiError(
                    f"PDF Section 1.1 Urban YoY ({urban_yoy}%) disagrees with TABLE 1 ({table1_yoy}%)"
                )

    t1_mom_match = re.search(
        r"Urban\s+CPI\s+Monthly\s+change\s+([^\n\r]+)",
        full_text,
        re.IGNORECASE,
    )
    table1_mom: Decimal | None = None
    if t1_mom_match:
        nums = re.findall(r"-?\d+(?:\.\d+)?", t1_mom_match.group(1))
        if nums:
            table1_mom = Decimal(nums[-1])
            if urban_mom is not None and table1_mom != urban_mom:
                raise NisrCpiError(
                    f"PDF Section 1.1 Urban MoM ({urban_mom}%) disagrees with TABLE 1 ({table1_mom}%)"
                )
            if urban_mom is None:
                urban_mom = table1_mom

    # Validate TABLE 1 trailing month header matches target month when header line is present
    short_month = MONTH_NAMES[month - 1][:3]
    hdr_match = re.search(r"TABLE\s*1:[\s\S]{0,400}?([A-Za-z]{3,4}\.?)\s*(?:\n|\r)+Urban\s+CPI\s+Annual\s+change", full_text, re.IGNORECASE)
    if hdr_match:
        last_col_mon = hdr_match.group(1).rstrip(".").lower()[:3]
        if last_col_mon != short_month:
            raise NisrCpiError(
                f"PDF TABLE 1 ends at month '{hdr_match.group(1)}', expected '{short_month.title()}'"
            )

    return {
        "period": period,
        "urban_yoy": str(urban_yoy),
        "urban_mom": str(urban_mom) if urban_mom is not None else None,
        "table1_urban_yoy": str(table1_yoy) if table1_yoy is not None else None,
        "table1_urban_mom": str(table1_mom) if table1_mom is not None else None,
        "base_year_verified": "february 2014" in full_text.lower() or "2014=100" in full_text.lower() or "2014 = 100" in full_text.lower(),
    }


def _check_sanity_bounds(yoy_str: str, mom_str: str | None) -> None:
    yoy = Decimal(yoy_str)
    if yoy < Decimal("-20") or yoy > Decimal("100"):
        raise NisrCpiError(f"Parsed Urban YoY {yoy}% outside sanity bounds [-20%, 100%]")
    if mom_str is not None:
        mom = Decimal(mom_str)
        if mom < Decimal("-20") or mom > Decimal("50"):
            raise NisrCpiError(f"Parsed Urban MoM {mom}% outside sanity bounds [-20%, 50%]")


def run_nisr_cpi(
    con,
    *,
    period: str,
    url: str | None = None,
    html_bytes: bytes | None = None,
    pdf_bytes: bytes | None = None,
    fetch_remote: bool = False,
    fetcher=None,
    robots_text: str | None = None,
    archive_dir: str | None = None,
    actor_id: int | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Operator-triggered NISR CPI ingest, evidence archival, and cross-check.

    Fetches at most once per trigger (1 HTML page + 1 discovered English PDF).
    """
    if not dry_run:
        db.assert_not_in_transaction(con, "nisr_cpi.run_nisr_cpi")
    parse_period(period)
    target_url = validate_nisr_url(url or canonical_cpi_url(period))
    if html_bytes is None and pdf_bytes is None and not fetch_remote:
        raise NisrCpiError("Provide uploaded HTML/PDF bytes or explicitly enable fetch_remote=True")

    fetch_counts = {"robots": 0, "html": 0, "pdf": 0}
    seen_urls: set[str] = set()

    def _safe_fetch(fetch_url: str, kind: str):
        nonlocal robots_text
        validate_nisr_url(fetch_url)
        if fetch_counts[kind] >= 1:
            raise NisrCpiError(f"Fetch-at-most-once policy blocked duplicate {kind} fetch")
        if fetch_url in seen_urls:
            raise NisrCpiError(f"Fetch-at-most-once policy blocked duplicate URL {fetch_url}")

        def _http_call(u: str):
            if fetcher is not None:
                return fetcher(u)
            return connectors.fetch_safe(u, headers={"User-Agent": USER_AGENT}, timeout=15.0)

        if robots_text is None and fetch_counts["robots"] == 0:
            fetch_counts["robots"] += 1
            try:
                r_resp = _http_call(ROBOTS_URL)
            except httpx.HTTPStatusError as exc:
                raise NisrCpiError(
                    f"robots.txt fetch failed with HTTP {exc.response.status_code}"
                ) from exc
            r_status = int(getattr(r_resp, "status_code", 200) or 200)
            if r_status >= 400:
                raise NisrCpiError(f"robots.txt fetch failed with HTTP {r_status}")
            robots_text = getattr(r_resp, "text", None)
            if robots_text is None:
                robots_text = (getattr(r_resp, "content", b"") or b"").decode("utf-8", errors="replace")
        check_robots_allowed(fetch_url, robots_text=robots_text)

        fetch_counts[kind] += 1
        seen_urls.add(fetch_url)
        try:
            resp = _http_call(fetch_url)
        except httpx.HTTPStatusError as exc:
            raise NisrCpiError(
                f"NISR source returned HTTP {exc.response.status_code} for {fetch_url}"
            ) from exc
        status = int(getattr(resp, "status_code", 200) or 200)
        if status >= 400:
            raise NisrCpiError(f"NISR source returned HTTP {status} for {fetch_url}")
        raw = getattr(resp, "content", None)
        if raw is None:
            raw = str(getattr(resp, "text", "")).encode("utf-8")
        headers = getattr(resp, "headers", {}) or {}
        return raw, status, headers

    html_payload = None
    pdf_payload = None
    html_meta: dict[str, Any] = {}
    pdf_meta: dict[str, Any] = {}
    html_parsed: dict[str, Any] | None = None
    pdf_parsed: dict[str, Any] | None = None

    if html_bytes is None and fetch_remote:
        html_bytes, html_status, html_hdrs = _safe_fetch(target_url, "html")
        html_meta = {
            "status_code": html_status,
            "last_modified": html_hdrs.get("Last-Modified") or html_hdrs.get("last-modified"),
            "etag": html_hdrs.get("ETag") or html_hdrs.get("etag"),
            "content_type": html_hdrs.get("Content-Type") or html_hdrs.get("content-type") or "text/html",
        }
    elif html_bytes is not None:
        html_meta = {"status_code": 200, "content_type": "text/html", "upload": True}

    if html_bytes is not None:
        html_text = html_bytes.decode("utf-8", errors="replace")
        html_parsed = parse_nisr_html(html_text, period, page_url=target_url)
        if not dry_run:
            html_payload = evidence.store_raw_payload(
                con,
                None,
                target_url,
                html_bytes,
                http_status=int(html_meta.get("status_code", 200)),
                content_type="text/html",
                http_meta=html_meta,
                archive_dir=archive_dir,
                save_artifact=True,
            )

    pdf_url = (html_parsed or {}).get("english_pdf_url") or target_url
    if pdf_bytes is None and fetch_remote and html_parsed and html_parsed.get("english_pdf_url"):
        pdf_url = validate_nisr_url(html_parsed["english_pdf_url"])
        pdf_bytes, pdf_status, pdf_hdrs = _safe_fetch(pdf_url, "pdf")
        pdf_meta = {
            "status_code": pdf_status,
            "last_modified": pdf_hdrs.get("Last-Modified") or pdf_hdrs.get("last-modified"),
            "etag": pdf_hdrs.get("ETag") or pdf_hdrs.get("etag"),
            "content_type": pdf_hdrs.get("Content-Type") or pdf_hdrs.get("content-type") or "application/pdf",
        }
    elif pdf_bytes is not None:
        pdf_meta = {"status_code": 200, "content_type": "application/pdf", "upload": True}

    if pdf_bytes is not None:
        pdf_parsed = parse_nisr_pdf(pdf_bytes, period)
        if not dry_run:
            pdf_payload = evidence.store_raw_payload(
                con,
                None,
                pdf_url,
                pdf_bytes,
                http_status=int(pdf_meta.get("status_code", 200)),
                content_type="application/pdf",
                http_meta=pdf_meta,
                archive_dir=archive_dir,
                save_artifact=True,
            )

    if pdf_parsed is None and (html_parsed is None or html_parsed.get("headline_urban_yoy") is None):
        raise NisrCpiError(
            "Unable to determine Urban CPI YoY %: provide official English PDF or HTML page with Urban headline"
        )

    primary_yoy = (
        pdf_parsed["urban_yoy"]
        if pdf_parsed is not None
        else html_parsed["headline_urban_yoy"]  # type: ignore[index]
    )
    urban_mom = (
        pdf_parsed["urban_mom"]
        if pdf_parsed is not None
        else (html_parsed.get("table_computed_mom") if html_parsed else None)
    )
    _check_sanity_bounds(primary_yoy, urban_mom)

    # HTML vs PDF cross-check (0.0 pp tolerance)
    if pdf_parsed is not None and html_parsed is not None and html_parsed.get("headline_urban_yoy") is not None:
        cross = crosscheck.evaluate_cross_check(
            pdf_parsed["urban_yoy"],
            html_parsed["headline_urban_yoy"],
            tolerance=0.0,
        )
    elif html_parsed is not None and html_parsed.get("table_computed_yoy") is not None:
        cross = crosscheck.evaluate_cross_check(
            primary_yoy,
            html_parsed["table_computed_yoy"],
            tolerance=0.15,
        )
    else:
        cross = {
            "cross_check_status": "single_source" if pdf_parsed is not None else "unverified",
            "mismatch": False,
            "detail": "Single official NISR document parsed",
        }

    # Index-table arithmetic sanity check (+-0.15 pp) when both PDF/headline and HTML table exist
    if html_parsed and html_parsed.get("table_computed_yoy") is not None:
        diff = abs(Decimal(primary_yoy) - Decimal(html_parsed["table_computed_yoy"]))
        if diff > Decimal("0.15"):
            cross = {
                "cross_check_status": "mismatch",
                "mismatch": True,
                "detail": (
                    f"Published Urban YoY ({primary_yoy}%) deviates from HTML index table math "
                    f"({html_parsed['table_computed_yoy']}%) by {diff} pp (> 0.15 pp)"
                ),
            }

    primary_payload = pdf_payload or html_payload
    primary_url = pdf_url if pdf_parsed is not None else target_url

    obs_yoy = None
    obs_mom = None
    if not dry_run:
        obs_yoy = runner.record_observation(
            con,
            source=SOURCE_KEY,
            series_code=SERIES_URBAN_YOY,
            period=period,
            value=primary_yoy,
            unit="pct_yoy",
            raw_payload_id=primary_payload["id"] if primary_payload else None,
            source_url=primary_url,
            actor_id=actor_id,
        )
        if urban_mom is not None:
            obs_mom = runner.record_observation(
                con,
                source=SOURCE_KEY,
                series_code=SERIES_URBAN_MOM,
                period=period,
                value=urban_mom,
                unit="pct_mom",
                raw_payload_id=primary_payload["id"] if primary_payload else None,
                source_url=primary_url,
                actor_id=actor_id,
            )

    return {
        "ok": True,
        "dry_run": dry_run,
        "source": SOURCE_KEY,
        "period": period,
        "urban_yoy": primary_yoy,
        "urban_mom": urban_mom,
        "cross_check": cross,
        "proposal_blocked": bool(cross["mismatch"]),
        "raw_payload": primary_payload,
        "html_payload": html_payload,
        "pdf_payload": pdf_payload,
        "html_parsed": html_parsed,
        "pdf_parsed": pdf_parsed,
        "observation_yoy": obs_yoy,
        "observation_mom": obs_mom,
        "fetches_used": fetch_counts,
    }


class NisrCpiAdapter:
    key = SOURCE_KEY

    def test_connection(self, config: dict[str, Any]) -> dict[str, Any]:
        return {
            "ok": True,
            "mode": "operator_triggered_only",
            "host": CANONICAL_HOST,
            "note": "Scheduled polling is disabled until 6 manual-confirmed cycles pass.",
        }

    def sync(self, con, source_row, config: dict[str, Any]):
        raise NisrCpiError(
            "Scheduled polling for nisr_cpi is disabled in Slice 2; use operator-triggered run."
        )
