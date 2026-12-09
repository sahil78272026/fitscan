import logging
from datetime import date, datetime, timedelta
from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user, require_active_subscription
from app.models.step import StepLog
from app.models.user import User

logger = logging.getLogger("corecontrol.routers.steps")

router = APIRouter(prefix="/api/steps", tags=["Step Tracking"])


# === Constants & Schemas ===

KCAL_PER_STEP = 0.04
DAILY_RESTING_BURN_KCAL = 1680.0


class StepLogPayload(BaseModel):
    step_count: int = Field(..., ge=0, description="Steps taken")
    calories_burned: Optional[float] = Field(None, ge=0, description="Calories burned (e.g. from Health Connect)")
    logged_date: Optional[date] = Field(None, description="Date for step log (default: today)")


class StepLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    step_count: int
    calories_burned: float
    logged_date: date


class StepHistoryResponse(BaseModel):
    logs: List[StepLogResponse]
    total_steps_7d: int
    average_steps_7d: int
    total_calories_7d: float


# === Helpers ===

def calculate_step_calories(steps: int) -> float:
    """Calculate estimated calories burned based on step count (~0.04 kcal / step)."""
    return round(steps * KCAL_PER_STEP, 1)


def _estimate_total_calories(
    step_count: int,
    target_date: date,
    calories_burned: Optional[float],
) -> float:
    """Use Health Connect calories if positive, otherwise estimate elapsed resting + active burn."""
    if calories_burned is not None and calories_burned > 0:
        return round(float(calories_burned), 1)

    now = datetime.now()
    elapsed_hours = (now.hour + now.minute / 60.0) if target_date == date.today() else 24.0
    resting_burn = DAILY_RESTING_BURN_KCAL * (elapsed_hours / 24.0)
    active_burn = calculate_step_calories(step_count)
    return round(resting_burn + active_burn, 1)


# === Routes ===

@router.post("", response_model=StepLogResponse)
async def log_steps(
    payload: StepLogPayload,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
) -> StepLog:
    """Log or update step count for a given date."""
    target_date = payload.logged_date or date.today()
    calories = _estimate_total_calories(payload.step_count, target_date, payload.calories_burned)

    result = await db.execute(
        select(StepLog).where(
            StepLog.user_id == current_user.id,
            StepLog.logged_date == target_date,
        )
    )
    step_entry = result.scalar_one_or_none()

    if step_entry:
        step_entry.step_count = payload.step_count
        step_entry.calories_burned = calories
    else:
        step_entry = StepLog(
            user_id=current_user.id,
            step_count=payload.step_count,
            calories_burned=calories,
            logged_date=target_date,
        )
        db.add(step_entry)

    await db.commit()
    await db.refresh(step_entry)
    logger.info("Logged %s steps (%s kcal) for user #%s on %s", payload.step_count, calories, current_user.id, target_date)
    return step_entry


@router.get("/daily", response_model=StepLogResponse)
async def get_daily_steps(
    logged_date: Optional[date] = Query(None, description="Target date (default: today)"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> StepLog | StepLogResponse:
    """Get step count for a specific date (defaults to today)."""
    target_date = logged_date or date.today()

    result = await db.execute(
        select(StepLog).where(
            StepLog.user_id == current_user.id,
            StepLog.logged_date == target_date,
        )
    )
    step_entry = result.scalar_one_or_none()

    if not step_entry:
        return StepLogResponse(
            id=0,
            step_count=0,
            calories_burned=0.0,
            logged_date=target_date,
        )

    return step_entry


@router.get("/history", response_model=StepHistoryResponse)
async def get_step_history(
    days: int = Query(7, ge=1, le=365, description="Days of history to fetch"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> StepHistoryResponse:
    """Fetch step count history and 7-day average metrics."""
    start_date = date.today() - timedelta(days=days - 1)

    result = await db.execute(
        select(StepLog)
        .where(
            StepLog.user_id == current_user.id,
            StepLog.logged_date >= start_date,
        )
        .order_by(StepLog.logged_date.asc())
    )
    logs = list(result.scalars().all())

    seven_days_ago = date.today() - timedelta(days=6)
    logs_7d = [log for log in logs if log.logged_date >= seven_days_ago]

    total_steps_7d = sum(log.step_count for log in logs_7d)
    average_steps_7d = int(total_steps_7d / max(len(logs_7d), 1))
    total_calories_7d = round(sum(log.calories_burned for log in logs_7d), 1)

    return StepHistoryResponse(
        logs=logs,
        total_steps_7d=total_steps_7d,
        average_steps_7d=average_steps_7d,
        total_calories_7d=total_calories_7d,
    )
