import asyncio
import base64
import binascii
import logging
import re
from datetime import date, timedelta
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.main import limiter
from app.middleware.auth import get_current_user, require_active_subscription
from app.models.meal import Meal
from app.models.user import User
from app.schemas.meal import (
    FoodItemPortionUpdate,
    MealCreate,
    MealRecommendationResponse,
    MealResponse,
    MealUpdate,
    ScanImageBase64Request,
)
from app.services.gemini_service import _get_fallback_meal_recommendations, recommend_curated_meals
from app.services.meal_service import (
    create_meal,
    delete_meal,
    get_meals_by_date,
    get_or_create_settings,
    update_food_item_portion,
    update_meal,
)

logger = logging.getLogger("corecontrol.routers.meals")

router = APIRouter(prefix="/api/meals", tags=["Meals"])


# === Helpers ===

ALLOWED_MEAL_TYPES = ("breakfast", "lunch", "dinner", "snack")


def _ai_error_response(status_code: int) -> JSONResponse:
    """Build standardized AI service fallback JSON response for 503/504 errors."""
    return JSONResponse(
        status_code=status_code,
        content={
            "detail": "AI food scanning service timed out. Please enter meal details manually.",
            "error_code": "AI_SERVICE_UNAVAILABLE",
            "fallback_to_manual": True,
        },
    )


def _decode_base64_image_payload(photo_base64: str) -> tuple[bytes, str]:
    """Decode raw or data-URI base64 image string and return `(image_bytes, mime_type)`."""
    b64_str = photo_base64.strip()
    mime_type = "image/jpeg"

    # Extract MIME type from data URI if provided (e.g., data:image/png;base64,...)
    if b64_str.startswith("data:") and ";base64," in b64_str:
        header, b64_str = b64_str.split(";base64,", 1)
        extracted_mime = header.replace("data:", "").strip().lower()
        if extracted_mime in ("image/jpg", "image/pjpeg"):
            mime_type = "image/jpeg"
        elif extracted_mime.startswith("image/"):
            mime_type = extracted_mime
    elif "," in b64_str:
        b64_str = b64_str.split(",", 1)[1]

    b64_clean = b64_str.strip()
    try:
        image_bytes = base64.b64decode(b64_clean, validate=True)
    except (binascii.Error, ValueError):
        pad = len(b64_clean) % 4
        if not pad:
            raise HTTPException(status_code=422, detail="Invalid base64 image encoding")
        try:
            image_bytes = base64.b64decode(b64_clean + ("=" * (4 - pad)), validate=True)
        except (binascii.Error, ValueError) as decode_err:
            raise HTTPException(status_code=422, detail=f"Invalid base64 image encoding: {decode_err}")

    if not image_bytes:
        raise HTTPException(status_code=422, detail="Decoded image data is empty")

    return image_bytes, mime_type


# === Routes ===


@router.post("", response_model=MealResponse, status_code=201)
@limiter.limit("20/minute")
async def log_meal(
    request: Request,
    payload: MealCreate,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
):
    """Log a new meal with text input. Text is analyzed by Gemini AI for calorie & macro breakdown."""
    try:
        return await create_meal(
            db=db,
            user_id=current_user.id,
            raw_input=payload.raw_input,
            meal_type=payload.meal_type,
            target_meal_date=payload.meal_date,
            image_url=payload.image_url,
        )
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except (asyncio.TimeoutError, TimeoutError, httpx.TimeoutException) as e:
        logger.error(f"AI food analysis timed out in log_meal: {e}")
        return _ai_error_response(504)
    except Exception as e:
        logger.error(f"Failed to log meal: {e}")
        return _ai_error_response(503)


@router.post("/scan-image-base64", response_model=MealResponse, status_code=201)
@limiter.limit("10/minute")
async def scan_meal_image_base64(
    request: Request,
    payload: ScanImageBase64Request,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
):
    """Log a meal using Base64 encoded food image JSON payload supporting JPEG, PNG, WebP, GIF, and HEIC."""
    try:
        image_bytes, mime_type = _decode_base64_image_payload(payload.photo_base64)
        target_date = date.fromisoformat(payload.meal_date) if payload.meal_date else date.today()

        return await create_meal(
            db=db,
            user_id=current_user.id,
            raw_input=payload.raw_input or f"Scanned {payload.meal_type} photo",
            meal_type=payload.meal_type,
            target_meal_date=target_date,
            image_bytes=image_bytes,
            mime_type=mime_type,
            image_url=payload.image_url,
        )
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except (asyncio.TimeoutError, TimeoutError, httpx.TimeoutException) as e:
        logger.error(f"AI image scanning timed out (base64): {e}")
        return _ai_error_response(504)
    except Exception as e:
        logger.error(f"Failed to scan base64 meal image: {e}")
        return _ai_error_response(503)


