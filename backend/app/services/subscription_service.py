from datetime import datetime, timedelta, timezone
from typing import Any

from app.models.settings import UserSettings
from app.models.user import User
from app.services.payment_utils import ensure_utc

# === Constants ===

TRIAL_PERIOD_DAYS = 7

ACTIVE_SUBSCRIPTION_TIERS = frozenset({
    "pro",
    "pro_monthly",
    "pro_annual",
    "monthly",
    "annual",
    "premium",
    "lifetime",
})

INACTIVE_SUBSCRIPTION_STATUSES = frozenset({
    "expired",
    "trial_expired",
    "revoked",
    "on_hold",
    "paused",
})


# === Helpers ===


def _compute_trial_state(user: User, now: datetime) -> tuple[bool, datetime, int, int]:
    """Return (is_trial_active, trial_ends_at, days_remaining, hours_remaining)."""
    created_at = ensure_utc(getattr(user, "created_at", None)) or now
    trial_ends_at = created_at + timedelta(days=TRIAL_PERIOD_DAYS)
    is_trial_active = now < trial_ends_at

    if not is_trial_active:
        return False, trial_ends_at, 0, 0

    remaining_delta = trial_ends_at - now
    trial_days_remaining = max(0, remaining_delta.days)
    trial_hours_remaining = max(0, int(remaining_delta.total_seconds() // 3600))
    return True, trial_ends_at, trial_days_remaining, trial_hours_remaining


def _has_active_subscription(
    tier: str,
    raw_status: str,
    expires_at: datetime | None,
    now: datetime,
) -> bool:
    """Determine whether a user's paid or coupon subscription is currently active."""
    return (
        tier in ACTIVE_SUBSCRIPTION_TIERS
        and raw_status not in INACTIVE_SUBSCRIPTION_STATUSES
        and (expires_at is None or expires_at > now)
    )


# === Subscription Status ===


def get_subscription_status(user: User, settings: UserSettings | None = None) -> dict[str, Any]:
    """Calculate subscription and 7-day trial status for a user.

    Handles naive vs aware datetimes safely, defaults missing created_at to now for test compatibility,
    and returns canonical status dictionary according to PROJECT.md interface contract.
    """
    now = datetime.now(timezone.utc)

    is_trial_active, trial_ends_at, trial_days_remaining, trial_hours_remaining = (
        _compute_trial_state(user, now)
    )

    tier = (getattr(settings, "subscription_tier", "free") or "free").strip().lower()
    raw_status = (getattr(settings, "subscription_status", None) or "").strip().lower()
    expires_at = ensure_utc(getattr(settings, "subscription_expires_at", None))

    has_active_sub = _has_active_subscription(tier, raw_status, expires_at, now)
    can_access = is_trial_active or has_active_sub

    if has_active_sub:
        resolved_tier = tier
        resolved_status = getattr(settings, "subscription_status", "active_paid") or "active_paid"
    elif is_trial_active:
        resolved_tier = "trial"
        resolved_status = "trial_active"
    else:
        resolved_tier = "expired"
        resolved_status = "trial_expired"

    return {
        "is_trial_active": is_trial_active,
        "trial_ends_at": trial_ends_at,
        "trial_days_remaining": trial_days_remaining,
        "trial_hours_remaining": trial_hours_remaining,
        "has_active_subscription": has_active_sub,
        "subscription_tier": resolved_tier,
        "subscription_status": resolved_status,
        "subscription_expires_at": expires_at,
        "can_access_premium": can_access,
    }
