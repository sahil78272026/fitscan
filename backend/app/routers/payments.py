import base64
import hmac
import json
import uuid
import logging
import asyncio
import weakref
from contextlib import asynccontextmanager
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Header, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database import get_db
from app.models.user import User
from app.models.payment import PaymentOrder
from app.models.google_play import GooglePlayPurchase, GooglePlayRtdnEvent
from app.models.revenuecat import RevenueCatWebhookEvent
from app.models.settings import UserSettings
from app.models.coupon import Coupon, CouponRedemption
from app.middleware.auth import get_current_user
from app.services.razorpay_service import razorpay_service
from app.services.google_play_service import (
    google_play_service,
    extract_subscription_details,
    GooglePlayApiError,
    ACTIVE_SUBSCRIPTION_STATES,
)
from app.services.meal_service import get_or_create_settings

logger = logging.getLogger("corecontrol.payments")

router = APIRouter(prefix="/api/payments", tags=["payments"])
settings = get_settings()

PLANS: Dict[str, Dict[str, Any]] = {
    "pro_monthly": {
        "id": "pro_monthly",
        "name": "Monthly Pro",
        "amount_rupees": 149,
        "amount_paise": 14900,
        "currency": "INR",
        "duration_days": 30,
        "description": "Full access to AI food scanner, personalized meal plans, and macro tracking.",
    },
    "pro_annual": {
        "id": "pro_annual",
        "name": "Annual Pro",
        "amount_rupees": 999,
        "amount_paise": 99900,
        "currency": "INR",
        "duration_days": 365,
        "description": "Best value: Full access for an entire year with priority AI scan processing.",
    },
    # Backward compatibility aliases for mobile / clients using "monthly" / "annual"
    "monthly": {
        "id": "pro_monthly",
        "name": "Monthly Pro",
        "amount_rupees": 149,
        "amount_paise": 14900,
        "currency": "INR",
        "duration_days": 30,
        "description": "Full access to AI food scanner, personalized meal plans, and macro tracking.",
    },
    "annual": {
        "id": "pro_annual",
        "name": "Annual Pro",
        "amount_rupees": 999,
        "amount_paise": 99900,
        "currency": "INR",
        "duration_days": 365,
        "description": "Best value: Full access for an entire year with priority AI scan processing.",
    },
}


# ============================================================================
# Schemas
# ============================================================================

class PlanInfo(BaseModel):
    id: str
    name: str
    amount_rupees: int
    amount_paise: int
    currency: str
    duration_days: int
    description: str


class PlansResponse(BaseModel):
    plans: List[PlanInfo]


class CreateOrderRequest(BaseModel):
    plan_id: str
    coupon_code: Optional[str] = None


class CreateOrderResponse(BaseModel):
    order_id: str
    razorpay_order_id: str
    amount: int  # in paise
    amount_rupees: int
    currency: str
    key_id: str
    plan_id: str


class VerifyPaymentRequest(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


class VerifyPaymentResponse(BaseModel):
    success: bool
    message: str
    subscription_tier: str
    subscription_status: str
    subscription_expires_at: Optional[datetime] = None


# ============================================================================
# Endpoints
# ============================================================================

CANONICAL_PLAN_IDS = ("pro_monthly", "pro_annual")


@router.get("/plans", response_model=PlansResponse)
async def get_subscription_plans():
    """Returns canonical subscription plans without duplicates (Monthly Rs. 149, Annual Rs. 999)."""
    canonical_plans = [PlanInfo(**PLANS[pid]) for pid in CANONICAL_PLAN_IDS if pid in PLANS]
    return PlansResponse(plans=canonical_plans)


@router.post("/razorpay/create-order", response_model=CreateOrderResponse)
async def create_razorpay_order(
    payload: CreateOrderRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Creates a local PaymentOrder record and initiates an order with Razorpay

    (or returns a mock order when mock mode is enabled).
    """
    plan = PLANS.get(payload.plan_id)
    if not plan:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid subscription plan '{payload.plan_id}'. Available plans: {list(PLANS.keys())}",
        )

    base_rupees = plan["amount_rupees"]
    discount_amount = 0
    clean_coupon_code = None

    # Handle optional discount coupon
    if payload.coupon_code:
        clean_coupon_code = payload.coupon_code.strip().upper()
        stmt = select(Coupon).where(func.upper(Coupon.code) == clean_coupon_code)
        coupon = (await db.execute(stmt)).scalar_one_or_none()

        if not coupon and clean_coupon_code in ("TESTFREE", "ADV_LAUNCH100"):
            coupon = Coupon(
                code=clean_coupon_code,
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

        now = datetime.now(timezone.utc)
        if coupon.valid_until:
            vu = coupon.valid_until
            if vu.tzinfo is None:
                vu = vu.replace(tzinfo=timezone.utc)
            if vu < now:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Coupon code has expired.",
                )

        if coupon.max_uses is not None and coupon.times_used >= coupon.max_uses:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Coupon code usage limit has been reached.",
            )

        # Check if already redeemed
        stmt_red = select(CouponRedemption).where(
            CouponRedemption.coupon_id == coupon.id,
            CouponRedemption.user_id == current_user.id,
        )
        if (await db.execute(stmt_red)).scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You have already redeemed this coupon.",
            )

        # Calculate discount
        discount_amount = int(base_rupees * (coupon.discount_percentage / 100.0))

    final_rupees = max(0, base_rupees - discount_amount)
    order_id = f"po_{uuid.uuid4().hex[:12]}"

    # Create PaymentOrder in database
    payment_order = PaymentOrder(
        order_id=order_id,
        user_id=current_user.id,
        plan_id=payload.plan_id,
        amount_rupees=final_rupees,
        currency="INR",
        status="CREATED",
        coupon_code=clean_coupon_code,
        discount_amount=discount_amount,
    )
    db.add(payment_order)
    await db.flush()

    # Create order via Razorpay service (async offload)
    try:
        rzp_order = await asyncio.to_thread(
            razorpay_service.create_order,
            amount_in_rupees=final_rupees,
            receipt_id=order_id,
        )
    except Exception as e:
        logger.error(f"Failed to create Razorpay order: {e}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Payment gateway error: {str(e)}",
        )

    razorpay_order_id = rzp_order.get("id")
    payment_order.razorpay_order_id = razorpay_order_id
    await db.commit()

    key_id = settings.RAZORPAY_KEY_ID or "rzp_test_replace_with_your_key_id"

    return CreateOrderResponse(
        order_id=order_id,
        razorpay_order_id=razorpay_order_id,
        amount=final_rupees * 100,
        amount_rupees=final_rupees,
        currency="INR",
        key_id=key_id,
        plan_id=payload.plan_id,
    )


@router.get("/razorpay/order/{order_id}")
async def get_razorpay_order_status(
    order_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Fetches order details from Razorpay via async thread pool."""
    stmt = select(PaymentOrder).where(PaymentOrder.order_id == order_id)
    payment_order = (await db.execute(stmt)).scalar_one_or_none()
    if not payment_order or payment_order.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payment order not found.",
        )
    if not payment_order.razorpay_order_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No Razorpay order ID associated.",
        )
    try:
        return await asyncio.to_thread(razorpay_service.fetch_order, payment_order.razorpay_order_id)
    except Exception as e:
        logger.error(f"Failed to fetch Razorpay order: {e}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Payment gateway error: {str(e)}",
        )


