import asyncio
import weakref
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.coupon import Coupon, CouponRedemption

# === Concurrency Guards ===

_sqlite_write_locks: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock] = (
    weakref.WeakKeyDictionary()
)


def _get_sqlite_write_lock() -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    lock = _sqlite_write_locks.get(loop)
    if lock is None:
        lock = asyncio.Lock()
        _sqlite_write_locks[loop] = lock
    return lock


@asynccontextmanager
async def db_write_guard(db: AsyncSession) -> AsyncIterator[None]:
    """Serialize SQLite DB write phases so StaticPool rollbacks never abort sibling coroutines."""
    bind = getattr(db, "bind", None)
    if bind is None:
        try:
            bind = db.get_bind()
        except (AttributeError, SQLAlchemyError):
            bind = None
    is_sqlite = bind is not None and getattr(getattr(bind, "dialect", None), "name", "") == "sqlite"
    if is_sqlite:
        async with _get_sqlite_write_lock():
            yield
    else:
        yield


# === Datetime & Subscription Helpers ===


def ensure_utc(dt: datetime | None) -> datetime | None:
    """Normalize a naive or tz-aware datetime to UTC."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def parse_iso_datetime(value: str | None) -> datetime | None:
    """Parse an ISO-8601 timestamp string (with optional 'Z' suffix) to UTC datetime."""
    if not value or not isinstance(value, str):
        return None
    try:
        cleaned = value.strip()
        if cleaned.endswith("Z"):
            cleaned = cleaned[:-1] + "+00:00"
        return ensure_utc(datetime.fromisoformat(cleaned))
    except ValueError:
        return None


def extend_subscription_expiry(
    current_expiry: datetime | None,
    duration_days: int,
    now: datetime | None = None,
) -> datetime:
    """Extend a subscription expiry from max(now, current_expiry) if still active, else from now."""
    ref_now = ensure_utc(now) or datetime.now(timezone.utc)
    normalized_expiry = ensure_utc(current_expiry)
    base_time = (
        max(ref_now, normalized_expiry)
        if (normalized_expiry is not None and normalized_expiry > ref_now)
        else ref_now
    )
    return base_time + timedelta(days=duration_days)


# === Coupon Helpers ===

AUTO_SEED_COUPON_CODES = frozenset({"TESTFREE", "ADV_LAUNCH100"})


async def validate_or_seed_coupon(
    db: AsyncSession,
    raw_code: str,
    user_id: int,
    *,
    lock_for_update: bool = False,
    require_full_discount: bool = False,
    already_redeemed_detail: str = "You have already redeemed this coupon.",
    now: datetime | None = None,
) -> Coupon:
    """Lookup (and auto-seed default launch codes), validate status/expiry/limits, and check prior redemption."""
    clean_code = (raw_code or "").strip().upper()
    if not clean_code:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Coupon code cannot be empty.",
        )

    stmt = select(Coupon).where(func.upper(Coupon.code) == clean_code)
    if lock_for_update:
        stmt = stmt.with_for_update()
    coupon = (await db.execute(stmt)).scalar_one_or_none()

    if not coupon and clean_code in AUTO_SEED_COUPON_CODES:
        coupon = Coupon(
            code=clean_code,
            discount_percentage=100,
            duration_days=365,
            max_uses=None,
            times_used=0,
            is_active=True,
        )
        db.add(coupon)
        await db.commit()
        await db.refresh(coupon)

    if not coupon or not coupon.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or inactive coupon code.",
        )

    ref_now = ensure_utc(now) or datetime.now(timezone.utc)
    valid_until = ensure_utc(coupon.valid_until)
    if valid_until is not None and valid_until < ref_now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Coupon code has expired.",
        )

    if coupon.max_uses is not None and coupon.times_used >= coupon.max_uses:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Coupon code usage limit has been reached.",
        )

    if require_full_discount and coupon.discount_percentage < 100:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Coupon offers a partial discount ({coupon.discount_percentage}%). "
                "Please apply it during checkout instead of direct redemption."
            ),
        )

    stmt_red = select(CouponRedemption).where(
        CouponRedemption.coupon_id == coupon.id,
        CouponRedemption.user_id == user_id,
    )
    if (await db.execute(stmt_red)).scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=already_redeemed_detail,
        )

    return coupon
