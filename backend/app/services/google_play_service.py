import asyncio
import json
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
from urllib.parse import quote

import httpx
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import service_account

from app.config import get_settings

logger = logging.getLogger("corecontrol.google_play")

ANDROID_PUBLISHER_SCOPE = "https://www.googleapis.com/auth/androidpublisher"
ANDROID_PUBLISHER_BASE = "https://androidpublisher.googleapis.com/androidpublisher/v3"

PRODUCT_DURATION_DAYS: Dict[str, int] = {
    "pro_monthly": 30,
    "monthly": 30,
    "pro_annual": 365,
    "annual": 365,
}

ACTIVE_SUBSCRIPTION_STATES = {
    "SUBSCRIPTION_STATE_ACTIVE",
    "SUBSCRIPTION_STATE_IN_GRACE_PERIOD",
    "SUBSCRIPTION_STATE_CANCELED",
}


class GooglePlayApiError(Exception):
    """Raised when Google Play Developer API fails due to HTTP, auth, or network errors."""

    def __init__(
        self,
        message: str,
        status_code: Optional[int] = None,
        is_transient: bool = True,
    ):
        super().__init__(message)
        self.status_code = status_code
        self.is_transient = is_transient


def parse_rfc3339_datetime(raw: Optional[str]) -> Optional[datetime]:
    """Parse RFC3339 timestamps returned by Google Play Developer API."""
    if not raw or not isinstance(raw, str):
        return None
    normalized = raw.strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(normalized)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


