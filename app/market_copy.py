"""Canonical trilingual market titles, rules, and outcome wording builders."""
from __future__ import annotations

import re
from typing import Any


def nba_market_copy(home: str, away: str) -> dict[str, str]:
    home = (home or "Home").strip()
    away = (away or "Away").strip()
    return {
        "title_en": f"Who will win the NBA game: {away} vs {home}?",
        "title_fr": f"Qui gagnera le match NBA entre {away} et {home} ?",
        "title_rw": f"Ni iyihe kipe izatsinda umukino wa NBA hagati ya {away} na {home}?",
        "rules_en": (
            f"YES if {home} wins this game, including overtime. NO if {away} wins. "
            "NBA.com is the official source for the final score. If the game is not "
            "played within 48 hours of its scheduled start, this market is void; "
            "each YES or NO contract pays RWF 50."
        ),
        "rules_fr": (
            f"OUI si {home} gagne ce match, prolongations comprises. NON si {away} "
            "gagne. NBA.com est la source officielle du score final. Si le match "
            "n'est pas joué dans les 48 heures suivant l'heure prévue, le marché "
            "est annulé (Void) et chaque contrat OUI ou NON paie 50 RWF."
        ),
        "rules_rw": (
            f"YEGO iyo {home} itsinze uyu mukino, harimo n'iminota y'inyongera. "
            f"OYA iyo {away} itsinze. NBA.com ni isoko ryemewe ry'amanota ya nyuma. "
            "Niba umukino udakinnwe mu masaha 48 uhereye ku gihe wari uteganyirijwe, "
            "isoko riba ubusa (Void); buri kontaro ya YEGO cyangwa OYA yishyura RWF 50."
        ),
        "short_label_en": f"{home} vs {away}",
        "short_label_fr": f"{home} vs {away}",
        "short_label_rw": f"{home} vs {away}",
        "yes_label_en": home,
        "yes_label_fr": home,
        "yes_label_rw": home,
        "no_label_en": away,
        "no_label_fr": away,
        "no_label_rw": away,
        "yes_condition_en": f"if {home} wins",
        "yes_condition_fr": f"si {home} gagne",
        "yes_condition_rw": f"niba {home} itsinze",
        "no_condition_en": f"if {away} wins",
        "no_condition_fr": f"si {away} gagne",
        "no_condition_rw": f"niba {away} itsinze",
    }


