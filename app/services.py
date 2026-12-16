"""Shared domain services: seat maps, pricing, promo validation, QR tickets, and serializers."""

import base64
from datetime import datetime
import io
import json
import re
from typing import Dict, List, Optional, Set, Tuple

from fastapi import HTTPException, status
import segno
from sqlalchemy.orm import Session

from app.config import CONVENIENCE_FEE_PER_TICKET
from app.models import (
    BookedSeat,
    Booking,
    PromoCode,
    Screen,
    SeatHold,
    Showtime,
    utcnow,
)
from app.schemas import (
    BookedSeatSnapshot,
    BookingOut,
    BookingQuoteOut,
    ScreenOut,
    SeatInfo,
    SeatMapOut,
    ShowtimeOut,
)


def slugify(text: str) -> str:
    """Convert text to a URL-friendly slug."""
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "movie"


def parse_vip_rows(vip_rows_csv: str) -> Set[str]:
    """Parse comma-separated VIP row labels into an uppercase set."""
    return {item.strip().upper() for item in vip_rows_csv.split(",") if item.strip()}


def get_screen_seat_catalog(screen: Screen, base_price: float, vip_price: float) -> Dict[str, Tuple[str, int, str, float]]:
    """Build ordered mapping of seat_code -> (row_label, col_num, tier, price) for a screen."""
    vip_set = parse_vip_rows(screen.vip_rows)
    catalog: Dict[str, Tuple[str, int, str, float]] = {}
    for r_idx in range(screen.rows):
        row_label = chr(ord("A") + r_idx)
        tier = "VIP" if row_label in vip_set else "Regular"
        price = round(vip_price if tier == "VIP" else base_price, 2)
        for col_num in range(1, screen.cols + 1):
            code = f"{row_label}{col_num}"
            catalog[code] = (row_label, col_num, tier, price)
    return catalog


def purge_expired_holds(db: Session, showtime_id: Optional[int] = None) -> None:
    """Remove expired seat holds so released seats become immediately selectable."""
    query = db.query(SeatHold).filter(SeatHold.expires_at <= utcnow())
    if showtime_id is not None:
        query = query.filter(SeatHold.showtime_id == showtime_id)
    query.delete(synchronize_session=False)


def build_showtime_out(db: Session, showtime: Showtime) -> ShowtimeOut:
    """Serialize a Showtime including live available and total seat counts."""
    total_seats = showtime.screen.rows * showtime.screen.cols
    booked_count = db.query(BookedSeat).filter(BookedSeat.showtime_id == showtime.id).count()
    return ShowtimeOut(
        id=showtime.id,
        movie_id=showtime.movie_id,
        screen_id=showtime.screen_id,
        start_time=showtime.start_time,
        base_price=showtime.base_price,
        vip_price=showtime.vip_price,
        status=showtime.status,
        screen=ScreenOut.model_validate(showtime.screen),
        available_seats=max(0, total_seats - booked_count),
        total_seats=total_seats,
    )


def build_seat_map(db: Session, showtime: Showtime, holder_key: Optional[str] = None) -> SeatMapOut:
    """Build full seat map with booked and active hold states for a showtime."""
    purge_expired_holds(db, showtime.id)
    db.flush()

    booked_codes = {
        row[0]
        for row in db.query(BookedSeat.seat_code).filter(BookedSeat.showtime_id == showtime.id).all()
    }
    active_holds = {
        hold.seat_code: hold.holder_key
        for hold in db.query(SeatHold).filter(SeatHold.showtime_id == showtime.id).all()
    }

    catalog = get_screen_seat_catalog(showtime.screen, showtime.base_price, showtime.vip_price)
    seats: List[SeatInfo] = []
    available_count = 0

    for code, (row_label, col_num, tier, price) in catalog.items():
        if code in booked_codes:
            seat_status = "booked"
        elif code in active_holds:
            seat_status = "held_by_me" if holder_key and active_holds[code] == holder_key else "held_by_other"
        else:
            seat_status = "available"
            available_count += 1

        seats.append(
            SeatInfo(
                seat_code=code,
                row_label=row_label,
                col_number=col_num,
                tier=tier,
                price=price,
                status=seat_status,
            )
        )

    total_seats = len(seats)
    return SeatMapOut(
        showtime_id=showtime.id,
        movie_id=showtime.movie_id,
        movie_title=showtime.movie.title,
        movie_rating=showtime.movie.rating,
        movie_duration_mins=showtime.movie.duration_mins,
        movie_poster_url=showtime.movie.poster_url,
        screen=ScreenOut.model_validate(showtime.screen),
        start_time=showtime.start_time,
        base_price=showtime.base_price,
        vip_price=showtime.vip_price,
        seats=seats,
        total_seats=total_seats,
        available_count=available_count,
        booked_count=len(booked_codes),
    )


