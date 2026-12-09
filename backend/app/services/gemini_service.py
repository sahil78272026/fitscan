import asyncio
import base64
import binascii
import hashlib
import io
import json
import logging
import re
import time
from typing import Any

import httpx
from google import genai
from google.genai import errors, types
from PIL import Image, ImageOps

from app.config import get_settings
from app.services.gemini_prompts import (
    MEAL_RECOMMENDATION_PROMPT,
    MORNING_BRIEFING_PROMPT,
    MULTIPLE_MEAL_PLANS_PROMPT,
    SYSTEM_PROMPT,
)
from app.services.redis_service import cache_get, cache_set

logger = logging.getLogger("corecontrol.gemini")


# === Client Provider ===

_original_genai_client_class = genai.Client
_cached_genai_clients: dict[tuple[Any, Any], genai.Client] = {}


def get_genai_client(api_key: str | None = None, http_options: Any = None) -> genai.Client:
    """Reusable singleton provider for google.genai.Client, with automatic mock passthrough for tests."""
    if api_key is None:
        api_key = get_settings().GEMINI_API_KEY
    if genai.Client is not _original_genai_client_class:
        # Client class has been mocked or patched in tests
        return genai.Client(api_key=api_key, http_options=http_options) if http_options else genai.Client(api_key=api_key)

    timeout_val = http_options.timeout if http_options and hasattr(http_options, "timeout") else None
    cache_key = (api_key, timeout_val)
    if cache_key not in _cached_genai_clients:
        _cached_genai_clients[cache_key] = (
            genai.Client(api_key=api_key, http_options=http_options)
            if http_options
            else genai.Client(api_key=api_key)
        )
    return _cached_genai_clients[cache_key]


# === Constants & Parsing Helpers ===

FOOD_CACHE_TTL_SECONDS = 604800
IMAGE_MAX_DIM = 1024
IMAGE_QUALITY = 80
IMAGE_MAX_BYTES = 1024 * 1024
AI_STRUCTURED_TIMEOUT_SECONDS = 10.0
DEFAULT_FOOD_ANALYSIS_TIMEOUT_SECONDS = 35.0
IMAGE_HASH_CHUNK_BYTES = 8192
MIN_VALID_IMAGE_BYTES = 64

BUDGET_COST_MAP: dict[str, str] = {
    "low_budget": "₹100-140/day",
    "moderate": "₹180-250/day",
    "flexible": "₹300+/day",
}

GOAL_TAGLINES: dict[str, str] = {
    "muscle_building": "High-protein surplus plan designed for muscle building and lean hypertrophy.",
    "fat_loss": "Protein-dense deficit plan designed for fat loss and muscle retention.",
    "weight_loss": "Calorie-controlled plan designed for steady and healthy weight loss.",
    "muscle_maintain": "Balanced nutrition plan designed for muscle maintenance and steady energy.",
}


def _safe_int(val: Any, default: int = 0) -> int:
    if val is None:
        return default
    try:
        return int(float(val))
    except (ValueError, TypeError):
        return default


def _safe_float(val: Any, default: float = 0.0) -> float:
    if val is None:
        return default
    try:
        return float(val)
    except (ValueError, TypeError):
        return default


def _parse_json_from_text(text: str) -> dict[str, Any]:
    """Extract and parse JSON object from raw Gemini text response."""
    if not text or not isinstance(text, str) or not text.strip():
        raise ValueError("AI returned an empty response. Please try again.")
    clean_text = text.strip()

    # Search for markdown fenced code blocks ```json ... ```
    match = re.search(r"```(?:json)?\s*(.*?)\s*```", clean_text, re.DOTALL)
    if match:
        clean_text = match.group(1).strip()
    else:
        # Search for first { to last } or first [ to last ]
        match = re.search(r"(\{.*\}|\[.*\])", clean_text, re.DOTALL)
        if match:
            clean_text = match.group(1).strip()

    try:
        data = json.loads(clean_text)
    except json.JSONDecodeError:
        # Strip trailing commas common in LLM outputs: e.g. {"a": 1,} or [1, 2,]
        sanitized = re.sub(r",\s*([}\]])", r"\1", clean_text)
        data = json.loads(sanitized)

    if isinstance(data, list):
        data = {"items": data}
    elif not isinstance(data, dict):
        raise ValueError("AI returned non-dictionary JSON.")

    return data


# === Image Processing ===


def _decode_base64_with_padding(raw: bytes) -> bytes | None:
    """Decode base64 bytes with automatic '=' padding; return None if invalid."""
    try:
        pad = len(raw) % 4
        padded = raw + (b"=" * (4 - pad)) if pad else raw
        return base64.b64decode(padded)
    except (binascii.Error, ValueError):
        return None


