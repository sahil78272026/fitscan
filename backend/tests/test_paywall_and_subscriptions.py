import os
import sys
from datetime import datetime, timezone, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch, MagicMock
import pytest
import httpx
from fastapi import HTTPException
from sqlalchemy import delete, select

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from app.main import app
from app.models.chat import ChatMessage
from app.models.meal import FoodItem, Meal
from app.models.user import User
from app.models.settings import UserSettings
from app.models.weight import WeightLog
from app.middleware.auth import get_current_user, require_active_subscription
from app.services.auth_service import create_jwt_token
from app.services.subscription_service import (
    INACTIVE_SUBSCRIPTION_STATUSES,
    TRIAL_PERIOD_DAYS,
    get_subscription_status,
)
from app.database import get_db, engine, Base, AsyncSessionLocal


@pytest.fixture(autouse=True)
async def init_db_and_cleanup():
    """Ensure database schema is created and dependencies are reset."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()


@pytest.fixture
def active_trial_user():
    return User(
        id=101,
        email="active_trial@fitscan.test",
        name="Active Trial User",
        created_at=datetime.now(timezone.utc) - timedelta(days=2),
    )


@pytest.fixture
def expired_trial_user():
    return User(
        id=102,
        email="expired_trial@fitscan.test",
        name="Expired Trial User",
        created_at=datetime.now(timezone.utc) - timedelta(days=8),
    )


@pytest.fixture
def pro_user_with_expired_trial():
    return User(
        id=103,
        email="pro_user@fitscan.test",
        name="Pro Subscriber",
        created_at=datetime.now(timezone.utc) - timedelta(days=30),
    )


# ============================================================================
# 1. Unit Tests for Subscription Calculation Service
# ============================================================================

class TestSubscriptionServiceMath:
    def test_trial_active_math(self, active_trial_user):
        """A user registered 2 days ago should have active trial with ~5 days remaining."""
        sub = get_subscription_status(active_trial_user)
        assert sub["is_trial_active"] is True
        assert sub["can_access_premium"] is True
        assert sub["has_active_subscription"] is False
        assert sub["subscription_tier"] == "trial"
        assert sub["subscription_status"] == "trial_active"
        assert sub["trial_days_remaining"] >= 4
        assert sub["trial_hours_remaining"] > 0
        assert sub["subscription_expires_at"] is None

    def test_trial_expired_math(self, expired_trial_user):
        """A user registered 8 days ago should have expired trial and 0 days remaining."""
        sub = get_subscription_status(expired_trial_user)
        assert sub["is_trial_active"] is False
        assert sub["can_access_premium"] is False
        assert sub["has_active_subscription"] is False
        assert sub["subscription_tier"] == "expired"
        assert sub["subscription_status"] == "trial_expired"
        assert sub["trial_days_remaining"] == 0
        assert sub["trial_hours_remaining"] == 0

    def test_legacy_user_none_created_at(self):
        """A legacy user with created_at=None should gracefully default to now (active trial)."""
        user = User(id=104, email="legacy@fitscan.test", name="Legacy User")
        user.created_at = None
        sub = get_subscription_status(user)
        assert sub["is_trial_active"] is True
        assert sub["can_access_premium"] is True
        assert sub["subscription_tier"] == "trial"
        assert sub["trial_days_remaining"] == 7 or sub["trial_days_remaining"] == 6

    def test_timezone_naive_created_at_handled_safely(self):
        """Naive datetime from SQLite must be safely converted to UTC without raising TypeError."""
        naive_dt = datetime.now() - timedelta(days=1)
        user = User(id=105, email="naive@fitscan.test", name="Naive DT User")
        user.created_at = naive_dt

        sub = get_subscription_status(user)
        assert sub["is_trial_active"] is True
        assert sub["can_access_premium"] is True
        assert sub["trial_ends_at"].tzinfo is not None

    def test_pro_user_with_expired_trial_retains_access(self, pro_user_with_expired_trial):
        """A user past the 7-day trial who holds an active pro subscription must retain access."""
        future_expiry = datetime.now(timezone.utc) + timedelta(days=30)
        settings = UserSettings(
            user_id=pro_user_with_expired_trial.id,
            subscription_tier="pro",
            subscription_status="active_paid",
            subscription_expires_at=future_expiry,
        )

        sub = get_subscription_status(pro_user_with_expired_trial, settings)
        assert sub["is_trial_active"] is False
        assert sub["has_active_subscription"] is True
        assert sub["can_access_premium"] is True
        assert sub["subscription_tier"] == "pro"
        assert sub["subscription_status"] == "active_paid"
        assert sub["subscription_expires_at"] == future_expiry

    def test_pro_user_with_expired_subscription_and_trial_blocked(self, pro_user_with_expired_trial):
        """A user whose pro subscription expired and trial has expired must be blocked."""
        past_expiry = datetime.now(timezone.utc) - timedelta(days=1)
        settings = UserSettings(
            user_id=pro_user_with_expired_trial.id,
            subscription_tier="pro",
            subscription_status="active_paid",
            subscription_expires_at=past_expiry,
        )

        sub = get_subscription_status(pro_user_with_expired_trial, settings)
        assert sub["is_trial_active"] is False
        assert sub["has_active_subscription"] is False
        assert sub["can_access_premium"] is False
        assert sub["subscription_tier"] == "expired"
        assert sub["subscription_status"] == "trial_expired"

    @pytest.mark.parametrize("inactive_status", ["expired", "trial_expired", "revoked", "on_hold", "paused"])
    def test_inactive_subscription_statuses_blocked_despite_pro_tier(
        self, pro_user_with_expired_trial, inactive_status
    ):
        """Defense-in-depth: inactive statuses deny subscription access even if tier='pro' and expiry is future."""
        assert inactive_status in INACTIVE_SUBSCRIPTION_STATUSES
        future_expiry = datetime.now(timezone.utc) + timedelta(days=30)
        settings = UserSettings(
            user_id=pro_user_with_expired_trial.id,
            subscription_tier="pro",
            subscription_status=inactive_status,
            subscription_expires_at=future_expiry,
        )

        sub = get_subscription_status(pro_user_with_expired_trial, settings)
        assert sub["is_trial_active"] is False
        assert sub["has_active_subscription"] is False
        assert sub["can_access_premium"] is False
        assert sub["subscription_tier"] == "expired"
        assert sub["subscription_status"] == "trial_expired"

    @pytest.mark.parametrize("active_status", ["active_paid", "active_coupon", "canceled_grace"])
    def test_active_subscription_statuses_grant_access(
        self, pro_user_with_expired_trial, active_status
    ):
        """Active paid, coupon, and canceled_grace statuses grant access and preserve status verbatim."""
        future_expiry = datetime.now(timezone.utc) + timedelta(days=30)
        settings = UserSettings(
            user_id=pro_user_with_expired_trial.id,
            subscription_tier="pro",
            subscription_status=active_status,
            subscription_expires_at=future_expiry,
        )

        sub = get_subscription_status(pro_user_with_expired_trial, settings)
        assert sub["is_trial_active"] is False
        assert sub["has_active_subscription"] is True
        assert sub["can_access_premium"] is True
        assert sub["subscription_tier"] == "pro"
        assert sub["subscription_status"] == active_status

    @pytest.mark.parametrize("stale_status", ["revoked", "expired", "on_hold", "paused"])
    def test_active_trial_retains_access_despite_stale_inactive_status(
        self, active_trial_user, stale_status
    ):
        """An active 7-day trial user retains trial access even if subscription_status holds a stale inactive value."""
        future_expiry = datetime.now(timezone.utc) + timedelta(days=30)
        settings = UserSettings(
            user_id=active_trial_user.id,
            subscription_tier="pro",
            subscription_status=stale_status,
            subscription_expires_at=future_expiry,
        )

        sub = get_subscription_status(active_trial_user, settings)
        assert sub["is_trial_active"] is True
        assert sub["has_active_subscription"] is False
        assert sub["can_access_premium"] is True
        assert sub["subscription_tier"] == "trial"
        assert sub["subscription_status"] == "trial_active"


# ============================================================================
# 2. Unit Tests for require_active_subscription Dependency
# ============================================================================

class TestRequireActiveSubscriptionDependency:
    @pytest.mark.asyncio
    async def test_dependency_allows_active_trial_user(self, active_trial_user):
        """User with active trial passes through require_active_subscription."""
        async with AsyncSessionLocal() as session:
            user = await require_active_subscription(current_user=active_trial_user, db=session)
            assert user.id == active_trial_user.id

    @pytest.mark.asyncio
    async def test_dependency_raises_402_on_expired_trial(self, expired_trial_user):
        """User with expired trial and no subscription gets HTTP 402 with structured detail."""
        async with AsyncSessionLocal() as session:
            with pytest.raises(HTTPException) as exc_info:
                await require_active_subscription(current_user=expired_trial_user, db=session)

            exc = exc_info.value
            assert exc.status_code == 402
            assert isinstance(exc.detail, dict)
            assert exc.detail["code"] == "TRIAL_EXPIRED"
            assert exc.detail["subscription_status"] == "trial_expired"
            assert exc.detail["trial_days_remaining"] == 0
            assert "7-day free trial has expired" in exc.detail["message"]


# ============================================================================
# 3. HTTP Tests for /api/subscription/status Endpoint
# ============================================================================

class TestSubscriptionStatusEndpoint:
    @pytest.mark.asyncio
    async def test_subscription_status_endpoint_active_user(self, active_trial_user):
        """GET /api/subscription/status returns 200 with active trial details."""
        app.dependency_overrides[get_current_user] = lambda: active_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/subscription/status")
            assert resp.status_code == 200
            data = resp.json()
            assert data["is_trial_active"] is True
            assert data["can_access_premium"] is True
            assert data["subscription_tier"] == "trial"
            assert data["subscription_status"] == "trial_active"
            assert "trial_ends_at" in data

    @pytest.mark.asyncio
    async def test_subscription_status_endpoint_expired_user(self, expired_trial_user):
        """GET /api/subscription/status returns 200 with expired status for paywalled users."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/subscription/status")
            assert resp.status_code == 200
            data = resp.json()
            assert data["is_trial_active"] is False
            assert data["can_access_premium"] is False
            assert data["subscription_tier"] == "expired"
            assert data["subscription_status"] == "trial_expired"


