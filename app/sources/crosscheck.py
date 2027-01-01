"""Deterministic market-rule evaluation and cross-source verification."""

from decimal import Decimal, InvalidOperation
from typing import Any


def _to_decimal(raw: Any) -> Decimal | None:
    if raw is None or isinstance(raw, bool):
        return None
    text = str(raw).strip().replace(",", "").rstrip("%")
    if not text:
        return None
    try:
        return Decimal(text)
    except InvalidOperation:
        return None


def evaluate_numeric_rule(
    observed_value: Any,
    comparison: str,
    threshold_value: Any,
    upper_threshold_value: Any = None,
) -> str:
    observed = _to_decimal(observed_value)
    threshold = _to_decimal(threshold_value)
    if observed is None or threshold is None:
        raise ValueError("Observed value and threshold must both be numeric")
    ops = {
        ">": lambda a, b: a > b,
        "gt": lambda a, b: a > b,
        ">=": lambda a, b: a >= b,
        "gte": lambda a, b: a >= b,
        "<": lambda a, b: a < b,
        "lt": lambda a, b: a < b,
        "<=": lambda a, b: a <= b,
        "lte": lambda a, b: a <= b,
        "==": lambda a, b: a == b,
        "eq": lambda a, b: a == b,
        "ne": lambda a, b: a != b,
    }
    if comparison in ops:
        return "yes" if ops[comparison](observed, threshold) else "no"
    range_ops = {
        "between_oc": lambda a, lo, hi: lo < a <= hi,
        "between_cc": lambda a, lo, hi: lo <= a <= hi,
        "between_co": lambda a, lo, hi: lo <= a < hi,
        "between_oo": lambda a, lo, hi: lo < a < hi,
    }
    if comparison in range_ops:
        upper = _to_decimal(upper_threshold_value)
        if upper is None or upper <= threshold:
            raise ValueError("Range comparison requires upper_threshold_value > threshold_value")
        return "yes" if range_ops[comparison](observed, threshold, upper) else "no"
    raise ValueError(f"Unsupported comparison operator: {comparison}")


def evaluate_cross_check(
    primary_value: Any,
    secondary_value: Any,
    *,
    tolerance: float = 0.0,
    primary_outcome: str | None = None,
    secondary_outcome: str | None = None,
) -> dict[str, Any]:
    if secondary_value is None or str(secondary_value).strip() == "":
        return {
            "cross_check_status": "unverified",
            "mismatch": False,
            "detail": "No secondary value recorded",
        }
    p_num = _to_decimal(primary_value)
    s_num = _to_decimal(secondary_value)
    tol = Decimal(str(tolerance))
    if p_num is not None and s_num is not None:
        diff = abs(p_num - s_num)
        matched = diff <= tol
        if primary_outcome and secondary_outcome:
            matched = matched and (primary_outcome == secondary_outcome)
        return {
            "cross_check_status": "matched" if matched else "mismatch",
            "mismatch": not matched,
            "detail": (
                f"Primary ({p_num}) vs secondary ({s_num}) difference={diff}"
                if not matched else "Primary and secondary sources agree"
            ),
        }

    p_str = str(primary_value).strip().lower()
    s_str = str(secondary_value).strip().lower()
    matched = (p_str == s_str)
    if primary_outcome and secondary_outcome:
        matched = matched and (primary_outcome == secondary_outcome)
    return {
        "cross_check_status": "matched" if matched else "mismatch",
        "mismatch": not matched,
        "detail": (
            f"Primary ({primary_value}) does not match secondary ({secondary_value})"
            if not matched else "Primary and secondary sources agree"
        ),
    }


def evaluate_observation_market(con, market_id: int, observation_row) -> dict[str, Any]:
    link = con.execute(
        "SELECT * FROM market_links WHERE market_id=? AND series_code=? ORDER BY id LIMIT 1",
        (market_id, observation_row["series_code"]),
    ).fetchone()
    if not link or not link["comparison"] or link["threshold_value"] is None:
        raise ValueError("Market has no threshold rule link for this observation series")
    expected_period = link["period"] if "period" in link.keys() else None
    if expected_period and observation_row["period"] != expected_period:
        raise ValueError(
            f"Observation period '{observation_row['period']}' does not match "
            f"market rule period '{expected_period}'"
        )
    expected_release = link["release_type"] or "first_published"
    if observation_row["release_type"] != expected_release:
        raise ValueError(
            f"Observation release_type '{observation_row['release_type']}' does not match "
            f"market rule '{expected_release}'"
        )
    upper_val = link["upper_threshold_value"] if "upper_threshold_value" in link.keys() else None
    outcome = evaluate_numeric_rule(
        observation_row["value"],
        link["comparison"],
        link["threshold_value"],
        upper_val,
    )
    return {
        "market_id": market_id,
        "series_code": observation_row["series_code"],
        "period": observation_row["period"],
        "observed_value": observation_row["value"],
        "comparison": link["comparison"],
        "threshold_value": link["threshold_value"],
        "upper_threshold_value": upper_val,
        "proposed_outcome": outcome,
    }