def extract_raw_image_bytes(data: bytes) -> bytes:
    if not data:
        return data
    clean = data.strip()
    # Strip data URI header if present (e.g. data:image/jpeg;base64,...)
    if clean.startswith(b"data:") and b"," in clean:
        _, b64_part = clean.split(b",", 1)
        decoded = _decode_base64_with_padding(b64_part.strip())
        if decoded is not None:
            return decoded
    # If Base64 string bytes (JPEG starts with /9j/, PNG with iVBORw, WebP with UklGR, GIF with R0lGOD)
    if clean.startswith((b"/9j/", b"iVBORw", b"UklGR", b"R0lGOD")):
        decoded = _decode_base64_with_padding(clean)
        if decoded is not None:
            return decoded
    return clean


def detect_image_mime_type(data: bytes, fallback_mime: str = "image/jpeg") -> str:
    if not data or len(data) < 8:
        return fallback_mime if fallback_mime and fallback_mime.startswith("image/") else "image/jpeg"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"RIFF") and len(data) >= 12 and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"\x47\x49\x46\x38"):
        return "image/gif"
    # HEIC / HEIF format detection: ftyp box containing heic/heix/hevc/mif1/msf1
    if len(data) >= 12 and data[4:8] == b"ftyp" and data[8:12] in (b"heic", b"heix", b"hevc", b"mif1", b"msf1"):
        return "image/heic"
    if fallback_mime and fallback_mime.startswith("image/"):
        return fallback_mime
    return "image/jpeg"


def optimize_image_for_analysis(
    image_bytes: bytes,
    original_mime: str = "image/jpeg",
    max_dim: int = IMAGE_MAX_DIM,
    quality: int = IMAGE_QUALITY,
) -> tuple[bytes, str]:
    """
    Safely downscale and compress oversized images to improve Gemini upload and processing speed.
    Normalizes EXIF orientation and composites transparency on a clean white background.
    Falls back cleanly to original image bytes if Pillow encounters an unknown/unsupported format.
    """
    if not image_bytes or len(image_bytes) < MIN_VALID_IMAGE_BYTES:
        return image_bytes, original_mime
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            exif = img.getexif()
            orientation = exif.get(0x0112, 1) if exif else 1
            has_exif_rotation = orientation not in (1, None)

            w, h = img.size
            is_oversized = max(w, h) > max_dim
            is_overweight = len(image_bytes) > IMAGE_MAX_BYTES
            is_transparent = img.mode in ("RGBA", "LA") or ("transparency" in img.info)
            is_non_rgb = img.mode != "RGB"

            needs_processing = is_oversized or is_overweight or has_exif_rotation or is_transparent or is_non_rgb
            if not needs_processing:
                return image_bytes, original_mime

            if has_exif_rotation:
                transposed = ImageOps.exif_transpose(img)
                img = transposed if transposed is not None else img

            if is_oversized:
                img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

            if is_transparent:
                rgba = img.convert("RGBA")
                bg = Image.new("RGB", rgba.size, (255, 255, 255))
                bg.paste(rgba, mask=rgba.split()[-1])
                img = bg
            elif img.mode != "RGB":
                img = img.convert("RGB")

            out = io.BytesIO()
            img.save(out, format="JPEG", quality=quality, optimize=True)
            return out.getvalue(), "image/jpeg"
    except (Image.UnidentifiedImageError, OSError, ValueError, EOFError) as exc:
        logger.debug("Skipping image optimization due to unsupported/unreadable image: %s", exc)
    return image_bytes, original_mime


# === Food Analysis ===


def _build_food_cache_key(raw_input: str, image_bytes: bytes | None) -> str:
    """Compute semantic / perceptual SHA-256 hash cache key for food analysis."""
    hasher = hashlib.sha256()
    clean_prompt = (raw_input or "").strip().lower()
    hasher.update(clean_prompt.encode("utf-8"))
    if image_bytes:
        raw_bytes = extract_raw_image_bytes(image_bytes)
        if raw_bytes:
            hasher.update(raw_bytes[:IMAGE_HASH_CHUNK_BYTES])
            hasher.update(len(raw_bytes).to_bytes(8, "big"))
            hasher.update(raw_bytes[-IMAGE_HASH_CHUNK_BYTES:])
    return f"food_analysis:{hasher.hexdigest()}"


async def _build_food_analysis_contents(
    raw_input: str,
    image_bytes: bytes | None,
    mime_type: str,
) -> list[Any]:
    """Assemble multimodal Gemini contents list with optimized image bytes and prompt text."""
    contents: list[Any] = []
    if image_bytes:
        raw_bytes = extract_raw_image_bytes(image_bytes)
        if raw_bytes:
            safe_mime = detect_image_mime_type(raw_bytes, mime_type)
            optimized_bytes, safe_mime = await asyncio.to_thread(
                optimize_image_for_analysis, raw_bytes, safe_mime
            )
            logger.info(
                f"Analyzing image: received_len={len(image_bytes)}, processed_len={len(optimized_bytes)}, mime={safe_mime}"
            )
            if optimized_bytes:
                contents.append(
                    types.Part.from_bytes(data=optimized_bytes, mime_type=safe_mime)
                )

    prompt_text = (
        raw_input
        if raw_input and raw_input.strip()
        else "Analyze the food in this image and provide complete calorie & macro breakdown."
    )
    contents.append(prompt_text)
    return contents