def rpl_market_copy(outcome_key: str, home: str, away: str, source_label: str) -> dict[str, str]:
    home = (home or "Home").strip()
    away = (away or "Away").strip()
    src = (source_label or "FERWAFA / Rwanda Premier League").strip()
    key = (outcome_key or "home").strip().lower()
    if key in ("draw",):
        return {
            "title_en": f"{home} vs {away} — Draw (90 min)",
            "title_fr": f"{home} vs {away} — Match nul (90 min)",
            "title_rw": f"{home} vs {away} — Kunganya (iminota 90)",
            "rules_en": (
                f"YES if {home} vs {away} finishes level at the end of 90 minutes plus stoppage time. "
                f"Extra time and penalties do not count. Official source: {src}. "
                "If the match is postponed or not played within 48 hours of its scheduled start, "
                "this market is void; each YES or NO contract pays RWF 50."
            ),
            "rules_fr": (
                f"OUI si {home} contre {away} se termine sur un match nul à l'issue des 90 minutes "
                f"plus le temps additionnel. Les prolongations et tirs au but ne comptent pas. Source officielle : {src}. "
                "Si le match est reporté ou n'est pas joué dans les 48 heures suivant l'heure prévue, "
                "le marché est annulé (Void) et chaque contrat OUI ou NON paie 50 RWF."
            ),
            "rules_rw": (
                f"YEGO niba umukino wa {home} na {away} urangiye banganyije nyuma y'iminota 90 n'inyongera. "
                f"Iminota y'inyongera ya nyuma na penaliti ntibibarwa. Isoko ryemewe: {src}. "
                "Niba umukino usubitswe cyangwa udakinnwe mu masaha 48 uhereye ku gihe wari uteganyirijwe, "
                "isoko riba ubusa (Void); buri kontaro ya YEGO cyangwa OYA yishyura RWF 50."
            ),
            "short_label_en": "Draw",
            "short_label_fr": "Match nul",
            "short_label_rw": "Kunganya",
            "yes_label_en": "Draw",
            "yes_label_fr": "Match nul",
            "yes_label_rw": "Kunganya",
            "no_label_en": f"{home} or {away} wins",
            "no_label_fr": f"Victoire de {home} ou {away}",
            "no_label_rw": f"{home} cyangwa {away} itsinze",
            "yes_condition_en": f"if {home} vs {away} ends in a draw (90 min)",
            "yes_condition_fr": f"si {home} vs {away} se termine par un nul (90 min)",
            "yes_condition_rw": f"niba {home} na {away} banganyije mu minota 90",
            "no_condition_en": f"if {home} or {away} wins in 90 min",
            "no_condition_fr": f"si {home} ou {away} gagne en 90 min",
            "no_condition_rw": f"niba {home} cyangwa {away} itsinze mu minota 90",
        }
    winner, other = (home, away) if key in ("home", "home_win") else (away, home)
    return {
        "title_en": f"{home} vs {away} — {winner} to win (90 min)",
        "title_fr": f"{home} vs {away} — Victoire de {winner} (90 min)",
        "title_rw": f"{home} vs {away} — {winner} gutsinda (iminota 90)",
        "rules_en": (
            f"YES if {winner} wins against {other} at the end of 90 minutes plus stoppage time. "
            f"Extra time and penalties do not count. Official source: {src}. "
            "If the match is postponed or not played within 48 hours of its scheduled start, "
            "this market is void; each YES or NO contract pays RWF 50."
        ),
        "rules_fr": (
            f"OUI si {winner} bat {other} à l'issue des 90 minutes plus le temps additionnel. "
            f"Les prolongations et tirs au but ne comptent pas. Source officielle : {src}. "
            "Si le match est reporté ou n'est pas joué dans les 48 heures suivant l'heure prévue, "
            "le marché est annulé (Void) et chaque contrat OUI ou NON paie 50 RWF."
        ),
        "rules_rw": (
            f"YEGO niba {winner} itsinze {other} nyuma y'iminota 90 n'inyongera. "
            f"Iminota y'inyongera ya nyuma na penaliti ntibibarwa. Isoko ryemewe: {src}. "
            "Niba umukino usubitswe cyangwa udakinnwe mu masaha 48 uhereye ku gihe wari uteganyirijwe, "
            "isoko riba ubusa (Void); buri kontaro ya YEGO cyangwa OYA yishyura RWF 50."
        ),
        "short_label_en": winner,
        "short_label_fr": winner,
        "short_label_rw": winner,
        "yes_label_en": winner,
        "yes_label_fr": winner,
        "yes_label_rw": winner,
        "no_label_en": f"Draw or {other}",
        "no_label_fr": f"Nul ou {other}",
        "no_label_rw": f"Kunganya cyangwa {other}",
        "yes_condition_en": f"if {winner} wins in 90 min",
        "yes_condition_fr": f"si {winner} gagne en 90 min",
        "yes_condition_rw": f"niba {winner} itsinze mu minota 90",
        "no_condition_en": f"if {winner} does not win in 90 min",
        "no_condition_fr": f"si {winner} ne gagne pas en 90 min",
        "no_condition_rw": f"niba {winner} idatsinze mu minota 90",
    }