@router.post("/scan-image", response_model=MealResponse, status_code=201)
@limiter.limit("10/minute")
async def scan_meal_image(
    request: Request,
    image: UploadFile = File(...),
    raw_input: Optional[str] = Form(None),
    meal_type: str = Form("lunch"),
    meal_date: Optional[str] = Form(None),
    image_url: Optional[str] = Form(None),
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
):
    """Log a meal using multipart form upload supporting JPEG, PNG, WebP, GIF, and HEIC formats."""
    if meal_type not in ALLOWED_MEAL_TYPES:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid meal_type '{meal_type}'. Must be one of: breakfast, lunch, dinner, snack",
        )

    try:
        image_bytes = await image.read()
        if not image_bytes:
            raise HTTPException(status_code=422, detail="Uploaded image file is empty")

        mime_type = (image.content_type or "image/jpeg").lower()
        if mime_type in ("image/jpg", "image/pjpeg"):
            mime_type = "image/jpeg"

        target_date = date.fromisoformat(meal_date) if meal_date else date.today()

        return await create_meal(
            db=db,
            user_id=current_user.id,
            raw_input=raw_input or f"Scanned {meal_type} photo",
            meal_type=meal_type,
            target_meal_date=target_date,
            image_bytes=image_bytes,
            mime_type=mime_type,
            image_url=image_url,
        )
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except (asyncio.TimeoutError, TimeoutError, httpx.TimeoutException) as e:
        logger.error(f"AI image scanning timed out (multipart): {e}")
        return _ai_error_response(504)
    except Exception as e:
        logger.error(f"Failed to scan meal image: {e}")
        return _ai_error_response(503)


@router.get("/recommendations", response_model=MealRecommendationResponse)
@limiter.limit("5/minute")
async def get_meal_recommendations(
    request: Request,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
):
    """Fetch curated market meal recommendations matched to user budget, diet preference, and macro targets."""
    settings = await get_or_create_settings(db, current_user.id)
    try:
        return await recommend_curated_meals(
            goal_type=settings.goal_type or "fat_loss",
            diet_type=settings.diet_type or "veg",
            budget_tier=settings.budget_tier or "moderate",
            calorie_goal=settings.calorie_goal or 2000,
        )
    except Exception as e:
        logger.error(f"Failed to fetch meal recommendations: {e}. Returning fallback options.")
        return _get_fallback_meal_recommendations(
            goal_type=settings.goal_type or "fat_loss",
            diet_type=settings.diet_type or "veg",
            budget_tier=settings.budget_tier or "moderate",
            calorie_goal=settings.calorie_goal or 2000,
        )


