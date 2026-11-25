from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class CoachChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    client_hour: Optional[int] = None
    local_date: Optional[str] = None


class ProposedAction(BaseModel):
    action_id: str
    type: Literal["log_meal", "log_weight"]
    summary: str
    payload: dict[str, Any]


class CoachChatResponse(BaseModel):
    message_id: int
    reply: str
    proposed_actions: list[ProposedAction] = Field(default_factory=list)
    remaining_quota: Optional[int] = None


class CoachHistoryItem(BaseModel):
    id: int
    role: str
    content: str
    proposed_actions: list[ProposedAction] = Field(default_factory=list)
    created_at: datetime


class CoachHistoryResponse(BaseModel):
    messages: list[CoachHistoryItem]
    remaining_quota: Optional[int] = None
    daily_limit: Optional[int] = None


class CoachConfirmActionRequest(BaseModel):
    action_id: str
    type: Literal["log_meal", "log_weight"]
    payload: dict[str, Any]


class CoachConfirmActionResponse(BaseModel):
    status: str
    type: str
    summary: str
    result: dict[str, Any]
