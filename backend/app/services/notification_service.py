import logging
from collections import defaultdict
from datetime import date
from typing import Any

import httpx
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.device import UserDevice
from app.models.meal import Meal
from app.models.settings import UserSettings
from app.services.meal_service import get_or_create_settings

# === Constants ===

logger = logging.getLogger("corecontrol.notification_service")

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
EXPO_CHUNK_SIZE = 100
EXPO_TIMEOUT_SECONDS = 10.0
EXPO_REQUEST_HEADERS = {
    "Accept": "application/json",
    "Accept-Encoding": "gzip, deflate",
    "Content-Type": "application/json",
}

BOOL_PREFERENCE_FIELDS = (
    "notifications_enabled",
    "meal_reminders_enabled",
    "streak_reminders_enabled",
    "macro_adherence_reminders_enabled",
)
STR_PREFERENCE_FIELDS = (
    "breakfast_reminder_time",
    "lunch_reminder_time",
    "dinner_reminder_time",
    "snack_reminder_time",
    "streak_reminder_time",
    "timezone",
)


# === Push Dispatch Helpers ===


def _build_expo_messages(
    tokens: list[str],
    title: str,
    body: str,
    data: dict[str, Any] | None,
) -> list[dict[str, Any]]:
    payload_data = data or {}
    return [
        {
            "to": token,
            "title": title,
            "body": body,
            "sound": "default",
            "channelId": "default",
            "priority": "high",
            "data": payload_data,
        }
        for token in tokens
    ]


async def _deactivate_unregistered_tokens(
    db: AsyncSession,
    chunk: list[str],
    tickets: list[dict[str, Any]],
) -> None:
    unregistered_tokens: list[str] = []
    for idx, ticket in enumerate(tickets):
        if idx >= len(chunk):
            break
        if ticket.get("status") == "error":
            details = ticket.get("details") or {}
            if details.get("error") == "DeviceNotRegistered":
                unregistered_tokens.append(chunk[idx])

    if not unregistered_tokens:
        return

    logger.info(f"Deactivating {len(unregistered_tokens)} unregistered push token(s)")
    await db.execute(
        update(UserDevice)
        .where(UserDevice.push_token.in_(unregistered_tokens))
        .values(is_active=0)
    )
    await db.commit()


async def _post_expo_chunk(
    chunk: list[str],
    title: str,
    body: str,
    data: dict[str, Any] | None,
    db: AsyncSession | None,
) -> list[dict[str, Any]]:
    messages = _build_expo_messages(chunk, title, body, data)
    try:
        async with httpx.AsyncClient(timeout=EXPO_TIMEOUT_SECONDS) as client:
            response = await client.post(
                EXPO_PUSH_URL,
                json=messages,
                headers=EXPO_REQUEST_HEADERS,
            )
            if response.status_code == 200:
                res_json = response.json()
                tickets: list[dict[str, Any]] = res_json.get("data", [])
                if db is not None:
                    await _deactivate_unregistered_tokens(db, chunk, tickets)
                return tickets

            logger.error(
                f"Expo push API returned HTTP {response.status_code}: {response.text}"
            )
            return [
                {"status": "error", "message": f"Expo HTTP {response.status_code}"}
                for _ in chunk
            ]
    except (httpx.HTTPError, ValueError) as exc:
        logger.error(f"Failed to dispatch push notification to Expo: {exc}", exc_info=True)
        return [{"status": "error", "message": str(exc)} for _ in chunk]


# === Reminder Batching Helpers ===


def _resolve_meal_slots(settings: UserSettings) -> list[tuple[str, str, str, str]]:
    return [
        (
            "breakfast",
            settings.breakfast_reminder_time or "09:00",
            "Breakfast Reminder",
            "Don't forget to fuel your morning. Tap to log your breakfast.",
        ),
        (
            "lunch",
            settings.lunch_reminder_time or "13:30",
            "Lunch Reminder",
            "Time for lunch! Keep your nutrition on track.",
        ),
        (
            "snack",
            settings.snack_reminder_time or "17:00",
            "Snack Reminder",
            "Afternoon recharge! Remember to log your snack.",
        ),
        (
            "dinner",
            settings.dinner_reminder_time or "20:00",
            "Dinner Reminder",
            "Wrapping up your day? Log your dinner to complete your macros.",
        ),
    ]


def _snapshot_user_reminder_config(settings: UserSettings) -> dict[str, Any]:
    """Snapshot reminder preferences before any loop DB commits expire ORM attributes."""
    meal_enabled = (
        settings.meal_reminders_enabled
        if settings.meal_reminders_enabled is not None
        else 1
    )
    streak_enabled = (
        settings.streak_reminders_enabled
        if settings.streak_reminders_enabled is not None
        else 1
    )
    return {
        "user_id": settings.user_id,
        "meal_enabled": bool(meal_enabled),
        "meal_slots": _resolve_meal_slots(settings),
        "streak_enabled": bool(streak_enabled),
        "streak_time": settings.streak_reminder_time or "21:30",
    }


