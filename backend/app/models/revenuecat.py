from sqlalchemy import BigInteger, Column, DateTime, Integer, String
from sqlalchemy.sql import func

from app.database import Base

# === RevenueCat Models ===


class RevenueCatWebhookEvent(Base):
    __tablename__ = "revenuecat_webhook_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    event_id = Column(String(255), unique=True, index=True, nullable=False)
    app_user_id = Column(String(255), nullable=True, index=True)
    event_type = Column(String(100), nullable=False)
    product_id = Column(String(150), nullable=True)
    expiration_at_ms = Column(BigInteger, nullable=True)
    processed_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    def __repr__(self) -> str:
        return (
            f"<RevenueCatWebhookEvent(id={self.id}, event_id={self.event_id}, "
            f"event_type={self.event_type})>"
        )
