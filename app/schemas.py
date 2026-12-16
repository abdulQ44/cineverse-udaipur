"""Pydantic request and response schemas for CineVerse API."""

from datetime import datetime
import re
from typing import List, Optional
from pydantic import BaseModel, Field, field_validator

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


# --- Auth & Users ---

class UserRegister(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., max_length=255)
    password: str = Field(..., min_length=6, max_length=128)

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 2:
            raise ValueError("Name must be at least 2 characters")
        return cleaned

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not EMAIL_RE.match(cleaned):
            raise ValueError("Please enter a valid email address")
        return cleaned


class UserLogin(BaseModel):
    email: str
    password: str = Field(..., min_length=1)

    @field_validator("email")
    @classmethod
    def clean_email(cls, v: str) -> str:
        return v.strip().lower()


class UserOut(BaseModel):
    id: int
    name: str
    email: str
    role: str
    created_at: datetime

    model_config = {"from_attributes": True}


class AuthTokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Movies ---

class MovieBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    synopsis: str = Field(..., min_length=10)
    genre: str = Field(..., min_length=2, max_length=120)
    language: str = Field(default="Hindi", min_length=2, max_length=60)
    duration_mins: int = Field(..., ge=30, le=400)
    rating: str = Field(default="UA 13+", min_length=1, max_length=20)
    score: float = Field(default=8.0, ge=0.0, le=10.0)
    director: str = Field(default="", max_length=120)
    cast: str = Field(default="", max_length=300)
    poster_url: str = Field(default="/static/posters/default.svg", max_length=500)
    release_date: str = Field(default="2026-12-01", max_length=30)
    status: str = Field(default="now_showing")

    @field_validator("status")
    @classmethod
    def check_status(cls, v: str) -> str:
        allowed = {"now_showing", "coming_soon", "archived"}
        if v not in allowed:
            raise ValueError(f"Status must be one of: {', '.join(sorted(allowed))}")
        return v


class MovieCreate(MovieBase):
    pass


class MovieUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    synopsis: Optional[str] = Field(default=None, min_length=10)
    genre: Optional[str] = Field(default=None, min_length=2, max_length=120)
    language: Optional[str] = Field(default=None, min_length=2, max_length=60)
    duration_mins: Optional[int] = Field(default=None, ge=30, le=400)
    rating: Optional[str] = Field(default=None, min_length=1, max_length=20)
    score: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    director: Optional[str] = Field(default=None, max_length=120)
    cast: Optional[str] = Field(default=None, max_length=300)
    poster_url: Optional[str] = Field(default=None, max_length=500)
    release_date: Optional[str] = Field(default=None, max_length=30)
    status: Optional[str] = None


class ScreenOut(BaseModel):
    id: int
    name: str
    theater_name: str
    format: str
    rows: int
    cols: int
    vip_rows: str
    aisle_after_col: int

    model_config = {"from_attributes": True}


class ScreenCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    theater_name: str = Field(..., min_length=2, max_length=150)
    format: str = Field(default="Standard 2D", max_length=50)
    rows: int = Field(default=8, ge=4, le=16)
    cols: int = Field(default=12, ge=6, le=20)
    vip_rows: str = Field(default="G,H", max_length=60)
    aisle_after_col: int = Field(default=6, ge=0, le=19)


class ScreenUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    theater_name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    format: Optional[str] = Field(default=None, max_length=50)
    rows: Optional[int] = Field(default=None, ge=4, le=16)
    cols: Optional[int] = Field(default=None, ge=6, le=20)
    vip_rows: Optional[str] = Field(default=None, max_length=60)
    aisle_after_col: Optional[int] = Field(default=None, ge=0, le=19)


class ShowtimeOut(BaseModel):
    id: int
    movie_id: int
    screen_id: int
    start_time: datetime
    base_price: float
    vip_price: float
    status: str
    screen: ScreenOut
    available_seats: int = 0
    total_seats: int = 0

    model_config = {"from_attributes": True}


class MovieOut(MovieBase):
    id: int
    slug: str
    created_at: datetime
    showtimes_count: int = 0

    model_config = {"from_attributes": True}


class MovieDetailOut(MovieOut):
    showtimes: List[ShowtimeOut] = []


class ShowtimeCreate(BaseModel):
    movie_id: int
    screen_id: int
    start_time: datetime
    base_price: float = Field(default=240.0, gt=0)
    vip_price: float = Field(default=420.0, gt=0)
    status: str = Field(default="scheduled")


