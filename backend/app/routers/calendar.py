import calendar as py_calendar
import logging
from datetime import date
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.meal import Meal
from app.models.user import User
from app.schemas.calendar import CalendarDayResponse, CalendarMonthResponse

logger = logging.getLogger("corecontrol.routers.calendar")

router = APIRouter(prefix="/api/calendar", tags=["Calendar"])


# === Routes ===

@router.get("/month", response_model=CalendarMonthResponse)
async def get_calendar_month(
    year: int = Query(..., ge=2020, le=2100),
    month: int = Query(..., ge=1, le=12),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CalendarMonthResponse:
    """Get calendar data for a month — which days have meals and their calorie totals."""
    start_date = date(year, month, 1)
    last_day = py_calendar.monthrange(year, month)[1]
    end_date = date(year, month, last_day)

    result = await db.execute(
        select(
            Meal.meal_date,
            func.sum(Meal.total_calories).label("total_calories"),
            func.count(Meal.id).label("meal_count"),
            func.coalesce(func.sum(Meal.total_protein), 0.0).label("total_protein"),
            func.coalesce(func.sum(Meal.total_carbs), 0.0).label("total_carbs"),
            func.coalesce(func.sum(Meal.total_fat), 0.0).label("total_fat"),
        )
        .where(
            Meal.user_id == current_user.id,
            Meal.meal_date >= start_date,
            Meal.meal_date <= end_date,
        )
        .group_by(Meal.meal_date)
        .order_by(Meal.meal_date)
    )

    days = [
        CalendarDayResponse(
            date=row.meal_date,
            total_calories=row.total_calories,
            meal_count=row.meal_count,
            total_protein=round(float(row.total_protein or 0.0), 1),
            total_carbs=round(float(row.total_carbs or 0.0), 1),
            total_fat=round(float(row.total_fat or 0.0), 1),
        )
        for row in result.all()
    ]

    return CalendarMonthResponse(year=year, month=month, days=days)
