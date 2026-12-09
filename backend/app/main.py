import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from sqlalchemy import func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncConnection
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import Settings, get_settings
from app.database import AsyncSessionLocal, Base, engine
from app.models import (  # noqa: F401 — register all ORM models with Base.metadata
    ChatMessage,
    Coupon,
    CouponRedemption,
    FoodItem,
    Meal,
    PaymentOrder,
    RevenueCatWebhookEvent,
    StepLog,
    User,
    UserDevice,
    UserSettings,
    WeightLog,
)
from app.services.auth_service import decode_jwt_token
from app.services.redis_service import close_redis_client

# === Configuration & Constants ===

app_settings = get_settings()

logging.basicConfig(
    level=getattr(logging, app_settings.LOG_LEVEL),
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
)
logger = logging.getLogger("corecontrol")

_PROD_INTERNAL_ERROR_DETAIL = "An internal server error occurred. Please try again later."
_DEFAULT_LAUNCH_COUPONS: tuple[str, ...] = ("TESTFREE", "ADV_LAUNCH100")
_DEFAULT_COUPON_DISCOUNT_PCT = 100
_DEFAULT_COUPON_DURATION_DAYS = 365

_PROD_BASE_ORIGINS: tuple[str, ...] = (
    "https://corecontrol.fit",
    "https://www.corecontrol.fit",
)
_DEV_BASE_ORIGINS: tuple[str, ...] = (
    *_PROD_BASE_ORIGINS,
    "http://localhost:3000",
    "http://localhost:8081",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:8081",
)
_DEV_ORIGIN_REGEX = r"https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.0\.2\.2)(:\d+)?"

_SCHEMA_COLUMNS: tuple[tuple[str, str, str], ...] = (
    ("user_settings", "protein_goal", "INTEGER DEFAULT 150"),
    ("user_settings", "carbs_goal", "INTEGER DEFAULT 200"),
    ("user_settings", "fat_goal", "INTEGER DEFAULT 65"),
    ("user_settings", "goal_type", "VARCHAR(50) DEFAULT 'fat_loss'"),
    ("user_settings", "diet_type", "VARCHAR(50) DEFAULT 'veg'"),
    ("user_settings", "budget_tier", "VARCHAR(50) DEFAULT 'moderate'"),
    ("user_settings", "age", "INTEGER"),
    ("user_settings", "gender", "VARCHAR(20)"),
    ("user_settings", "height_cm", "FLOAT"),
    ("user_settings", "weight_kg", "FLOAT"),
    ("user_settings", "start_weight_kg", "FLOAT"),
    ("user_settings", "activity_level", "VARCHAR(50) DEFAULT 'moderate'"),
    ("user_settings", "workout_time", "VARCHAR(50) DEFAULT 'evening'"),
    ("user_settings", "selected_meal_plan", "TEXT"),
    ("user_settings", "subscription_tier", "VARCHAR(20) DEFAULT 'free'"),
    ("user_settings", "subscription_status", "VARCHAR(30) DEFAULT 'trial_active'"),
    ("user_settings", "subscription_expires_at", "TIMESTAMP WITH TIME ZONE"),
    ("user_settings", "last_plan_change_at", "TIMESTAMP WITH TIME ZONE"),
    ("user_settings", "morning_briefing_enabled", "INTEGER DEFAULT 1"),
    ("user_settings", "morning_briefing_start_hour", "INTEGER DEFAULT 6"),
    ("user_settings", "morning_briefing_end_hour", "INTEGER DEFAULT 11"),
    ("user_settings", "morning_briefing_frequency", "VARCHAR(20) DEFAULT 'daily'"),
    ("user_settings", "morning_briefing_cache", "TEXT"),
    ("user_settings", "notifications_enabled", "INTEGER DEFAULT 1"),
    ("user_settings", "meal_reminders_enabled", "INTEGER DEFAULT 1"),
    ("user_settings", "breakfast_reminder_time", "VARCHAR(10) DEFAULT '09:00'"),
    ("user_settings", "lunch_reminder_time", "VARCHAR(10) DEFAULT '13:30'"),
    ("user_settings", "dinner_reminder_time", "VARCHAR(10) DEFAULT '20:00'"),
    ("user_settings", "snack_reminder_time", "VARCHAR(10) DEFAULT '17:00'"),
    ("user_settings", "streak_reminders_enabled", "INTEGER DEFAULT 1"),
    ("user_settings", "streak_reminder_time", "VARCHAR(10) DEFAULT '21:30'"),
    ("user_settings", "macro_adherence_reminders_enabled", "INTEGER DEFAULT 1"),
    ("user_settings", "timezone", "VARCHAR(50) DEFAULT 'UTC'"),
    ("meals", "total_protein", "FLOAT DEFAULT 0.0"),
    ("meals", "total_carbs", "FLOAT DEFAULT 0.0"),
    ("meals", "total_fat", "FLOAT DEFAULT 0.0"),
    ("meals", "image_url", "VARCHAR(500)"),
    ("food_items", "protein", "FLOAT DEFAULT 0.0"),
    ("food_items", "carbs", "FLOAT DEFAULT 0.0"),
    ("food_items", "fat", "FLOAT DEFAULT 0.0"),
    ("users", "email", "VARCHAR(255)"),
    ("users", "avatar_url", "VARCHAR(500)"),
)