class ShowtimeUpdate(BaseModel):
    movie_id: Optional[int] = None
    screen_id: Optional[int] = None
    start_time: Optional[datetime] = None
    base_price: Optional[float] = Field(default=None, gt=0)
    vip_price: Optional[float] = Field(default=None, gt=0)
    status: Optional[str] = None


# --- Seats & Showtime Map ---

class SeatInfo(BaseModel):
    seat_code: str
    row_label: str
    col_number: int
    tier: str  # VIP | Regular
    price: float
    status: str  # available | booked | held_by_me | held_by_other


class SeatMapOut(BaseModel):
    showtime_id: int
    movie_id: int
    movie_title: str
    movie_rating: str
    movie_duration_mins: int
    movie_poster_url: str
    screen: ScreenOut
    start_time: datetime
    base_price: float
    vip_price: float
    seats: List[SeatInfo]
    total_seats: int
    available_count: int
    booked_count: int


class SeatHoldRequest(BaseModel):
    seat_codes: List[str] = Field(..., max_length=10)
    holder_key: str = Field(..., min_length=6, max_length=120)


# --- Promo Codes ---


class PromoOut(BaseModel):
    id: int
    code: str
    description: str
    discount_type: str
    discount_value: float
    min_order: float
    max_uses: Optional[int]
    used_count: int
    is_active: bool
    expires_at: Optional[datetime]

    model_config = {"from_attributes": True}


class PromoCreate(BaseModel):
    code: str = Field(..., min_length=3, max_length=40)
    description: str = Field(default="", max_length=200)
    discount_type: str = Field(default="percent")
    discount_value: float = Field(..., gt=0)
    min_order: float = Field(default=0.0, ge=0)
    max_uses: Optional[int] = Field(default=None, ge=1)
    is_active: bool = True
    expires_at: Optional[datetime] = None

    @field_validator("code")
    @classmethod
    def upper_code(cls, v: str) -> str:
        return v.strip().upper()

    @field_validator("discount_type")
    @classmethod
    def valid_type(cls, v: str) -> str:
        if v not in {"percent", "fixed"}:
            raise ValueError("discount_type must be 'percent' or 'fixed'")
        return v


class PromoUpdate(BaseModel):
    description: Optional[str] = Field(default=None, max_length=200)
    discount_type: Optional[str] = None
    discount_value: Optional[float] = Field(default=None, gt=0)
    min_order: Optional[float] = Field(default=None, ge=0)
    max_uses: Optional[int] = Field(default=None, ge=1)
    is_active: Optional[bool] = None
    expires_at: Optional[datetime] = None


class PromoValidateRequest(BaseModel):
    code: str
    order_subtotal: float = Field(..., ge=0)


class PromoValidateOut(BaseModel):
    valid: bool
    code: str
    discount_amount: float
    message: str


# --- Bookings ---

class BookingQuoteRequest(BaseModel):
    showtime_id: int
    seat_codes: List[str] = Field(..., min_length=1, max_length=10)
    promo_code: Optional[str] = None


class BookingCreateRequest(BookingQuoteRequest):
    holder_key: Optional[str] = None
    payment_method: str = Field(default="UPI (GPay / PhonePe)", max_length=80)


class BookingQuoteOut(BaseModel):
    subtotal_tickets: float
    convenience_fee: float
    discount_amount: float
    total_amount: float
    promo_applied: Optional[str] = None
    promo_message: Optional[str] = None


class BookedSeatSnapshot(BaseModel):
    seat_code: str
    seat_tier: str
    price: float


class BookingOut(BaseModel):
    id: int
    booking_ref: str
    user_id: int
    user_name: str
    user_email: str
    showtime_id: int
    movie_id: int
    movie_title: str
    movie_poster_url: str
    movie_rating: str
    movie_duration_mins: int
    screen_name: str
    theater_name: str
    screen_format: str
    start_time: datetime
    seats: List[BookedSeatSnapshot]
    subtotal_tickets: float
    discount_amount: float
    convenience_fee: float
    total_amount: float
    promo_code: Optional[str]
    payment_method: str
    status: str
    qr_svg_data_uri: str
    created_at: datetime


class BookingStatusUpdate(BaseModel):
    status: str

    @field_validator("status")
    @classmethod
    def check_status(cls, v: str) -> str:
        if v not in {"confirmed", "checked_in", "cancelled"}:
            raise ValueError("Invalid booking status")
        return v
