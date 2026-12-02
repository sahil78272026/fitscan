from sqlalchemy import Column, Integer, BigInteger, String, Boolean, DateTime, ForeignKey, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base


class GooglePlayPurchase(Base):
    __tablename__ = "google_play_purchases"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id = Column(String(100), nullable=False, index=True)
    base_plan_id = Column(String(100), nullable=True)
    purchase_token = Column(String(512), unique=True, index=True, nullable=False)
    order_id = Column(String(150), nullable=True, index=True)
    linked_purchase_token = Column(String(512), nullable=True, index=True)
    status = Column(String(50), nullable=False, default="ACTIVE")
    auto_renewing = Column(Boolean, nullable=False, default=True)
    acknowledged = Column(Boolean, nullable=False, default=False)
    expiry_time = Column(DateTime(timezone=True), nullable=True)
    raw_payload = Column(Text, nullable=True)
    last_event_time_ms = Column(BigInteger, nullable=True)
    last_notification_type = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    user = relationship("User")

    def __repr__(self):
        return (
            f"<GooglePlayPurchase(id={self.id}, user_id={self.user_id}, "
            f"product_id={self.product_id}, status={self.status})>"
        )


class GooglePlayRtdnEvent(Base):
    __tablename__ = "google_play_rtdn_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    message_id = Column(String(255), unique=True, index=True, nullable=False)
    purchase_token = Column(String(512), nullable=True, index=True)
    notification_type = Column(Integer, nullable=True)
    event_time_ms = Column(BigInteger, nullable=True)
    processed_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    def __repr__(self):
        return (
            f"<GooglePlayRtdnEvent(id={self.id}, message_id={self.message_id}, "
            f"notification_type={self.notification_type})>"
        )
