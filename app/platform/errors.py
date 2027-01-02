"""Typed DomainError hierarchy shared across pure domain cores and application handlers."""
from __future__ import annotations


class DomainError(Exception):
    """Base error raised by pure domain calculations and entity invariant checks."""

    code: str = "domain_error"
    http_status: int = 400

    def __init__(self, message: str, *, code: str | None = None, http_status: int | None = None) -> None:
        super().__init__(message)
        if code is not None:
            self.code = code
        if http_status is not None:
            self.http_status = http_status


class ValidationError(DomainError):
    code = "invalid_request"
    http_status = 400


class StateTransitionError(DomainError, ValueError):
    """Raised on illegal lifecycle or 2A state transitions; preserves ValueError compatibility."""

    code = "invalid_state_transition"
    http_status = 409


class InsufficientBalanceError(DomainError):
    code = "insufficient_balance"
    http_status = 400


class RiskLimitError(DomainError):
    code = "risk_limit_exceeded"
    http_status = 403


class ConflictError(DomainError):
    code = "conflict"
    http_status = 409


class NotFoundError(DomainError):
    code = "not_found"
    http_status = 404