def _sanitize_food_analysis_result(result: Any) -> dict[str, Any]:
    """Normalize parsed AI food analysis JSON into strict item and total fields."""
    if not isinstance(result, dict):
        result = {"items": []}

    raw_items = result.get("items")
    if not isinstance(raw_items, list):
        raw_items = []

    total_cal = 0
    total_p = 0.0
    total_c = 0.0
    total_f = 0.0

    sanitized_items = []
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        item["name"] = str(item.get("name") or "Food item").strip() or "Food item"
        item["quantity"] = _safe_float(item.get("quantity"), 1.0)
        item["unit"] = str(item.get("unit") or "serving").strip() or "serving"
        item["calories"] = _safe_int(item.get("calories"), 0)
        item["protein"] = _safe_float(item.get("protein"), 0.0)
        item["carbs"] = _safe_float(item.get("carbs"), 0.0)
        item["fat"] = _safe_float(item.get("fat"), 0.0)

        total_cal += item["calories"]
        total_p += item["protein"]
        total_c += item["carbs"]
        total_f += item["fat"]
        sanitized_items.append(item)

    result["items"] = sanitized_items
    result["total_calories"] = _safe_int(result.get("total_calories"), total_cal)
    result["total_protein"] = round(_safe_float(result.get("total_protein"), total_p), 1)
    result["total_carbs"] = round(_safe_float(result.get("total_carbs"), total_c), 1)
    result["total_fat"] = round(_safe_float(result.get("total_fat"), total_f), 1)
    return result


async def analyze_food(raw_input: str, image_bytes: bytes | None = None, mime_type: str = "image/jpeg") -> dict:
    """
    Send food text and optional image to Gemini for structured calorie & macro breakdown.
    Returns dict with 'items', 'total_calories', 'total_protein', 'total_carbs', 'total_fat'.
    """
    cache_key = _build_food_cache_key(raw_input, image_bytes)

    # Check cache (fails safely if Redis unavailable)
    try:
        cached_result = await cache_get(cache_key)
        if cached_result and isinstance(cached_result, dict) and "items" in cached_result:
            logger.info(f"Food analysis cache HIT for key={cache_key}")
            return cached_result
    except Exception as e:
        logger.warning(f"Food analysis cache lookup failed safely for key={cache_key}: {e}")

    settings = get_settings()
    timeout_seconds = getattr(settings, "GEMINI_TIMEOUT_SECONDS", DEFAULT_FOOD_ANALYSIS_TIMEOUT_SECONDS)
    http_opts = types.HttpOptions(timeout=int(timeout_seconds * 1000)) if timeout_seconds else None
    client = get_genai_client(api_key=settings.GEMINI_API_KEY, http_options=http_opts)
    contents = await _build_food_analysis_contents(raw_input, image_bytes, mime_type)

    start_time = time.perf_counter()
    try:
        response = await asyncio.wait_for(
            client.aio.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=contents,
                config=types.GenerateContentConfig(
                    system_instruction=SYSTEM_PROMPT,
                    response_mime_type="application/json",
                    temperature=0.1,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            ),
            timeout=timeout_seconds,
        )
        duration = time.perf_counter() - start_time
        logger.info(f"Gemini API call (analyze_food) completed in {duration:.2f}s ({duration * 1000:.0f}ms)")

        result = _sanitize_food_analysis_result(_parse_json_from_text(response.text))

        # Cache successful analysis with 7-day TTL
        try:
            await cache_set(cache_key, result, ex=FOOD_CACHE_TTL_SECONDS)
        except Exception as e:
            logger.warning(f"Food analysis cache store failed safely for key={cache_key}: {e}")

        logger.info(
            f"Gemini analyzed food -> {result['total_calories']} kcal "
            f"(P: {result['total_protein']}g, C: {result['total_carbs']}g, F: {result['total_fat']}g)"
        )
        return result

    except (asyncio.TimeoutError, TimeoutError, httpx.TimeoutException) as e:
        duration = time.perf_counter() - start_time
        logger.error(f"Gemini API call (analyze_food) timed out after {duration:.2f}s: {e}")
        raise TimeoutError(f"AI food scanning service timed out after {timeout_seconds:.1f}s")
    except errors.APIError as e:
        duration = time.perf_counter() - start_time
        err_msg = str(e).lower()
        err_code = getattr(e, "code", None)
        err_status = str(getattr(e, "status", "")).upper()
        if err_code in (408, 504) or "DEADLINE_EXCEEDED" in err_status or "deadline exceeded" in err_msg or "timed out" in err_msg:
            logger.error(f"Gemini API upstream timeout after {duration:.2f}s (code={err_code}, status={err_status}): {e}")
            raise TimeoutError(f"AI food scanning service timed out after {timeout_seconds:.1f}s")
        logger.error(f"Gemini API error (analyze_food) after {duration:.2f}s (code={err_code}): {e}")
        raise
    except json.JSONDecodeError as e:
        duration = time.perf_counter() - start_time
        logger.error(f"Failed to parse Gemini response as JSON after {duration:.2f}s: {e}")
        raise ValueError("Failed to parse AI response. Please try again.")
    except Exception as e:
        duration = time.perf_counter() - start_time
        logger.error(f"Gemini API error (analyze_food) after {duration:.2f}s: {e}")
        raise