class GooglePlayBillingService:
    """Direct Google Play Developer API (androidpublisher v3) client for subscription verification."""

    def _is_mock_mode(self) -> bool:
        settings = get_settings()
        is_prod = (settings.APP_ENV or "").strip().lower() == "production"
        if is_prod:
            if settings.GOOGLE_PLAY_MOCK_MODE:
                raise RuntimeError("GOOGLE_PLAY_MOCK_MODE cannot be enabled in production.")
            if not (settings.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON or "").strip():
                raise RuntimeError("Google Play service account is required in production.")
            return False
        return bool(
            settings.GOOGLE_PLAY_MOCK_MODE
            or not (settings.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON or "").strip()
        )

    def _load_credentials(self) -> service_account.Credentials:
        settings = get_settings()
        raw = (settings.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON or "").strip()
        if not raw:
            raise RuntimeError(
                "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is not configured for live Google Play verification."
            )

        if raw.startswith("{"):
            try:
                info = json.loads(raw)
            except json.JSONDecodeError as exc:
                raise RuntimeError("Invalid JSON in GOOGLE_PLAY_SERVICE_ACCOUNT_JSON.") from exc
            return service_account.Credentials.from_service_account_info(
                info, scopes=[ANDROID_PUBLISHER_SCOPE]
            )

        if os.path.exists(raw):
            return service_account.Credentials.from_service_account_file(
                raw, scopes=[ANDROID_PUBLISHER_SCOPE]
            )

        raise RuntimeError(
            "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON must be a JSON string or a valid file path."
        )

    async def _get_access_token(self) -> str:
        creds = self._load_credentials()
        try:
            await asyncio.to_thread(creds.refresh, GoogleAuthRequest())
        except GoogleAuthError as exc:
            logger.error("Google Play OAuth refresh error: %s", exc)
            raise GooglePlayApiError(
                f"Google Play OAuth refresh error: {exc}",
                status_code=None,
                is_transient=True,
            ) from exc
        if not creds.token:
            raise GooglePlayApiError(
                "Failed to obtain Google Play OAuth access token.",
                status_code=None,
                is_transient=True,
            )
        return creds.token

    async def verify_subscription(
        self,
        purchase_token: str,
        product_id: str,
        package_name: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Fetch subscription state from Google Play purchases.subscriptionsv2.get."""
        settings = get_settings()
        pkg = package_name or settings.GOOGLE_PLAY_PACKAGE_NAME

        if self._is_mock_mode():
            days = PRODUCT_DURATION_DAYS.get(product_id, 30)
            expiry = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat().replace("+00:00", "Z")
            return {
                "kind": "androidpublisher#subscriptionPurchaseV2",
                "subscriptionState": "SUBSCRIPTION_STATE_ACTIVE",
                "latestOrderId": f"GPA.MOCK-{purchase_token[:12]}",
                "acknowledgementState": "ACKNOWLEDGEMENT_STATE_PENDING",
                "lineItems": [
                    {
                        "productId": product_id,
                        "expiryTime": expiry,
                        "autoRenewingPlan": {"autoRenewEnabled": True},
                        "offerDetails": {"basePlanId": f"{product_id}-base"},
                    }
                ],
                "mock": True,
            }

        pkg_q = quote(pkg, safe="")
        token_q = quote(purchase_token, safe="")
        url = f"{ANDROID_PUBLISHER_BASE}/applications/{pkg_q}/purchases/subscriptionsv2/tokens/{token_q}"

        try:
            access_token = await self._get_access_token()
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.get(url, headers={"Authorization": f"Bearer {access_token}"})
        except GooglePlayApiError:
            raise
        except (httpx.HTTPError, GoogleAuthError) as exc:
            logger.error("Google Play verify network/auth error: %s", exc)
            raise GooglePlayApiError(
                f"Google Play verification network error: {exc}",
                status_code=None,
                is_transient=True,
            ) from exc

        if resp.status_code in (400, 404, 410):
            logger.warning("Google Play verify rejected (%s): %s", resp.status_code, resp.text)
            raise ValueError(f"Google Play verification failed ({resp.status_code}).")
        if resp.status_code >= 400:
            logger.error("Google Play verify upstream error (%s): %s", resp.status_code, resp.text)
            raise GooglePlayApiError(
                f"Google Play verification failed ({resp.status_code}).",
                status_code=resp.status_code,
                is_transient=True,
            )

        try:
            data = resp.json()
        except ValueError as exc:
            raise GooglePlayApiError(
                "Invalid JSON response from Google Play verify API.",
                status_code=resp.status_code,
                is_transient=True,
            ) from exc
        if not isinstance(data, dict):
            raise GooglePlayApiError(
                "Unexpected non-object JSON from Google Play verify API.",
                status_code=resp.status_code,
                is_transient=True,
            )
        return data

    async def acknowledge_subscription(
        self,
        product_id: str,
        purchase_token: str,
        package_name: Optional[str] = None,
    ) -> None:
        """Acknowledge a Google Play subscription so it is not auto-refunded after 3 days."""
        settings = get_settings()
        pkg = package_name or settings.GOOGLE_PLAY_PACKAGE_NAME

        if self._is_mock_mode():
            return

        pkg_q = quote(pkg, safe="")
        product_q = quote(product_id, safe="")
        token_q = quote(purchase_token, safe="")
        url = (
            f"{ANDROID_PUBLISHER_BASE}/applications/{pkg_q}/purchases/subscriptions/"
            f"{product_q}/tokens/{token_q}:acknowledge"
        )

        try:
            access_token = await self._get_access_token()
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    url,
                    headers={"Authorization": f"Bearer {access_token}"},
                    json={"developerPayload": "corecontrol_acknowledged"},
                )
        except GooglePlayApiError:
            raise
        except (httpx.HTTPError, GoogleAuthError) as exc:
            logger.error("Google Play acknowledge network/auth error: %s", exc)
            raise GooglePlayApiError(
                f"Google Play acknowledgement network error: {exc}",
                status_code=None,
                is_transient=True,
            ) from exc

        if resp.status_code < 400:
            return
        if resp.status_code == 400 and "already acknowledged" in (resp.text or "").lower():
            logger.info("Google Play subscription already acknowledged (idempotent 400).")
            return

        is_transient = resp.status_code in (401, 403, 408, 429) or resp.status_code >= 500
        logger.error("Google Play acknowledge failed (%s): %s", resp.status_code, resp.text)
        raise GooglePlayApiError(
            f"Google Play acknowledge failed ({resp.status_code}).",
            status_code=resp.status_code,
            is_transient=is_transient,
        )


def extract_subscription_details(
    v2_data: Dict[str, Any],
    fallback_product_id: str,
) -> Dict[str, Any]:
    """Normalize Google Play subscriptionsv2 payload into status, product_id, expiry, and metadata."""
    state = (v2_data.get("subscriptionState") or "SUBSCRIPTION_STATE_UNSPECIFIED").upper()
    line_items = [item for item in (v2_data.get("lineItems") or []) if isinstance(item, dict)]

    selected_item: Dict[str, Any] = {}
    if line_items:
        matching = [item for item in line_items if item.get("productId") == fallback_product_id]
        candidates = matching or line_items
        selected_item = max(
            candidates,
            key=lambda item: parse_rfc3339_datetime(item.get("expiryTime"))
            or datetime.min.replace(tzinfo=timezone.utc),
        )

    product_id = selected_item.get("productId") or fallback_product_id
    expiry_dt = parse_rfc3339_datetime(selected_item.get("expiryTime"))
    offer_details = (
        selected_item.get("offerDetails")
        if isinstance(selected_item.get("offerDetails"), dict)
        else {}
    )
    base_plan_id = offer_details.get("basePlanId")
    auto_renew_plan = (
        selected_item.get("autoRenewingPlan")
        if isinstance(selected_item.get("autoRenewingPlan"), dict)
        else {}
    )
    auto_renew = bool(auto_renew_plan.get("autoRenewEnabled", False))
    ack_state = (v2_data.get("acknowledgementState") or "").upper()
    acknowledged = ack_state == "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"
    order_id = v2_data.get("latestOrderId")

    raw_linked = v2_data.get("linkedPurchaseToken")
    linked_purchase_token = raw_linked.strip() or None if isinstance(raw_linked, str) else None

    ext_ids = (
        v2_data.get("externalAccountIdentifiers")
        if isinstance(v2_data.get("externalAccountIdentifiers"), dict)
        else {}
    )
    obfuscated_account_id = ext_ids.get("obfuscatedExternalAccountId")

    now = datetime.now(timezone.utc)
    is_active = (
        state in ACTIVE_SUBSCRIPTION_STATES
        and expiry_dt is not None
        and expiry_dt > now
    )

    return {
        "subscription_state": state,
        "product_id": product_id,
        "base_plan_id": base_plan_id,
        "expiry_time": expiry_dt,
        "auto_renewing": auto_renew,
        "acknowledged": acknowledged,
        "order_id": order_id,
        "linked_purchase_token": linked_purchase_token,
        "obfuscated_account_id": obfuscated_account_id,
        "is_active": is_active,
    }


google_play_service = GooglePlayBillingService()
