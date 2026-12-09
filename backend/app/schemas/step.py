"""Legacy step-tracking Pydantic schemas.

Active step endpoints define their request/response models directly in
`app/routers/steps.py` (without `user_id`/`created_at`/`updated_at` and with
`total_calories_7d`). Kept intact here for backward compatibility.
"""

from datetime import date, datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


# === Legacy Step Schemas ===

class StepLogCreate(BaseModel):
    step_count: int = Field(..., ge=0, description="Step count taken for the day")
    calories_burned: Optional[float] = Field(default=None, ge=0, description="Calories burned (e.g. from Health Connect)")
    logged_date: Optional[date] = Field(default=None, description="Date for step log (defaults to today)")


class StepLogResponse(BaseModel):
    id: int
    user_id: int
    step_count: int
    calories_burned: float
    logged_date: date
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class StepHistoryResponse(BaseModel):
    logs: list[StepLogResponse]
    total_steps_7d: int
    average_steps_7d: int
