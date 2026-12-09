from collections.abc import AsyncIterator
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import get_settings

# === Constants ===

_POOL_RECYCLE_SECONDS = 300
_PG_POOL_SIZE = 5
_PG_MAX_OVERFLOW = 10
_PG_POOL_TIMEOUT_SECONDS = 30


# === Engine & Session Helpers ===


def _normalize_async_db_url(raw_url: str) -> str:
    """Convert sync PostgreSQL URL prefixes to asyncpg driver URLs."""
    for prefix in ("postgresql://", "postgres://"):
        if raw_url.startswith(prefix):
            return raw_url.replace(prefix, "postgresql+asyncpg://", 1)
    return raw_url


def _build_engine_kwargs(url: str) -> dict[str, Any]:
    """Build SQLAlchemy async engine options tailored to SQLite vs. PostgreSQL."""
    kwargs: dict[str, Any] = {
        "echo": False,
        "pool_pre_ping": True,
        "pool_recycle": _POOL_RECYCLE_SECONDS,
    }
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    else:
        kwargs["pool_size"] = _PG_POOL_SIZE
        kwargs["max_overflow"] = _PG_MAX_OVERFLOW
        kwargs["pool_timeout"] = _PG_POOL_TIMEOUT_SECONDS
    return kwargs


# === Engine & Session Setup ===

settings = get_settings()
db_url = _normalize_async_db_url(settings.DATABASE_URL)
is_sqlite = db_url.startswith("sqlite")

engine = create_async_engine(db_url, **_build_engine_kwargs(db_url))

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


# === ORM Base & Dependency ===


class Base(DeclarativeBase):
    """Base class for all SQLAlchemy ORM models."""


async def get_db() -> AsyncIterator[AsyncSession]:
    """Yield an async database session and ensure clean context-managed closure."""
    async with AsyncSessionLocal() as session:
        yield session