def indicator_market_copy(
    *,
    series_human_en: str,
    series_human_fr: str | None = None,
    series_human_rw: str | None = None,
    series_code: str,
    period: str,
    comparison: str,
    threshold_value: float,
    upper_threshold_value: float | None,
    unit_suffix: str,
    source_label: str,
    release_type: str,
    rule_footer_en: str,
    rule_footer_fr: str | None = None,
    rule_footer_rw: str | None = None,
    short_labels: dict[str, str] | None = None,
    title_override: str | None = None,
    mpc_label: str | None = None,
) -> dict[str, str]:
    sh_en = (series_human_en or series_code).strip()
    sh_fr = (series_human_fr or sh_en).strip()
    sh_rw = (series_human_rw or sh_en).strip()
    thr_str = f"{threshold_value:g}"
    upp_str = f"{upper_threshold_value:g}" if upper_threshold_value is not None else ""
    sl = short_labels or {}
    sl_en = (sl.get("en") or (f"{thr_str}–{upp_str}{unit_suffix}" if upper_threshold_value is not None else f"{comparison} {thr_str}{unit_suffix}")).strip()
    sl_fr = (sl.get("fr") or sl_en).strip()
    sl_rw = (sl.get("rw") or sl_en).strip()
    footer_en = (rule_footer_en or "First-published official reading governs settlement.").strip()
    footer_fr = (rule_footer_fr or "La première publication officielle fait foi pour le règlement.").strip()
    footer_rw = (rule_footer_rw or "Imibare ya mbere itangajwe ku mugaragaro ni yo igenga kwishyura.").strip()

    comp_en = {">=": "at least", ">": "above", "<=": "at most", "<": "below", "==": "exactly"}.get(comparison, comparison)
    comp_fr = {">=": "d'au moins", ">": "au-dessus de", "<=": "d'au plus", "<": "en dessous de", "==": "exactement à"}.get(comparison, comparison)
    comp_rw = {">=": "nibura", ">": "hejuru ya", "<=": "bitarenze", "<": "munsi ya", "==": "neza"}.get(comparison, comparison)

    neg_en = {">=": "below", ">": "at or below", "<=": "above", "<": "at or above", "==": "not equal to"}.get(comparison, "not")
    neg_fr = {">=": "en dessous de", ">": "à ou en dessous de", "<=": "au-dessus de", "<": "à ou au-dessus de", "==": "différent de"}.get(comparison, "autrement")
    neg_rw = {">=": "munsi ya", ">": "kugeza cyangwa munsi ya", "<=": "hejuru ya", "<": "kugeza cyangwa hejuru ya", "==": "bitari"}.get(comparison, "ukundi")

    if upper_threshold_value is not None:
        title_en = title_override.strip() if title_override else f"Will {sh_en} for {period} fall between {thr_str} and {upp_str}{unit_suffix}?"
        title_fr = f"{sh_fr} pour {period} sera-t-il compris entre {thr_str} et {upp_str}{unit_suffix} ?"
        title_rw = f"Ese {sh_rw} mu gihe cya {period} kizaba hagati ya {thr_str} na {upp_str}{unit_suffix}?"
        cond_yes_en = f"if {sh_en} ({period}) is between {thr_str} and {upp_str}{unit_suffix}"
        cond_yes_fr = f"si {sh_fr} ({period}) est entre {thr_str} et {upp_str}{unit_suffix}"
        cond_yes_rw = f"niba {sh_rw} ({period}) ari hagati ya {thr_str} na {upp_str}{unit_suffix}"
        cond_no_en = f"if {sh_en} ({period}) falls outside {thr_str}–{upp_str}{unit_suffix}"
        cond_no_fr = f"si {sh_fr} ({period}) est hors de {thr_str}–{upp_str}{unit_suffix}"
        cond_no_rw = f"niba {sh_rw} ({period}) kitari hagati ya {thr_str}–{upp_str}{unit_suffix}"
        rules_en = (
            f"YES if the official {source_label} reading for {series_code} in period {period} [{release_type}] "
            f"is {thr_str} <= reading < {upp_str}{unit_suffix}. NO otherwise. {footer_en}"
        )
        rules_fr = (
            f"OUI si le chiffre officiel ({source_label}) pour {series_code} sur la période {period} [{release_type}] "
            f"vérifie {thr_str} <= valeur < {upp_str}{unit_suffix}. NON dans le cas contraire. {footer_fr}"
        )
        rules_rw = (
            f"YEGO niba umubare wemewe wa {source_label} kuri {series_code} mu gihe cya {period} [{release_type}] "
            f"ari {thr_str} <= agaciro < {upp_str}{unit_suffix}. OYA mu bindi bihe. {footer_rw}"
        )
    else:
        title_en = title_override.strip() if title_override else f"Will {sh_en} for {period} be {comp_en} {thr_str}{unit_suffix}?"
        title_fr = f"{sh_fr} pour {period} sera-t-il {comp_fr} {thr_str}{unit_suffix} ?"
        title_rw = f"Ese {sh_rw} mu gihe cya {period} kizaba {comp_rw} {thr_str}{unit_suffix}?"
        cond_yes_en = f"if {sh_en} ({period}) is {comp_en} {thr_str}{unit_suffix}"
        cond_yes_fr = f"si {sh_fr} ({period}) est {comp_fr} {thr_str}{unit_suffix}"
        cond_yes_rw = f"niba {sh_rw} ({period}) ari {comp_rw} {thr_str}{unit_suffix}"
        cond_no_en = f"if {sh_en} ({period}) is {neg_en} {thr_str}{unit_suffix}"
        cond_no_fr = f"si {sh_fr} ({period}) est {neg_fr} {thr_str}{unit_suffix}"
        cond_no_rw = f"niba {sh_rw} ({period}) ari {neg_rw} {thr_str}{unit_suffix}"
        rules_en = (
            f"YES if the official {source_label} reading for {series_code} in period {period} [{release_type}] "
            f"is {comparison} {thr_str}{unit_suffix}. NO otherwise. {footer_en}"
        )
        rules_fr = (
            f"OUI si le chiffre officiel ({source_label}) pour {series_code} sur la période {period} [{release_type}] "
            f"est {comparison} {thr_str}{unit_suffix}. NON dans le cas contraire. {footer_fr}"
        )
        rules_rw = (
            f"YEGO niba umubare wemewe wa {source_label} kuri {series_code} mu gihe cya {period} [{release_type}] "
            f"ari {comparison} {thr_str}{unit_suffix}. OYA mu bindi bihe. {footer_rw}"
        )

    if mpc_label:
        lbl_map_fr = {"Cut": "Baisse", "Hold": "Maintien", "Hike": "Hausse"}
        lbl_map_rw = {"Cut": "Kugabanya", "Hold": "Kugumisha", "Hike": "Kongeza"}
        sl_en = f"{mpc_label} ({sl_en})"
        sl_fr = f"{lbl_map_fr.get(mpc_label, mpc_label)} ({sl_fr})"
        sl_rw = f"{lbl_map_rw.get(mpc_label, mpc_label)} ({sl_rw})"

    return {
        "title_en": title_en,
        "title_fr": title_fr,
        "title_rw": title_rw,
        "rules_en": rules_en,
        "rules_fr": rules_fr,
        "rules_rw": rules_rw,
        "short_label_en": sl_en,
        "short_label_fr": sl_fr,
        "short_label_rw": sl_rw,
        "yes_label_en": sl_en,
        "yes_label_fr": sl_fr,
        "yes_label_rw": sl_rw,
        "no_label_en": f"Not {sl_en}",
        "no_label_fr": f"Pas {sl_fr}",
        "no_label_rw": f"Atari {sl_rw}",
        "yes_condition_en": cond_yes_en,
        "yes_condition_fr": cond_yes_fr,
        "yes_condition_rw": cond_yes_rw,
        "no_condition_en": cond_no_en,
        "no_condition_fr": cond_no_fr,
        "no_condition_rw": cond_no_rw,
    }


