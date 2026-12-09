from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user, require_active_subscription
from app.models.user import User
from app.schemas.coach import (
    CoachChatRequest,
    CoachChatResponse,
    CoachConfirmActionRequest,
    CoachConfirmActionResponse,
    CoachHistoryResponse,
)
from app.services.coach_service import (
    chat_with_coach,
    clear_coach_history,
    confirm_coach_action,
    get_coach_history,
)

# === Router Setup ===

router = APIRouter(prefix="/api/coach", tags=["AI Coach"])


# === Routes ===


@router.post("/chat", response_model=CoachChatResponse)
async def coach_chat(
    req: CoachChatRequest,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
) -> CoachChatResponse:
    """Send a message to the AI Health Coach."""
    return await chat_with_coach(db, current_user, req)


@router.get("/history", response_model=CoachHistoryResponse)
async def coach_history(
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CoachHistoryResponse:
    """Get recent AI Health Coach conversation history and quota status."""
    return await get_coach_history(db, current_user, limit=limit)


@router.delete("/history")
async def delete_coach_history(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str | int]:
    """Clear the user's AI Health Coach conversation history."""
    deleted_count = await clear_coach_history(db, current_user.id)
    return {"status": "cleared", "deleted_count": deleted_count}


@router.post("/confirm-action", response_model=CoachConfirmActionResponse)
async def coach_confirm_action(
    req: CoachConfirmActionRequest,
    current_user: User = Depends(require_active_subscription),
    db: AsyncSession = Depends(get_db),
) -> CoachConfirmActionResponse:
    """Confirm and execute a 1-tap action proposed by the AI Health Coach."""
    return await confirm_coach_action(db, current_user.id, req)
