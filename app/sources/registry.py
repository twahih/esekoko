"""Data-source connector registry contract."""

from typing import Any


REGISTRY = {
    "dummy": {
        "key": "dummy",
        "name": "Dummy source",
        "version": "1",
        "category": "other",
        "capabilities": ["observation"],
        "schema": [
            {"key": "label", "label": "Label", "type": "text", "required": True},
            {"key": "api_token", "label": "Demo secret", "type": "secret", "required": False},
        ],
        "secret_fields": ["api_token"],
        "attribution": {"text": "", "link": "", "required": False},
        "request_limits": {"requests_per_day": 1000, "burst": 10},
        "default_refresh_seconds": 3600,
    },
    "sportscore": {
        "key": "sportscore",
        "name": "SportScore Basketball",
        "version": "1",
        "category": "sports",
        "capabilities": ["fixtures", "live", "detail", "standings"],
        "schema": [
            {"key": "competition_slug", "label": "Competition slug", "type": "text",
             "required": True},
        ],
        "secret_fields": [],
        "attribution": {
            "text": "Powered by SportScore",
            "link": "https://sportscore.com/",
            "required": True,
        },
        "request_limits": {"requests_per_day": 1000, "burst": 10},
        "default_refresh_seconds": 21600,
    },
}


def registry() -> dict[str, dict[str, Any]]:
    return {key: {**value, "secret_fields": list(value["secret_fields"])}
            for key, value in REGISTRY.items()}


def normalize_config(key: str, config: dict[str, Any]) -> dict[str, Any]:
    definition = REGISTRY.get(key)
    if not definition:
        raise ValueError("Unknown data source type")
    normalized = {}
    for field in definition["schema"]:
        value = config.get(field["key"])
        if field.get("required") and (value is None or value == ""):
            raise ValueError(f"{field['label']} is required")
        normalized[field["key"]] = value
    return normalized