async def _fetch_batched_reminder_context(
    db: AsyncSession,
    user_ids: list[int],
    current_date: date,
) -> tuple[dict[int, list[str]], dict[int, set[str]], dict[int, int]]:
    """Fetch active device tokens and grouped meal counts in 2 batched queries."""
    tokens_by_user: dict[int, list[str]] = defaultdict(list)
    meal_types_by_user: dict[int, set[str]] = defaultdict(set)
    total_meals_by_user: dict[int, int] = defaultdict(int)

    if not user_ids:
        return tokens_by_user, meal_types_by_user, total_meals_by_user

    devices_result = await db.execute(
        select(UserDevice.user_id, UserDevice.push_token).where(
            UserDevice.user_id.in_(user_ids),
            UserDevice.is_active == 1,
        )
    )
    for uid, push_token in devices_result.all():
        tokens_by_user[uid].append(push_token)

    active_user_ids = [uid for uid in user_ids if tokens_by_user.get(uid)]
    if not active_user_ids:
        return tokens_by_user, meal_types_by_user, total_meals_by_user

    meal_counts_result = await db.execute(
        select(Meal.user_id, func.lower(Meal.meal_type), func.count(Meal.id))
        .where(
            Meal.user_id.in_(active_user_ids),
            Meal.meal_date == current_date,
        )
        .group_by(Meal.user_id, func.lower(Meal.meal_type))
    )
    for uid, meal_type_lower, count in meal_counts_result.all():
        row_count = int(count or 0)
        total_meals_by_user[uid] += row_count
        if meal_type_lower:
            meal_types_by_user[uid].add(str(meal_type_lower))

    return tokens_by_user, meal_types_by_user, total_meals_by_user


# === Notification Service ===


