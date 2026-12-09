import logging
from datetime import date
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user, require_active_subscription
from app.models.meal import Meal
from app.models.step import StepLog
from app.models.user import User
from app.models.weight import WeightLog
from app.schemas.settings import (
    CalorieGoalUpdate,
    MealPlanSwapRequest,
    ResetDataPayload,
    ResetDataResponse,
    SelectMealPlanPayload,
    SettingsResponse,
    SubscriptionTierUpdate,
    UserGoalUpdate,
)
from app.services.gemini_service import generate_multiple_meal_plans
from app.services.meal_service import (
    get_or_create_settings,
    get_plan_change_availability,
    parse_settings_response_dict,
    save_meal_plan_reorder,
    save_selected_meal_plan,
    swap_meal_plan_slots,
    update_calorie_goal,
    update_user_goals,
)
from app.services.redis_service import cache_delete

logger = logging.getLogger("corecontrol.routers.settings")

router = APIRouter(prefix="/api/settings", tags=["Settings"])


# === Helpers ===

async def _invalidate_today_summary_cache(user_id: int) -> None:
    """Best-effort invalidation of today's cached daily summary for a user."""
    try:
        await cache_delete(f"user:{user_id}:daily_summary:{date.today().isoformat()}")
    except Exception as exc:
        logger.debug("Ignoring daily summary cache invalidation failure for user #%s: %s", user_id, exc)


# === Routes ===

@router.get("", response_model=SettingsResponse)
async def get_settings(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Get current user settings (goals, budget, diet, macros, selected meal plan)."""
    settings = await get_or_create_settings(db, current_user.id)
    return parse_settings_response_dict(settings)


@router.put("/goals", response_model=SettingsResponse)
async def set_user_goals(
    payload: UserGoalUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Save user onboarding goals, budget, diet preferences, and auto-calculate daily macros."""
    settings = await update_user_goals(db, current_user.id, payload.model_dump())
    await _invalidate_today_summary_cache(current_user.id)
    return parse_settings_response_dict(settings)


@router.put("/calorie-goal", response_model=SettingsResponse)
async def set_calorie_goal(
    payload: CalorieGoalUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Update the daily calorie goal."""
    settings = await update_calorie_goal(db, current_user.id, payload.calorie_goal)
    await _invalidate_today_summary_cache(current_user.id)
    return parse_settings_response_dict(settings)


@router.put("/morning-briefing", response_model=SettingsResponse)
async def set_morning_briefing_preferences(
    payload: UserGoalUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Update morning briefing schedule, frequency, or toggle status."""
    settings = await update_user_goals(db, current_user.id, payload.model_dump(exclude_unset=True))
    return parse_settings_response_dict(settings)


@router.post("/meal-plans/suggest")
async def suggest_meal_plans(
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Generate 3 distinct candidate meal plans based on user's current settings."""
    settings = await get_or_create_settings(db, current_user.id)

    # Check 1-change-per-24h rate limit to optimize Gemini AI calls
    can_change, hours_left, _days_left = get_plan_change_availability(settings)
    if not can_change:
        raise HTTPException(
            status_code=429,
            detail=f"Meal plans can be updated once every 24 hours to optimize AI generation. Next update available in {hours_left} hour(s).",
        )

    try:
        plans_data = await generate_multiple_meal_plans(
            goal_type=settings.goal_type or "fat_loss",
            diet_type=settings.diet_type or "veg",
            budget_tier=settings.budget_tier or "moderate",
            workout_time=getattr(settings, "workout_time", "evening") or "evening",
            calorie_goal=settings.calorie_goal or 2000,
            protein_goal=settings.protein_goal or 150,
            carbs_goal=settings.carbs_goal or 200,
            fat_goal=settings.fat_goal or 65,
        )
        return plans_data
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Error generating suggested meal plans: %s", exc)
        raise HTTPException(status_code=500, detail="Failed to generate meal plans. Please try again.")


@router.put("/meal-plan/select", response_model=SettingsResponse)
async def select_meal_plan(
    payload: SelectMealPlanPayload,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Save the user's selected meal plan and update active macro targets."""
    settings = await save_selected_meal_plan(db, current_user.id, payload.meal_plan)
    return parse_settings_response_dict(settings)


@router.post("/meal-plan/swap", response_model=SettingsResponse)
async def swap_meal_plan(
    payload: MealPlanSwapRequest,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """
    Swap slots in the active meal plan or sync a reordered meal plan.
    Critical: Does NOT trigger or consume the 24-hour meal plan suggestion cooldown.
    """
    if payload.source_meal_type and payload.target_meal_type:
        settings = await swap_meal_plan_slots(
            db=db,
            user_id=current_user.id,
            source_meal_type=payload.source_meal_type,
            target_meal_type=payload.target_meal_type,
        )
    elif payload.meal_plan:
        settings = await save_meal_plan_reorder(
            db=db,
            user_id=current_user.id,
            meal_plan=payload.meal_plan,
        )
    else:
        raise HTTPException(
            status_code=400,
            detail="Either source_meal_type & target_meal_type or meal_plan must be provided.",
        )

    return parse_settings_response_dict(settings)


@router.put("/subscription", response_model=SettingsResponse)
async def update_subscription_tier(
    payload: SubscriptionTierUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Reject direct client-side subscription tier updates; upgrades must be verified server-side."""
    logger.warning(
        "Rejected direct subscription tier update attempt by user #%s (requested tier=%r)",
        current_user.id,
        payload.tier,
    )
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Subscription upgrades must be verified via Google Play Billing, Razorpay, or coupon redemption.",
    )


@router.post("/reset-data", response_model=ResetDataResponse)
async def reset_user_data(
    payload: ResetDataPayload,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ResetDataResponse:
    """
    Safely reset personal log history for the current user without deleting their account.
    Requires explicit confirmation == 'RESET'.
    Scope options: 'all_logs', 'meals', 'weights', 'steps'.
    """
    cleared_count = 0

    if payload.scope in ("all_logs", "meals"):
        res = await db.execute(delete(Meal).where(Meal.user_id == current_user.id))
        cleared_count += res.rowcount or 0

    if payload.scope in ("all_logs", "weights"):
        res = await db.execute(delete(WeightLog).where(WeightLog.user_id == current_user.id))
        cleared_count += res.rowcount or 0

    if payload.scope in ("all_logs", "steps"):
        res = await db.execute(delete(StepLog).where(StepLog.user_id == current_user.id))
        cleared_count += res.rowcount or 0

    await db.commit()
    await _invalidate_today_summary_cache(current_user.id)

    logger.info("User #%s reset scope '%s' (%s records cleared).", current_user.id, payload.scope, cleared_count)

    return ResetDataResponse(
        message=f"Successfully reset {payload.scope} records.",
        scope=payload.scope,
        records_cleared=cleared_count,
    )