def evaluate_promo_code(
    db: Session,
    code: Optional[str],
    order_subtotal: float,
) -> Tuple[Optional[PromoCode], float, str]:
    """Validate a promo code and compute discount amount; returns (promo, discount, message)."""
    if not code or not code.strip():
        return None, 0.0, ""

    normalized = code.strip().upper()
    promo = db.query(PromoCode).filter(PromoCode.code == normalized).first()
    if not promo or not promo.is_active:
        return None, 0.0, f"Promo code '{normalized}' is invalid or inactive."

    now = utcnow()
    if promo.expires_at and promo.expires_at < now:
        return None, 0.0, f"Promo code '{normalized}' has expired."

    if promo.max_uses is not None and promo.used_count >= promo.max_uses:
        return None, 0.0, f"Promo code '{normalized}' has reached its redemption limit."

    if order_subtotal < promo.min_order:
        return (
            None,
            0.0,
            f"Minimum order of ₹{promo.min_order:,.2f} required for '{normalized}'.",
        )

    if promo.discount_type == "percent":
        discount = round(order_subtotal * (promo.discount_value / 100.0), 2)
        msg = f"Applied {promo.discount_value:g}% off (-₹{discount:,.2f})."
    else:
        discount = round(min(promo.discount_value, order_subtotal), 2)
        msg = f"Applied ₹{discount:,.2f} instant discount."

    return promo, discount, msg


def calculate_booking_quote(
    db: Session,
    showtime: Showtime,
    seat_codes: List[str],
    promo_code: Optional[str],
) -> Tuple[BookingQuoteOut, List[Tuple[str, str, float]], Optional[PromoCode]]:
    """Validate seats and promo code and compute exact server-side totals."""
    catalog = get_screen_seat_catalog(showtime.screen, showtime.base_price, showtime.vip_price)

    normalized_seats: List[str] = []
    seen: Set[str] = set()
    for raw_code in seat_codes:
        code = raw_code.strip().upper()
        if code in seen:
            continue
        if code not in catalog:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Seat '{code}' does not exist in {showtime.screen.name}.",
            )
        seen.add(code)
        normalized_seats.append(code)

    if not normalized_seats:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select at least one seat.")

    seat_items: List[Tuple[str, str, float]] = []
    subtotal_tickets = 0.0
    for code in normalized_seats:
        _, _, tier, price = catalog[code]
        seat_items.append((code, tier, price))
        subtotal_tickets += price
    subtotal_tickets = round(subtotal_tickets, 2)

    convenience_fee = round(len(seat_items) * CONVENIENCE_FEE_PER_TICKET, 2)
    promo_obj, discount_amount, promo_msg = evaluate_promo_code(db, promo_code, subtotal_tickets)
    total_amount = round(max(0.0, subtotal_tickets + convenience_fee - discount_amount), 2)

    quote = BookingQuoteOut(
        subtotal_tickets=subtotal_tickets,
        convenience_fee=convenience_fee,
        discount_amount=discount_amount,
        total_amount=total_amount,
        promo_applied=promo_obj.code if promo_obj else None,
        promo_message=promo_msg or None,
    )
    return quote, seat_items, promo_obj


def make_ticket_qr_data_uri(booking: Booking) -> str:
    """Generate a scannable SVG data-URI QR code encoding ticket verification data."""
    seats_list = [item["seat_code"] for item in json.loads(booking.seats_snapshot)]
    qr_payload = json.dumps(
        {
            "ref": booking.booking_ref,
            "movie": booking.showtime.movie.title,
            "screen": f"{booking.showtime.screen.theater_name} - {booking.showtime.screen.name}",
            "time": booking.showtime.start_time.strftime("%Y-%m-%d %H:%M"),
            "seats": seats_list,
            "status": booking.status,
        },
        separators=(",", ":"),
    )
    qr = segno.make(qr_payload, error="m")
    buf = io.BytesIO()
    qr.save(buf, kind="svg", scale=4, border=2, dark="#0f172a", light="#ffffff")
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/svg+xml;base64,{encoded}"


def serialize_booking(booking: Booking) -> BookingOut:
    """Convert a Booking ORM object with relationships into a rich API response."""
    raw_seats = json.loads(booking.seats_snapshot)
    seats = [BookedSeatSnapshot(**item) for item in raw_seats]

    return BookingOut(
        id=booking.id,
        booking_ref=booking.booking_ref,
        user_id=booking.user_id,
        user_name=booking.user.name,
        user_email=booking.user.email,
        showtime_id=booking.showtime_id,
        movie_id=booking.showtime.movie.id,
        movie_title=booking.showtime.movie.title,
        movie_poster_url=booking.showtime.movie.poster_url,
        movie_rating=booking.showtime.movie.rating,
        movie_duration_mins=booking.showtime.movie.duration_mins,
        screen_name=booking.showtime.screen.name,
        theater_name=booking.showtime.screen.theater_name,
        screen_format=booking.showtime.screen.format,
        start_time=booking.showtime.start_time,
        seats=seats,
        subtotal_tickets=booking.subtotal_tickets,
        discount_amount=booking.discount_amount,
        convenience_fee=booking.convenience_fee,
        total_amount=booking.total_amount,
        promo_code=booking.promo_code,
        payment_method=booking.payment_method,
        status=booking.status,
        qr_svg_data_uri=make_ticket_qr_data_uri(booking),
        created_at=booking.created_at,
    )
