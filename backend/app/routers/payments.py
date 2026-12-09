import asyncio
import json
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.coupon import Coupon, CouponRedemption
from app.models.payment import PaymentOrder
from app.models.settings import UserSettings
from app.models.user import User
from app.routers.revenuecat import router as revenuecat_router
from app.services.meal_service import get_or_create_settings
from app.services.payment_utils import (
    db_write_guard as _db_write_guard,
    extend_subscription_expiry,
    validate_or_seed_coupon,
)
from app.services.razorpay_service import razorpay_service

logger = logging.getLogger("corecontrol.payments")

router = APIRouter(prefix="/api/payments", tags=["payments"])


# === Plan Constants & Schemas ===

CANONICAL_PLAN_IDS = ("pro_monthly", "pro_annual")

PLANS: dict[str, dict[str, Any]] = {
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


class PlanInfo(BaseModel):
    id: str
    name: str
    amount_rupees: int
    amount_paise: int
    currency: str
    duration_days: int
    description: str


class PlansResponse(BaseModel):
    plans: list[PlanInfo]


class CreateOrderRequest(BaseModel):
    plan_id: str
    coupon_code: str | None = None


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
    subscription_expires_at: datetime | None = None


# === Razorpay Helpers & Routes ===


async def _record_order_coupon_redemption(
    db: AsyncSession,
    user_id: int,
    coupon_code: str | None,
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
    coupon = (await db.execute(stmt_coupon)).scalar_one_or_none()
    if coupon is None:
        return

    stmt_red = select(CouponRedemption).where(
        CouponRedemption.coupon_id == coupon.id,
        CouponRedemption.user_id == user_id,
    )
    if (await db.execute(stmt_red)).scalar_one_or_none() is None:
        coupon.times_used += 1
        db.add(
            CouponRedemption(
                coupon_id=coupon.id,
                user_id=user_id,
                discount_applied=coupon.discount_percentage,
                redeemed_at=now,
            )
        )


async def _activate_paid_razorpay_order(
    db: AsyncSession,
    order: PaymentOrder,
    payment_id: str | None,
    now: datetime,
    *,
    signature: str | None = None,
    user_settings: UserSettings | None = None,
) -> datetime:
    """Mark PaymentOrder as PAID, record attached coupon redemption, and extend Pro access."""
    order.status = "PAID"
    order.razorpay_payment_id = payment_id
    if signature is not None:
        order.razorpay_signature = signature

    await _record_order_coupon_redemption(db, order.user_id, order.coupon_code, now)

    resolved_settings = user_settings or await get_or_create_settings(db, order.user_id)
    plan_info = PLANS.get(order.plan_id, PLANS["monthly"])
    new_expiry = extend_subscription_expiry(
        resolved_settings.subscription_expires_at,
        plan_info["duration_days"],
        now,
    )

    resolved_settings.subscription_tier = "pro"
    resolved_settings.subscription_status = "active_paid"
    resolved_settings.subscription_expires_at = new_expiry

    await db.commit()
    return new_expiry


@router.get("/plans", response_model=PlansResponse)
async def get_subscription_plans() -> PlansResponse:
    """Returns canonical subscription plans without duplicates (Monthly Rs. 149, Annual Rs. 999)."""
    canonical_plans = [PlanInfo(**PLANS[pid]) for pid in CANONICAL_PLAN_IDS if pid in PLANS]
    return PlansResponse(plans=canonical_plans)


@router.post("/razorpay/create-order", response_model=CreateOrderResponse)
async def create_razorpay_order(
    payload: CreateOrderRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CreateOrderResponse:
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
    clean_coupon_code: str | None = None

    if payload.coupon_code:
        coupon = await validate_or_seed_coupon(db, payload.coupon_code, current_user.id)
        clean_coupon_code = coupon.code
        discount_amount = int(base_rupees * (coupon.discount_percentage / 100.0))

    final_rupees = max(0, base_rupees - discount_amount)
    order_id = f"po_{uuid.uuid4().hex[:12]}"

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

    try:
        rzp_order = await asyncio.to_thread(
            razorpay_service.create_order,
            amount_in_rupees=final_rupees,
            receipt_id=order_id,
        )
    except Exception as exc:
        logger.error(f"Failed to create Razorpay order: {exc}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Payment gateway error: {str(exc)}",
        )

    razorpay_order_id = rzp_order.get("id")
    payment_order.razorpay_order_id = razorpay_order_id
    await db.commit()

    key_id = get_settings().RAZORPAY_KEY_ID or "rzp_test_replace_with_your_key_id"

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
) -> dict[str, Any]:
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
    except Exception as exc:
        logger.error(f"Failed to fetch Razorpay order: {exc}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Payment gateway error: {str(exc)}",
        )


@router.post("/razorpay/verify-payment", response_model=VerifyPaymentResponse)
async def verify_razorpay_payment(
    payload: VerifyPaymentRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VerifyPaymentResponse:
    """Verifies HMAC signature, locks PaymentOrder row, and idempotently activates
    Pro subscription.
    """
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

    stmt = (
        select(PaymentOrder)
        .where(PaymentOrder.razorpay_order_id == payload.razorpay_order_id)
        .with_for_update()
    )
    payment_order = (await db.execute(stmt)).scalar_one_or_none()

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

    if payment_order.status == "PAID":
        logger.info(f"Payment order {payment_order.order_id} already marked PAID. Idempotent return.")
        return VerifyPaymentResponse(
            success=True,
            message="Payment already verified. Pro subscription active.",
            subscription_tier=user_settings.subscription_tier or "pro",
            subscription_status=user_settings.subscription_status or "active_paid",
            subscription_expires_at=user_settings.subscription_expires_at,
        )

    new_expiry = await _activate_paid_razorpay_order(
        db,
        payment_order,
        payload.razorpay_payment_id,
        now,
        signature=payload.razorpay_signature,
        user_settings=user_settings,
    )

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
    x_razorpay_signature: str | None = Header(None, alias="X-Razorpay-Signature"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Webhook listener for asynchronous Razorpay events (e.g. payment.captured)."""
    body = await request.body()

    if not x_razorpay_signature:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing X-Razorpay-Signature header.",
        )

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
    except ValueError:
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
                await _activate_paid_razorpay_order(db, order, razorpay_payment_id, now)
                logger.info(f"Webhook reconciled order {order.order_id} to PAID")

    return {"status": "success"}


router.include_router(revenuecat_router)
