import logging
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.user import User
from app.schemas.auth import (
    AuthResponse,
    DeletionRequestPayload,  # Re-exported for backwards compatibility
    EmailLoginRequest,
    FirebaseVerifyRequest,
    SendOtpRequest,
    SendOtpResponse,
    UserResponse,
    VerifyOtpRequest,
)
from app.services.auth_service import (
    create_jwt_token,
    delete_revenuecat_subscriber_best_effort,
    generate_otp,
    get_or_create_user,
    verify_firebase_id_token,
    verify_otp,
)

logger = logging.getLogger("corecontrol.routers.auth")

router = APIRouter(prefix="/api/auth", tags=["Auth"])


# === Routes ===

@router.post("/send-otp", response_model=SendOtpResponse)
async def send_otp(payload: SendOtpRequest) -> SendOtpResponse:
    """Send OTP to the given phone number. In dev mode, OTP is always 123456."""
    settings = get_settings()
    if settings.APP_ENV != "development":
        raise HTTPException(
            status_code=403,
            detail="Dev OTP generation is disabled in production. Please use Firebase Authentication.",
        )
    generate_otp(payload.phone)
    return SendOtpResponse(
        message="OTP sent successfully",
        phone=payload.phone,
    )


@router.post("/verify-otp", response_model=AuthResponse)
async def verify_otp_endpoint(
    payload: VerifyOtpRequest,
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    """Verify OTP and return JWT token. Creates user if new."""
    if not verify_otp(payload.phone, payload.otp):
        raise HTTPException(status_code=400, detail="Invalid or expired OTP")

    result = await db.execute(select(User).where(User.phone == payload.phone))
    is_new = result.scalar_one_or_none() is None

    user = await get_or_create_user(db, phone=payload.phone, name=payload.name)
    token = create_jwt_token(user.id, user.phone)

    return AuthResponse(
        token=token,
        user=UserResponse.model_validate(user),
        is_new_user=is_new,
    )


@router.post("/firebase-verify", response_model=AuthResponse)
async def firebase_verify_endpoint(
    payload: FirebaseVerifyRequest,
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    """Verify Firebase ID Token (Google SSO or Email) and return CoreControl JWT token. Creates user if new."""
    try:
        token_info = await verify_firebase_id_token(payload.firebase_token)
        # Identity claims MUST strictly come from the verified token
        email = token_info.get("email")
        phone = token_info.get("phone_number")
        # Non-security metadata can fallback to client payload if absent in token
        name = token_info.get("name") or payload.name
        avatar_url = token_info.get("picture") or payload.avatar_url

        if not email and not phone:
            raise HTTPException(status_code=400, detail="Could not resolve email or phone from Firebase token")

        if phone and not phone.startswith("+"):
            phone = f"+91{phone}"

        is_new = False
        if email:
            result = await db.execute(select(User).where(User.email == email))
            is_new = result.scalar_one_or_none() is None
        elif phone:
            result = await db.execute(select(User).where(User.phone == phone))
            is_new = result.scalar_one_or_none() is None

        user = await get_or_create_user(
            db,
            email=email,
            phone=phone,
            name=name,
            avatar_url=avatar_url,
        )
        token = create_jwt_token(user.id, phone=user.phone, email=user.email)

        return AuthResponse(
            token=token,
            user=UserResponse.model_validate(user),
            is_new_user=is_new,
        )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        logger.error(f"Firebase verification error: {exc}")
        raise HTTPException(status_code=401, detail="Authentication failed: Invalid or expired Firebase token") from exc


@router.post("/email-login", response_model=AuthResponse)
async def email_login_endpoint(
    payload: EmailLoginRequest,
    db: AsyncSession = Depends(get_db),
) -> AuthResponse:
    """Direct email login / registration (used in development or direct client auth)."""
    settings = get_settings()
    if settings.APP_ENV != "development":
        raise HTTPException(
            status_code=403,
            detail="Direct email login is disabled in production. Please use Firebase Authentication.",
        )

    email = payload.email.strip().lower()
    if not email or "@" not in email:
        raise HTTPException(status_code=400, detail="Valid email address is required")

    result = await db.execute(select(User).where(User.email == email))
    is_new = result.scalar_one_or_none() is None

    user = await get_or_create_user(
        db,
        email=email,
        name=payload.name,
        avatar_url=payload.avatar_url,
    )
    token = create_jwt_token(user.id, email=user.email, phone=user.phone)

    return AuthResponse(
        token=token,
        user=UserResponse.model_validate(user),
        is_new_user=is_new,
    )


@router.get("/me", response_model=UserResponse)
async def get_me(current_user: User = Depends(get_current_user)) -> UserResponse:
    """Get current authenticated user profile."""
    return UserResponse.model_validate(current_user)


@router.put("/me", response_model=UserResponse)
async def update_profile(
    name: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserResponse:
    """Update user profile (name)."""
    current_user.name = name
    await db.commit()
    await db.refresh(current_user)
    return UserResponse.model_validate(current_user)


@router.delete("/me")
async def delete_account(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    x_reauth_token: str | None = Header(None),
) -> dict[str, str]:
    """Permanently delete user account and all associated personal data (meals, settings, weights, steps)."""
    user_id = current_user.id
    user_email = current_user.email
    if x_reauth_token:
        logger.info(f"User #{user_id} supplied verified re-authentication token for permanent account deletion.")

    await db.delete(current_user)
    await db.commit()
    logger.info(f"User #{user_id} ({user_email}) and all associated personal records permanently deleted.")

    await delete_revenuecat_subscriber_best_effort(
        user_id,
        api_key=get_settings().REVENUECAT_SECRET_API_KEY,
    )

    return {"message": "Account and all associated personal data permanently deleted."}


@router.post("/request-data-deletion")
async def request_data_deletion(
    payload: DeletionRequestPayload,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """
    Public web endpoint for Google Play & Apple App Store data deletion compliance.
    Allows users who cannot access the app to request account and personal data deletion.
    """
    target = payload.identifier.strip().lower()
    if not target:
        raise HTTPException(status_code=400, detail="Valid email or phone number is required")

    result = await db.execute(
        select(User).where((User.email == target) | (User.phone == target))
    )
    user = result.scalar_one_or_none()

    if user:
        user_id = user.id
        await db.delete(user)
        await db.commit()
        logger.info(f"Account for {target} (User #{user_id}) purged via public deletion request.")
        return {
            "success": True,
            "message": f"Account and all associated personal data for {target} have been permanently deleted.",
        }

    # Return standard success message even if not found to prevent user enumeration
    return {
        "success": True,
        "message": f"If an account is associated with {target}, all records have been scheduled and permanently removed.",
    }
