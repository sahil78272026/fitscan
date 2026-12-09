import json
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user, require_active_subscription
from app.models.settings import UserSettings
from app.models.user import User
from app.schemas.meal import DailySummaryResponse
from app.services.gemini_service import generate_morning_briefing
from app.services.meal_service import get_daily_summary, get_or_create_settings

logger = logging.getLogger("corecontrol.routers.daily_summary")

router = APIRouter(prefix="/api/daily-summary", tags=["Daily Summary"])


# === Helpers ===

MORNING_WINDOW_START_HOUR = 5
MORNING_WINDOW_END_HOUR = 12


def _check_morning_briefing_eligibility(
    settings: UserSettings,
    client_hour: Optional[int],
    today: date,
) -> Optional[dict[str, Any]]:
    """Return a hidden-briefing response dict if user settings/time/frequency disallow briefing, else None."""
    if not bool(getattr(settings, "morning_briefing_enabled", 1) != 0):
        return {"visible": False, "reason": "disabled_by_user"}

    current_hour = client_hour if client_hour is not None else datetime.now(timezone.utc).hour
    if not (MORNING_WINDOW_START_HOUR <= current_hour <= MORNING_WINDOW_END_HOUR):
        return {
            "visible": False,
            "reason": f"outside_morning_window (morning is 5:00 AM - 12:00 PM, current is {current_hour}:00)",
        }

    frequency = getattr(settings, "morning_briefing_frequency", "daily") or "daily"
    weekday = today.weekday()  # Monday = 0, Sunday = 6
    if frequency == "weekdays" and weekday >= 5:
        return {"visible": False, "reason": "frequency_weekdays_only"}
    if frequency == "weekly" and weekday != 0:
        return {"visible": False, "reason": "frequency_weekly_monday_only"}

    return None


def _get_cached_morning_briefing(settings: UserSettings, today_str: str) -> Optional[dict[str, Any]]:
    """Return cached morning briefing response if today's briefing is already stored."""
    if not settings.morning_briefing_cache:
        return None
    try:
        cached_data = json.loads(settings.morning_briefing_cache)
    except (json.JSONDecodeError, TypeError):
        return None

    if isinstance(cached_data, dict) and cached_data.get("date") == today_str and "briefing" in cached_data:
        return {
            "visible": True,
            "date": today_str,
            "briefing": cached_data["briefing"],
            "from_cache": True,
        }
    return None


def _format_yesterday_meals_for_briefing(yesterday_meals: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Extract lightweight meal summaries for the morning briefing prompt."""
    return [
        {
            "meal_type": m.get("meal_type"),
            "total_calories": m.get("total_calories", 0),
            "raw_input": m.get("raw_input", ""),
            "food_items": [
                {"name": item.get("name"), "calories": item.get("calories", 0)}
                for item in (m.get("food_items") or [])
            ],
        }
        for m in yesterday_meals
    ]


# === Routes ===


@router.get("", response_model=DailySummaryResponse)
async def daily_summary(
    target_date: Optional[date] = Query(None, alias="date", description="Date to get summary for (default: today)"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get calorie summary for a specific date (default: today)."""
    return await get_daily_summary(db, current_user.id, target_date)


@router.get("/morning-briefing")
async def get_morning_briefing_endpoint(
    client_hour: Optional[int] = Query(None, description="Current local hour of user (0-23) to respect local timezone"),
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
):
    """
    Get personalized AI morning welcome feedback & daily improvements based on yesterday's nutrition.
    Respects user configurable start hour, end hour, frequency, and caches response per day.
    """
    settings = await get_or_create_settings(db, current_user.id)
    today = date.today()

    ineligible = _check_morning_briefing_eligibility(settings, client_hour, today)
    if ineligible is not None:
        return ineligible

    today_str = today.isoformat()
    cached_response = _get_cached_morning_briefing(settings, today_str)
    if cached_response is not None:
        return cached_response

    yesterday_summary = await get_daily_summary(db, current_user.id, today - timedelta(days=1))
    formatted_meals = _format_yesterday_meals_for_briefing(yesterday_summary.get("meals") or [])

    briefing = await generate_morning_briefing(
        user_name=current_user.name or (current_user.email or "").split("@")[0] or "Friend",
        goal_type=settings.goal_type or "fat_loss",
        diet_type=settings.diet_type or "veg",
        calorie_goal=settings.calorie_goal or 2000,
        protein_goal=settings.protein_goal or 150,
        carbs_goal=settings.carbs_goal or 200,
        fat_goal=settings.fat_goal or 65,
        yesterday_calories=yesterday_summary.get("total_calories", 0),
        yesterday_protein=yesterday_summary.get("total_protein", 0.0),
        yesterday_carbs=yesterday_summary.get("total_carbs", 0.0),
        yesterday_fat=yesterday_summary.get("total_fat", 0.0),
        yesterday_meal_count=yesterday_summary.get("meal_count", 0),
        yesterday_meals=formatted_meals,
    )

    try:
        settings.morning_briefing_cache = json.dumps({"date": today_str, "briefing": briefing})
        await db.commit()
    except (SQLAlchemyError, TypeError, ValueError) as e:
        logger.warning(f"Failed to cache morning briefing for user #{current_user.id}: {e}")

    return {
        "visible": True,
        "date": today_str,
        "briefing": briefing,
        "from_cache": False,
    }
