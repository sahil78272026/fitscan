from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

# === Chat Schemas ===


class CoachChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    client_hour: int | None = None
    local_date: str | None = None


class ProposedAction(BaseModel):
    action_id: str
    type: Literal["log_meal", "log_weight"]
    summary: str
    payload: dict[str, Any]


class CoachChatResponse(BaseModel):
    message_id: int
    reply: str
    proposed_actions: list[ProposedAction] = Field(default_factory=list)
    remaining_quota: int | None = None


class CoachHistoryItem(BaseModel):
    id: int
    role: str
    content: str
    proposed_actions: list[ProposedAction] = Field(default_factory=list)
    created_at: datetime


class CoachHistoryResponse(BaseModel):
    messages: list[CoachHistoryItem]
    remaining_quota: int | None = None
    daily_limit: int | None = None


# === Action Confirmation Schemas ===


class CoachConfirmActionRequest(BaseModel):
    action_id: str
    type: Literal["log_meal", "log_weight"]
    payload: dict[str, Any]


class CoachConfirmActionResponse(BaseModel):
    status: str
    type: str
    summary: str
    result: dict[str, Any]