class NotificationService:
    @staticmethod
    async def send_push_notification(
        tokens: list[str],
        title: str,
        body: str,
        data: dict[str, Any] | None = None,
        db: AsyncSession | None = None,
    ) -> list[dict[str, Any]]:
        """Dispatch remote push notifications to Expo Push service in chunks of up to 100.

        Automatically deactivates device tokens when Expo returns 'DeviceNotRegistered'.
        """
        valid_tokens = [t.strip() for t in tokens if t and isinstance(t, str) and t.strip()]
        # Deduplicate while preserving order
        unique_tokens = list(dict.fromkeys(valid_tokens))
        if not unique_tokens:
            return []

        all_tickets: list[dict[str, Any]] = []
        for idx in range(0, len(unique_tokens), EXPO_CHUNK_SIZE):
            chunk = unique_tokens[idx:idx + EXPO_CHUNK_SIZE]
            tickets = await _post_expo_chunk(chunk, title, body, data, db)
            all_tickets.extend(tickets)

        return all_tickets

    @staticmethod
    async def get_active_tokens_for_user(db: AsyncSession, user_id: int) -> list[str]:
        """Return all active Expo push tokens registered to a user."""
        result = await db.execute(
            select(UserDevice.push_token).where(
                UserDevice.user_id == user_id,
                UserDevice.is_active == 1,
            )
        )
        return list(result.scalars().all())

    @staticmethod
    async def register_or_update_device(
        db: AsyncSession,
        user_id: int,
        push_token: str,
        platform: str = "android",
        device_name: str | None = None,
    ) -> UserDevice:
        """Upsert a device push token for a user.

        Reassigns ownership if token previously belonged to another user (e.g. account switch).
        """
        clean_token = push_token.strip()
        result = await db.execute(
            select(UserDevice).where(UserDevice.push_token == clean_token)
        )
        device = result.scalar_one_or_none()

        if device:
            device.user_id = user_id
            device.platform = platform or device.platform or "android"
            if device_name is not None:
                device.device_name = device_name
            device.is_active = 1
            device.updated_at = func.now()
        else:
            device = UserDevice(
                user_id=user_id,
                push_token=clean_token,
                platform=platform or "android",
                device_name=device_name,
                is_active=1,
            )
            db.add(device)

        await db.commit()
        await db.refresh(device)
        return device

    @staticmethod
    async def deactivate_device(db: AsyncSession, user_id: int, push_token: str) -> bool:
        """Deactivate a device push token for the current user."""
        clean_token = push_token.strip()
        result = await db.execute(
            select(UserDevice).where(
                UserDevice.push_token == clean_token,
                UserDevice.user_id == user_id,
            )
        )
        device = result.scalar_one_or_none()
        if device:
            device.is_active = 0
            await db.commit()
            return True
        return False

    @staticmethod
    async def get_notification_preferences(db: AsyncSession, user_id: int) -> dict[str, Any]:
        """Fetch notification preferences from UserSettings."""
        settings = await get_or_create_settings(db, user_id)
        return {
            "notifications_enabled": bool(settings.notifications_enabled if settings.notifications_enabled is not None else 1),
            "meal_reminders_enabled": bool(settings.meal_reminders_enabled if settings.meal_reminders_enabled is not None else 1),
            "breakfast_reminder_time": settings.breakfast_reminder_time or "09:00",
            "lunch_reminder_time": settings.lunch_reminder_time or "13:30",
            "dinner_reminder_time": settings.dinner_reminder_time or "20:00",
            "snack_reminder_time": settings.snack_reminder_time or "17:00",
            "streak_reminders_enabled": bool(settings.streak_reminders_enabled if settings.streak_reminders_enabled is not None else 1),
            "streak_reminder_time": settings.streak_reminder_time or "21:30",
            "macro_adherence_reminders_enabled": bool(settings.macro_adherence_reminders_enabled if settings.macro_adherence_reminders_enabled is not None else 1),
            "timezone": settings.timezone or "UTC",
        }

    @staticmethod
    async def update_notification_preferences(
        db: AsyncSession,
        user_id: int,
        updates: dict[str, Any],
    ) -> dict[str, Any]:
        """Update notification preferences in UserSettings."""
        settings = await get_or_create_settings(db, user_id)

        for field in BOOL_PREFERENCE_FIELDS:
            if field in updates and updates[field] is not None:
                setattr(settings, field, 1 if updates[field] else 0)

        for field in STR_PREFERENCE_FIELDS:
            if field in updates and updates[field] is not None:
                setattr(settings, field, str(updates[field]).strip())

        await db.commit()
        await db.refresh(settings)

        return await NotificationService.get_notification_preferences(db, user_id)

    @staticmethod
    async def dispatch_scheduled_reminders(
        db: AsyncSession,
        target_time_str: str | None = None,
        current_date: date | None = None,
    ) -> dict[str, Any]:
        """Evaluate and dispatch scheduled meal and streak reminders.

        Suppresses meal reminders if the meal has already been logged today.
        Prompts streak reminder if 0 meals have been logged today.
        """
        if current_date is None:
            current_date = date.today()

        settings_result = await db.execute(
            select(UserSettings).where(
                (UserSettings.notifications_enabled == 1) | (UserSettings.notifications_enabled.is_(None))
            )
        )
        all_settings = settings_result.scalars().all()
        if not all_settings:
            return {
                "success": True,
                "processed_users": 0,
                "dispatched_notifications": 0,
                "suppressed_due_to_logging": 0,
            }

        user_configs = [_snapshot_user_reminder_config(s) for s in all_settings]
        user_ids = [cfg["user_id"] for cfg in user_configs]
        tokens_by_user, meal_types_by_user, total_meals_by_user = (
            await _fetch_batched_reminder_context(db, user_ids, current_date)
        )

        processed_users = 0
        dispatched_notifications = 0
        suppressed_due_to_logging = 0

        for cfg in user_configs:
            user_id = cfg["user_id"]
            device_tokens = tokens_by_user.get(user_id)
            if not device_tokens:
                continue

            processed_users += 1
            logged_meal_types = meal_types_by_user.get(user_id, set())

            # 1. Meal Reminders
            if cfg["meal_enabled"]:
                for slot_key, reminder_time, title, body in cfg["meal_slots"]:
                    if target_time_str is None or target_time_str == reminder_time:
                        if slot_key in logged_meal_types:
                            suppressed_due_to_logging += 1
                        else:
                            await NotificationService.send_push_notification(
                                tokens=device_tokens,
                                title=title,
                                body=body,
                                data={"screen": "Scan", "meal_type": slot_key},
                                db=db,
                            )
                            dispatched_notifications += 1

            # 2. Streak Reminders
            if cfg["streak_enabled"]:
                streak_time = cfg["streak_time"]
                if target_time_str is None or target_time_str == streak_time:
                    meal_count = total_meals_by_user.get(user_id, 0)
                    if meal_count == 0:
                        await NotificationService.send_push_notification(
                            tokens=device_tokens,
                            title="Keep Your Streak Alive",
                            body="You haven't logged any meals today. Log now to keep your streak intact!",
                            data={"screen": "Scan"},
                            db=db,
                        )
                        dispatched_notifications += 1
                    else:
                        suppressed_due_to_logging += 1

        return {
            "success": True,
            "processed_users": processed_users,
            "dispatched_notifications": dispatched_notifications,
            "suppressed_due_to_logging": suppressed_due_to_logging,
        }
