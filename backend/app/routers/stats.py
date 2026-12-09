import logging
from datetime import date, timedelta
from typing import Any
from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.meal import Meal
from app.models.user import User
from app.services.meal_service import get_or_create_settings

logger = logging.getLogger("corecontrol.routers.stats")

router = APIRouter(prefix="/api/stats", tags=["Stats & Gamification"])


# === Constants ===

ADHERENCE_LOOKBACK_DAYS = 90
ON_TARGET_TOLERANCE = 0.15
CLOSE_TOLERANCE = 0.30


# === Helpers ===

def _to_date(val: Any) -> date:
    if isinstance(val, str):
        return date.fromisoformat(val)
    if hasattr(val, "date") and callable(val.date):
        return val.date()
    return val


async def _fetch_daily_meal_stats(
    db: AsyncSession,
    user_id: int,
    start_date: date,
) -> dict[date, dict[str, int]]:
    """Aggregate daily calories, meal counts, and image counts since start_date."""
    result = await db.execute(
        select(
            Meal.meal_date,
            func.sum(Meal.total_calories).label("total_calories"),
            func.count(Meal.id).label("meal_count"),
            func.count(Meal.image_url).label("image_count"),
        )
        .where(
            Meal.user_id == user_id,
            Meal.meal_date >= start_date,
        )
        .group_by(Meal.meal_date)
        .order_by(Meal.meal_date.desc())
    )

    daily_map: dict[date, dict[str, int]] = {}
    for row in result.all():
        daily_map[_to_date(row.meal_date)] = {
            "calories": row.total_calories or 0,
            "meal_count": row.meal_count or 0,
            "image_count": row.image_count or 0,
        }
    return daily_map


def _compute_streak(daily_map: dict[date, dict[str, int]], today: date) -> int:
    """Count consecutive days (ending today or yesterday) with at least one logged meal."""
    yesterday = today - timedelta(days=1)
    if today in daily_map and daily_map[today]["meal_count"] > 0:
        check_date: date | None = today
    elif yesterday in daily_map and daily_map[yesterday]["meal_count"] > 0:
        check_date = yesterday
    else:
        check_date = None

    streak = 0
    while check_date and check_date in daily_map and daily_map[check_date]["meal_count"] > 0:
        streak += 1
        check_date -= timedelta(days=1)
    return streak


def _build_seven_day_grid(
    daily_map: dict[date, dict[str, int]],
    today: date,
    calorie_goal: int,
) -> tuple[list[dict[str, Any]], float]:
    """Build the 7-day adherence grid and compute weekly adherence percentage."""
    days_met_goal = 0
    seven_day_grid: list[dict[str, Any]] = []

    for offset in range(6, -1, -1):
        day_date = today - timedelta(days=offset)
        day_data = daily_map.get(day_date)

        if not (day_data and day_data["meal_count"] > 0):
            status = "no_log"
            score = 0.0
            logged_cals = 0
            met_goal = False
        else:
            logged_cals = day_data["calories"]
            diff_pct = abs(logged_cals - calorie_goal) / calorie_goal
            met_goal = diff_pct <= ON_TARGET_TOLERANCE

            if met_goal:
                status = "on_target"
                score = 100.0
                days_met_goal += 1
            elif diff_pct <= CLOSE_TOLERANCE:
                status = "close"
                score = 50.0
            else:
                status = "off_target"
                score = 0.0

        seven_day_grid.append({
            "date": day_date.strftime("%Y-%m-%d"),
            "day_name": day_date.strftime("%a"),
            "calories": logged_cals,
            "status": status,
            "score": round(score, 1),
            "met_goal": met_goal,
        })

    weekly_adherence_score = round((days_met_goal / 7.0) * 100.0, 1)
    return seven_day_grid, weekly_adherence_score


def _build_badges(current_streak: int) -> list[dict[str, Any]]:
    """Build engagement streak badge statuses."""
    return [
        {
            "id": "streak_3",
            "title": "3-Day Warmup",
            "icon": "flame",
            "description": "Log meals for 3 consecutive days",
            "unlocked": current_streak >= 3,
        },
        {
            "id": "streak_7",
            "title": "7-Day Warrior",
            "icon": "zap",
            "description": "Log meals for 7 consecutive days",
            "unlocked": current_streak >= 7,
        },
        {
            "id": "macro_master",
            "title": "15-Day Macro Master",
            "icon": "target",
            "description": "Log meals for 15 consecutive days",
            "unlocked": current_streak >= 15,
        },
        {
            "id": "streak_30",
            "title": "30-Day Legend",
            "icon": "trophy",
            "description": "Log meals for 30 consecutive days",
            "unlocked": current_streak >= 30,
        },
    ]


# === Routes ===

@router.get("/adherence")
async def get_adherence_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Get streak, 7-day adherence score, 7-day history status, and unlocked badges."""
    today = date.today()
    settings = await get_or_create_settings(db, current_user.id)
    calorie_goal = settings.calorie_goal or 2000

    query_start_date = today - timedelta(days=ADHERENCE_LOOKBACK_DAYS)
    daily_map = await _fetch_daily_meal_stats(db, current_user.id, query_start_date)
    current_streak = _compute_streak(daily_map, today)
    seven_day_grid, weekly_adherence_score = _build_seven_day_grid(daily_map, today, calorie_goal)
    badges = _build_badges(current_streak)

    return {
        "current_streak": current_streak,
        "weekly_adherence_score": weekly_adherence_score,
        "calorie_goal": calorie_goal,
        "seven_day_grid": seven_day_grid,
        "badges": badges,
    }