# ============================================================================
# 4. Paywall Gating Tests: Active/Mutating Endpoints return HTTP 402
# ============================================================================

class TestPaywallGatingOnMutatingEndpoints:
    @pytest.mark.asyncio
    async def test_expired_user_blocked_on_log_meal(self, expired_trial_user):
        """POST /api/meals is blocked with HTTP 402 for expired trial accounts."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post("/api/meals", json={"raw_input": "2 eggs and toast", "meal_type": "breakfast"})
            assert resp.status_code == 402
            body = resp.json()
            assert body["detail"]["code"] == "TRIAL_EXPIRED"
            assert "expired" in body["detail"]["message"].lower()

    @pytest.mark.asyncio
    async def test_expired_user_blocked_on_scan_image_base64(self, expired_trial_user):
        """POST /api/meals/scan-image-base64 is blocked with HTTP 402."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                "/api/meals/scan-image-base64",
                json={
                    "photo_base64": "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
                    "raw_input": "Food scan",
                    "meal_type": "lunch",
                },
            )
            assert resp.status_code == 402
            assert resp.json()["detail"]["code"] == "TRIAL_EXPIRED"

    @pytest.mark.asyncio
    async def test_expired_user_blocked_on_meal_plan_suggest(self, expired_trial_user):
        """POST /api/settings/meal-plans/suggest is blocked with HTTP 402."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post("/api/settings/meal-plans/suggest")
            assert resp.status_code == 402
            assert resp.json()["detail"]["code"] == "TRIAL_EXPIRED"

    @pytest.mark.asyncio
    async def test_expired_user_blocked_on_log_weight(self, expired_trial_user):
        """POST /api/weight is blocked with HTTP 402."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post("/api/weight", json={"weight_kg": 75.5})
            assert resp.status_code == 402
            assert resp.json()["detail"]["code"] == "TRIAL_EXPIRED"

    @pytest.mark.asyncio
    async def test_expired_user_blocked_on_log_steps(self, expired_trial_user):
        """POST /api/steps is blocked with HTTP 402."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post("/api/steps", json={"step_count": 5000})
            assert resp.status_code == 402
            assert resp.json()["detail"]["code"] == "TRIAL_EXPIRED"

    @pytest.mark.asyncio
    async def test_put_settings_subscription_returns_403_without_mutating_tier(self):
        """PUT /api/settings/subscription rejects self-upgrade with 403 for both trial and expired users."""
        trial_u = User(
            id=1101,
            email="sub_403_trial@fitscan.test",
            name="Trial 403",
            created_at=datetime.now(timezone.utc) - timedelta(days=1),
        )
        expired_u = User(
            id=1102,
            email="sub_403_expired@fitscan.test",
            name="Expired 403",
            created_at=datetime.now(timezone.utc) - timedelta(days=9),
        )
        async with AsyncSessionLocal() as session:
            await session.execute(delete(UserSettings).where(UserSettings.user_id.in_([1101, 1102])))
            await session.execute(delete(User).where(User.id.in_([1101, 1102])))
            session.add_all([
                trial_u,
                expired_u,
                UserSettings(user_id=1101, subscription_tier="free"),
                UserSettings(user_id=1102, subscription_tier="free"),
            ])
            await session.commit()

        try:
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                for u in (trial_u, expired_u):
                    app.dependency_overrides[get_current_user] = lambda user=u: user
                    resp = await client.put("/api/settings/subscription", json={"tier": "pro"})
                    assert resp.status_code == 403

            async with AsyncSessionLocal() as session:
                for uid in (1101, 1102):
                    us = (
                        await session.execute(select(UserSettings).where(UserSettings.user_id == uid))
                    ).scalar_one()
                    assert us.subscription_tier == "free"
        finally:
            async with AsyncSessionLocal() as session:
                await session.execute(delete(UserSettings).where(UserSettings.user_id.in_([1101, 1102])))
                await session.execute(delete(User).where(User.id.in_([1101, 1102])))
                await session.commit()

    @pytest.mark.asyncio
    async def test_expired_user_blocked_and_trial_allowed_on_coach_chat(
        self, active_trial_user, expired_trial_user
    ):
        """POST /api/coach/chat returns 402 for expired users and 200 for active 7-day trial users."""
        transport = httpx.ASGITransport(app=app)
        with patch("app.services.coach_service.get_genai_client") as mock_genai:
            app.dependency_overrides[get_current_user] = lambda: expired_trial_user
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                exp_resp = await client.post("/api/coach/chat", json={"message": "Plan my dinner"})
            assert exp_resp.status_code == 402
            assert exp_resp.json()["detail"]["code"] == "TRIAL_EXPIRED"
            mock_genai.assert_not_called()

        mock_client = MagicMock()
        mock_client.aio.models.generate_content = AsyncMock(
            return_value=SimpleNamespace(function_calls=[], candidates=[], text="Try grilled paneer salad.")
        )
        try:
            app.dependency_overrides[get_current_user] = lambda: active_trial_user
            with patch("app.services.coach_service.get_genai_client", return_value=mock_client):
                async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                    trial_resp = await client.post("/api/coach/chat", json={"message": "Plan my dinner"})
            assert trial_resp.status_code == 200
            assert trial_resp.json()["reply"] == "Try grilled paneer salad."
        finally:
            async with AsyncSessionLocal() as session:
                await session.execute(delete(ChatMessage).where(ChatMessage.user_id == active_trial_user.id))
                await session.commit()

    @pytest.mark.asyncio
    async def test_expired_user_blocked_and_trial_allowed_on_coach_confirm_action(self):
        """POST /api/coach/confirm-action returns 402 with zero DB writes for expired users, 200 for trial."""
        trial_u = User(
            id=1103,
            email="confirm_trial@fitscan.test",
            name="Trial Confirm",
            created_at=datetime.now(timezone.utc) - timedelta(days=2),
        )
        expired_u = User(
            id=1104,
            email="confirm_expired@fitscan.test",
            name="Expired Confirm",
            created_at=datetime.now(timezone.utc) - timedelta(days=9),
        )
        async with AsyncSessionLocal() as session:
            await session.execute(delete(FoodItem))
            await session.execute(delete(Meal).where(Meal.user_id.in_([1103, 1104])))
            await session.execute(delete(WeightLog).where(WeightLog.user_id.in_([1103, 1104])))
            await session.execute(delete(UserSettings).where(UserSettings.user_id.in_([1103, 1104])))
            await session.execute(delete(User).where(User.id.in_([1103, 1104])))
            session.add_all([
                trial_u,
                expired_u,
                UserSettings(user_id=1103, subscription_tier="free"),
                UserSettings(user_id=1104, subscription_tier="free"),
            ])
            await session.commit()

        try:
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                app.dependency_overrides[get_current_user] = lambda: expired_u
                exp_meal = await client.post(
                    "/api/coach/confirm-action",
                    json={
                        "action_id": "exp-meal",
                        "type": "log_meal",
                        "payload": {"name": "Idli", "calories": 220, "meal_type": "breakfast"},
                    },
                )
                exp_weight = await client.post(
                    "/api/coach/confirm-action",
                    json={
                        "action_id": "exp-weight",
                        "type": "log_weight",
                        "payload": {"weight_kg": 70.2},
                    },
                )
                assert exp_meal.status_code == 402
                assert exp_meal.json()["detail"]["code"] == "TRIAL_EXPIRED"
                assert exp_weight.status_code == 402
                assert exp_weight.json()["detail"]["code"] == "TRIAL_EXPIRED"

                app.dependency_overrides[get_current_user] = lambda: trial_u
                ok_meal = await client.post(
                    "/api/coach/confirm-action",
                    json={
                        "action_id": "ok-meal",
                        "type": "log_meal",
                        "payload": {"name": "Idli", "calories": 220, "meal_type": "breakfast"},
                    },
                )
                ok_weight = await client.post(
                    "/api/coach/confirm-action",
                    json={
                        "action_id": "ok-weight",
                        "type": "log_weight",
                        "payload": {"weight_kg": 70.2},
                    },
                )
                assert ok_meal.status_code == 200
                assert ok_weight.status_code == 200

            async with AsyncSessionLocal() as session:
                exp_meals = (await session.execute(select(Meal).where(Meal.user_id == 1104))).scalars().all()
                exp_weights = (await session.execute(select(WeightLog).where(WeightLog.user_id == 1104))).scalars().all()
                ok_meals = (await session.execute(select(Meal).where(Meal.user_id == 1103))).scalars().all()
                ok_weights = (await session.execute(select(WeightLog).where(WeightLog.user_id == 1103))).scalars().all()
                assert exp_meals == []
                assert exp_weights == []
                assert len(ok_meals) == 1
                assert len(ok_weights) == 1
        finally:
            async with AsyncSessionLocal() as session:
                await session.execute(delete(FoodItem))
                await session.execute(delete(Meal).where(Meal.user_id.in_([1103, 1104])))
                await session.execute(delete(WeightLog).where(WeightLog.user_id.in_([1103, 1104])))
                await session.execute(delete(UserSettings).where(UserSettings.user_id.in_([1103, 1104])))
                await session.execute(delete(User).where(User.id.in_([1103, 1104])))
                await session.commit()

    @pytest.mark.asyncio
    async def test_expired_user_blocked_and_trial_allowed_on_morning_briefing(
        self, active_trial_user, expired_trial_user
    ):
        """GET /api/daily-summary/morning-briefing returns 402 for expired users and 200 for active trial users."""
        transport = httpx.ASGITransport(app=app)
        with patch("app.routers.daily_summary.generate_morning_briefing", new_callable=AsyncMock) as mock_briefing:
            app.dependency_overrides[get_current_user] = lambda: expired_trial_user
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                exp_resp = await client.get("/api/daily-summary/morning-briefing?client_hour=8")
            assert exp_resp.status_code == 402
            assert exp_resp.json()["detail"]["code"] == "TRIAL_EXPIRED"
            mock_briefing.assert_not_called()

        with patch("app.routers.daily_summary.generate_morning_briefing", new_callable=AsyncMock) as mock_briefing:
            mock_briefing.return_value = "Good morning! Keep hitting your protein target."
            app.dependency_overrides[get_current_user] = lambda: active_trial_user
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                trial_resp = await client.get("/api/daily-summary/morning-briefing?client_hour=8")
            assert trial_resp.status_code == 200
            body = trial_resp.json()
            assert body["visible"] is True
            assert body["briefing"] == "Good morning! Keep hitting your protein target."


# ============================================================================
# 5. Read-Access Preservation Tests: Expired User CAN Read Historical Data
# ============================================================================

class TestReadEndpointPreservationForExpiredUser:
    @pytest.mark.asyncio
    async def test_expired_user_can_read_meals_today(self, expired_trial_user):
        """GET /api/meals/today must succeed with HTTP 200 for expired accounts."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        with patch("app.routers.meals.get_meals_by_date", new_callable=AsyncMock) as mock_get_meals:
            mock_get_meals.return_value = []
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                resp = await client.get("/api/meals/today")
                assert resp.status_code == 200
                assert resp.json() == []

    @pytest.mark.asyncio
    async def test_expired_user_can_read_settings(self, expired_trial_user):
        """GET /api/settings must succeed with HTTP 200 for expired accounts."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/settings")
            assert resp.status_code == 200
            data = resp.json()
            assert "calorie_goal" in data

    @pytest.mark.asyncio
    async def test_expired_user_can_read_weight_history(self, expired_trial_user):
        """GET /api/weight/history must succeed with HTTP 200 for expired accounts."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/weight/history")
            assert resp.status_code == 200
            data = resp.json()
            assert "logs" in data

    @pytest.mark.asyncio
    async def test_expired_user_can_read_steps_daily(self, expired_trial_user):
        """GET /api/steps/daily must succeed with HTTP 200 for expired accounts."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.get("/api/steps/daily")
            assert resp.status_code == 200
            data = resp.json()
            assert "step_count" in data

    @pytest.mark.asyncio
    async def test_expired_user_can_access_daily_summary_calendar_stats_and_status(self, expired_trial_user):
        """Preserved read endpoints (daily-summary, calendar, stats, subscription status) stay 200 for expired users."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r_summary = await client.get("/api/daily-summary")
            r_calendar = await client.get("/api/calendar/month?year=2026&month=12")
            r_stats = await client.get("/api/stats/adherence")
            r_status = await client.get("/api/subscription/status")

        assert r_summary.status_code == 200
        assert r_calendar.status_code == 200
        assert r_stats.status_code == 200
        assert r_status.status_code == 200
        assert r_status.json()["can_access_premium"] is False

    @pytest.mark.asyncio
    async def test_expired_user_can_access_and_clear_coach_history(self, expired_trial_user):
        """GET and DELETE /api/coach/history remain accessible (200) for expired users."""
        app.dependency_overrides[get_current_user] = lambda: expired_trial_user

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r_get = await client.get("/api/coach/history")
            r_del = await client.delete("/api/coach/history")

        assert r_get.status_code == 200
        assert "messages" in r_get.json()
        assert r_del.status_code == 200
        assert r_del.json()["status"] == "cleared"

    @pytest.mark.asyncio
    async def test_expired_user_can_delete_account(self):
        """DELETE /api/auth/me remains accessible (200) for expired users so hard paywall never blocks deletion."""
        user_id = 1105
        email = "delete_expired_paywall@fitscan.test"
        async with AsyncSessionLocal() as session:
            await session.execute(delete(UserSettings).where(UserSettings.user_id == user_id))
            await session.execute(delete(User).where(User.id == user_id))
            session.add(
                User(
                    id=user_id,
                    email=email,
                    name="Delete Me Expired",
                    created_at=datetime.now(timezone.utc) - timedelta(days=12),
                )
            )
            session.add(UserSettings(user_id=user_id, subscription_tier="free"))
            await session.commit()

        token = create_jwt_token(user_id=user_id, email=email)
        transport = httpx.ASGITransport(app=app)
        try:
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                resp = await client.delete(
                    "/api/auth/me",
                    headers={"Authorization": f"Bearer {token}"},
                )
            assert resp.status_code == 200

            async with AsyncSessionLocal() as session:
                deleted_user = (await session.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
                assert deleted_user is None
        finally:
            async with AsyncSessionLocal() as session:
                await session.execute(delete(UserSettings).where(UserSettings.user_id == user_id))
                await session.execute(delete(User).where(User.id == user_id))
                await session.commit()