def _strip_question_clause(title: str) -> str:
    clean = re.sub(r"\s*\?+\s*$", "", (title or "").strip())
    clean = re.sub(r"^(Will|Is|Are|Does|Did|Can|Who will|What will|Qui|Est-ce que|Ese|Ni nde|Ni iyihe)\s+", "", clean, flags=re.IGNORECASE)
    return clean.strip() or (title or "this outcome").strip()


def binary_market_wording(
    *,
    title_en: str,
    title_fr: str = "",
    title_rw: str = "",
    short_label_en: str = "",
    short_label_fr: str = "",
    short_label_rw: str = "",
    rules_en: str = "",
    rules_fr: str = "",
    rules_rw: str = "",
) -> dict[str, str]:
    """Derive complete EN/FR/RW outcome labels and win conditions for any binary/multi-outcome market."""
    t_en = (title_en or "").strip()
    t_fr = (title_fr or t_en).strip()
    t_rw = (title_rw or t_en).strip()
    sl_en = (short_label_en or "").strip()
    sl_fr = (short_label_fr or sl_en).strip()
    sl_rw = (short_label_rw or sl_en).strip()

    clause_en = _strip_question_clause(t_en)
    clause_fr = _strip_question_clause(t_fr)
    clause_rw = _strip_question_clause(t_rw)

    yes_en = sl_en or clause_en
    yes_fr = sl_fr or (f"{sl_en}" if sl_en else clause_fr)
    yes_rw = sl_rw or (f"{sl_en}" if sl_en else clause_rw)

    no_en = f"Not {sl_en}" if sl_en else f"Not {clause_en}"
    no_fr = f"Pas {yes_fr}"
    no_rw = f"Atari {yes_rw}"

    if len(yes_en) > 80:
        yes_en = yes_en[:77].rstrip() + "..."
    if len(yes_fr) > 80:
        yes_fr = yes_fr[:77].rstrip() + "..."
    if len(yes_rw) > 80:
        yes_rw = yes_rw[:77].rstrip() + "..."
    if len(no_en) > 80:
        no_en = no_en[:77].rstrip() + "..."
    if len(no_fr) > 80:
        no_fr = no_fr[:77].rstrip() + "..."
    if len(no_rw) > 80:
        no_rw = no_rw[:77].rstrip() + "..."

    yes_cond_en = f"if {clause_en}"
    yes_cond_fr = f"si {clause_fr}"
    yes_cond_rw = f"niba {clause_rw}"
    no_cond_en = f"if {clause_en} does not happen"
    no_cond_fr = f"si {clause_fr} ne se produit pas"
    no_cond_rw = f"niba {clause_rw} bitabaye"

    r_en = (rules_en or "").strip()
    r_fr = (rules_fr or "").strip() or (f"OUI {yes_cond_fr}. NON {no_cond_fr}. {r_en}".strip() if r_en else f"OUI {yes_cond_fr}. NON {no_cond_fr}.")
    r_rw = (rules_rw or "").strip() or (f"YEGO {yes_cond_rw}. OYA {no_cond_rw}. {r_en}".strip() if r_en else f"YEGO {yes_cond_rw}. OYA {no_cond_rw}.")

    return {
        "rules_en": r_en,
        "rules_fr": r_fr,
        "rules_rw": r_rw,
        "short_label_en": sl_en or yes_en[:48],
        "short_label_fr": sl_fr or yes_fr[:48],
        "short_label_rw": sl_rw or yes_rw[:48],
        "yes_label_en": yes_en,
        "yes_label_fr": yes_fr,
        "yes_label_rw": yes_rw,
        "no_label_en": no_en,
        "no_label_fr": no_fr,
        "no_label_rw": no_rw,
        "yes_condition_en": yes_cond_en[:230],
        "yes_condition_fr": yes_cond_fr[:230],
        "yes_condition_rw": yes_cond_rw[:230],
        "no_condition_en": no_cond_en[:230],
        "no_condition_fr": no_cond_fr[:230],
        "no_condition_rw": no_cond_rw[:230],
    }


