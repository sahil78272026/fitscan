import asyncio
import inspect
import logging
import time
from collections.abc import AsyncGenerator, Generator
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.schemas.health import HealthResponse

# === Constants ===

logger = logging.getLogger("corecontrol.routers.health")

_HEALTH_PING_TIMEOUT_SECONDS = 5.0
_APP_NAME = "CoreControl"

router = APIRouter(tags=["Health"])


# === DB Acquisition Helpers ===


async def _finish_async_gen(agen: AsyncGenerator[Any, Any]) -> None:
    """Advance and close an async generator dependency during health teardown."""
    try:
        await anext(agen)
    except (StopAsyncIteration, GeneratorExit):
        pass
    except Exception as cleanup_exc:
        logger.warning(f"Database session async cleanup warning: {cleanup_exc}")
    finally:
        try:
            await agen.aclose()
        except Exception:
            pass


def _finish_sync_gen(gen: Generator[Any, Any, Any]) -> None:
    """Advance and close a sync generator dependency during health teardown."""
    try:
        next(gen)
    except (StopIteration, GeneratorExit):
        pass
    except Exception as cleanup_exc:
        logger.warning(f"Database session sync cleanup warning: {cleanup_exc}")
    finally:
        try:
            gen.close()
        except Exception:
            pass


async def _safe_rollback(db: AsyncSession | None) -> None:
    """Best-effort rollback so health probe sessions do not retain open transactions."""
    if db is None:
        return
    try:
        await db.rollback()
    except (SQLAlchemyError, RuntimeError, OSError, asyncio.TimeoutError) as exc:
        logger.debug("Health check rollback skipped: %s", exc)


async def get_health_db(request: Request) -> AsyncGenerator[AsyncSession | None, None]:
    """
    Safely acquire a database session for health monitoring.
    Respects FastAPI dependency overrides for get_db and get_health_db,
    guarantees single-yield execution to prevent 'generator didn't stop' runtime crashes,
    and catches any engine, connection pool, or dependency resolution exceptions
    so the health check endpoint returns a graceful degraded response.
    """
    db_factory = request.app.dependency_overrides.get(get_db, get_db)
    session: AsyncSession | None = None
    yielded = False
    try:
        if inspect.isasyncgenfunction(db_factory):
            agen = db_factory()
            try:
                session = await anext(agen)
                yielded = True
                yield session
            finally:
                await _finish_async_gen(agen)
        elif inspect.isgeneratorfunction(db_factory):
            gen = db_factory()
            try:
                session = next(gen)
                yielded = True
                yield session
            finally:
                _finish_sync_gen(gen)
        elif inspect.iscoroutinefunction(db_factory):
            session = await db_factory()
            yielded = True
            yield session
        elif callable(db_factory):
            session = db_factory()
            if inspect.isawaitable(session):
                session = await session
            yielded = True
            yield session
        elif hasattr(db_factory, "execute"):
            session = db_factory
            yielded = True
            yield session
        else:
            yielded = True
            yield None
    except Exception as exc:
        if not yielded:
            logger.warning(f"Failed to acquire database session for health check: {exc}")
            yield None
        else:
            logger.warning(f"Error during health check database teardown: {exc}")


# === Health Check Endpoint ===


@router.api_route("/health", methods=["GET", "HEAD"], response_model=HealthResponse)
@router.api_route("/health/", methods=["GET", "HEAD"], response_model=HealthResponse, include_in_schema=False)
@router.api_route("/api/v1/health", methods=["GET", "HEAD"], response_model=HealthResponse)
@router.api_route("/api/v1/health/", methods=["GET", "HEAD"], response_model=HealthResponse, include_in_schema=False)
@router.api_route("/api/health", methods=["GET", "HEAD"], response_model=HealthResponse)
@router.api_route("/api/health/", methods=["GET", "HEAD"], response_model=HealthResponse, include_in_schema=False)
async def check_health(db: AsyncSession | None = Depends(get_health_db)) -> HealthResponse:
    """
    Comprehensive health check and latency monitoring endpoint.

    Pings the database asynchronously, measures roundtrip query latency in milliseconds,
    and returns overall service and database connection status with ISO 8601 timestamp.
    """
    overall_status = "healthy"
    db_status = "connected"
    latency_ms: float | None = None

    try:
        if db is None:
            raise RuntimeError("Database session unavailable")

        # Ping database with non-blocking async query and bounded timeout
        start_time = time.perf_counter()
        res = await asyncio.wait_for(db.execute(text("SELECT 1")), timeout=_HEALTH_PING_TIMEOUT_SECONDS)
        if hasattr(res, "scalar") and callable(res.scalar):
            ping_val = res.scalar()
            if inspect.isawaitable(ping_val):
                ping_val = await ping_val
            if ping_val is not None and ping_val != 1:
                raise RuntimeError(f"Unexpected database ping scalar result: {ping_val}")
        latency_ms = round((time.perf_counter() - start_time) * 1000, 2)
        await _safe_rollback(db)
    except Exception as exc:
        logger.warning(f"Database health check probe failed: {exc}")
        overall_status = "degraded"
        db_status = "error"
        latency_ms = None
        await _safe_rollback(db)

    return HealthResponse(
        status=overall_status,
        database=db_status,
        database_status=db_status,
        database_latency_ms=latency_ms,
        latency_ms=latency_ms,
        timestamp=datetime.now(timezone.utc),
        app=_APP_NAME,
    )