@router.get("/suggestions")
async def get_logged_meal_suggestions(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Build instant, zero-AI meal suggestions from the user's own logged meals and remaining macro targets."""
    today = date.today()
    since = today - timedelta(days=14)
    settings = await get_or_create_settings(db, current_user.id)

    result = await db.execute(
        select(Meal)
        .options(selectinload(Meal.food_items))
        .where(
            Meal.user_id == current_user.id,
            Meal.meal_date >= since,
        )
        .order_by(Meal.logged_at.desc())
    )
    recent_meals = result.scalars().all()

    today_meals = [m for m in recent_meals if m.meal_date == today]
    eaten_cals = sum(int(m.total_calories or 0) for m in today_meals)
    eaten_protein = sum(float(m.total_protein or 0.0) for m in today_meals)

    calorie_goal = int(settings.calorie_goal or 2000)
    protein_goal = float(settings.protein_goal or 150.0)
    remaining_calories = max(0, calorie_goal - eaten_cals)
    remaining_protein = max(0.0, protein_goal - eaten_protein)

    _GENERIC_SCAN_RE = re.compile(r"^(scanned\b.*photo|meal\s*photo|photo\s*meal)$", re.IGNORECASE)
    _LOW_FILL_DRINK_RE = re.compile(r"\b(tea|chai|coffee|latte|espresso|green tea|black tea|juice|nimbu pani|chaas|buttermilk)\b", re.IGNORECASE)

    def _resolve_meal_name(meal: Meal) -> str:
        raw = (meal.raw_input or "").strip()
        if raw and not _GENERIC_SCAN_RE.match(raw):
            return raw
        item_names = [
            (fi.name or "").strip()
            for fi in (meal.food_items or [])
            if (fi.name or "").strip()
        ]
        if item_names:
            return ", ".join(item_names[:3])
        return ""

    def _normalize_meal_key(name: str) -> str:
        # Collapse whitespace/punctuation, normalize number+unit spacing (e.g. "200 g" -> "200g"),
        # and sort comma-separated parts so near-duplicates deduplicate cleanly.
        cleaned = re.sub(r"[^a-z0-9,\s]+", " ", name.lower())
        cleaned = re.sub(
            r"(\d)\s+(g|gm|gms|grams?|ml|kg|oz|cups?|tbsp|tsp)\b",
            r"\1\2",
            cleaned,
        )
        parts = [
            re.sub(r"\s+", " ", p).strip()
            for p in cleaned.split(",")
            if p.strip()
        ]
        if len(parts) > 1:
            return "|".join(sorted(parts))
        return re.sub(r"\s+", " ", cleaned).strip()

    buckets: dict[str, dict] = {}
    for m in recent_meals:
        name = _resolve_meal_name(m)
        if not name:
            continue
        key = _normalize_meal_key(name)
        if not key:
            continue
        b = buckets.get(key)
        if b is None:
            buckets[key] = {
                "name": name,
                "meal_type": (m.meal_type or "lunch").lower(),
                "count": 1,
                "cals_sum": float(m.total_calories or 0),
                "protein_sum": float(m.total_protein or 0.0),
                "carbs_sum": float(m.total_carbs or 0.0),
                "fat_sum": float(m.total_fat or 0.0),
                "image_url": m.image_url,
            }
        else:
            b["count"] += 1
            b["cals_sum"] += float(m.total_calories or 0)
            b["protein_sum"] += float(m.total_protein or 0.0)
            b["carbs_sum"] += float(m.total_carbs or 0.0)
            b["fat_sum"] += float(m.total_fat or 0.0)
            if not b["image_url"] and m.image_url:
                b["image_url"] = m.image_url

    scored = []
    need_protein = remaining_protein >= 25.0
    need_real_meal = remaining_calories >= 400
    for b in buckets.values():
        cnt = b["count"]
        avg_cals = round(b["cals_sum"] / cnt)
        avg_p = round(b["protein_sum"] / cnt, 1)
        avg_c = round(b["carbs_sum"] / cnt, 1)
        avg_f = round(b["fat_sum"] / cnt, 1)

        # Skip tiny snacks/beverages when the user still needs substantial calories
        is_low_fill_drink = bool(_LOW_FILL_DRINK_RE.search(b["name"])) and avg_p < 10.0
        if need_real_meal and (is_low_fill_drink or avg_cals < 200):
            continue

        score = min(cnt, 5) * 1.0
        reason = f"Logged {cnt}x recently"
        if remaining_calories > 0 and avg_cals <= remaining_calories:
            cal_coverage = min(avg_cals / max(remaining_calories, 1), 1.0)
            score += cal_coverage * 3.0
            reason = f"Fills ~{round(cal_coverage * 100)}% of remaining kcal"
        if need_protein and avg_p >= 20.0:
            score += 4.5 + min(avg_p / 40.0, 2.0)
            reason = f"High protein ({int(round(avg_p))}g) for your target"
        elif remaining_calories > 0 and avg_cals <= remaining_calories and not reason.startswith("Fills"):
            reason = f"Fits your remaining {remaining_calories} kcal"

        scored.append({
            "name": b["name"],
            "meal_type": b["meal_type"],
            "calories": avg_cals,
            "protein": avg_p,
            "carbs": avg_c,
            "fat": avg_f,
            "count": cnt,
            "image_url": b["image_url"],
            "reason": reason,
            "_score": score,
        })

    scored.sort(key=lambda x: x["_score"], reverse=True)
    suggestions = []
    for item in scored[:6]:
        item.pop("_score", None)
        suggestions.append(item)

    return {
        "total_logged_meals": len(recent_meals),
        "remaining_calories": remaining_calories,
        "remaining_protein": round(remaining_protein, 1),
        "suggestions": suggestions,
    }


@router.get("/today", response_model=list[MealResponse])
async def get_meals_today(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get all meals logged today."""
    return await get_meals_by_date(db, current_user.id, date.today())


@router.delete("/{meal_id}", status_code=204)
async def remove_meal(
    meal_id: int,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
):
    """Delete a meal by ID (must be owned by current user)."""
    deleted = await delete_meal(db, current_user.id, meal_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Meal not found")


@router.patch("/{meal_id}", response_model=MealResponse)
async def update_meal_endpoint(
    meal_id: int,
    payload: MealUpdate,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
):
    """
    Reclassify or update a logged meal's meal_type, raw_input, or meal_date.
    Ensures user summary, recent items, and calendar caches are invalidated across affected dates.
    """
    try:
        updated_meal = await update_meal(
            db=db,
            user_id=current_user.id,
            meal_id=meal_id,
            meal_type=payload.meal_type,
            raw_input=payload.raw_input,
            meal_date=payload.meal_date,
            image_url=payload.image_url,
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    if not updated_meal:
        raise HTTPException(status_code=404, detail="Meal not found")
    return updated_meal


@router.patch("/{meal_id}/items/{item_id}", response_model=MealResponse)
async def update_meal_item_portion_endpoint(
    meal_id: int,
    item_id: int,
    payload: FoodItemPortionUpdate,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
):
    """
    Update a food item's portion quantity and proportionally recalculate its
    macros and the parent meal totals.
    """
    try:
        updated_meal = await update_food_item_portion(
            db=db,
            user_id=current_user.id,
            meal_id=meal_id,
            item_id=item_id,
            quantity=payload.quantity,
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    if not updated_meal:
        raise HTTPException(status_code=404, detail="Meal or food item not found")
    return updated_meal
