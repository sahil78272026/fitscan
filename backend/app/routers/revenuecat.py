import hmac
import logging
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.revenuecat import RevenueCatWebhookEvent
from app.models.settings import UserSettings
from app.models.user import User
from app.services.meal_service import get_or_create_settings
from app.services.payment_utils import db_write_guard, ensure_utc, parse_iso_datetime

logger = logging.getLogger("corecontrol.payments.revenuecat")

router = APIRouter(prefix="/revenuecat", tags=["payments"])

# === Constants & Schemas ===

_ACTIVE_RC_EVENTS = frozenset({
    "INITIAL_PURCHASE",
    "RENEWAL",
    "UNCANCELLATION",
    "NON_RENEWING_PURCHASE",
    "PRODUCT_CHANGE",
    "SUBSCRIPTION_EXTENDED",
})
_ACTIVE_STATUSES = frozenset({"active_paid", "active_coupon", "canceled_grace"})


class RevenueCatSyncRequest(BaseModel):
    product_id: str | None = None
    is_active: bool = False
    will_renew: bool = True
    expiration_date: str | None = None


# === Webhook & Sync Helpers ===


def _map_revenuecat_tier(product_id: str | None) -> str:
    pid = (product_id or "").strip().lower()
    if "annual" in pid or "year" in pid:
        return "pro_annual"
    return "pro_monthly"


