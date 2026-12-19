from datetime import date
from pydantic import BaseModel


# === Calendar Schemas ===

class CalendarDayResponse(BaseModel):
    date: date
    total_calories: int
    meal_count: int
    total_protein: float = 0.0
    total_carbs: float = 0.0
    total_fat: float = 0.0


class CalendarMonthResponse(BaseModel):
    year: int
    month: int
    days: list[CalendarDayResponse]
