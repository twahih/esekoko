"""Clean editorial text normalization, sensitive-story blocking, and EN/FR/RW categorisation.

Shared at ingest (`rss_atom`, `youtube_api`, `x_api`) and on display (`discovery_public`)
so raw payloads remain untouched while readers always see noise-free headlines,
summaries, source labels, and accurate categories (including `"Uncategorised"`).
"""
from __future__ import annotations

import html
import re
from typing import Any

ALLOWED_CATEGORIES: tuple[str, ...] = (
    "Sports",
    "Economy",
    "Culture",
    "Finance",
    "Companies",
    "Weather & farming",
    "Tech & business",
)

ALL_CLUSTER_CATEGORIES: tuple[str, ...] = ALLOWED_CATEGORIES + ("Uncategorised",)

_TAG_RE = re.compile(r"<[^>]+>")
_URL_RE = re.compile(r"(?:https?://|www\.)\S+", re.IGNORECASE)
_HANDLE_RE = re.compile(r"(?<!\w)@[A-Za-z0-9_.-]{2,}")
_HASHTAG_RE = re.compile(r"(?<!\w)#[A-Za-z0-9_]{2,}")
_WS_RE = re.compile(r"\s+")
_DIVIDER_RE = re.compile(r"[|=_*~-]{3,}")
_LEADING_DECOR_RE = re.compile(
    r"^[\s🚨🔴🟠🟡🟢🔵⚠️🔥📢📺🎥▶️⏩]+|[\s🚨🔴📢]+$"
)
_SOCIAL_PROMO_LINE_RE = re.compile(
    r"\b(?:subscribe(?:\s+to\s+our\s+channel|\s+now)?|kora\s+subscribe|iyandikishe|"
    r"wibagirwe\s+gukora\s+subscribe|abonne[rz]?-vous|"
    r"like\s*(?:,|&|and)?\s*share|follow\s+us(?:\s+on)?|suivez-nous|"
    r"kurikira\s+(?:kuri|kurubuga)|visit\s+our\s+website|read\s+more\s+at|"
    r"join\s+our\s+(?:whatsapp|telegram)|"
    r"facebook|twitter|instagram|whatsapp|telegram|tiktok|youtube(?:\s+channel)?|"
    r"e-?mail|contact\s+us)\s*[:\-–—]?",
    re.IGNORECASE,
)
_SOCIAL_LABEL_PAIR_RE = re.compile(
    r"\b(?:facebook|twitter|x|instagram|tiktok|whatsapp|telegram|youtube|"
    r"website|web|site|e-?mail|tel|phone|call)\s*:\s*\S*(?:\s+\S+){0,2}(?=\s+(?:facebook|twitter|x|instagram|tiktok|whatsapp|telegram|youtube|website|e-?mail|tel|$))",
    re.IGNORECASE,
)
_PROMO_CLAUSE_RE = re.compile(
    r"(?:^|[.!?|•]\s*)(?:subscribe|abonne[rz]?-vous|kora\s+subscribe|iyandikishe|"
    r"don't\s+forget\s+to\s+(?:like|subscribe|follow)|"
    r"follow\s+us\s+on|suivez-nous|n'oubliez\s+pas\s+de\s+vous\s+abonner|"
    r"rejoignez(?:-nous)?|kora\s+like\s+na\s+share)[^.!?]*[.!?]?",
    re.IGNORECASE,
)
_PIPE_PROMO_TAIL_RE = re.compile(
    r"\s*\|\s*(?:subscribe|abonne|live|watch|video|full\s+show|episode\s*\d+|"
    r"tv\s+show|radio|podcast|official\s+channel).*$",
    re.IGNORECASE,
)