def _resolve_rc_user_id(event: dict[str, Any]) -> int | None:
    candidates: list[Any] = [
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


def _verify_webhook_auth(authorization: str | None) -> None:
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


def _is_stale_expiry_event(
    user_settings: UserSettings,
    event_expiry: datetime | None,
    cancel_reason: str = "",
) -> bool:
    """Return True if an older expiry event would overwrite a newer active renewal."""
    if cancel_reason in {"CUSTOMER_SUPPORT", "DEVELOPER_INITIATED"}:
        return False
    if user_settings.subscription_status != "active_paid":
        return False
    existing_exp = ensure_utc(user_settings.subscription_expires_at)
    if existing_exp is None or event_expiry is None:
        return False
    return existing_exp > event_expiry


def _apply_webhook_event_to_settings(
    user_settings: UserSettings,
    event_type: str,
    product_id: Any,
    expiry_dt: datetime | None,
    cancel_reason: str = "",
) -> None:
    now = datetime.now(timezone.utc)
    tier = _map_revenuecat_tier(product_id)
    existing_exp = ensure_utc(user_settings.subscription_expires_at)

    if event_type in _ACTIVE_RC_EVENTS:
        user_settings.subscription_status = "active_paid"
        user_settings.subscription_tier = tier
        if expiry_dt is not None and (existing_exp is None or expiry_dt > existing_exp):
            user_settings.subscription_expires_at = expiry_dt
    elif event_type == "CANCELLATION":
        if _is_stale_expiry_event(user_settings, expiry_dt, cancel_reason):
            return
        still_valid = expiry_dt is not None and expiry_dt > now
        user_settings.subscription_status = "canceled_grace" if still_valid else "expired"
        user_settings.subscription_tier = tier if still_valid else "expired"
        if expiry_dt is not None:
            user_settings.subscription_expires_at = expiry_dt
    elif event_type == "EXPIRATION":
        if _is_stale_expiry_event(user_settings, expiry_dt, cancel_reason):
            return
        user_settings.subscription_status = "expired"
        user_settings.subscription_tier = "expired"
        if expiry_dt is not None:
            user_settings.subscription_expires_at = expiry_dt
    elif event_type == "BILLING_ISSUE":
        if _is_stale_expiry_event(user_settings, expiry_dt, cancel_reason):
            return
        still_valid = expiry_dt is not None and expiry_dt > now
        user_settings.subscription_status = "canceled_grace" if still_valid else "expired"
        if not still_valid:
            user_settings.subscription_tier = "expired"


async def _handle_transfer_event(
    db: AsyncSession,
    event: dict[str, Any],
    product_id: Any,
    expiry_dt: datetime | None,
) -> None:
    """Revoke entitlement from transferred_from users and grant to transferred_to users."""
    now = datetime.now(timezone.utc)
    from_ids = [int(str(x).strip()) for x in (event.get("transferred_from") or []) if str(x).strip().isdigit()]
    to_ids = [int(str(x).strip()) for x in (event.get("transferred_to") or []) if str(x).strip().isdigit()]

    for uid in from_ids:
        if uid in to_ids:
            continue
        us = (await db.execute(select(UserSettings).where(UserSettings.user_id == uid).with_for_update())).scalar_one_or_none()
        if us is not None and us.subscription_status in _ACTIVE_STATUSES:
            us.subscription_status = "expired"
            us.subscription_tier = "expired"

    if expiry_dt is None or expiry_dt > now:
        tier = _map_revenuecat_tier(product_id)
        for uid in to_ids:
            us = (await db.execute(select(UserSettings).where(UserSettings.user_id == uid).with_for_update())).scalar_one_or_none()
            if us is not None:
                us.subscription_status = "active_paid"
                us.subscription_tier = tier
                if expiry_dt is not None:
                    us.subscription_expires_at = expiry_dt


async def _fetch_rc_subscriber_entitlement(
    user_id: int,
    rc_api_key: str,
    entitlement_id: str,
    fallback_product_id: str | None,
    fallback_expiry: datetime | None,
) -> tuple[bool, str | None, datetime | None] | None:
    """Fetch live subscriber entitlement from RevenueCat REST API, returning None on network failure."""
    url = f"https://api.revenuecat.com/v1/subscribers/{user_id}"
    now = datetime.now(timezone.utc)
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(url, headers={"Authorization": f"Bearer {rc_api_key}"})
        if resp.status_code != 200:
            return None
        entitlements = (resp.json().get("subscriber") or {}).get("entitlements") or {}
        ent = entitlements.get(entitlement_id)
        if not isinstance(ent, dict):
            return False, fallback_product_id, fallback_expiry
        product_id = ent.get("product_identifier") or fallback_product_id
        ent_exp = parse_iso_datetime(ent.get("expires_date")) or fallback_expiry
        is_active = ent_exp is None or ent_exp > now
        return is_active, product_id, ent_exp
    except (httpx.HTTPError, ValueError, TypeError, AttributeError) as exc:
        logger.warning("RevenueCat REST sync fallback to client state: %s", exc)
        return None


# === Routes ===


@router.post("/webhook")
async def revenuecat_webhook(
    request: Request,
    authorization: str | None = Header(None),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Idempotent webhook receiver for RevenueCat subscription lifecycle events."""
    _verify_webhook_auth(authorization)

    try:
        body = await request.json()
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail="Invalid JSON payload.") from exc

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

    async with db_write_guard(db):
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

        if event_type == "TRANSFER":
            await _handle_transfer_event(db, event, product_id, expiry_dt)
        elif user_id is not None:
            user_settings = (
                await db.execute(
                    select(UserSettings).where(UserSettings.user_id == user_id).with_for_update()
                )
            ).scalar_one_or_none()
            if user_settings is not None:
                cancel_reason = str(event.get("cancel_reason") or "").strip().upper()
                _apply_webhook_event_to_settings(
                    user_settings, event_type, product_id, expiry_dt, cancel_reason
                )

        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            return {"status": "already_processed", "event_id": event_id}

    return {"status": "processed", "event_id": event_id, "event_type": event_type}


@router.post("/sync")
async def sync_revenuecat_entitlement(
    payload: RevenueCatSyncRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Sync the authenticated user's RevenueCat entitlement with UserSettings."""
    cfg = get_settings()
    rc_api_key = (cfg.REVENUECAT_SECRET_API_KEY or "").strip()
    entitlement_id = (cfg.REVENUECAT_ENTITLEMENT_ID or "corecontrol_pro").strip()
    is_prod = getattr(cfg, "APP_ENV", "development").lower() == "production"

    is_active = bool(payload.is_active)
    product_id = payload.product_id
    expiry_dt = parse_iso_datetime(payload.expiration_date)
    now = datetime.now(timezone.utc)

    if rc_api_key:
        verified = await _fetch_rc_subscriber_entitlement(
            current_user.id, rc_api_key, entitlement_id, product_id, expiry_dt
        )
        if verified is not None:
            is_active, product_id, expiry_dt = verified
        elif is_prod:
            # In production, never blindly trust unverified client-supplied active state if RC API failed
            is_active = False
    elif is_prod:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="RevenueCat server verification key is not configured.",
        )

    if is_active and expiry_dt is not None and expiry_dt <= now:
        is_active = False

    async with db_write_guard(db):
        user_settings = (
            await db.execute(
                select(UserSettings).where(UserSettings.user_id == current_user.id).with_for_update()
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
            existing_exp = ensure_utc(user_settings.subscription_expires_at)
            has_valid_existing = bool(
                user_settings.subscription_status in _ACTIVE_STATUSES
                and existing_exp is not None
                and existing_exp > now
            )
            if not has_valid_existing:
                user_settings.subscription_status = "expired"
                if (user_settings.subscription_tier or "").startswith("pro"):
                    user_settings.subscription_tier = "expired"

        await db.commit()

    return {
        "status": "synced",
        "is_subscription_active": user_settings.subscription_status in _ACTIVE_STATUSES,
        "subscription_status": user_settings.subscription_status,
        "subscription_tier": user_settings.subscription_tier,
        "subscription_expires_at": (
            user_settings.subscription_expires_at.isoformat()
            if user_settings.subscription_expires_at
            else None
        ),
    }
