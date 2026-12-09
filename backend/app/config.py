import json
from functools import lru_cache
from pathlib import Path

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# === Constants ===

_BACKEND_DIR = Path(__file__).resolve().parent.parent
_BACKEND_ENV = _BACKEND_DIR / ".env"

_DEFAULT_DEV_JWT_SECRET = "dev-secret-change-in-production"
_MIN_PROD_JWT_LENGTH = 32
_ALLOWED_PROD_LOG_LEVELS = frozenset({"INFO", "WARNING"})
_PLACEHOLDER_RAZORPAY_PREFIX = "rzp_test_replace"


# === Validation Helpers ===


def _require_prod_secret(value: str, name: str, *, disallowed_prefix: str = "") -> str:
    """Validate that a production credential is non-empty and not a placeholder."""
    cleaned = (value or "").strip()
    if not cleaned or (disallowed_prefix and cleaned.startswith(disallowed_prefix)):
        prefix_note = f" or start with '{disallowed_prefix}'" if disallowed_prefix else ""
        raise ValueError(
            f"In production (APP_ENV='production'), {name} must not be empty{prefix_note}."
        )
    return cleaned


# === Settings ===


class Settings(BaseSettings):
    # App
    APP_ENV: str = "development"
    FRONTEND_ORIGIN: str = "http://localhost:3000"

    # Database
    DATABASE_URL: str

    # Gemini
    GEMINI_API_KEY: str
    GEMINI_MODEL: str = "gemini-2.0-flash"
    GEMINI_TIMEOUT_SECONDS: float = 35.0

    # AI Health Coach
    COACH_FREE_DAILY_LIMIT: int | None = None

    # JWT
    JWT_SECRET: str = _DEFAULT_DEV_JWT_SECRET
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRY_HOURS: int = 720  # 30 days

    # OTP & Auth
    DEV_OTP: str = ""  # Set to "123456" in local .env only — empty in production
    OTP_EXPIRY_SECONDS: int = 300  # 5 minutes
    FIREBASE_PROJECT_ID: str = "fitscan-54e95"
    FIREBASE_SERVICE_ACCOUNT_PATH: str = "serviceAccountKey.json"
    FIREBASE_SERVICE_ACCOUNT_JSON: str = ""

    # Upstash Redis
    UPSTASH_REDIS_REST_URL: str = ""
    UPSTASH_REDIS_REST_TOKEN: str = ""

    # Razorpay
    RAZORPAY_KEY_ID: str = ""
    RAZORPAY_KEY_SECRET: str = ""
    RAZORPAY_WEBHOOK_SECRET: str = ""
    RAZORPAY_MOCK_MODE: bool = False
    RAZORPAY_CURRENCY: str = "INR"

    # Google Play Billing (Direct Androidpublisher v3 + Cloud Pub/Sub RTDN)
    GOOGLE_PLAY_PACKAGE_NAME: str = "com.fitscan.wellness"
    GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: str = ""
    GOOGLE_PLAY_MOCK_MODE: bool = False
    GOOGLE_PLAY_RTDN_TOKEN: str = ""

    # RevenueCat (Unified iOS & Android Subscriptions)
    REVENUECAT_WEBHOOK_SECRET: str = ""
    REVENUECAT_SECRET_API_KEY: str = ""
    REVENUECAT_ENTITLEMENT_ID: str = "corecontrol_pro"

    # Misc
    LOG_LEVEL: str = "INFO"

    model_config = SettingsConfigDict(
        env_file=(".env", str(_BACKEND_ENV)),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("FIREBASE_SERVICE_ACCOUNT_JSON")
    @classmethod
    def validate_firebase_json(cls, value: str) -> str:
        """Ensure FIREBASE_SERVICE_ACCOUNT_JSON, when provided, is a valid JSON object."""
        if not value or not value.strip():
            return value
        try:
            parsed = json.loads(value)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON in FIREBASE_SERVICE_ACCOUNT_JSON: {exc}") from exc
        if not isinstance(parsed, dict):
            raise ValueError("FIREBASE_SERVICE_ACCOUNT_JSON must be a valid JSON object")
        return value

    def _validate_prod_jwt(self) -> None:
        clean_secret = (self.JWT_SECRET or "").strip()
        if (
            not clean_secret
            or clean_secret == _DEFAULT_DEV_JWT_SECRET
            or len(clean_secret) < _MIN_PROD_JWT_LENGTH
        ):
            raise ValueError(
                "In production (APP_ENV='production'), JWT_SECRET must not be empty, whitespace, "
                f"or default ('{_DEFAULT_DEV_JWT_SECRET}'), and must be at least {_MIN_PROD_JWT_LENGTH} characters long."
            )
        self.JWT_SECRET = clean_secret

    @model_validator(mode="after")
    def validate_production_settings(self) -> "Settings":
        """Enforce strict security and credential checks when APP_ENV is 'production'."""
        if (self.APP_ENV or "").strip().lower() != "production":
            return self

        normalized_level = (self.LOG_LEVEL or "").upper()
        if normalized_level not in _ALLOWED_PROD_LOG_LEVELS:
            raise ValueError(
                f"In production (APP_ENV='production'), LOG_LEVEL must be strictly 'INFO' or 'WARNING', got '{self.LOG_LEVEL}'"
            )
        self.LOG_LEVEL = normalized_level

        self._validate_prod_jwt()

        if self.DEV_OTP and self.DEV_OTP.strip():
            raise ValueError("In production (APP_ENV='production'), DEV_OTP must be empty.")
        if self.RAZORPAY_MOCK_MODE:
            raise ValueError("In production (APP_ENV='production'), RAZORPAY_MOCK_MODE cannot be True.")
        if self.GOOGLE_PLAY_MOCK_MODE:
            raise ValueError("In production (APP_ENV='production'), GOOGLE_PLAY_MOCK_MODE cannot be True.")

        _require_prod_secret(self.RAZORPAY_KEY_ID, "RAZORPAY_KEY_ID", disallowed_prefix=_PLACEHOLDER_RAZORPAY_PREFIX)
        _require_prod_secret(self.RAZORPAY_KEY_SECRET, "RAZORPAY_KEY_SECRET", disallowed_prefix=_PLACEHOLDER_RAZORPAY_PREFIX)
        return self


# === Settings Provider ===


@lru_cache()
def get_settings() -> Settings:
    """Return cached application Settings singleton."""
    return Settings()
