from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


# === Request Schemas ===

class SendOtpRequest(BaseModel):
    phone: str = Field(..., min_length=10, max_length=15, description="Phone number with country code, e.g. +919876543210")


class VerifyOtpRequest(BaseModel):
    phone: str = Field(..., min_length=10, max_length=15)
    otp: str = Field(..., min_length=6, max_length=6)
    name: str | None = Field(None, max_length=100, description="User's name (for new registration)")


class FirebaseVerifyRequest(BaseModel):
    firebase_token: str = Field(..., description="Firebase Auth ID Token")
    email: str | None = Field(None, description="User's email address")
    phone: str | None = Field(None, description="Formatted phone number")
    name: str | None = Field(None, max_length=100, description="User's name (for new registration)")
    avatar_url: str | None = Field(None, description="Profile picture URL")


class EmailLoginRequest(BaseModel):
    email: str = Field(..., max_length=255, description="Email address")
    name: str | None = Field(None, max_length=100, description="User name")
    avatar_url: str | None = Field(None, description="Profile picture URL")


class DeletionRequestPayload(BaseModel):
    identifier: str  # email or phone
    reason: str | None = None


# === Response Schemas ===

class SendOtpResponse(BaseModel):
    message: str
    phone: str


class UserResponse(BaseModel):
    id: int
    email: str | None = None
    phone: str | None = None
    name: str | None = None
    avatar_url: str | None = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AuthResponse(BaseModel):
    token: str
    user: UserResponse
    is_new_user: bool