# === Meal Recommendations & Plans ===


def _get_fallback_meal_recommendations(
    goal_type: str = "fat_loss",
    diet_type: str = "veg",
    budget_tier: str = "moderate",
    calorie_goal: int = 2000,
) -> dict[str, Any]:
    """Generate balanced static fallback meal recommendations if Gemini fails or times out."""
    is_non_veg = diet_type in ("non_veg", "eggetarian")
    is_vegan = diet_type == "vegan"

    b_dish = (
        "Spiced Tofu Scramble with Oats"
        if is_vegan
        else ("Egg Bhurji & Multigrain Toast" if is_non_veg else "Paneer Bhurji & Multigrain Toast")
    )
    l_dish = (
        "Chickpea & Steamed Brown Rice Bowl"
        if is_vegan
        else (
            "Grilled Chicken Breast & Quinoa Thali"
            if diet_type == "non_veg"
            else "High-Protein Chana Dal & Brown Rice Thali"
        )
    )
    s_dish = (
        "Roasted Chana & Mixed Seeds"
        if is_vegan
        else ("Boiled Eggs & Roasted Chana" if is_non_veg else "Greek Yogurt / Hung Curd & Roasted Almonds")
    )
    d_dish = (
        "Yellow Dal Tadka & Steamed Vegetables"
        if is_vegan
        else (
            "Grilled Fish / Chicken with Sauteed Veggies"
            if diet_type == "non_veg"
            else "Low-Oil Paneer Tikka with Sautéed Veggies & Phulka"
        )
    )

    return {
        "budget_tier": budget_tier,
        "diet_type": diet_type,
        "recommendations": [
            {
                "dish_name": b_dish,
                "meal_type": "Breakfast",
                "estimated_cost": "Budget Friendly (~₹50-70 per serving)",
                "calories": round(calorie_goal * 0.25),
                "protein": 22.0,
                "carbs": 35.0,
                "fat": 8.0,
                "description": f"High-protein balanced breakfast matched to your {diet_type} diet.",
                "recipe_summary": "Cook in a non-stick pan with 1 tsp oil/ghee. Add turmeric, onions, and green chilies. Serve warm.",
            },
            {
                "dish_name": l_dish,
                "meal_type": "Lunch",
                "estimated_cost": "Moderate (~₹70-100 per serving)",
                "calories": round(calorie_goal * 0.35),
                "protein": 32.0,
                "carbs": 60.0,
                "fat": 10.0,
                "description": "Wholesome midday meal packed with complex carbs and lean protein.",
                "recipe_summary": "Steam grains and simmer protein curry with minimal oil tadka and fresh coriander.",
            },
            {
                "dish_name": s_dish,
                "meal_type": "Snack",
                "estimated_cost": "Pocket Friendly (~₹30-40 per serving)",
                "calories": round(calorie_goal * 0.15),
                "protein": 14.0,
                "carbs": 20.0,
                "fat": 5.0,
                "description": "Quick clean protein snack to sustain afternoon energy.",
                "recipe_summary": "Dry roast in pan or consume fresh with light rock salt seasoning.",
            },
            {
                "dish_name": d_dish,
                "meal_type": "Dinner",
                "estimated_cost": "Moderate (~₹60-90 per serving)",
                "calories": round(calorie_goal * 0.25),
                "protein": 26.0,
                "carbs": 40.0,
                "fat": 7.0,
                "description": "Light, easily digestible recovery dinner with lean protein.",
                "recipe_summary": "Grill or lightly sauté with seasonal vegetables and mild spices.",
            },
        ],
    }


