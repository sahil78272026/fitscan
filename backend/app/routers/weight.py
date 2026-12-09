import logging
from datetime import date, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user, require_active_subscription
from app.models.user import User
from app.models.weight import WeightLog
from app.services.meal_service import get_or_create_settings

logger = logging.getLogger("corecontrol.routers.weight")

router = APIRouter(prefix="/api/weight", tags=["Weight Tracking"])


# === Constants & Schemas ===

MIN_WEIGHT_KG = 25.0
MAX_WEIGHT_KG = 300.0


class WeightLogPayload(BaseModel):
    weight_kg: float = Field(..., ge=MIN_WEIGHT_KG, le=MAX_WEIGHT_KG, description="Weight in kilograms (25–300 kg)")
    logged_date: Optional[date] = Field(None, description="Date for weight entry (default: today)")


class WeightLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    weight_kg: float
    logged_date: date


class WeightHistoryResponse(BaseModel):
    logs: list[WeightLogResponse]
    start_weight: Optional[float] = None
    current_weight: Optional[float] = None
    net_change_kg: Optional[float] = None


# === Helpers ===

def _is_valid_weight(weight: Optional[float]) -> bool:
    return weight is not None and MIN_WEIGHT_KG <= weight <= MAX_WEIGHT_KG


async def _sync_settings_weight(db: AsyncSession, user_id: int, weight_kg: float) -> None:
    """Keep user_settings current weight (and initial baseline weight) synchronized."""
    settings = await get_or_create_settings(db, user_id)
    if settings.start_weight_kg is None and _is_valid_weight(settings.weight_kg):
        settings.start_weight_kg = settings.weight_kg
    settings.weight_kg = weight_kg


# === Routes ===

@router.post("", response_model=WeightLogResponse)
async def log_weight(
    payload: WeightLogPayload,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
) -> WeightLog:
    """Log or update body weight for a given date (validated to 25–300 kg)."""
    if not _is_valid_weight(payload.weight_kg):
        raise HTTPException(
            status_code=422,
            detail="Weight must be between 25 and 300 kg.",
        )

    target_date = payload.logged_date or date.today()
    rounded_weight = round(payload.weight_kg, 2)

    result = await db.execute(
        select(WeightLog).where(
            WeightLog.user_id == current_user.id,
            WeightLog.logged_date == target_date,
        )
    )
    weight_entry = result.scalar_one_or_none()

    if weight_entry:
        weight_entry.weight_kg = rounded_weight
    else:
        weight_entry = WeightLog(
            user_id=current_user.id,
            weight_kg=rounded_weight,
            logged_date=target_date,
        )
        db.add(weight_entry)

    await _sync_settings_weight(db, current_user.id, rounded_weight)
    await db.commit()
    await db.refresh(weight_entry)
    logger.info("Logged weight %skg for user #%s on %s", weight_entry.weight_kg, current_user.id, target_date)
    return weight_entry


@router.get("/history", response_model=WeightHistoryResponse)
async def get_weight_history(
    days: int = Query(30, ge=7, le=365, description="Days of history to fetch"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> WeightHistoryResponse:
    """Get weight history for chart rendering, ignoring any out-of-range (<25 or >300 kg) values."""
    settings = await get_or_create_settings(db, current_user.id)
    valid_weight_filter = (
        WeightLog.user_id == current_user.id,
        WeightLog.weight_kg >= MIN_WEIGHT_KG,
        WeightLog.weight_kg <= MAX_WEIGHT_KG,
    )

    earliest_res = await db.execute(
        select(WeightLog)
        .where(*valid_weight_filter)
        .order_by(WeightLog.logged_date.asc(), WeightLog.id.asc())
        .limit(1)
    )
    first_log = earliest_res.scalar_one_or_none()

    latest_res = await db.execute(
        select(WeightLog)
        .where(*valid_weight_filter)
        .order_by(WeightLog.logged_date.desc(), WeightLog.id.desc())
        .limit(1)
    )
    latest_log = latest_res.scalar_one_or_none()

    settings_weight = settings.weight_kg if _is_valid_weight(settings.weight_kg) else None
    start_weight = settings.start_weight_kg if _is_valid_weight(settings.start_weight_kg) else None
    if start_weight is None:
        start_weight = first_log.weight_kg if first_log else settings_weight

    current_weight = latest_log.weight_kg if latest_log else settings_weight
    net_change_kg = (
        round(current_weight - start_weight, 2)
        if start_weight is not None and current_weight is not None
        else None
    )

    start_date = date.today() - timedelta(days=days)
    result = await db.execute(
        select(WeightLog)
        .where(*valid_weight_filter, WeightLog.logged_date >= start_date)
        .order_by(WeightLog.logged_date.asc())
    )
    logs = list(result.scalars().all())

    return WeightHistoryResponse(
        logs=logs,
        start_weight=start_weight,
        current_weight=current_weight,
        net_change_kg=net_change_kg,
    )


@router.delete("/{log_id}")
async def delete_weight_log(
    log_id: int,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Delete a specific weight entry."""
    result = await db.execute(
        select(WeightLog).where(
            WeightLog.id == log_id,
            WeightLog.user_id == current_user.id,
        )
    )
    log_entry = result.scalar_one_or_none()
    if not log_entry:
        raise HTTPException(status_code=404, detail="Weight log entry not found")

    await db.delete(log_entry)
    await db.commit()
    return {"message": "Weight log deleted"}
