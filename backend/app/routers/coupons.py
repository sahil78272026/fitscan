import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.coupon import Coupon, CouponRedemption
from app.models.user import User
from app.services.meal_service import get_or_create_settings
from app.services.payment_utils import extend_subscription_expiry, validate_or_seed_coupon

logger = logging.getLogger("corecontrol.coupons")

ADMIN_COUPON_EMAILS = frozenset({"sahil.garg78272026@gmail.com"})


async def require_coupon_admin(
    current_user: User = Depends(get_current_user),
) -> User:
    """Restrict coupon management endpoints to authorized admin accounts."""
    email = (current_user.email or "").strip().lower()
    if email not in ADMIN_COUPON_EMAILS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required to manage coupons.",
        )
    return current_user

router = APIRouter(prefix="/api/coupons", tags=["coupons"])


# === Schemas ===


class CouponValidateRequest(BaseModel):
    code: str
    plan_type: str | None = "annual"


class CouponValidateResponse(BaseModel):
    valid: bool
    is_valid: bool = True
    code: str
    discount_percentage: int
    duration_days: int
    is_free_access: bool
    description: str | None = None


class CouponRedeemRequest(BaseModel):
    code: str
    plan_type: str | None = "annual"


class CouponRedeemResponse(BaseModel):
    success: bool
    message: str
    subscription_tier: str
    subscription_status: str
    subscription_expires_at: datetime | None = None
    is_free_grant: bool


class CouponCreateRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=50)
    description: str | None = Field(None, max_length=255)
    discount_percentage: int = Field(default=100, ge=1, le=100)
    duration_days: int = Field(default=365, ge=1, le=3650)
    max_uses: int | None = Field(None, ge=1)
    valid_until: datetime | None = None
    is_active: bool = True


class CouponResponse(BaseModel):
    id: int
    code: str
    description: str | None = None
    discount_percentage: int
    duration_days: int
    max_uses: int | None = None
    times_used: int
    valid_from: datetime
    valid_until: datetime | None = None
    is_active: bool
    created_at: datetime


# === Helpers ===


async def _grant_free_coupon_subscription(
    db: AsyncSession,
    user_id: int,
    coupon: Coupon,
    now: datetime,
) -> datetime:
    """Record coupon redemption and activate 100%-discounted Pro access on UserSettings."""
    coupon.times_used += 1
    db.add(
        CouponRedemption(
            coupon_id=coupon.id,
            user_id=user_id,
            discount_applied=coupon.discount_percentage,
            redeemed_at=now,
        )
    )

    settings = await get_or_create_settings(db, user_id)
    new_expiry = extend_subscription_expiry(
        settings.subscription_expires_at,
        coupon.duration_days,
        now,
    )
    settings.subscription_tier = "pro"
    settings.subscription_status = "active_coupon"
    settings.subscription_expires_at = new_expiry
    await db.commit()
    return new_expiry


# === Routes ===


@router.post("/validate", response_model=CouponValidateResponse)
async def validate_coupon(
    payload: CouponValidateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CouponValidateResponse:
    """Validates coupon code existence, active status, expiration, usage limits,

    and ensures the authenticated user has not already redeemed it.
    """
    coupon = await validate_or_seed_coupon(db, payload.code, current_user.id)
    return CouponValidateResponse(
        valid=True,
        code=coupon.code,
        discount_percentage=coupon.discount_percentage,
        duration_days=coupon.duration_days,
        is_free_access=coupon.discount_percentage == 100,
        description=coupon.description,
    )


@router.post("/redeem", response_model=CouponRedeemResponse)
async def redeem_coupon(
    payload: CouponRedeemRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CouponRedeemResponse:
    """Redeems a coupon code with pessimistic row locking.

    If discount_percentage == 100, immediately updates UserSettings:
      - subscription_tier = 'pro'
      - subscription_status = 'active_coupon'
      - subscription_expires_at = now + timedelta(days=coupon.duration_days)
    without payment gateway interaction.
    """
    now = datetime.now(timezone.utc)
    coupon = await validate_or_seed_coupon(
        db,
        payload.code,
        current_user.id,
        lock_for_update=True,
        require_full_discount=True,
        already_redeemed_detail="Coupon already redeemed.",
        now=now,
    )
    new_expiry = await _grant_free_coupon_subscription(db, current_user.id, coupon, now)

    logger.info(
        f"User {current_user.id} unlocked 100% Pro via coupon {coupon.code} until {new_expiry.isoformat()}"
    )
    return CouponRedeemResponse(
        success=True,
        message="Coupon redeemed successfully! Pro subscription activated.",
        subscription_tier="pro",
        subscription_status="active_coupon",
        subscription_expires_at=new_expiry,
        is_free_grant=True,
    )


@router.post("/create", response_model=CouponResponse, status_code=status.HTTP_201_CREATED)
async def create_coupon(
    payload: CouponCreateRequest,
    current_user: User = Depends(require_coupon_admin),
    db: AsyncSession = Depends(get_db),
) -> Coupon:
    """Creates a new dynamic coupon code."""
    clean_code = payload.code.strip().upper()

    stmt = select(Coupon).where(func.upper(Coupon.code) == clean_code)
    existing = (await db.execute(stmt)).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Coupon code '{clean_code}' already exists.",
        )

    coupon = Coupon(
        code=clean_code,
        description=payload.description,
        discount_percentage=payload.discount_percentage,
        duration_days=payload.duration_days,
        max_uses=payload.max_uses,
        times_used=0,
        valid_until=payload.valid_until,
        is_active=payload.is_active,
    )
    db.add(coupon)
    await db.commit()
    await db.refresh(coupon)

    logger.info(f"Created coupon {coupon.code} ({coupon.discount_percentage}% off, {coupon.duration_days} days)")
    return coupon


@router.get("", response_model=list[CouponResponse])
async def list_coupons(
    current_user: User = Depends(require_coupon_admin),
    db: AsyncSession = Depends(get_db),
) -> list[Coupon]:
    """Lists all coupons."""
    stmt = select(Coupon).order_by(Coupon.created_at.desc())
    result = await db.execute(stmt)
    return list(result.scalars().all())


@router.post("/{coupon_id}/cancel", response_model=CouponResponse)
async def cancel_coupon(
    coupon_id: int,
    current_user: User = Depends(require_coupon_admin),
    db: AsyncSession = Depends(get_db),
) -> Coupon:
    """Deactivates (cancels) a coupon so it can no longer be redeemed."""
    stmt = select(Coupon).where(Coupon.id == coupon_id)
    coupon = (await db.execute(stmt)).scalar_one_or_none()
    if not coupon:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Coupon not found.",
        )
    coupon.is_active = False
    await db.commit()
    await db.refresh(coupon)
    logger.info(f"Admin {current_user.email} cancelled coupon {coupon.code} (id={coupon.id})")
    return coupon