# Weighted EN/FR/RW signals per public category.
_CATEGORY_SIGNALS: dict[str, tuple[tuple[str, float], ...]] = {
    "Sports": (
        ("football", 3.0), ("soccer", 3.0), ("basketball", 3.0), ("nba", 3.5),
        ("bal", 2.5), ("ferwafa", 3.5), ("amavubi", 3.5), ("apr fc", 3.5),
        ("rayon sports", 3.5), ("kiyovu", 3.5), ("mukura", 3.5), ("police fc", 3.5),
        ("tour du rwanda", 3.5), ("cycling", 2.8), ("athletics", 2.8),
        ("premier league", 3.0), ("champions league", 3.0), ("caf", 2.5),
        ("afcon", 3.0), ("fifa", 3.0), ("match", 2.0), ("goal", 2.2),
        ("coach", 2.0), ("tournament", 2.4), ("championship", 2.4),
        ("stadium", 2.4), ("amashusho y'umupira", 2.8), ("umupira w'amaguru", 3.2),
        ("umukino", 2.6), ("imikino", 3.0), ("ikipe", 2.4), ("amakipe", 2.4),
        ("abakinnyi", 2.6), ("umutoza", 2.5), ("igikombe", 2.6),
        ("intsinzi", 1.8), ("ligue", 2.2), ("équipe", 2.2), ("joie de buts", 2.2),
        ("buts", 1.8), ("entra[îi]neur", 2.5), ("stade", 2.2), ("sport", 2.8),
        ("sports", 2.8), ("volleyball", 2.8), ("handball", 2.8), ("bk arena", 2.8),
    ),
    "Economy": (
        ("inflation", 3.5), ("cpi", 3.5), ("gdp", 3.5), ("pib", 3.5),
        ("nisr", 3.5), ("minecofin", 3.5), ("trade balance", 3.0), ("exports", 2.4),
        ("imports", 2.4), ("budget", 2.6), ("fiscal", 2.8), ("tariff", 2.8),
        ("treasury", 2.6), ("macroeconomic", 3.2), ("economy", 3.0), ("economic", 2.8),
        ("ubukungu", 3.4), ("izamuka ry'ibiciro", 3.5), ("ibiciro", 2.4),
        ("ingengo y'imari", 3.2), ("imisoro", 2.8), ("rra", 2.8), ("tax", 2.2),
        ("économie", 3.0), ("économique", 2.8), ("croissance", 2.4),
        ("dette publique", 3.0), ("emplois", 2.0), ("unemployment", 2.6),
        ("cost of living", 2.8), ("fuel price", 2.8), ("rura", 2.2),
        ("imishahara", 2.8), ("umushahara", 2.8), ("salary", 2.2), ("salaries", 2.2),
        ("salaire", 2.2), ("wage", 2.2),
    ),
    "Finance": (
        ("central bank", 3.5), ("bnr", 3.5), ("monetary policy", 3.5),
        ("policy rate", 3.5), ("interest rate", 3.2), ("repo rate", 3.5),
        ("exchange rate", 3.2), ("rwf", 2.6), ("frw", 2.6), ("usd", 2.0),
        ("forex", 3.0), ("bk group", 3.2), ("bank of kigali", 3.4),
        ("equity bank", 3.0), ("i&m bank", 3.0), ("access bank", 3.0),
        ("rse", 3.0), ("stock exchange", 3.2), ("bond", 2.8), ("treasury bill", 3.2),
        ("dividend", 2.8), ("lending", 2.4), ("credit", 2.0), ("mobile money", 2.8),
        ("momo", 2.6), ("fintech", 2.4), ("banque", 2.6), ("taux directeur", 3.5),
        ("taux d'intérêt", 3.2), ("bourse", 2.8), ("monnaie", 2.6),
        ("banki nkuru", 3.5), ("inyungu", 2.4), ("amafaranga", 2.2),
        ("ivunjisha", 3.0), ("inguzanyo", 2.8), ("imari", 2.6),
    ),
    "Companies": (
        ("rwandair", 3.2), ("mtn rwanda", 3.4), ("airtel", 3.0), ("bralirwa", 3.4),
        ("cimerwa", 3.4), ("cogebanque", 3.2), ("rdb", 2.8), ("company", 2.2),
        ("companies", 2.4), ("corporate", 2.4), ("revenue", 2.5), ("profit", 2.5),
        ("earnings", 3.0), ("ipo", 3.2), ("acquisition", 3.0), ("merger", 3.0),
        ("ceo", 2.4), ("shareholder", 2.8), ("factory", 2.4), ("manufacturing", 2.6),
        ("investor", 2.2), ("entreprise", 2.4), ("société", 2.2), ("chiffre d'affaires", 2.8),
        ("bénéfice", 2.6), ("ikigo cy'ubucuruzi", 2.8), ("uruganda", 2.8),
        ("abashoramari", 2.6), ("ishoramari", 2.4),
    ),
    "Weather & farming": (
        ("meteo rwanda", 3.5), ("rainfall", 3.2), ("rain", 2.2), ("drought", 3.4),
        ("flood", 3.0), ("floods", 3.0), ("forecast", 2.6), ("weather", 3.0),
        ("climate", 2.6), ("harvest", 3.2), ("agriculture", 3.4), ("farming", 3.4),
        ("farmer", 3.0), ("farmers", 3.0), ("maize", 3.0), ("coffee", 2.6),
        ("tea", 2.4), ("fertilizer", 3.2), ("irrigation", 3.2), ("rab", 2.6),
        ("naeb", 3.0), ("minagri", 3.4), ("crop", 2.8), ("crops", 2.8),
        ("météo", 3.2), ("pluie", 2.4), ("sécheresse", 3.4), ("inondation", 3.0),
        ("récolte", 3.2), ("agriculteur", 3.0), ("ubuhinzi", 3.5),
        ("abahinzi", 3.4), ("imvura", 2.8), ("izuba", 2.2), ("ikirere", 3.0),
        ("umusaruro", 3.0), ("ifumbire", 3.2), ("ikawa", 2.8), ("icyayi", 2.6),
    ),
    "Tech & business": (
        ("technology", 3.0), ("tech", 2.5), ("startup", 3.2), ("startups", 3.2),
        ("software", 3.0), ("artificial intelligence", 3.2), ("digital", 2.6),
        ("broadband", 3.0), ("telecom", 3.0), ("4g", 2.8), ("5g", 3.0),
        ("fiber", 2.6), ("cybersecurity", 3.2), ("e-commerce", 3.0),
        ("innovation", 2.6), ("minict", 3.4), ("kigali innovation city", 3.4),
        ("data center", 3.2), ("cloud", 2.4), ("semiconductor", 3.0),
        ("technologie", 3.0), ("numérique", 2.8), ("intelligence artificielle", 3.2),
        ("ikoranabuhanga", 3.5), ("murandasi", 3.0), ("interineti", 3.0),
        ("ubucuruzi", 2.2), ("rwiyemezamirimo", 2.8),
    ),
    "Culture": (
        ("culture", 3.0), ("festival", 3.0), ("music", 2.8), ("concert", 2.8),
        ("cinema", 3.0), ("film", 2.6), ("films", 2.6), ("movie", 2.6),
        ("theatre", 2.8), ("museum", 3.0), ("art", 2.2), ("artist", 2.5),
        ("umuganura", 3.5), ("kwita izina", 3.5), ("nyambo", 3.0),
        ("miss rwanda", 3.2), ("album", 2.6), ("musique", 2.8), ("cinéma", 3.0),
        ("théâtre", 2.8), ("patrimoine", 3.0), ("umuco", 3.5),
        ("indirimbo", 3.0), ("umuhanzi", 3.0), ("abahanzi", 3.0),
        ("igitaramo", 3.2), ("ibitaramo", 3.2), ("filime", 2.8),
    ),
}

