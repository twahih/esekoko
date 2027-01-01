"""Benchmark evaluation for deterministic story clustering (`app/discovery_clustering.py`).

Measures precision, recall, F1, accuracy, and language-pair breakdowns over a
labelled EN/FR/RW + cross-lingual dataset WITHOUT modifying any clustering
thresholds in `app/discovery_clustering.py`.
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path
from typing import Any

from app import discovery_clustering

DATA_PATH = Path(__file__).resolve().parent / "data" / "clustering_eval_pairs.json"


def evaluate_clustering_dataset(pairs: list[dict[str, Any]]) -> dict[str, Any]:
    base_ts = 1_760_000_000.0
    tp = fp = tn = fn = 0
    false_positives: list[dict[str, Any]] = []
    false_negatives: list[dict[str, Any]] = []
    by_lang: dict[str, dict[str, int]] = defaultdict(lambda: {"total": 0, "correct": 0, "tp": 0, "fp": 0, "tn": 0, "fn": 0})

    for row in pairs:
        res = discovery_clustering.score_cluster_pair(
            title_a=row["title_a"],
            title_b=row["title_b"],
            category_a=row["category_a"],
            category_b=row["category_b"],
            published_a=base_ts,
            published_b=base_ts + float(row["hours_apart"]) * 3600.0,
            entities_a=set(row.get("entities_a") or ()),
            entities_b=set(row.get("entities_b") or ()),
        )
        pred = bool(res["matched"])
        truth = bool(row["should_group"])
        lp = str(row["lang_pair"])
        by_lang[lp]["total"] += 1

        if pred and truth:
            tp += 1
            by_lang[lp]["tp"] += 1
            by_lang[lp]["correct"] += 1
        elif pred and not truth:
            fp += 1
            by_lang[lp]["fp"] += 1
            false_positives.append({"id": row["id"], "lang_pair": lp, "score": res["score"], "jaccard": res["jaccard"], "note": row["note"]})
        elif not pred and truth:
            fn += 1
            by_lang[lp]["fn"] += 1
            false_negatives.append({"id": row["id"], "lang_pair": lp, "score": res["score"], "jaccard": res["jaccard"], "note": row["note"]})
        else:
            tn += 1
            by_lang[lp]["tn"] += 1
            by_lang[lp]["correct"] += 1

    total = len(pairs)
    accuracy = (tp + tn) / total if total else 0.0
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0

    lang_breakdown = {
        lp: {
            **counts,
            "accuracy": round(counts["correct"] / counts["total"], 4) if counts["total"] else 0.0,
        }
        for lp, counts in sorted(by_lang.items())
    }

    return {
        "total_pairs": total,
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
        "accuracy": round(accuracy, 4),
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "by_lang_pair": lang_breakdown,
        "false_positives": false_positives,
        "false_negatives": false_negatives,
    }


def test_clustering_benchmark_dataset_and_report():
    pairs = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    assert len(pairs) >= 24
    positives = [p for p in pairs if p["should_group"]]
    negatives = [p for p in pairs if not p["should_group"]]
    assert len(positives) >= 10
    assert len(negatives) >= 10

    lang_pairs = {p["lang_pair"] for p in pairs}
    assert {"en-en", "fr-fr", "rw-rw", "en-fr", "en-rw", "fr-rw"}.issubset(lang_pairs)

    report = evaluate_clustering_dataset(pairs)
    print("\n=== CLUSTERING BENCHMARK REPORT ===")
    print(json.dumps(report, indent=2))

    # Sanity invariants: deterministic metrics compute cleanly without modifying engine thresholds
    assert report["total_pairs"] == len(pairs)
    assert 0.0 <= report["accuracy"] <= 1.0
    assert 0.0 <= report["precision"] <= 1.0
    assert 0.0 <= report["recall"] <= 1.0
    assert 0.0 <= report["f1"] <= 1.0