async def recommend_curated_meals(
    goal_type: str = "fat_loss",
    diet_type: str = "veg",
    budget_tier: str = "moderate",
    calorie_goal: int = 2000,
) -> dict[str, Any]:
    """Generate market budget-friendly curated meal ideas using Gemini."""
    settings = get_settings()
    client = get_genai_client(api_key=settings.GEMINI_API_KEY)

    prompt = MEAL_RECOMMENDATION_PROMPT.format(
        goal_type=goal_type,
        diet_type=diet_type,
        budget_tier=budget_tier,
        calorie_goal=calorie_goal,
    )

    # First attempt: standard structured output prompt without search tool (fast & reliable)
    t_start = time.perf_counter()
    try:
        response = await asyncio.wait_for(
            client.aio.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.3,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            ),
            timeout=AI_STRUCTURED_TIMEOUT_SECONDS,
        )
        duration = time.perf_counter() - t_start
        logger.info(f"Gemini API call (recommend_curated_meals) completed in {duration:.2f}s ({duration * 1000:.0f}ms)")
        return _parse_json_from_text(response.text)
    except (asyncio.TimeoutError, TimeoutError) as e:
        duration = time.perf_counter() - t_start
        logger.warning(f"Standard JSON meal generation timed out after {duration:.2f}s, returning static fallback: {e}")
        return _get_fallback_meal_recommendations(goal_type, diet_type, budget_tier, calorie_goal)
    except (errors.APIError, httpx.HTTPError, json.JSONDecodeError, ValueError, TypeError, RuntimeError, OSError) as e:
        duration = time.perf_counter() - t_start
        logger.warning(f"Standard JSON meal generation failed after {duration:.2f}s, attempting grounded search: {e}")

    # Second attempt: grounded search without response_mime_type (unsupported together by Gemini API)
    t_search_start = time.perf_counter()
    try:
        search_tool = types.Tool(google_search=types.GoogleSearch())
        response = await asyncio.wait_for(
            client.aio.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    tools=[search_tool],
                    temperature=0.4,
                ),
            ),
            timeout=AI_STRUCTURED_TIMEOUT_SECONDS,
        )
        duration = time.perf_counter() - t_search_start
        logger.info(f"Gemini API call with search (recommend_curated_meals) completed in {duration:.2f}s ({duration * 1000:.0f}ms)")
        return _parse_json_from_text(response.text)
    except (asyncio.TimeoutError, TimeoutError, errors.APIError, httpx.HTTPError, json.JSONDecodeError, ValueError, TypeError, RuntimeError, OSError) as err:
        duration = time.perf_counter() - t_search_start
        logger.error(f"Failed to generate meal recommendations after {duration:.2f}s: {err}. Returning static fallback.")
        return _get_fallback_meal_recommendations(goal_type, diet_type, budget_tier, calorie_goal)


def _get_fallback_meal_plans(
    goal_type: str = "fat_loss",
    diet_type: str = "veg",
    budget_tier: str = "moderate",
    workout_time: str = "evening",
    calorie_goal: int = 2000,
    protein_goal: int = 150,
    carbs_goal: int = 200,
    fat_goal: int = 65,
) -> dict[str, Any]:
    """Generate balanced static fallback meal plan options if Gemini fails or times out."""
    cost = BUDGET_COST_MAP.get(budget_tier, "₹180-250/day")
    tagline = GOAL_TAGLINES.get(goal_type, "Balanced macro plan designed for your fitness goal.")

    is_non_veg = diet_type in ("non_veg", "eggetarian")
    is_vegan = diet_type == "vegan"

    b_dish = (
        "Spiced Tofu Scramble with Oats"
        if is_vegan
        else ("Classic Egg Bhurji & Multigrain Toast" if is_non_veg else "Paneer Bhurji & Multigrain Phulkas")
    )
    l_dish = (
        "Chickpea Curry & Steamed Brown Rice"
        if is_vegan
        else (
            "Grilled Chicken Breast & Dal Khichdi"
            if diet_type == "non_veg"
            else "High-Protein Dal Tadka & Jeera Rice Thali"
        )
    )
    s_dish = (
        "Roasted Chana & Mixed Pumpkin Seeds"
        if is_vegan
        else ("Boiled Eggs with Himalayan Pink Salt" if is_non_veg else "Sprouted Moong Salad with Lemon")
    )
    d_dish = (
        "Soya Chunks & Vegetable Stir-Fry"
        if is_vegan
        else (
            "Tandoori Chicken / Fish with Steamed Veggies"
            if diet_type == "non_veg"
            else "Low-Fat Paneer Curry with 2 Wheat Rotis"
        )
    )

    meals_plan_1 = [
        {
            "meal_type": "Breakfast",
            "dish_name": b_dish,
            "calories": round(calorie_goal * 0.25),
            "protein": round(protein_goal * 0.25, 1),
            "carbs": round(carbs_goal * 0.25, 1),
            "fat": round(fat_goal * 0.25, 1),
            "priority": "high" if workout_time == "morning" else "medium",
            "timing_badge": "Post-Workout Recovery" if workout_time == "morning" else "Sustained Energy",
            "ingredients": ["Clean wholesome protein source", "Whole grains", "Light seasoning"],
            "description": "High-protein morning meal to kickstart metabolism and muscle synthesis.",
        },
        {
            "meal_type": "Lunch",
            "dish_name": l_dish,
            "calories": round(calorie_goal * 0.35),
            "protein": round(protein_goal * 0.35, 1),
            "carbs": round(carbs_goal * 0.35, 1),
            "fat": round(fat_goal * 0.35, 1),
            "priority": "high" if workout_time == "afternoon" else "medium",
            "timing_badge": "Post-Workout Recovery" if workout_time == "afternoon" else "Sustained Energy",
            "ingredients": ["Lentils/Legumes or Lean meat", "Complex carbohydrates", "Fresh green salad"],
            "description": "Nutrient-dense lunch delivering steady sustained glucose and amino acids.",
        },
        {
            "meal_type": "Snack",
            "dish_name": s_dish,
            "calories": round(calorie_goal * 0.15),
            "protein": round(protein_goal * 0.15, 1),
            "carbs": round(carbs_goal * 0.15, 1),
            "fat": round(fat_goal * 0.15, 1),
            "priority": "low",
            "timing_badge": "Pre-Workout Fuel" if workout_time == "evening" else "Metabolic Snack",
            "ingredients": ["Nutrient-rich whole snack", "Minimal seasoning"],
            "description": "Quick clean protein booster to prevent afternoon energy dips.",
        },
        {
            "meal_type": "Dinner",
            "dish_name": d_dish,
            "calories": round(calorie_goal * 0.25),
            "protein": round(protein_goal * 0.25, 1),
            "carbs": round(carbs_goal * 0.25, 1),
            "fat": round(fat_goal * 0.25, 1),
            "priority": "high" if workout_time == "evening" else "medium",
            "timing_badge": "Post-Workout Recovery" if workout_time == "evening" else "Overnight Repair",
            "ingredients": ["Clean lean protein", "Fiber-rich vegetables", "Light healthy fats"],
            "description": "Easy to digest, recovery-focused dinner supporting overnight muscle repair.",
        },
    ]

    plan_1 = {
        "plan_id": "essential-balanced-1",
        "plan_name": "Core Balanced Protocol",
        "tagline": tagline,
        "estimated_cost": cost,
        "total_calories": calorie_goal,
        "total_protein": float(protein_goal),
        "total_carbs": float(carbs_goal),
        "total_fat": float(fat_goal),
        "meals": meals_plan_1,
    }
    plan_2 = {
        "plan_id": "performance-density-2",
        "plan_name": "High-Efficiency Recovery",
        "tagline": f"Targeted macro distribution for {goal_type.replace('_', ' ')}.",
        "estimated_cost": cost,
        "total_calories": calorie_goal,
        "total_protein": float(protein_goal),
        "total_carbs": float(carbs_goal),
        "total_fat": float(fat_goal),
        "meals": meals_plan_1,
    }
    plan_3 = {
        "plan_id": "quick-prep-staples-3",
        "plan_name": "Simple Kitchen Staples",
        "tagline": "Simple everyday ingredients requiring under 20 minutes prep time.",
        "estimated_cost": cost,
        "total_calories": calorie_goal,
        "total_protein": float(protein_goal),
        "total_carbs": float(carbs_goal),
        "total_fat": float(fat_goal),
        "meals": meals_plan_1,
    }

    return {"plans": [plan_1, plan_2, plan_3]}