def backfill_market_wording_dict(row: dict[str, Any], con=None) -> dict[str, str]:
    """Compute canonical wording & rules for an existing market row without assuming review."""
    title_en = (row.get("title_en") or row.get("title") or "").strip()
    title_fr = (row.get("title_fr") or title_en).strip()
    title_rw = (row.get("title_rw") or title_en).strip()
    rules_en = (row.get("rules_en") or row.get("rules") or "").strip()
    rules_fr = (row.get("rules_fr") or "").strip()
    rules_rw = (row.get("rules_rw") or "").strip()

    # Detect linked NBA/RPL game if possible
    if con is not None and row.get("id") is not None:
        g = con.execute(
            "SELECT g.sport, g.league, g.home_team_name, g.away_team_name, ml.outcome "
            "FROM market_links ml JOIN games g ON g.id=ml.entity_id "
            "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
            (row["id"],),
        ).fetchone()
        if g:
            home = (g["home_team_name"] or "").strip()
            away = (g["away_team_name"] or "").strip()
            if home and away:
                if g["sport"] == "basketball" and g["league"] == "national-basketball-association":
                    copy = nba_market_copy(home, away)
                    return copy
                if g["sport"] == "football":
                    return rpl_market_copy(
                        g["outcome"] or row.get("outcome_key") or "home",
                        home,
                        away,
                        row.get("source") or "FERWAFA / Rwanda Premier League",
                    )

    if rules_fr == rules_en:
        rules_fr = ""
    if rules_rw == rules_en:
        rules_rw = ""

    return {
        "title_en": title_en,
        "title_fr": title_fr,
        "title_rw": title_rw,
        **binary_market_wording(
            title_en=title_en,
            title_fr=title_fr,
            title_rw=title_rw,
            short_label_en=row.get("short_label_en") or "",
            short_label_fr=row.get("short_label_fr") or "",
            short_label_rw=row.get("short_label_rw") or "",
            rules_en=rules_en,
            rules_fr=rules_fr,
            rules_rw=rules_rw,
        ),
    }