_IDEMPOTENT_INDEXES: tuple[tuple[str, str], ...] = (
    ("ix_meals_user_date", "CREATE INDEX IF NOT EXISTS ix_meals_user_date ON meals (user_id, meal_date);"),
    ("ix_food_items_meal_id", "CREATE INDEX IF NOT EXISTS ix_food_items_meal_id ON food_items (meal_id);"),
)


# === Rate Limiting ===


def get_rate_limit_key(request: Request) -> str:
    """Key rate limits by authenticated user ID from JWT, falling back to client IP."""
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.startswith("Bearer "):
        token = auth_header.split(" ", 1)[1].strip()
        try:
            payload = decode_jwt_token(token)
            if isinstance(payload, dict) and "sub" in payload:
                return f"user:{payload['sub']}"
        except (ValueError, TypeError, KeyError, AttributeError):
            pass

    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "127.0.0.1"


# CRITICAL (H1): Keep `limiter` and `get_rate_limit_key` in `app.main` and initialize
# `limiter` BEFORE importing routers below, because `app.routers.meals` imports
# `limiter` from `app.main` at module import time.
limiter = Limiter(key_func=get_rate_limit_key)

from app.routers import (  # noqa: E402
    auth,
    calendar,
    coach,
    coupons,
    daily_summary,
    health,
    meals,
    notifications,
    payments,
    settings,
    stats,
    steps,
    subscription,
    weight,
)


# === Schema & Startup Helpers ===


async def _execute_ddl_safely(conn: AsyncConnection, sql: str, label: str) -> None:
    """Execute an idempotent DDL statement, logging non-fatal failures at debug level."""
    try:
        await conn.execute(text(sql))
    except SQLAlchemyError as exc:
        logger.debug("%s note: %s", label, exc)


async def init_db_schema(conn: AsyncConnection) -> None:
    """Ensure database tables and all incremental schema columns/indexes exist."""
    await conn.run_sync(Base.metadata.create_all)
    is_pg = "postgresql" in str(conn.engine.url)

    for table, col, col_def in _SCHEMA_COLUMNS:
        if_not_exists = "IF NOT EXISTS " if is_pg else ""
        stmt = f"ALTER TABLE {table} ADD COLUMN {if_not_exists}{col} {col_def};"
        await _execute_ddl_safely(conn, stmt, f"Column {table}.{col}")

    if is_pg:
        await _execute_ddl_safely(
            conn,
            "ALTER TABLE users ALTER COLUMN phone DROP NOT NULL;",
            "users.phone nullable",
        )
        await _execute_ddl_safely(
            conn,
            "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email ON users (email);",
            "ix_users_email",
        )

    for index_name, ddl in _IDEMPOTENT_INDEXES:
        await _execute_ddl_safely(conn, ddl, index_name)


