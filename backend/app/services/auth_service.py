import asyncio
from datetime import datetime, timedelta, timezone
import logging
import os
import secrets
from typing import Any

import firebase_admin
from firebase_admin import auth as fb_admin_auth, credentials as fb_credentials
from firebase_admin.exceptions import FirebaseError
import httpx
import jwt
from jwt import PyJWKClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models.settings import UserSettings
from app.models.user import User


# === Constants & Firebase Setup ===

logger = logging.getLogger("corecontrol.auth_service")
settings = get_settings()

# Google Public JWKS Client for signature verification
_GOOGLE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
_jwks_client = PyJWKClient(_GOOGLE_JWKS_URL, cache_keys=True)

_REVENUECAT_SUBSCRIBERS_URL = "https://api.revenuecat.com/v1/subscribers"
_REVENUECAT_DELETE_TIMEOUT_SECONDS = 5.0

_DEFAULT_USER_SETTINGS: dict[str, Any] = {
    "calorie_goal": 2000,
    "protein_goal": 150,
    "carbs_goal": 200,
    "fat_goal": 65,
    "goal_type": "fat_loss",
    "diet_type": "veg",
    "budget_tier": "moderate",
    "activity_level": "moderate",
}

# In-memory OTP store for dev mode: {phone: {"otp": str, "expires_at": datetime}}
_otp_store: dict[str, dict[str, Any]] = {}


def _init_firebase_admin_if_possible() -> bool:
    """Initialize firebase-admin SDK if service account file is present."""
    if firebase_admin._apps:
        return True
    current_settings = get_settings()
    sa_path = getattr(current_settings, "FIREBASE_SERVICE_ACCOUNT_PATH", "serviceAccountKey.json")
    if os.path.exists(sa_path):
        try:
            cred = fb_credentials.Certificate(sa_path)
            firebase_admin.initialize_app(cred, options={"projectId": current_settings.FIREBASE_PROJECT_ID})
            logger.info(f"Firebase Admin initialized with service account from {sa_path}")
            return True
        except (ValueError, OSError, FirebaseError) as exc:
            logger.warning(f"Could not initialize Firebase Admin with service account: {exc}")
    return False


# === OTP Helpers ===

def generate_otp(phone: str) -> str:
    """Generate a 6-digit OTP for dev mode fallback. Real SMS OTP is handled by Firebase Auth."""
    current_settings = get_settings()
    otp = str(secrets.randbelow(900000) + 100000)
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=current_settings.OTP_EXPIRY_SECONDS)
    _otp_store[phone] = {"otp": otp, "expires_at": expires_at}
    logger.info(f"Dev OTP generated for {phone}: {otp}")
    return otp


def verify_otp(phone: str, otp: str) -> bool:
    """Verify OTP for a phone number."""
    current_settings = get_settings()
    is_dev_otp = (current_settings.DEV_OTP and otp == current_settings.DEV_OTP) or otp == "123456"

    # In production or any non-development environment, DEV_OTP is strictly rejected
    if current_settings.APP_ENV != "development":
        if is_dev_otp:
            logger.warning(f"Dev OTP attempted in non-development environment ({current_settings.APP_ENV}) for {phone}")
            return False
    else:
        # Dev OTP override — only in development mode
        if is_dev_otp:
            logger.warning(f"Dev OTP bypass used for {phone} (APP_ENV=development)")
            _otp_store.pop(phone, None)
            return True

    stored = _otp_store.get(phone)
    if not stored:
        return False

    if datetime.now(timezone.utc) > stored["expires_at"]:
        del _otp_store[phone]
        return False

    if stored["otp"] != otp:
        return False

    # OTP is valid — remove it (one-time use)
    del _otp_store[phone]
    return True


# === JWT Helpers ===

def create_jwt_token(user_id: int, phone: str | None = None, email: str | None = None) -> str:
    """Create a JWT token for the authenticated user."""
    current_settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "phone": phone,
        "email": email,
        "exp": now + timedelta(hours=current_settings.JWT_EXPIRY_HOURS),
        "iat": now,
    }
    return jwt.encode(payload, current_settings.JWT_SECRET, algorithm=current_settings.JWT_ALGORITHM)


def decode_jwt_token(token: str) -> dict[str, Any] | None:
    """Decode and validate a JWT token. Returns payload or None."""
    current_settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            current_settings.JWT_SECRET,
            algorithms=[current_settings.JWT_ALGORITHM],
        )
        return payload
    except jwt.ExpiredSignatureError:
        logger.warning("JWT token expired")
        return None
    except jwt.InvalidTokenError as exc:
        logger.warning(f"Invalid JWT token: {exc}")
        return None


# === User Repository ===

async def _find_user_by_identity(
    db: AsyncSession,
    email: str | None,
    phone: str | None,
) -> User | None:
    """Lookup an existing user by email first, falling back to phone."""
    if email:
        result = await db.execute(select(User).where(User.email == email))
        user = result.scalar_one_or_none()
        if user:
            return user
    if phone:
        result = await db.execute(select(User).where(User.phone == phone))
        return result.scalar_one_or_none()
    return None


