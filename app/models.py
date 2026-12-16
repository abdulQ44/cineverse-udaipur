"""SQLAlchemy ORM models for CineVerse movie ticket booking platform."""

from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base


def utcnow() -> datetime:
    """Return naive UTC datetime for consistent SQLite storage and comparisons."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    email = Column(String(255), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(20), nullable=False, default="customer")  # customer | admin
    created_at = Column(DateTime, nullable=False, default=utcnow)

    bookings = relationship("Booking", back_populates="user")


class Movie(Base):
    __tablename__ = "movies"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False, index=True)
    slug = Column(String(220), unique=True, nullable=False, index=True)
    synopsis = Column(Text, nullable=False)
    genre = Column(String(120), nullable=False)
    language = Column(String(60), nullable=False, default="Hindi")
    duration_mins = Column(Integer, nullable=False)
    rating = Column(String(20), nullable=False, default="UA 13+")
    score = Column(Float, nullable=False, default=8.0)
    director = Column(String(120), nullable=False, default="")
    cast = Column(String(300), nullable=False, default="")
    poster_url = Column(String(500), nullable=False, default="/static/posters/default.svg")
    release_date = Column(String(30), nullable=False, default="2026-12-01")
    status = Column(String(30), nullable=False, default="now_showing")  # now_showing | coming_soon | archived
    created_at = Column(DateTime, nullable=False, default=utcnow)

    showtimes = relationship("Showtime", back_populates="movie", cascade="all, delete-orphan")


class Screen(Base):
    __tablename__ = "screens"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    theater_name = Column(String(150), nullable=False)
    format = Column(String(50), nullable=False, default="Standard 2D")  # IMAX, Dolby Atmos, 4DX, Luxe 2D
    rows = Column(Integer, nullable=False, default=8)
    cols = Column(Integer, nullable=False, default=12)
    vip_rows = Column(String(60), nullable=False, default="G,H")
    aisle_after_col = Column(Integer, nullable=False, default=6)

    showtimes = relationship("Showtime", back_populates="screen", cascade="all, delete-orphan")


class Showtime(Base):
    __tablename__ = "showtimes"

    id = Column(Integer, primary_key=True, index=True)
    movie_id = Column(Integer, ForeignKey("movies.id", ondelete="CASCADE"), nullable=False, index=True)
    screen_id = Column(Integer, ForeignKey("screens.id", ondelete="CASCADE"), nullable=False, index=True)
    start_time = Column(DateTime, nullable=False, index=True)
    base_price = Column(Float, nullable=False, default=240.0)
    vip_price = Column(Float, nullable=False, default=420.0)
    status = Column(String(20), nullable=False, default="scheduled")  # scheduled | cancelled
    created_at = Column(DateTime, nullable=False, default=utcnow)

    movie = relationship("Movie", back_populates="showtimes")
    screen = relationship("Screen", back_populates="showtimes")
    bookings = relationship("Booking", back_populates="showtime")
    booked_seats = relationship("BookedSeat", back_populates="showtime", cascade="all, delete-orphan")
    seat_holds = relationship("SeatHold", back_populates="showtime", cascade="all, delete-orphan")


class PromoCode(Base):
    __tablename__ = "promo_codes"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(40), unique=True, nullable=False, index=True)
    description = Column(String(200), nullable=False, default="")
    discount_type = Column(String(20), nullable=False, default="percent")  # percent | fixed
    discount_value = Column(Float, nullable=False)
    min_order = Column(Float, nullable=False, default=0.0)
    max_uses = Column(Integer, nullable=True)
    used_count = Column(Integer, nullable=False, default=0)
    is_active = Column(Boolean, nullable=False, default=True)
    expires_at = Column(DateTime, nullable=True)


class SeatHold(Base):
    __tablename__ = "seat_holds"
    __table_args__ = (UniqueConstraint("showtime_id", "seat_code", name="uq_hold_showtime_seat"),)

    id = Column(Integer, primary_key=True, index=True)
    showtime_id = Column(Integer, ForeignKey("showtimes.id", ondelete="CASCADE"), nullable=False, index=True)
    seat_code = Column(String(10), nullable=False)
    holder_key = Column(String(120), nullable=False, index=True)
    expires_at = Column(DateTime, nullable=False, index=True)

    showtime = relationship("Showtime", back_populates="seat_holds")


class Booking(Base):
    __tablename__ = "bookings"

    id = Column(Integer, primary_key=True, index=True)
    booking_ref = Column(String(32), unique=True, nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    showtime_id = Column(Integer, ForeignKey("showtimes.id", ondelete="CASCADE"), nullable=False, index=True)
    seats_snapshot = Column(Text, nullable=False)  # JSON list of {seat_code, seat_tier, price}
    subtotal_tickets = Column(Float, nullable=False)
    discount_amount = Column(Float, nullable=False, default=0.0)
    convenience_fee = Column(Float, nullable=False, default=0.0)
    total_amount = Column(Float, nullable=False)
    promo_code = Column(String(40), nullable=True)
    payment_method = Column(String(80), nullable=False, default="UPI (GPay / PhonePe)")
    status = Column(String(20), nullable=False, default="confirmed")  # confirmed | checked_in | cancelled
    created_at = Column(DateTime, nullable=False, default=utcnow, index=True)

    user = relationship("User", back_populates="bookings")
    showtime = relationship("Showtime", back_populates="bookings")
    booked_seats = relationship("BookedSeat", back_populates="booking", cascade="all, delete-orphan")


class BookedSeat(Base):
    __tablename__ = "booked_seats"
    __table_args__ = (UniqueConstraint("showtime_id", "seat_code", name="uq_booked_showtime_seat"),)

    id = Column(Integer, primary_key=True, index=True)
    booking_id = Column(Integer, ForeignKey("bookings.id", ondelete="CASCADE"), nullable=False, index=True)
    showtime_id = Column(Integer, ForeignKey("showtimes.id", ondelete="CASCADE"), nullable=False, index=True)
    seat_code = Column(String(10), nullable=False)
    seat_tier = Column(String(20), nullable=False, default="Regular")
    price = Column(Float, nullable=False)

    booking = relationship("Booking", back_populates="booked_seats")
    showtime = relationship("Showtime", back_populates="booked_seats")