# Signals strongly indicating non-news lifestyle/relationship/tabloid chatter -> Uncategorised unless strong topic match.
_NON_DOMAIN_NOISE_RE = re.compile(
    r"\b(?:rukundo|umukunzi|ubukwe|gutandukana|gushaka\s+umugore|"
    r"dating|relationship\s+advice|horoscope|gossip|zodiac)\b",
    re.IGNORECASE,
)

# EN/FR/RW sensitive-topic blockers: never render PredictionCard on death, tragedy, violence, or accidents.
_SENSITIVE_STORY_RE = re.compile(
    r"\b(?:"
    r"died|dead|death|deaths|killed|killing|killings|murder|murdered|homicide|"
    r"suicide|fatal\s+crash|fatal\s+accident|drowned|assassinated|passed\s+away|"
    r"funeral|obituary|rape|sexual\s+assault|massacre|genocide\s+remains|"
    r"mort|morte|morts|décédé|décédée|décès|tué|tuée|tués|meurtre|"
    r"assassinat|assassiné|accident\s+mortel|noyé|noyée|funérailles|viol|"
    r"urupfu|yapfuye|bapfuye|yitabye\s+imana|bitabye\s+imana|"
    r"yishwe|bishwe|kwiyahura|yahitanye|bahitanywe|"
    r"impanuka\s+yahitanye|ubwicanyi|gufata\s+ku\s+ngufu|ashyingurwa|gushyingura"
    r")\b",
    re.IGNORECASE,
)