def _build_meal_plan_prompt(
    goal_type: str,
    diet_type: str,
    budget_tier: str,
    workout_time: str,
    calorie_goal: int,
    protein_goal: int,
    carbs_goal: int,
    fat_goal: int,
) -> str:
    """Format the multi-plan prompt with explicit user parameters."""
    diet_descriptions = {
        "non_veg": "Non-Vegetarian (MUST include Chicken, Eggs, Fish, or Mutton in meals)",
        "vegan": "100% Vegan (STRICTLY Plant-Based: NO milk, NO paneer, NO ghee, NO curd, NO eggs, NO meat, NO fish)",
        "veg": "Vegetarian (Pure Vegetarian: Paneer, Soya, Dals, Milk, Curd — NO meat, NO fish, NO eggs)",
        "eggetarian": "Eggetarian (Vegetarian + Eggs: Egg Bhurji, Boiled Eggs, Omelette — NO meat or fish)",
    }
    goal_descriptions = {
        "fat_loss": "Fat Loss (Caloric deficit with high protein density to burn fat & retain muscle)",
        "weight_loss": "Weight Loss (Steady caloric deficit, portion control & high fiber)",
        "muscle_building": "Muscle Building (Caloric surplus with high protein & complex carbs for muscle hypertrophy)",
        "muscle_maintain": "Maintenance (Maintain current weight with steady energy & balanced macros)",
    }
    budget_descriptions = {
        "low_budget": "Pocket Friendly / Low Budget (~₹100-140/day using local staples: Chana, Rajma, Eggs, Soya, Rice, Wheat)",
        "moderate": "Moderate Budget (~₹180-250/day using Paneer, Chicken, Oats, Milk, Curd, Tofu)",
        "flexible": "Flexible / Premium Budget (~₹300+/day using Whey Protein, Salmon/Fish, Avocados, Nuts)",
    }
    workout_descriptions = {
        "morning": "Morning Workout (6 AM – 9 AM): Breakfast is the primary Post-Workout Recovery meal",
        "afternoon": "Midday Workout (12 PM – 3 PM): Lunch is the primary Post-Workout Recovery meal",
        "evening": "Evening Workout (5 PM – 8 PM): Snack is Pre-Workout Fuel, Dinner is Post-Workout Recovery",
        "night": "Night Workout (8 PM – 10 PM): Light pre-workout dinner, clean post-workout protein replenishment",
        "none": "No Structured Workout / Rest Days: Evenly distributed circadian nutrition",
    }

    return MULTIPLE_MEAL_PLANS_PROMPT.format(
        goal_type=goal_descriptions.get(goal_type, goal_type),
        diet_type=diet_descriptions.get(diet_type, diet_type),
        budget_tier=budget_descriptions.get(budget_tier, budget_tier),
        workout_timing_desc=workout_descriptions.get(workout_time, workout_descriptions["evening"]),
        calorie_goal=calorie_goal,
        protein_goal=protein_goal,
        carbs_goal=carbs_goal,
        fat_goal=fat_goal,
    )