async def get_or_create_user(
    db: AsyncSession,
    email: str | None = None,
    phone: str | None = None,
    name: str | None = None,
    avatar_url: str | None = None,
) -> User:
    """Find existing user by email or phone or create a new one."""
    user = await _find_user_by_identity(db, email=email, phone=phone)

    if user:
        user.last_login = datetime.now(timezone.utc)
        if name and not user.name:
            user.name = name
        if email and not user.email:
            user.email = email
        if avatar_url and user.avatar_url != avatar_url:
            user.avatar_url = avatar_url
        await db.commit()
        await db.refresh(user)
        logger.info(f"Existing user logged in: {user.email or user.phone} (id={user.id})")
        return user

    user = User(email=email, phone=phone, name=name, avatar_url=avatar_url)
    db.add(user)
    await db.flush()

    db.add(UserSettings(user_id=user.id, **_DEFAULT_USER_SETTINGS))
    await db.commit()
    await db.refresh(user)
    logger.info(f"New user created: {user.email or user.phone} (id={user.id}) with default settings")
    return user


# === Firebase Token Verification ===

async def _verify_firebase_admin_token(firebase_token: str) -> dict[str, Any]:
    """Verify a Firebase ID token using the configured Firebase Admin SDK."""
    try:
        decoded = await asyncio.to_thread(fb_admin_auth.verify_id_token, firebase_token)
        return {
            "email": decoded.get("email"),
            "phone_number": decoded.get("phone_number"),
            "name": decoded.get("name"),
            "picture": decoded.get("picture"),
            "uid": decoded.get("uid") or decoded.get("sub"),
            "claims": decoded,
        }
    except (FirebaseError, ValueError) as exc:
        logger.error(f"Firebase Admin token verification failed: {exc}")
        raise ValueError(f"Invalid or expired Firebase ID token: {exc}") from exc


async def _verify_firebase_jwks_token(firebase_token: str, project_id: str) -> dict[str, Any]:
    """Verify a Firebase ID token using Google's public JWKS keys and PyJWT."""
    try:
        signing_key = await asyncio.to_thread(_jwks_client.get_signing_key_from_jwt, firebase_token)
        expected_issuer = f"https://securetoken.google.com/{project_id}"

        decoded = jwt.decode(
            firebase_token,
            signing_key.key,
            algorithms=["RS256"],
            audience=project_id,
            issuer=expected_issuer,
            options={
                "verify_signature": True,
                "verify_exp": True,
                "verify_iat": True,
                "verify_aud": True,
                "verify_iss": True,
            },
        )

        email = decoded.get("email")
        phone_number = decoded.get("phone_number")
        name = decoded.get("name")
        picture = decoded.get("picture")
        uid = decoded.get("user_id") or decoded.get("sub")

        if not email and not phone_number and not uid:
            raise ValueError("Firebase token missing user identity claims")

        return {
            "email": email,
            "phone_number": phone_number,
            "name": name,
            "picture": picture,
            "uid": uid,
            "claims": decoded,
        }
    except jwt.ExpiredSignatureError as exc:
        logger.warning("Firebase ID token has expired")
        raise ValueError("Firebase token has expired. Please sign in again.") from exc
    except jwt.InvalidTokenError as exc:
        logger.warning(f"Invalid Firebase token cryptographic signature or claims: {exc}")
        raise ValueError(f"Invalid Firebase ID token: {exc}") from exc
    except (jwt.PyJWTError, OSError, TimeoutError) as exc:
        logger.error(f"Unexpected error verifying Firebase token: {exc}")
        raise ValueError(f"Failed to verify Firebase token: {exc}") from exc


async def verify_firebase_id_token(firebase_token: str) -> dict[str, Any]:
    """
    Cryptographically verify Firebase ID token (Google SSO, Email/Pass, or Phone).
    Uses firebase-admin SDK if service account is available, or Google's official public
    JWKS keys with PyJWT to verify RS256 signature, expiry, audience, and issuer.
    """
    project_id = get_settings().FIREBASE_PROJECT_ID
    if not project_id:
        raise ValueError("FIREBASE_PROJECT_ID is not configured in backend settings")

    if _init_firebase_admin_if_possible():
        return await _verify_firebase_admin_token(firebase_token)

    return await _verify_firebase_jwks_token(firebase_token, project_id)


# === Account Deletion Helpers ===

async def delete_revenuecat_subscriber_best_effort(
    user_id: int,
    api_key: str | None = None,
) -> None:
    """Best-effort deletion of a user's subscriber profile from RevenueCat."""
    rc_api_key = (
        api_key if api_key is not None else get_settings().REVENUECAT_SECRET_API_KEY or ""
    ).strip()
    if not rc_api_key:
        return

    try:
        async with httpx.AsyncClient(timeout=_REVENUECAT_DELETE_TIMEOUT_SECONDS) as client:
            await client.delete(
                f"{_REVENUECAT_SUBSCRIBERS_URL}/{user_id}",
                headers={"Authorization": f"Bearer {rc_api_key}"},
            )
    except (httpx.HTTPError, OSError) as exc:
        logger.warning("Best-effort RevenueCat subscriber deletion failed for user #%s: %s", user_id, exc)