async def _record_order_coupon_redemption(
    db: AsyncSession,
    user_id: int,
    coupon_code: Optional[str],
    now: datetime,
) -> None:
    """Safely increments times_used and records CouponRedemption if coupon was used for order."""
    if not coupon_code:
        return
    stmt_coupon = (
        select(Coupon)
        .where(func.upper(Coupon.code) == coupon_code.upper())
        .with_for_update()
    )
    c = (await db.execute(stmt_coupon)).scalar_one_or_none()
    if c:
        stmt_red = select(CouponRedemption).where(
            CouponRedemption.coupon_id == c.id,
            CouponRedemption.user_id == user_id,
        )
        existing_red = (await db.execute(stmt_red)).scalar_one_or_none()
        if not existing_red:
            c.times_used += 1
            redemption = CouponRedemption(
                coupon_id=c.id,
                user_id=user_id,
                discount_applied=c.discount_percentage,
                redeemed_at=now,
            )
            db.add(redemption)


@router.post("/razorpay/verify-payment", response_model=VerifyPaymentResponse)
async def verify_razorpay_payment(
    payload: VerifyPaymentRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Verifies HMAC signature, locks PaymentOrder row, and idempotently activates
    Pro subscription.
    """
    # 1. Cryptographic HMAC signature check
    is_valid = razorpay_service.verify_payment_signature(
        order_id=payload.razorpay_order_id,
        payment_id=payload.razorpay_payment_id,
        signature=payload.razorpay_signature,
    )
    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid payment signature.",
        )

    # 2. Lock PaymentOrder row
    stmt = (
        select(PaymentOrder)
        .where(PaymentOrder.razorpay_order_id == payload.razorpay_order_id)
        .with_for_update()
    )
    result = await db.execute(stmt)
    payment_order = result.scalar_one_or_none()

    if not payment_order:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Payment order not found.",
        )

    if payment_order.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Order does not belong to user.",
        )

    user_settings = await get_or_create_settings(db, payment_order.user_id)
    now = datetime.now(timezone.utc)

    # 3. Idempotent activation
    if payment_order.status == "PAID":
        logger.info(f"Payment order {payment_order.order_id} already marked PAID. Idempotent return.")
        return VerifyPaymentResponse(
            success=True,
            message="Payment already verified. Pro subscription active.",
            subscription_tier=user_settings.subscription_tier or "pro",
            subscription_status=user_settings.subscription_status or "active_paid",
            subscription_expires_at=user_settings.subscription_expires_at,
        )

    payment_order.status = "PAID"
    payment_order.razorpay_payment_id = payload.razorpay_payment_id
    payment_order.razorpay_signature = payload.razorpay_signature

    # Redeem coupon if attached
    await _record_order_coupon_redemption(db, payment_order.user_id, payment_order.coupon_code, now)

    # Calculate plan duration & extend subscription
    plan_info = PLANS.get(payment_order.plan_id, PLANS["monthly"])
    duration_days = plan_info["duration_days"]

    current_expiry = user_settings.subscription_expires_at
    if current_expiry and current_expiry.tzinfo is None:
        current_expiry = current_expiry.replace(tzinfo=timezone.utc)

    base_time = max(now, current_expiry) if (current_expiry and current_expiry > now) else now
    new_expiry = base_time + timedelta(days=duration_days)

    user_settings.subscription_tier = "pro"
    user_settings.subscription_status = "active_paid"
    user_settings.subscription_expires_at = new_expiry

    await db.commit()

    logger.info(
        f"Payment verified: order={payment_order.order_id}, user={payment_order.user_id}, plan={payment_order.plan_id}, expiry={new_expiry.isoformat()}"
    )

    return VerifyPaymentResponse(
        success=True,
        message="Payment verified successfully. Pro subscription activated.",
        subscription_tier="pro",
        subscription_status="active_paid",
        subscription_expires_at=new_expiry,
    )


@router.post("/razorpay/webhook")
async def razorpay_webhook(
    request: Request,
    x_razorpay_signature: Optional[str] = Header(None, alias="X-Razorpay-Signature"),
    db: AsyncSession = Depends(get_db),
):
    """Webhook listener for asynchronous Razorpay events (e.g. payment.captured)."""
    body = await request.body()

    if not x_razorpay_signature:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing X-Razorpay-Signature header.",
        )

    # Verify signature
    is_valid = razorpay_service.verify_webhook_signature(
        body=body,
        signature=x_razorpay_signature,
    )
    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid webhook signature.",
        )

    try:
        data = await request.json()
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Malformed JSON payload.",
        )

    event = data.get("event")
    logger.info(f"Received Razorpay webhook event: {event}")

    if event in ("payment.captured", "order.paid"):
        payload_dict = data.get("payload") or {}
        payment_dict = (payload_dict.get("payment") or {}).get("entity") or {}
        order_dict = (payload_dict.get("order") or {}).get("entity") or {}
        razorpay_order_id = payment_dict.get("order_id") or order_dict.get("id")
        razorpay_payment_id = payment_dict.get("id")

        if razorpay_order_id:
            stmt = (
                select(PaymentOrder)
                .where(PaymentOrder.razorpay_order_id == razorpay_order_id)
                .with_for_update()
            )
            order = (await db.execute(stmt)).scalar_one_or_none()

            if order and order.status != "PAID":
                now = datetime.now(timezone.utc)
                order.status = "PAID"
                order.razorpay_payment_id = razorpay_payment_id

                # Redeem coupon if attached
                await _record_order_coupon_redemption(db, order.user_id, order.coupon_code, now)

                user_settings = await get_or_create_settings(db, order.user_id)
                plan_info = PLANS.get(order.plan_id, PLANS["monthly"])
                duration_days = plan_info["duration_days"]

                current_expiry = user_settings.subscription_expires_at
                if current_expiry and current_expiry.tzinfo is None:
                    current_expiry = current_expiry.replace(tzinfo=timezone.utc)

                base_time = max(now, current_expiry) if (current_expiry and current_expiry > now) else now
                new_expiry = base_time + timedelta(days=duration_days)

                user_settings.subscription_tier = "pro"
                user_settings.subscription_status = "active_paid"
                user_settings.subscription_expires_at = new_expiry

                await db.commit()
                logger.info(f"Webhook reconciled order {order.order_id} to PAID")

    return {"status": "success"}


# ============================================================================
# Google Play Billing (Direct Androidpublisher v3 + Cloud Pub/Sub RTDN)
# ============================================================================

ALLOWED_GOOGLE_PLAY_PRODUCT_IDS = frozenset(PLANS.keys())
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
async def _db_write_guard(db: AsyncSession):
    """Serialize SQLite DB-only phases so StaticPool rollback never aborts sibling coroutines.

    On PostgreSQL, each AsyncSession uses an isolated connection, so this is a no-op and
    concurrent IntegrityError + rollback() + SELECT ... FOR UPDATE runs natively.
    """
    bind = getattr(db, "bind", None)
    if bind is None:
        try:
            bind = db.get_bind()
        except Exception:
            bind = None
    is_sqlite = bind is not None and getattr(getattr(bind, "dialect", None), "name", "") == "sqlite"
    if is_sqlite:
        async with _get_sqlite_write_lock():
            yield
    else:
        yield


class GooglePlayVerifyRequest(BaseModel):
    product_id: str = Field(..., min_length=1, max_length=100)
    purchase_token: str = Field(..., min_length=4, max_length=512)
    base_plan_id: Optional[str] = Field(None, max_length=100)
    order_id: Optional[str] = Field(None, max_length=150)

    @field_validator("product_id", mode="before")
    @classmethod
    def validate_product_id(cls, v: Any) -> str:
        if not isinstance(v, str):
            raise ValueError("product_id must be a string")
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("product_id must not be empty or whitespace")
        if cleaned not in ALLOWED_GOOGLE_PLAY_PRODUCT_IDS:
            raise ValueError(f"Unsupported product_id '{cleaned}'.")
        return cleaned

    @field_validator("purchase_token", mode="before")
    @classmethod
    def validate_purchase_token(cls, v: Any) -> str:
        if not isinstance(v, str):
            raise ValueError("purchase_token must be a string")
        cleaned = v.strip()
        if len(cleaned) < 4 or len(cleaned) > 512:
            raise ValueError("purchase_token must be between 4 and 512 non-whitespace characters")
        return cleaned

    @field_validator("base_plan_id", "order_id", mode="before")
    @classmethod
    def strip_optional_fields(cls, v: Any) -> Optional[str]:
        if v is None:
            return None
        if not isinstance(v, str):
            raise ValueError("Expected string")
        cleaned = v.strip()
        return cleaned or None


class GooglePlayVerifyResponse(BaseModel):
    success: bool
    message: str
    product_id: str
    subscription_state: str
    subscription_tier: str
    subscription_status: str
    subscription_expires_at: Optional[datetime] = None


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _build_purchase_row(
    user_id: int,
    token: str,
    details: Dict[str, Any],
    payload: GooglePlayVerifyRequest,
    v2_data: Dict[str, Any],
) -> GooglePlayPurchase:
    return GooglePlayPurchase(
        user_id=user_id,
        product_id=details["product_id"],
        base_plan_id=payload.base_plan_id or details.get("base_plan_id"),
        purchase_token=token,
        order_id=details.get("order_id") or payload.order_id,
        linked_purchase_token=details.get("linked_purchase_token"),
        status=details["subscription_state"],
        auto_renewing=details["auto_renewing"],
        acknowledged=bool(details["acknowledged"]),
        expiry_time=details["expiry_time"],
        raw_payload=json.dumps(v2_data),
    )


def _update_purchase_row(
    purchase_row: GooglePlayPurchase,
    details: Dict[str, Any],
    payload: GooglePlayVerifyRequest,
    v2_data: Dict[str, Any],
) -> None:
    expiry_to_set = details["expiry_time"]
    if v2_data.get("mock") and purchase_row.expiry_time is not None and expiry_to_set is not None:
        existing_exp_utc = _ensure_utc(purchase_row.expiry_time)
        new_exp_utc = _ensure_utc(expiry_to_set)
        if (
            existing_exp_utc is not None
            and new_exp_utc is not None
            and purchase_row.product_id == details["product_id"]
            and purchase_row.status == details["subscription_state"]
            and abs((new_exp_utc - existing_exp_utc).total_seconds()) < 60
        ):
            expiry_to_set = existing_exp_utc

    purchase_row.product_id = details["product_id"]
    purchase_row.base_plan_id = payload.base_plan_id or details.get("base_plan_id") or purchase_row.base_plan_id
    purchase_row.order_id = details.get("order_id") or payload.order_id or purchase_row.order_id
    purchase_row.linked_purchase_token = details.get("linked_purchase_token") or purchase_row.linked_purchase_token
    purchase_row.status = details["subscription_state"]
    purchase_row.auto_renewing = details["auto_renewing"]
    purchase_row.acknowledged = bool(purchase_row.acknowledged or details["acknowledged"])
    purchase_row.expiry_time = expiry_to_set
    purchase_row.raw_payload = json.dumps(v2_data)


async def _reconcile_user_entitlement(
    db: AsyncSession,
    user_settings: UserSettings,
    prior_play_expiry: Optional[datetime] = None,
) -> None:
    """Reconcile UserSettings entitlement across all Play purchases, active coupons, and Razorpay."""
    now = datetime.now(timezone.utc)

    play_rows = (
        await db.execute(
            select(GooglePlayPurchase).where(GooglePlayPurchase.user_id == user_settings.user_id)
        )
    ).scalars().all()

    active_rows: List[GooglePlayPurchase] = []
    max_any_play_expiry: Optional[datetime] = _ensure_utc(prior_play_expiry)
    for row in play_rows:
        exp = _ensure_utc(row.expiry_time)
        if exp is not None and (max_any_play_expiry is None or exp > max_any_play_expiry):
            max_any_play_expiry = exp
        if row.status in ACTIVE_SUBSCRIPTION_STATES and exp is not None and exp > now:
            active_rows.append(row)

    best_play_row: Optional[GooglePlayPurchase] = None
    max_play_expiry: Optional[datetime] = None
    if active_rows:
        best_play_row = max(
            active_rows,
            key=lambda r: (
                _ensure_utc(r.expiry_time) or datetime.min.replace(tzinfo=timezone.utc),
                0 if r.status == "SUBSCRIPTION_STATE_CANCELED" else 1,
            ),
        )
        max_play_expiry = _ensure_utc(best_play_row.expiry_time)

    paid_orders = (
        await db.execute(
            select(PaymentOrder).where(
                PaymentOrder.user_id == user_settings.user_id,
                PaymentOrder.status == "PAID",
            )
        )
    ).scalars().all()

    max_razorpay_expiry: Optional[datetime] = None
    for order in paid_orders:
        created = _ensure_utc(order.created_at)
        if created is None:
            continue
        plan_days = PLANS.get(order.plan_id, PLANS["monthly"])["duration_days"]
        order_exp = created + timedelta(days=plan_days)
        if order_exp > now and (max_razorpay_expiry is None or order_exp > max_razorpay_expiry):
            max_razorpay_expiry = order_exp

    existing_tier = (user_settings.subscription_tier or "free").lower()
    existing_status = (user_settings.subscription_status or "").lower()
    existing_exp = _ensure_utc(user_settings.subscription_expires_at)

    has_active_coupon = (
        existing_tier in ("pro", "premium", "lifetime")
        and existing_status == "active_coupon"
        and (existing_exp is None or existing_exp > now)
    )
    has_seeded_non_play_paid = (existing_tier == "lifetime") or (
        existing_tier in ("pro", "premium")
        and existing_status == "active_paid"
        and (existing_exp is None or existing_exp > now)
        and (max_any_play_expiry is None or existing_exp > max_any_play_expiry)
    )
    has_active_non_play_paid = has_seeded_non_play_paid or (max_razorpay_expiry is not None)

    non_play_exp: Optional[datetime] = None
    if existing_tier == "lifetime":
        non_play_exp = None
    elif has_active_coupon:
        non_play_exp = existing_exp
    elif has_seeded_non_play_paid:
        non_play_exp = existing_exp
    elif max_razorpay_expiry is not None:
        non_play_exp = max_razorpay_expiry

    if best_play_row is not None:
        if (has_active_coupon or has_active_non_play_paid) and (
            non_play_exp is None or (max_play_expiry is not None and non_play_exp > max_play_expiry)
        ):
            if has_active_coupon:
                user_settings.subscription_tier = existing_tier if existing_tier in ("pro", "premium", "lifetime") else "pro"
                user_settings.subscription_status = "active_coupon"
            else:
                user_settings.subscription_tier = existing_tier if existing_tier in ("pro", "premium", "lifetime") else "pro"
                user_settings.subscription_status = "active_paid"
            user_settings.subscription_expires_at = non_play_exp
        else:
            user_settings.subscription_tier = "pro"
            user_settings.subscription_status = (
                "canceled_grace"
                if best_play_row.status == "SUBSCRIPTION_STATE_CANCELED"
                else "active_paid"
            )
            user_settings.subscription_expires_at = max_play_expiry
    else:
        if has_active_coupon:
            user_settings.subscription_tier = existing_tier if existing_tier in ("pro", "premium", "lifetime") else "pro"
            user_settings.subscription_status = "active_coupon"
            user_settings.subscription_expires_at = non_play_exp
        elif has_active_non_play_paid:
            user_settings.subscription_tier = existing_tier if existing_tier in ("pro", "premium", "lifetime") else "pro"
            user_settings.subscription_status = "active_paid"
            user_settings.subscription_expires_at = non_play_exp
        else:
            user_settings.subscription_tier = "free"
            user_settings.subscription_status = "expired"
            user_settings.subscription_expires_at = (
                max_any_play_expiry if max_any_play_expiry is not None else existing_exp
            )


@router.post("/google-play/verify", response_model=GooglePlayVerifyResponse)
async def verify_google_play_purchase(
    payload: GooglePlayVerifyRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Verify a Google Play subscription purchase token, acknowledge it, and activate Pro."""
    token = payload.purchase_token
    product_id = payload.product_id
    user_id = current_user.id

    # Phase A: Fast ownership pre-check; end read transaction before external HTTP
    async with _db_write_guard(db):
        existing = (
            await db.execute(
                select(GooglePlayPurchase).where(GooglePlayPurchase.purchase_token == token)
            )
        ).scalar_one_or_none()
        if existing is not None and existing.user_id != user_id:
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This Google Play purchase is already linked to another account.",
            )
        existing_owned_by_user = existing is not None
        already_acknowledged_in_db = bool(existing and existing.acknowledged)
        await db.rollback()

    # Phase B: External Google Play API calls (zero DB locks held)
    try:
        v2_data = await google_play_service.verify_subscription(
            purchase_token=token,
            product_id=product_id,
        )
    except ValueError as err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(err))
    except Exception as err:
        logger.error("Google Play verification error: %s", err)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to verify purchase with Google Play.",
        )

    details = extract_subscription_details(v2_data, fallback_product_id=product_id)

    if not details["is_active"]:
        if existing_owned_by_user:
            async with _db_write_guard(db):
                user_settings = await get_or_create_settings(db, user_id)
                purchase_row = (
                    await db.execute(
                        select(GooglePlayPurchase)
                        .where(GooglePlayPurchase.purchase_token == token)
                        .with_for_update()
                    )
                ).scalar_one_or_none()
                if purchase_row is not None and purchase_row.user_id == user_id:
                    prior_play_expiry = _ensure_utc(purchase_row.expiry_time)
                    _update_purchase_row(purchase_row, details, payload, v2_data)
                    user_settings = (
                        await db.execute(
                            select(UserSettings)
                            .where(UserSettings.user_id == user_id)
                            .with_for_update()
                        )
                    ).scalar_one_or_none() or user_settings
                    await _reconcile_user_entitlement(
                        db, user_settings, prior_play_expiry=prior_play_expiry
                    )
                    await db.commit()
                else:
                    await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Subscription is not active (state={details['subscription_state']}).",
        )

    linked_token = details.get("linked_purchase_token")
    if linked_token and linked_token != token:
        async with _db_write_guard(db):
            linked_owner_id = (
                await db.execute(
                    select(GooglePlayPurchase.user_id).where(
                        GooglePlayPurchase.purchase_token == linked_token
                    )
                )
            ).scalar_one_or_none()
            await db.rollback()
        if linked_owner_id is not None and linked_owner_id != user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This Google Play subscription is linked to another account.",
            )

    if not details["acknowledged"] and not already_acknowledged_in_db:
        try:
            await google_play_service.acknowledge_subscription(
                product_id=details["product_id"],
                purchase_token=token,
            )
        except Exception as err:
            logger.error("Google Play acknowledgement error: %s", err)
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Unable to acknowledge purchase with Google Play.",
            )
        details["acknowledged"] = True
    else:
        details["acknowledged"] = details["acknowledged"] or already_acknowledged_in_db

    # Phase C: Atomic DB upsert, linkedPurchaseToken superseding, and entitlement reconciliation
    async with _db_write_guard(db):
        user_settings = await get_or_create_settings(db, user_id)

        purchase_row = (
            await db.execute(
                select(GooglePlayPurchase)
                .where(GooglePlayPurchase.purchase_token == token)
                .with_for_update()
            )
        ).scalar_one_or_none()

        prior_play_expiry: Optional[datetime] = None
        if purchase_row is not None:
            if purchase_row.user_id != user_id:
                await db.rollback()
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="This Google Play purchase is already linked to another account.",
                )
            prior_play_expiry = _ensure_utc(purchase_row.expiry_time)
            _update_purchase_row(purchase_row, details, payload, v2_data)
        else:
            purchase_row = _build_purchase_row(user_id, token, details, payload, v2_data)
            db.add(purchase_row)
            try:
                await db.flush()
            except IntegrityError:
                await db.rollback()
                purchase_row = (
                    await db.execute(
                        select(GooglePlayPurchase)
                        .where(GooglePlayPurchase.purchase_token == token)
                        .with_for_update()
                    )
                ).scalar_one_or_none()
                if purchase_row is None:
                    raise HTTPException(
                        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                        detail="Concurrent purchase verification conflict.",
                    )
                if purchase_row.user_id != user_id:
                    await db.rollback()
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="This Google Play purchase is already linked to another account.",
                    )
                prior_play_expiry = _ensure_utc(purchase_row.expiry_time)
                _update_purchase_row(purchase_row, details, payload, v2_data)

        if linked_token and linked_token != token:
            linked_row = (
                await db.execute(
                    select(GooglePlayPurchase)
                    .where(GooglePlayPurchase.purchase_token == linked_token)
                    .with_for_update()
                )
            ).scalar_one_or_none()
            if linked_row is not None:
                if linked_row.user_id != user_id:
                    await db.rollback()
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="This Google Play subscription is linked to another account.",
                    )
                linked_row.status = "SUBSCRIPTION_STATE_EXPIRED"
                linked_row.auto_renewing = False

        user_settings = (
            await db.execute(
                select(UserSettings)
                .where(UserSettings.user_id == user_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if user_settings is None:
            user_settings = await get_or_create_settings(db, user_id)

        await _reconcile_user_entitlement(
            db, user_settings, prior_play_expiry=prior_play_expiry
        )
        await db.commit()

        final_tier = user_settings.subscription_tier or "pro"
        final_status = user_settings.subscription_status or "active_paid"
        final_expires = _ensure_utc(purchase_row.expiry_time) if (
            user_settings.subscription_expires_at is None and final_status != "active_coupon"
        ) else _ensure_utc(user_settings.subscription_expires_at)

    return GooglePlayVerifyResponse(
        success=True,
        message="Google Play subscription verified and Pro activated.",
        product_id=details["product_id"],
        subscription_state=details["subscription_state"],
        subscription_tier=final_tier,
        subscription_status=final_status,
        subscription_expires_at=final_expires,
    )


@router.post("/google-play/rtdn")
async def google_play_rtdn_webhook(
    request: Request,
    token: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
):
    """Google Cloud Pub/Sub push webhook for Real-Time Developer Notifications (RTDN)."""
    cfg = get_settings()
    expected_token = (cfg.GOOGLE_PLAY_RTDN_TOKEN or "").strip()
    is_prod = (cfg.APP_ENV or "").strip().lower() == "production"
    if expected_token or (not cfg.GOOGLE_PLAY_MOCK_MODE) or is_prod:
        provided_token = (token or "").strip()
        if (
            not expected_token
            or not provided_token
            or not hmac.compare_digest(provided_token, expected_token)
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid RTDN verification token.",
            )

    try:
        envelope = await request.json()
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Malformed Pub/Sub JSON payload.",
        )

    if not isinstance(envelope, dict):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Malformed Pub/Sub JSON envelope.",
        )

    msg = envelope.get("message")
    if msg is None:
        return {"status": "ignored", "reason": "missing_data"}
    if not isinstance(msg, dict):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Malformed Pub/Sub message object.",
        )

    raw_data_b64 = msg.get("data")
    if not raw_data_b64:
        return {"status": "ignored", "reason": "missing_data"}
    if not isinstance(raw_data_b64, str):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Pub/Sub message data.",
        )

    try:
        decoded_str = base64.b64decode(raw_data_b64.strip(), validate=True).decode("utf-8")
        notification = json.loads(decoded_str)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid base64 RTDN notification.",
        )

    if not isinstance(notification, dict):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Decoded RTDN notification must be a JSON object.",
        )

    pkg_name = notification.get("packageName")
    if pkg_name is not None:
        if not isinstance(pkg_name, str):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid packageName in RTDN notification.",
            )
        if pkg_name.strip() and pkg_name.strip() != cfg.GOOGLE_PLAY_PACKAGE_NAME:
            return {"status": "ignored", "reason": "package_mismatch"}

    raw_msg_id = msg.get("messageId") or msg.get("message_id")
    message_id = (
        raw_msg_id.strip()[:128]
        if isinstance(raw_msg_id, str) and raw_msg_id.strip()
        else None
    )

    raw_event_time = notification.get("eventTimeMillis")
    event_time_ms: Optional[int] = None
    if raw_event_time is not None:
        try:
            event_time_ms = int(raw_event_time)
        except (TypeError, ValueError):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid eventTimeMillis in RTDN notification.",
            )

    sub_notif = notification.get("subscriptionNotification")
    voided_notif = notification.get("voidedPurchaseNotification")

    if sub_notif is not None:
        if not isinstance(sub_notif, dict):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid subscriptionNotification object.",
            )
        raw_pt = sub_notif.get("purchaseToken")
        purchase_token = raw_pt.strip() if isinstance(raw_pt, str) else ""
        raw_sub_id = sub_notif.get("subscriptionId")
        subscription_id = (
            raw_sub_id.strip()
            if isinstance(raw_sub_id, str) and raw_sub_id.strip()
            else "pro_monthly"
        )
        raw_nt = sub_notif.get("notificationType")
        if raw_nt is not None:
            try:
                raw_notif_type: Optional[int] = int(raw_nt)
            except (TypeError, ValueError):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Invalid notificationType in RTDN notification.",
                )
        else:
            raw_notif_type = None
        is_voided = False
    elif voided_notif is not None:
        if not isinstance(voided_notif, dict):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid voidedPurchaseNotification object.",
            )
        raw_pt = voided_notif.get("purchaseToken")
        purchase_token = raw_pt.strip() if isinstance(raw_pt, str) else ""
        subscription_id = "pro_monthly"
        raw_notif_type = -1
        is_voided = True
    else:
        return {"status": "ignored", "reason": "non_subscription"}

    if not purchase_token:
        return {"status": "ignored", "reason": "missing_purchase_token"}

    # Phase A: Dedup & stale fast-path check without holding locks across HTTP
    async with _db_write_guard(db):
        if message_id:
            dup = (
                await db.execute(
                    select(GooglePlayRtdnEvent.id).where(
                        GooglePlayRtdnEvent.message_id == message_id
                    )
                )
            ).scalar_one_or_none()
            if dup is not None:
                await db.rollback()
                return {"status": "duplicate", "message_id": message_id}

        purchase_row = (
            await db.execute(
                select(GooglePlayPurchase).where(
                    GooglePlayPurchase.purchase_token == purchase_token
                )
            )
        ).scalar_one_or_none()

        known_product_id = purchase_row.product_id if purchase_row else subscription_id
        known_last_event_ms = purchase_row.last_event_time_ms if purchase_row else None

        if (
            purchase_row is not None
            and event_time_ms is not None
            and known_last_event_ms is not None
            and event_time_ms < known_last_event_ms
        ):
            if message_id:
                db.add(
                    GooglePlayRtdnEvent(
                        message_id=message_id,
                        purchase_token=purchase_token,
                        notification_type=raw_notif_type,
                        event_time_ms=event_time_ms,
                    )
                )
                try:
                    await db.commit()
                except IntegrityError:
                    await db.rollback()
                    return {"status": "duplicate", "message_id": message_id}
            else:
                await db.rollback()
            return {"status": "ignored", "reason": "stale_event"}

        await db.rollback()

    # Phase B: External Google Play API call (zero DB locks held)
    details: Optional[Dict[str, Any]] = None
    v2_data: Optional[Dict[str, Any]] = None
    try:
        v2_data = await google_play_service.verify_subscription(
            purchase_token=purchase_token,
            product_id=known_product_id,
            package_name=cfg.GOOGLE_PLAY_PACKAGE_NAME,
        )
        details = extract_subscription_details(v2_data, fallback_product_id=known_product_id)
    except ValueError as err:
        if not is_voided:
            logger.info("Google Play RTDN permanent rejection (%s); ignoring Pub/Sub.", err)
            return {"status": "ignored", "reason": "invalid_purchase_token"}
        logger.warning("Voided RTDN verify_subscription returned ValueError: %s", err)
    except Exception as err:
        logger.error("Google Play RTDN verification transient error: %s", err)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to verify RTDN purchase with Google Play.",
        )

    # Phase C: Atomic deduplication, linkedPurchaseToken resolution, stale check & reconciliation
    async with _db_write_guard(db):
        # 1. Ensure UserSettings exists BEFORE inserting GooglePlayRtdnEvent or mutating purchases
        target_user_id: Optional[int] = None
        pre_row = (
            await db.execute(
                select(GooglePlayPurchase).where(
                    GooglePlayPurchase.purchase_token == purchase_token
                )
            )
        ).scalar_one_or_none()
        if pre_row is not None:
            target_user_id = pre_row.user_id
        elif details and details.get("linked_purchase_token"):
            linked_pre = (
                await db.execute(
                    select(GooglePlayPurchase).where(
                        GooglePlayPurchase.purchase_token == details["linked_purchase_token"]
                    )
                )
            ).scalar_one_or_none()
            if linked_pre is not None:
                target_user_id = linked_pre.user_id

        if target_user_id is not None:
            await get_or_create_settings(db, target_user_id)

        # 2. Record messageId deduplication row (only in Phase C, never on 502)
        if message_id:
            db.add(
                GooglePlayRtdnEvent(
                    message_id=message_id,
                    purchase_token=purchase_token,
                    notification_type=raw_notif_type,
                    event_time_ms=event_time_ms,
                )
            )
            try:
                await db.flush()
            except IntegrityError:
                await db.rollback()
                return {"status": "duplicate", "message_id": message_id}

        # 3. Lock purchase row (or resolve via linkedPurchaseToken)
        purchase_row = (
            await db.execute(
                select(GooglePlayPurchase)
                .where(GooglePlayPurchase.purchase_token == purchase_token)
                .with_for_update()
            )
        ).scalar_one_or_none()

        linked_token = details.get("linked_purchase_token") if details else None

        if purchase_row is None and linked_token and linked_token != purchase_token:
            linked_row = (
                await db.execute(
                    select(GooglePlayPurchase)
                    .where(GooglePlayPurchase.purchase_token == linked_token)
                    .with_for_update()
                )
            ).scalar_one_or_none()
            if linked_row is not None:
                linked_row.status = "SUBSCRIPTION_STATE_EXPIRED"
                linked_row.auto_renewing = False
                new_row = GooglePlayPurchase(
                    user_id=linked_row.user_id,
                    product_id=(details["product_id"] if details else known_product_id),
                    base_plan_id=(details.get("base_plan_id") if details else None),
                    purchase_token=purchase_token,
                    order_id=(details.get("order_id") if details else None),
                    linked_purchase_token=linked_token,
                    status=(
                        "SUBSCRIPTION_STATE_REVOKED"
                        if is_voided
                        else details["subscription_state"]
                    ),
                    auto_renewing=(False if is_voided else details["auto_renewing"]),
                    acknowledged=(bool(details["acknowledged"]) if details else False),
                    expiry_time=(details["expiry_time"] if details else None),
                    raw_payload=(json.dumps(v2_data) if v2_data is not None else None),
                )
                db.add(new_row)
                try:
                    await db.flush()
                    purchase_row = new_row
                except IntegrityError:
                    await db.rollback()
                    if message_id:
                        db.add(
                            GooglePlayRtdnEvent(
                                message_id=message_id,
                                purchase_token=purchase_token,
                                notification_type=raw_notif_type,
                                event_time_ms=event_time_ms,
                            )
                        )
                        try:
                            await db.flush()
                        except IntegrityError:
                            await db.rollback()
                            return {"status": "duplicate", "message_id": message_id}
                    purchase_row = (
                        await db.execute(
                            select(GooglePlayPurchase)
                            .where(GooglePlayPurchase.purchase_token == purchase_token)
                            .with_for_update()
                        )
                    ).scalar_one_or_none()

        if purchase_row is None:
            logger.info("RTDN received for unknown purchase_token; acknowledging Pub/Sub.")
            await db.commit()
            return {"status": "ignored", "reason": "unknown_purchase_token"}

        # 4. Under lock stale check
        if (
            event_time_ms is not None
            and purchase_row.last_event_time_ms is not None
            and event_time_ms < purchase_row.last_event_time_ms
        ):
            await db.commit()
            return {"status": "ignored", "reason": "stale_event"}

        # 5. Apply state update
        prior_play_expiry = _ensure_utc(purchase_row.expiry_time)
        if is_voided:
            purchase_row.status = "SUBSCRIPTION_STATE_REVOKED"
            purchase_row.auto_renewing = False
            if details:
                purchase_row.order_id = details.get("order_id") or purchase_row.order_id
                purchase_row.expiry_time = details["expiry_time"] or purchase_row.expiry_time
            if v2_data is not None:
                purchase_row.raw_payload = json.dumps(v2_data)
        elif details is not None and v2_data is not None:
            purchase_row.product_id = details["product_id"]
            purchase_row.base_plan_id = details.get("base_plan_id") or purchase_row.base_plan_id
            purchase_row.status = details["subscription_state"]
            purchase_row.auto_renewing = details["auto_renewing"]
            purchase_row.acknowledged = bool(purchase_row.acknowledged or details["acknowledged"])
            purchase_row.expiry_time = details["expiry_time"]
            purchase_row.order_id = details.get("order_id") or purchase_row.order_id
            purchase_row.linked_purchase_token = linked_token or purchase_row.linked_purchase_token
            purchase_row.raw_payload = json.dumps(v2_data)

        if event_time_ms is not None:
            purchase_row.last_event_time_ms = event_time_ms
        if raw_notif_type is not None:
            purchase_row.last_notification_type = raw_notif_type

        if linked_token and linked_token != purchase_token:
            linked_row = (
                await db.execute(
                    select(GooglePlayPurchase)
                    .where(GooglePlayPurchase.purchase_token == linked_token)
                    .with_for_update()
                )
            ).scalar_one_or_none()
            if linked_row is not None and linked_row.user_id == purchase_row.user_id:
                linked_row.status = "SUBSCRIPTION_STATE_EXPIRED"
                linked_row.auto_renewing = False

        # 6. Lock UserSettings & reconcile entitlement
        user_settings = (
            await db.execute(
                select(UserSettings)
                .where(UserSettings.user_id == purchase_row.user_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if user_settings is None:
            user_settings = await get_or_create_settings(db, purchase_row.user_id)

        await _reconcile_user_entitlement(
            db, user_settings, prior_play_expiry=prior_play_expiry
        )
        await db.commit()

        final_state = purchase_row.status
        final_tier = user_settings.subscription_tier or "free"

    return {
        "status": "processed",
        "subscription_state": final_state,
        "subscription_tier": final_tier,
    }


# ============================================================================
# RevenueCat Integration (Webhook + Client Entitlement Sync)
# ============================================================================

class RevenueCatSyncRequest(BaseModel):
    product_id: Optional[str] = None
    is_active: bool = False
    will_renew: bool = True
    expiration_date: Optional[str] = None


def _map_revenuecat_tier(product_id: Optional[str]) -> str:
    pid = (product_id or "").strip().lower()
    if "annual" in pid or "year" in pid:
        return "pro_annual"
    return "pro_monthly"


def _parse_iso_datetime(value: Optional[str]) -> Optional[datetime]:
    if not value or not isinstance(value, str):
        return None
    try:
        cleaned = value.strip()
        if cleaned.endswith("Z"):
            cleaned = cleaned[:-1] + "+00:00"
        dt = datetime.fromisoformat(cleaned)
        return _ensure_utc(dt)
    except Exception:
        return None


def _resolve_rc_user_id(event: Dict[str, Any]) -> Optional[int]:
    candidates: List[Any] = [
        event.get("app_user_id"),
        event.get("original_app_user_id"),
    ]
    aliases = event.get("aliases")
    if isinstance(aliases, list):
        candidates.extend(aliases)

    for cand in candidates:
        if cand is None:
            continue
        raw = str(cand).strip()
        if raw.isdigit():
            return int(raw)
    return None


@router.post("/revenuecat/webhook")
async def revenuecat_webhook(
    request: Request,
    authorization: Optional[str] = Header(None),
    db: AsyncSession = Depends(get_db),
):
    """
    Idempotent webhook receiver for RevenueCat subscription lifecycle events.
    Deduplicates by event.id and updates UserSettings entitlement state.
    """
    cfg = get_settings()
    expected_secret = (cfg.REVENUECAT_WEBHOOK_SECRET or "").strip()
    is_prod = getattr(cfg, "APP_ENV", "development").lower() == "production"

    if expected_secret:
        provided = (authorization or "").strip()
        if provided.lower().startswith("bearer "):
            provided = provided[7:].strip()
        if not provided or not hmac.compare_digest(provided, expected_secret):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid RevenueCat webhook authorization.",
            )
    elif is_prod:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="RevenueCat webhook secret is not configured.",
        )

    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload.")

    event = body.get("event") if isinstance(body, dict) and isinstance(body.get("event"), dict) else body
    if not isinstance(event, dict):
        raise HTTPException(status_code=400, detail="Missing RevenueCat event object.")

    event_id = str(event.get("id") or "").strip()
    event_type = str(event.get("type") or "").strip().upper()
    if not event_id or not event_type:
        raise HTTPException(status_code=400, detail="Event id and type are required.")

    if event_type == "TEST":
        return {"status": "ok", "event_type": "TEST"}

    app_user_id_raw = str(event.get("app_user_id") or "")
    product_id = event.get("new_product_id") or event.get("product_id")
    exp_ms_raw = event.get("expiration_at_ms")
    exp_ms = int(exp_ms_raw) if isinstance(exp_ms_raw, (int, float)) else None
    expiry_dt = (
        datetime.fromtimestamp(exp_ms / 1000.0, tz=timezone.utc)
        if exp_ms and exp_ms > 0
        else None
    )

    user_id = _resolve_rc_user_id(event)

    async with _db_write_guard(db):
        existing = (
            await db.execute(
                select(RevenueCatWebhookEvent).where(RevenueCatWebhookEvent.event_id == event_id)
            )
        ).scalar_one_or_none()
        if existing is not None:
            return {"status": "already_processed", "event_id": event_id}

        db.add(
            RevenueCatWebhookEvent(
                event_id=event_id,
                app_user_id=app_user_id_raw[:255] if app_user_id_raw else None,
                event_type=event_type[:100],
                product_id=str(product_id)[:150] if product_id else None,
                expiration_at_ms=exp_ms,
            )
        )

        if user_id is not None:
            user_settings = (
                await db.execute(
                    select(UserSettings)
                    .where(UserSettings.user_id == user_id)
                    .with_for_update()
                )
            ).scalar_one_or_none()

            if user_settings is not None:
                now = datetime.now(timezone.utc)
                tier = _map_revenuecat_tier(product_id)

                if event_type in {
                    "INITIAL_PURCHASE",
                    "RENEWAL",
                    "UNCANCELLATION",
                    "NON_RENEWING_PURCHASE",
                    "PRODUCT_CHANGE",
                    "SUBSCRIPTION_EXTENDED",
                }:
                    user_settings.subscription_status = "active_paid"
                    user_settings.subscription_tier = tier
                    if expiry_dt is not None:
                        user_settings.subscription_expires_at = expiry_dt
                elif event_type == "CANCELLATION":
                    still_valid = expiry_dt is not None and expiry_dt > now
                    user_settings.subscription_status = "canceled_grace" if still_valid else "expired"
                    user_settings.subscription_tier = tier if still_valid else "expired"
                    if expiry_dt is not None:
                        user_settings.subscription_expires_at = expiry_dt
                elif event_type == "EXPIRATION":
                    user_settings.subscription_status = "expired"
                    user_settings.subscription_tier = "expired"
                    if expiry_dt is not None:
                        user_settings.subscription_expires_at = expiry_dt
                elif event_type == "BILLING_ISSUE":
                    still_valid = expiry_dt is not None and expiry_dt > now
                    user_settings.subscription_status = "canceled_grace" if still_valid else "expired"
                    if not still_valid:
                        user_settings.subscription_tier = "expired"

        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            return {"status": "already_processed", "event_id": event_id}

    return {"status": "processed", "event_id": event_id, "event_type": event_type}


@router.post("/revenuecat/sync")
async def sync_revenuecat_entitlement(
    payload: RevenueCatSyncRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Syncs the authenticated user's RevenueCat entitlement with UserSettings.
    If REVENUECAT_SECRET_API_KEY is configured, verifies live subscriber state
    with RevenueCat's REST API before updating UserSettings.
    """
    cfg = get_settings()
    rc_api_key = (cfg.REVENUECAT_SECRET_API_KEY or "").strip()
    entitlement_id = (cfg.REVENUECAT_ENTITLEMENT_ID or "pro").strip()

    is_active = bool(payload.is_active)
    product_id = payload.product_id
    expiry_dt = _parse_iso_datetime(payload.expiration_date)
    now = datetime.now(timezone.utc)

    if rc_api_key:
        import httpx

        url = f"https://api.revenuecat.com/v1/subscribers/{current_user.id}"
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(
                    url,
                    headers={"Authorization": f"Bearer {rc_api_key}"},
                )
            if resp.status_code == 200:
                sub_data = resp.json().get("subscriber", {})
                entitlements = sub_data.get("entitlements") or {}
                ent = entitlements.get(entitlement_id)
                if isinstance(ent, dict):
                    product_id = ent.get("product_identifier") or product_id
                    ent_exp = _parse_iso_datetime(ent.get("expires_date"))
                    expiry_dt = ent_exp or expiry_dt
                    is_active = ent_exp is None or ent_exp > now
                else:
                    is_active = False
        except Exception as exc:
            logger.warning("RevenueCat REST sync fallback to client state: %s", exc)

    if is_active and expiry_dt is not None and expiry_dt <= now:
        is_active = False

    async with _db_write_guard(db):
        user_settings = (
            await db.execute(
                select(UserSettings)
                .where(UserSettings.user_id == current_user.id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if user_settings is None:
            user_settings = await get_or_create_settings(db, current_user.id)

        if is_active:
            user_settings.subscription_status = "active_paid" if payload.will_renew else "canceled_grace"
            user_settings.subscription_tier = _map_revenuecat_tier(product_id)
            if expiry_dt is not None:
                user_settings.subscription_expires_at = expiry_dt
        else:
            # Do not clobber an active promo/coupon or Razorpay period if still valid
            existing_exp = _ensure_utc(user_settings.subscription_expires_at)
            has_valid_existing = bool(
                user_settings.subscription_status in {"active_paid", "active_coupon", "canceled_grace"}
                and existing_exp is not None
                and existing_exp > now
            )
            if not has_valid_existing:
                user_settings.subscription_status = "expired"
                if (user_settings.subscription_tier or "").startswith("pro"):
                    user_settings.subscription_tier = "expired"

        await db.commit()

    is_now_active = user_settings.subscription_status in {"active_paid", "active_coupon", "canceled_grace"}
    return {
        "status": "synced",
        "is_subscription_active": is_now_active,
        "subscription_status": user_settings.subscription_status,
        "subscription_tier": user_settings.subscription_tier,
        "subscription_expires_at": (
            user_settings.subscription_expires_at.isoformat()
            if user_settings.subscription_expires_at
            else None
        ),
    }