def _normalize_generated_plans(
    plans: list[dict[str, Any]],
    goal_type: str,
    budget_tier: str,
    workout_time: str,
) -> None:
    """Standardize estimated_cost, goal-aligned taglines, and meal priority/timing badges."""
    standard_cost = BUDGET_COST_MAP.get(budget_tier, "₹100-140/day")

    for plan in plans:
        plan["estimated_cost"] = standard_cost
        tagline = plan.get("tagline", "")
        if goal_type == "muscle_building":
            if not tagline or any(bad in tagline.lower() for bad in ["maintain", "maintenance", "deficit", "fat loss", "weight loss"]):
                plan["tagline"] = GOAL_TAGLINES["muscle_building"]
        elif goal_type in ("fat_loss", "weight_loss"):
            if not tagline or any(bad in tagline.lower() for bad in ["surplus", "bulk", "hypertrophy"]):
                plan["tagline"] = GOAL_TAGLINES[goal_type]
        elif not tagline:
            plan["tagline"] = GOAL_TAGLINES.get(goal_type, "Tailored specifically to hit your daily macro targets.")

        for meal in plan.get("meals", []):
            m_type = str(meal.get("meal_type", "")).strip().lower()
            is_primary_recovery = (
                (workout_time == "morning" and m_type == "breakfast")
                or (workout_time == "afternoon" and m_type == "lunch")
                or (workout_time == "evening" and m_type == "dinner")
            )
            if not meal.get("priority"):
                if m_type == "snack":
                    meal["priority"] = "low"
                elif is_primary_recovery:
                    meal["priority"] = "high"
                else:
                    meal["priority"] = "medium"

            if not meal.get("timing_badge"):
                if m_type == "snack":
                    meal["timing_badge"] = "Pre-Workout Fuel" if workout_time == "evening" else "Metabolic Snack"
                elif is_primary_recovery:
                    meal["timing_badge"] = "Post-Workout Recovery"
                else:
                    meal["timing_badge"] = "Sustained Energy"


async def generate_multiple_meal_plans(
    goal_type: str = "fat_loss",
    diet_type: str = "veg",
    budget_tier: str = "moderate",
    workout_time: str = "evening",
    calorie_goal: int = 2000,
    protein_goal: int = 150,
    carbs_goal: int = 200,
    fat_goal: int = 65,
) -> dict[str, Any]:
    """Generate 3 distinct full-day meal plan options tailored strictly to user metrics & goals."""
    settings = get_settings()
    client = get_genai_client(api_key=settings.GEMINI_API_KEY)
    prompt = _build_meal_plan_prompt(
        goal_type=goal_type,
        diet_type=diet_type,
        budget_tier=budget_tier,
        workout_time=workout_time,
        calorie_goal=calorie_goal,
        protein_goal=protein_goal,
        carbs_goal=carbs_goal,
        fat_goal=fat_goal,
    )

    t_start = time.perf_counter()
    try:
        response = await asyncio.wait_for(
            client.aio.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.4,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            ),
            timeout=AI_STRUCTURED_TIMEOUT_SECONDS,
        )
        duration = time.perf_counter() - t_start
        logger.info(f"Gemini API call (generate_multiple_meal_plans) completed in {duration:.2f}s ({duration * 1000:.0f}ms)")
        data = _parse_json_from_text(response.text)
        _normalize_generated_plans(data.get("plans", []), goal_type, budget_tier, workout_time)
        return data
    except (asyncio.TimeoutError, TimeoutError, errors.APIError, httpx.HTTPError, json.JSONDecodeError, ValueError, TypeError, RuntimeError, OSError) as e:
        duration = time.perf_counter() - t_start
        logger.error(f"Failed to generate multiple meal plans after {duration:.2f}s: {e}. Returning static fallback plans.")
        return _get_fallback_meal_plans(
            goal_type=goal_type,
            diet_type=diet_type,
            budget_tier=budget_tier,
            workout_time=workout_time,
            calorie_goal=calorie_goal,
            protein_goal=protein_goal,
            carbs_goal=carbs_goal,
            fat_goal=fat_goal,
        )