async def _seed_default_coupons() -> None:
    """Ensure default 100%-discount launch coupons exist in the database."""
    try:
        async with AsyncSessionLocal() as session:
            for code in _DEFAULT_LAUNCH_COUPONS:
                stmt = select(Coupon).where(func.upper(Coupon.code) == code)
                if (await session.execute(stmt)).scalar_one_or_none() is None:
                    session.add(
                        Coupon(
                            code=code,
                            discount_percentage=_DEFAULT_COUPON_DISCOUNT_PCT,
                            duration_days=_DEFAULT_COUPON_DURATION_DAYS,
                            max_uses=None,
                            times_used=0,
                            is_active=True,
                        )
                    )
            await session.commit()
            logger.info("Default access coupons verified (%s)", ", ".join(_DEFAULT_LAUNCH_COUPONS))
    except SQLAlchemyError as exc:
        logger.warning("Could not auto-seed default coupons: %s", exc)


@asynccontextmanager
async def lifespan(_application: FastAPI) -> AsyncIterator[None]:
    """Initialize schema & seed coupons on startup; close Redis & DB pool on shutdown."""
    logger.info("CoreControl starting up...")
    async with engine.begin() as conn:
        await init_db_schema(conn)
    logger.info("Database tables & macro schema verified")

    await _seed_default_coupons()
    yield

    logger.info("CoreControl shutting down...")
    try:
        await close_redis_client()
    except (httpx.HTTPError, RuntimeError, OSError) as exc:
        logger.warning("Error closing redis client during shutdown: %s", exc)
    await engine.dispose()


# === App Factory & Middleware ===


def _build_cors_kwargs(cfg: Settings) -> dict[str, Any]:
    """Build CORSMiddleware keyword arguments with strict origins in production."""
    configured = [o.strip() for o in cfg.FRONTEND_ORIGIN.split(",") if o.strip()]

    if cfg.APP_ENV == "production":
        origins = list(_PROD_BASE_ORIGINS)
        for origin in configured:
            if (origin.startswith("http://") or origin.startswith("https://")) and origin not in origins:
                origins.append(origin)
        return {
            "allow_origins": origins,
            "allow_credentials": True,
            "allow_methods": ["*"],
            "allow_headers": ["*"],
        }

    origins = list(configured)
    for origin in _DEV_BASE_ORIGINS:
        if origin not in origins:
            origins.append(origin)
    return {
        "allow_origins": origins,
        "allow_credentials": True,
        "allow_methods": ["*"],
        "allow_headers": ["*"],
        "allow_origin_regex": _DEV_ORIGIN_REGEX,
    }


app = FastAPI(
    title="CoreControl API",
    description="Calorie tracking powered by Gemini AI",
    version="1.0.0",
    lifespan=lifespan,
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(SlowAPIMiddleware)
app.add_middleware(CORSMiddleware, **_build_cors_kwargs(app_settings))


# === Exception Handlers ===


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    """Log server-side HTTP errors and mask internal details in production."""
    # CRITICAL (L3): Keep reading module-level `app_settings.APP_ENV` (not `get_settings()`)
    # so monkeypatching `app.main.app_settings.APP_ENV` in tests takes effect.
    if exc.status_code >= 500:
        logger.error("HTTP %s at %s: %s", exc.status_code, request.url.path, exc.detail)
        if app_settings.APP_ENV == "production":
            return JSONResponse(status_code=500, content={"detail": _PROD_INTERNAL_ERROR_DETAIL})
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail},
        headers=getattr(exc, "headers", None),
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Catch unhandled exceptions and mask stack/error details in production."""
    logger.error("Unhandled exception at %s: %s", request.url.path, exc, exc_info=True)
    # CRITICAL (L3): Keep reading module-level `app_settings.APP_ENV`.
    detail = (
        _PROD_INTERNAL_ERROR_DETAIL
        if app_settings.APP_ENV == "production"
        else f"Internal Server Error: {exc}"
    )
    return JSONResponse(status_code=500, content={"detail": detail})


# === Router Registration ===


for _router in (
    auth.router,
    meals.router,
    daily_summary.router,
    settings.router,
    calendar.router,
    stats.router,
    weight.router,
    steps.router,
    health.router,
    subscription.router,
    coupons.router,
    payments.router,
    notifications.router,
    coach.router,
):
    app.include_router(_router)