def _cap_cleanly(text: str, max_len: int) -> str:
    if len(text) <= max_len:
        return text
    if max_len <= 3:
        return text[:max_len]
    cut = text[: max_len - 1].rstrip(" ,;:-—–")
    if " " in cut and len(cut) > max_len // 2:
        cut = cut.rsplit(" ", 1)[0].rstrip(" ,;:-—–")
    return f"{cut}…"


def clean_discovery_title(raw_title: str | None, *, max_len: int = 180) -> str:
    """Clean headline noise: HTML, URLs, leading alarm emojis, promo tails, excess spaces."""
    if not raw_title:
        return ""
    text = html.unescape(str(raw_title))
    text = _TAG_RE.sub(" ", text)
    text = _URL_RE.sub("", text)
    text = _HANDLE_RE.sub("", text)
    text = _HASHTAG_RE.sub("", text)
    text = _PIPE_PROMO_TAIL_RE.sub("", text)
    text = _DIVIDER_RE.sub(" ", text)
    text = _WS_RE.sub(" ", text).strip()
    text = _LEADING_DECOR_RE.sub("", text).strip()
    text = re.sub(r"\s+([!?.,;:])", r"\1", text)
    text = text.strip(" |:-—–")
    text = _WS_RE.sub(" ", text).strip()
    return _cap_cleanly(text, max_len) if text else ""


def clean_discovery_text(raw_text: str | None, *, max_len: int = 300) -> str:
    """Strip URLs, social links, 'Subscribe' boilerplate, handles, hashtags, and HTML from summaries."""
    if not raw_text:
        return ""
    text = html.unescape(str(raw_text))
    text = _TAG_RE.sub(" ", text)

    # Filter line-by-line first so multi-line YouTube description footers disappear cleanly.
    kept_lines: list[str] = []
    for raw_line in text.splitlines():
        line = _WS_RE.sub(" ", raw_line).strip()
        if not line:
            continue
        # Drop lines that are purely social links, URLs, or subscribe prompts
        without_urls = _URL_RE.sub("", line).strip(" :|-•—–")
        if not without_urls:
            continue
        if _SOCIAL_PROMO_LINE_RE.match(without_urls) or len(without_urls) <= 4:
            continue
        kept_lines.append(line)

    joined = " ".join(kept_lines) if kept_lines else _WS_RE.sub(" ", text).strip()
    joined = _URL_RE.sub(" ", joined)
    joined = _SOCIAL_LABEL_PAIR_RE.sub(" ", joined)
    joined = _PROMO_CLAUSE_RE.sub(" ", joined)
    joined = re.sub(
        r"\b(?:facebook|twitter|instagram|whatsapp|telegram|tiktok|youtube)\s*:\s*",
        " ",
        joined,
        flags=re.IGNORECASE,
    )
    joined = _HANDLE_RE.sub(" ", joined)
    joined = _HASHTAG_RE.sub(" ", joined)
    joined = _PIPE_PROMO_TAIL_RE.sub("", joined)
    joined = _DIVIDER_RE.sub(" ", joined)
    joined = _LEADING_DECOR_RE.sub("", joined)
    joined = _WS_RE.sub(" ", joined).strip()
    joined = re.sub(r"\s+([!?.,;:])", r"\1", joined)
    joined = re.sub(r"^[,.;:|\-—–\s]+", "", joined)
    joined = joined.strip(" |:-—–")
    joined = _WS_RE.sub(" ", joined).strip()
    if not joined or len(re.sub(r"[^A-Za-z0-9\u00C0-\u024F]", "", joined)) < 4:
        return ""
    return _cap_cleanly(joined, max_len)


