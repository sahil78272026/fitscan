"""Pydantic request and response schema exports."""

from app.schemas.auth import AuthResponse, SendOtpRequest, SendOtpResponse, UserResponse, VerifyOtpRequest
from app.schemas.calendar import CalendarDayResponse, CalendarMonthResponse
from app.schemas.health import HealthResponse
from app.schemas.meal import (
    DailySummaryResponse,
    FoodItemResponse,
    MealCreate,
    MealResponse,
    MealUpdate,
    ScanImageBase64Request,
)
from app.schemas.settings import (
    CalorieGoalUpdate,
    MealPlanItemSchema,
    MealPlanSwapRequest,
    SettingsResponse,
)

__all__ = [
    "MealCreate",
    "MealUpdate",
    "ScanImageBase64Request",
    "MealResponse",
    "FoodItemResponse",
    "DailySummaryResponse",
    "CalorieGoalUpdate",
    "SettingsResponse",
    "MealPlanSwapRequest",
    "MealPlanItemSchema",
    "SendOtpRequest",
    "SendOtpResponse",
    "VerifyOtpRequest",
    "AuthResponse",
    "UserResponse",
    "CalendarDayResponse",
    "CalendarMonthResponse",
    "HealthResponse",
]
