import os
import sys
from datetime import date, datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from sqlalchemy import delete, select

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.config import get_settings
from app.database import AsyncSessionLocal, Base, engine
from app.main import app
from app.middleware.auth import get_current_user
from app.models.chat import ChatMessage
from app.models.meal import FoodItem, Meal
from app.models.settings import UserSettings
from app.models.user import User
from app.models.weight import WeightLog


@pytest.fixture(autouse=True)
async def init_db_and_cleanup():
    """Ensure database schema exists and rows are cleaned up between tests (never drop_all)."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as session:
        await session.execute(delete(ChatMessage))
        await session.execute(delete(FoodItem))
        await session.execute(delete(Meal))
        await session.execute(delete(WeightLog))
        await session.execute(delete(UserSettings))
        await session.execute(delete(User))
        await session.commit()
    app.dependency_overrides.clear()
    get_settings.cache_clear()
    yield
    app.dependency_overrides.clear()
    get_settings.cache_clear()
    async with AsyncSessionLocal() as session:
        await session.execute(delete(ChatMessage))
        await session.execute(delete(FoodItem))
        await session.execute(delete(Meal))
        await session.execute(delete(WeightLog))
        await session.execute(delete(UserSettings))
        await session.execute(delete(User))
        await session.commit()


@pytest.fixture
def coach_user():
    return User(
        id=701,
        email="coach_user1@fitscan.test",
        name="Aarav",
        created_at=datetime.now(timezone.utc),
        last_login=datetime.now(timezone.utc),
    )


@pytest.fixture
def coach_user_2():
    return User(
        id=702,
        email="coach_user2@fitscan.test",
        name="Diya",
        created_at=datetime.now(timezone.utc),
        last_login=datetime.now(timezone.utc),
    )


async def seed_user(user: User, subscription_tier: str = "free"):
    async with AsyncSessionLocal() as session:
        existing = await session.get(User, user.id)
        if not existing:
            session.add(
                User(
                    id=user.id,
                    email=user.email,
                    name=user.name,
                    created_at=user.created_at,
                    last_login=user.last_login,
                )
            )
            session.add(
                UserSettings(
                    user_id=user.id,
                    calorie_goal=2000,
                    protein_goal=150,
                    carbs_goal=200,
                    fat_goal=65,
                    goal_type="fat_loss",
                    diet_type="veg",
                    subscription_tier=subscription_tier,
                )
            )
            await session.commit()


def _make_mock_genai_client(responses: list):
    mock_client = MagicMock()
    mock_client.aio.models.generate_content = AsyncMock(side_effect=responses)
    return mock_client


@pytest.mark.asyncio
class TestCoachEndpoints:
    async def test_chat_with_read_tool_call(self, coach_user):
        """Coach calls get_daily_summary, reads user's logged meal, and returns personalized reply."""
        await seed_user(coach_user)
        async with AsyncSessionLocal() as session:
            meal = Meal(
                user_id=coach_user.id,
                meal_type="breakfast",
                raw_input="2 boiled eggs and toast",
                total_calories=320,
                total_protein=18.0,
                total_carbs=28.0,
                total_fat=14.0,
                meal_date=date.today(),
            )
            session.add(meal)
            await session.commit()

        app.dependency_overrides[get_current_user] = lambda: coach_user

        tool_call_resp = SimpleNamespace(
            function_calls=[
                SimpleNamespace(name="get_daily_summary", args={})
            ],
            candidates=[],
            text=None,
        )
        final_resp = SimpleNamespace(
            function_calls=[],
            candidates=[],
            text="You've had 320 kcal so far today with 1,680 kcal remaining.",
        )
        mock_client = _make_mock_genai_client([tool_call_resp, final_resp])

        with patch("app.services.coach_service.get_genai_client", return_value=mock_client):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                resp = await client.post(
                    "/api/coach/chat",
                    json={"message": "How many calories do I have left today?"},
                )

        assert resp.status_code == 200
        data = resp.json()
        assert data["reply"] == "You've had 320 kcal so far today with 1,680 kcal remaining."
        assert data["proposed_actions"] == []
        assert data["remaining_quota"] is None
        assert mock_client.aio.models.generate_content.await_count == 2

        # Verify tool response sent back to Gemini contained the 320 kcal summary
        second_call_kwargs = mock_client.aio.models.generate_content.await_args_list[1].kwargs
        contents = second_call_kwargs["contents"]
        fn_resp_part = contents[-1].parts[0]
        assert fn_resp_part.function_response.name == "get_daily_summary"
        assert fn_resp_part.function_response.response["result"]["total_calories"] == 320

    async def test_chat_with_propose_meal_log_action_card(self, coach_user):
        """Coach proposes a meal log card without directly mutating the meals table."""
        await seed_user(coach_user)
        app.dependency_overrides[get_current_user] = lambda: coach_user

        tool_call_resp = SimpleNamespace(
            function_calls=[
                SimpleNamespace(
                    name="propose_meal_log",
                    args={
                        "name": "Dal Tadka and 2 Phulkas",
                        "calories": 380,
                        "protein": 14.0,
                        "carbs": 56.0,
                        "fat": 9.0,
                        "meal_type": "lunch",
                    },
                )
            ],
            candidates=[],
            text=None,
        )
        final_resp = SimpleNamespace(
            function_calls=[],
            candidates=[],
            text="I've prepared a lunch log card for Dal Tadka and 2 Phulkas. Tap confirm to save it.",
        )
        mock_client = _make_mock_genai_client([tool_call_resp, final_resp])

        with patch("app.services.coach_service.get_genai_client", return_value=mock_client):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                resp = await client.post(
                    "/api/coach/chat",
                    json={"message": "Log my lunch: dal tadka and 2 phulkas"},
                )

        assert resp.status_code == 200
        data = resp.json()
        assert len(data["proposed_actions"]) == 1
        action = data["proposed_actions"][0]
        assert action["type"] == "log_meal"
        assert "Dal Tadka and 2 Phulkas" in action["summary"]
        assert action["payload"]["calories"] == 380
        assert action["payload"]["meal_type"] == "lunch"

        # Verify DB meals table was NOT mutated yet
        async with AsyncSessionLocal() as session:
            meals_res = await session.execute(select(Meal).where(Meal.user_id == coach_user.id))
            assert meals_res.scalars().all() == []

    async def test_confirm_action_log_meal_and_log_weight(self, coach_user):
        """Confirming proposed actions creates Meal+FoodItem and WeightLog in DB."""
        await seed_user(coach_user)
        app.dependency_overrides[get_current_user] = lambda: coach_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            meal_resp = await client.post(
                "/api/coach/confirm-action",
                json={
                    "action_id": "act-meal-1",
                    "type": "log_meal",
                    "payload": {
                        "name": "Paneer Bhurji",
                        "calories": 310,
                        "protein": 22.0,
                        "carbs": 8.0,
                        "fat": 21.0,
                        "meal_type": "dinner",
                    },
                },
            )
            weight_resp = await client.post(
                "/api/coach/confirm-action",
                json={
                    "action_id": "act-weight-1",
                    "type": "log_weight",
                    "payload": {
                        "weight_kg": 74.5,
                        "notes": "Morning weigh-in",
                    },
                },
            )

        assert meal_resp.status_code == 200
        meal_data = meal_resp.json()
        assert meal_data["status"] == "confirmed"
        assert meal_data["type"] == "log_meal"
        assert meal_data["result"]["total_calories"] == 310

        assert weight_resp.status_code == 200
        weight_data = weight_resp.json()
        assert weight_data["status"] == "confirmed"
        assert weight_data["type"] == "log_weight"
        assert weight_data["result"]["weight_kg"] == 74.5

        async with AsyncSessionLocal() as session:
            m = (await session.execute(select(Meal).where(Meal.user_id == coach_user.id))).scalar_one()
            assert m.raw_input == "Paneer Bhurji"
            assert m.total_calories == 310
            fi = (await session.execute(select(FoodItem).where(FoodItem.meal_id == m.id))).scalar_one()
            assert fi.name == "Paneer Bhurji"

            wl = (await session.execute(select(WeightLog).where(WeightLog.user_id == coach_user.id))).scalar_one()
            assert wl.weight_kg == 74.5

    async def test_free_daily_limit_429_enforcement(self, coach_user, monkeypatch):
        """Non-pro users hit HTTP 429 after exceeding COACH_FREE_DAILY_LIMIT."""
        await seed_user(coach_user, subscription_tier="free")
        app.dependency_overrides[get_current_user] = lambda: coach_user

        monkeypatch.setenv("COACH_FREE_DAILY_LIMIT", "2")
        get_settings.cache_clear()

        mock_client = _make_mock_genai_client([
            SimpleNamespace(function_calls=[], candidates=[], text="Reply 1"),
            SimpleNamespace(function_calls=[], candidates=[], text="Reply 2"),
            SimpleNamespace(function_calls=[], candidates=[], text="Reply 3"),
        ])

        with patch("app.services.coach_service.get_genai_client", return_value=mock_client):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                r1 = await client.post("/api/coach/chat", json={"message": "Hi 1"})
                r2 = await client.post("/api/coach/chat", json={"message": "Hi 2"})
                r3 = await client.post("/api/coach/chat", json={"message": "Hi 3"})

        assert r1.status_code == 200
        assert r1.json()["remaining_quota"] == 1
        assert r2.status_code == 200
        assert r2.json()["remaining_quota"] == 0
        assert r3.status_code == 429

    async def test_history_get_and_delete(self, coach_user, coach_user_2):
        """GET and DELETE /api/coach/history are persisted and strictly tenant-isolated."""
        await seed_user(coach_user)
        await seed_user(coach_user_2)
        app.dependency_overrides[get_current_user] = lambda: coach_user

        mock_client = _make_mock_genai_client([
            SimpleNamespace(function_calls=[], candidates=[], text="Keep up the good work!"),
        ])

        with patch("app.services.coach_service.get_genai_client", return_value=mock_client):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                chat_resp = await client.post("/api/coach/chat", json={"message": "How am I doing?"})
                assert chat_resp.status_code == 200

                hist_resp = await client.get("/api/coach/history")
                assert hist_resp.status_code == 200
                hist_data = hist_resp.json()
                assert len(hist_data["messages"]) == 2
                assert hist_data["messages"][0]["role"] == "user"
                assert hist_data["messages"][0]["content"] == "How am I doing?"
                assert hist_data["messages"][1]["role"] == "assistant"
                assert hist_data["messages"][1]["content"] == "Keep up the good work!"

                # User 2 cannot see User 1's history
                app.dependency_overrides[get_current_user] = lambda: coach_user_2
                hist_u2 = await client.get("/api/coach/history")
                assert hist_u2.status_code == 200
                assert hist_u2.json()["messages"] == []

                # User 1 deletes their history
                app.dependency_overrides[get_current_user] = lambda: coach_user
                del_resp = await client.delete("/api/coach/history")
                assert del_resp.status_code == 200
                assert del_resp.json()["status"] == "cleared"
                assert del_resp.json()["deleted_count"] == 2

                hist_after = await client.get("/api/coach/history")
                assert hist_after.status_code == 200
                assert hist_after.json()["messages"] == []