def clean_publisher_name(raw_name: str | None, *, item_type: str = "") -> str:
    """Normalize source display names and strip machine artifacts like 'Auto from Youtube'."""
    name = _WS_RE.sub(" ", str(raw_name or "")).strip()
    lower = name.lower()
    if not name or lower.startswith("auto from youtube") or lower == "auto from":
        return "YouTube" if item_type == "youtube_video" else "News source"
    if lower.startswith("attributed press"):
        return "Press"
    return name


def is_sensitive_story(
    title: str | None,
    summary: str | None = "",
    items: list[dict[str, Any]] | None = None,
) -> bool:
    """Return True when a story covers death, killings, suicide, or fatal tragedies."""
    chunks = [str(title or ""), str(summary or "")]
    if items:
        for it in items:
            chunks.append(str(it.get("title") or ""))
            chunks.append(str(it.get("excerpt") or ""))
    hay = " ".join(chunks)
    return bool(_SENSITIVE_STORY_RE.search(hay))


def infer_category(
    title: str | None,
    summary: str | None = "",
    *,
    default_category: str = "",
    publisher_name: str = "",
) -> str:
    """Infer an honest topic category in EN/FR/RW, returning 'Uncategorised' when mismatched or unclear."""
    clean_title = clean_discovery_title(title)
    clean_sum = clean_discovery_text(summary, max_len=400)
    hay_title = f" {clean_title.lower()} "
    hay_body = f" {clean_sum.lower()} {str(publisher_name or '').lower()} "

    scores: dict[str, float] = {}
    for cat, pairs in _CATEGORY_SIGNALS.items():
        total = 0.0
        for kw, weight in pairs:
            pattern = rf"(?<!\w){kw}(?!\w)" if "[" in kw else rf"(?<!\w){re.escape(kw)}(?!\w)"
            if re.search(pattern, hay_title):
                total += weight * 1.5
            elif re.search(pattern, hay_body):
                total += weight
        if total > 0:
            scores[cat] = total

    has_noise = bool(_NON_DOMAIN_NOISE_RE.search(f"{clean_title} {clean_sum}"))
    if not scores:
        return "Uncategorised"

    ranked = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
    best_cat, best_score = ranked[0]
    second_score = ranked[1][1] if len(ranked) > 1 else 0.0

    # Require clearer threshold when relationship/lifestyle noise words appear
    min_threshold = 3.2 if has_noise else 2.2
    if best_score < min_threshold:
        return "Uncategorised"

    # If the top two categories are almost tied at low confidence, check if default resolves tie
    if best_score < 3.0 and (best_score - second_score) < 0.4 and default_category in scores:
        if scores[default_category] >= best_score - 0.35:
            return default_category

    return best_cat


def language_display_name(lang_code: str | None, locale: str = "en") -> str:
    code = (lang_code or "en").strip().lower()[:2]
    loc = (locale or "en").strip().lower()[:2]
    names = {
        "en": {"en": "English", "fr": "French", "rw": "Kinyarwanda"},
        "fr": {"en": "Anglais", "fr": "Français", "rw": "Kinyarwanda"},
        "rw": {"en": "Icyongereza", "fr": "Igifaransa", "rw": "Ikinyarwanda"},
    }
    table = names.get(loc, names["en"])
    return table.get(code, code.upper() if code else table["en"])
