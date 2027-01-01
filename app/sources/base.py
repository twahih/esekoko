"""Source adapter protocol and normalized return contracts."""

from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass(frozen=True)
class AdapterFetchResult:
    records: list[dict[str, Any]] = field(default_factory=list)
    observations: list[dict[str, Any]] = field(default_factory=list)
    raw_payloads: list[dict[str, Any]] = field(default_factory=list)
    requests_used: int = 0
    records_changed: int = 0
    http_status: int | None = None
    metadata: dict[str, Any] = field(default_factory=dict)


class SourceAdapter(Protocol):
    key: str

    def test_connection(self, config: dict[str, Any]) -> dict[str, Any]:
        ...

    def sync(self, con, source_row, config: dict[str, Any]) -> AdapterFetchResult:
        ...