# === Morning Briefing ===


def _format_yesterday_meals_summary(yesterday_meals: list[dict[str, Any]] | None) -> str:
    if not yesterday_meals:
        return "No meals logged yesterday."
    meal_lines = []
    for meal in yesterday_meals:
        meal_type = meal.get("meal_type", "meal").capitalize()
        cals = meal.get("total_calories", 0)
        items = ", ".join(it.get("name", "") for it in meal.get("food_items", []) if it.get("name"))
        meal_lines.append(f"- {meal_type} ({cals} kcal): {items or meal.get('raw_input', 'Logged food')}")
    return "\n".join(meal_lines)


def _build_morning_briefing_fallback(
    clean_name: str,
    calorie_goal: int,
    protein_goal: int,
    yesterday_calories: int,
    yesterday_protein: float,
    yesterday_meal_count: int,
) -> dict[str, Any]:
    """Return concise static morning briefing when AI generation fails or times out."""
    if yesterday_meal_count == 0:
        return {
            "greeting": f"Good morning, {clean_name}!",
            "status_badge": "Fresh Start",
            "feedback": "No meals were logged yesterday. Start fresh today by tracking your breakfast.",
            "improvements": [
                "Have a high-protein breakfast to stay full longer.",
                "Drink a large glass of water to start your day.",
            ],
            "focus_today": f"Hit your {calorie_goal} kcal target and track early.",
        }

    prot_diff = protein_goal - yesterday_protein
    badge = "On Target" if yesterday_calories <= calorie_goal + 100 else "Calorie Surplus"
    if prot_diff > 30:
        badge = "Protein Low"

    return {
        "greeting": f"Good morning, {clean_name}!",
        "status_badge": badge,
        "feedback": f"Yesterday: {yesterday_calories} of {calorie_goal} kcal logged, with {yesterday_protein}g protein.",
        "improvements": [
            f"Aim for {protein_goal}g protein across today's meals.",
            "Keep dinner portions clean to hit your deficit.",
        ],
        "focus_today": f"Hit your {protein_goal}g protein goal today.",
    }


async def generate_morning_briefing(
    user_name: str,
    goal_type: str = "fat_loss",
    diet_type: str = "veg",
    calorie_goal: int = 2000,
    protein_goal: int = 150,
    carbs_goal: int = 200,
    fat_goal: int = 65,
    yesterday_calories: int = 0,
    yesterday_protein: float = 0.0,
    yesterday_carbs: float = 0.0,
    yesterday_fat: float = 0.0,
    yesterday_meal_count: int = 0,
    yesterday_meals: list[dict] | None = None,
) -> dict[str, Any]:
    """Generate an intelligent AI morning welcome, feedback, and daily improvement briefing."""
    settings = get_settings()
    client = get_genai_client(api_key=settings.GEMINI_API_KEY)

    goal_labels = {
        "fat_loss": "Fat Loss",
        "weight_loss": "Weight Loss",
        "muscle_building": "Muscle Building",
        "muscle_maintain": "Maintenance",
    }
    clean_name = (user_name or "there").strip().split(" ")[0].capitalize()
    meals_text = _format_yesterday_meals_summary(yesterday_meals)

    prompt = MORNING_BRIEFING_PROMPT.format(
        user_name=clean_name,
        goal_type=goal_labels.get(goal_type, goal_type or "Fat Loss"),
        calorie_goal=calorie_goal,
        protein_goal=protein_goal,
        carbs_goal=carbs_goal,
        fat_goal=fat_goal,
        yesterday_calories=yesterday_calories,
        yesterday_protein=yesterday_protein,
        yesterday_carbs=yesterday_carbs,
        yesterday_fat=yesterday_fat,
        yesterday_meal_count=yesterday_meal_count,
        yesterday_meals_summary=meals_text,
    )

    t_start = time.perf_counter()
    try:
        response = await asyncio.wait_for(
            client.aio.models.generate_content(
                model=settings.GEMINI_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=0.3,
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                ),
            ),
            timeout=AI_STRUCTURED_TIMEOUT_SECONDS,
        )
        duration = time.perf_counter() - t_start
        logger.info(f"Gemini API call (generate_morning_briefing) completed in {duration:.2f}s")
        return _parse_json_from_text(response.text)
    except (asyncio.TimeoutError, TimeoutError, errors.APIError, httpx.HTTPError, json.JSONDecodeError, ValueError, TypeError, RuntimeError, OSError) as e:
        duration = time.perf_counter() - t_start
        logger.error(f"Failed to generate morning briefing after {duration:.2f}s: {e}")
        return _build_morning_briefing_fallback(
            clean_name=clean_name,
            calorie_goal=calorie_goal,
            protein_goal=protein_goal,
            yesterday_calories=yesterday_calories,
            yesterday_protein=yesterday_protein,
            yesterday_meal_count=yesterday_meal_count,
        )
