"""Customer booking quote, ticket reservation, history, and cancellation endpoints."""

from datetime import datetime, timedelta
import json
import secrets
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.auth import get_current_user
from app.database import get_db
from app.models import (
    BookedSeat,
    Booking,
    SeatHold,
    Showtime,
    User,
)
from app.schemas import (
    BookingCreateRequest,
    BookingOut,
    BookingQuoteOut,
    BookingQuoteRequest,
)
from app.services import calculate_booking_quote, purge_expired_holds, serialize_booking

router = APIRouter(prefix="/api/bookings", tags=["Bookings"])


def _load_showtime_for_booking(db: Session, showtime_id: int) -> Showtime:
    showtime = (
        db.query(Showtime)
        .options(joinedload(Showtime.movie), joinedload(Showtime.screen))
        .filter(Showtime.id == showtime_id)
        .first()
    )
    if not showtime:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Showtime not found.")
    return showtime


def _load_booking_with_relations(db: Session, booking_ref: str) -> Booking:
    booking = (
        db.query(Booking)
        .options(
            joinedload(Booking.user),
            joinedload(Booking.showtime).joinedload(Showtime.movie),
            joinedload(Booking.showtime).joinedload(Showtime.screen),
        )
        .filter(Booking.booking_ref == booking_ref)
        .first()
    )
    if not booking:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found.")
    return booking


@router.post("/quote", response_model=BookingQuoteOut)
def preview_booking_quote(payload: BookingQuoteRequest, db: Session = Depends(get_db)):
    """Calculate live pricing quote including tickets, fees, and promo discounts."""
    showtime = _load_showtime_for_booking(db, payload.showtime_id)
    quote, _, _ = calculate_booking_quote(
        db, showtime, payload.seat_codes, payload.promo_code
    )
    return quote


@router.post("", response_model=BookingOut, status_code=status.HTTP_201_CREATED)
def create_booking(
    payload: BookingCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create a confirmed ticket booking atomically and issue a digital QR pass."""
    showtime = _load_showtime_for_booking(db, payload.showtime_id)
    if showtime.status != "scheduled":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This showtime is no longer available.")
    if showtime.start_time < datetime.now() - timedelta(minutes=15):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This showtime has already started.")

    purge_expired_holds(db, showtime.id)

    quote, seat_items, promo_obj = calculate_booking_quote(
        db, showtime, payload.seat_codes, payload.promo_code
    )
    requested_codes = [code for code, _, _ in seat_items]

    already_booked = {
        row[0]
        for row in db.query(BookedSeat.seat_code)
        .filter(BookedSeat.showtime_id == showtime.id, BookedSeat.seat_code.in_(requested_codes))
        .all()
    }
    if already_booked:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Seats already booked: {', '.join(sorted(already_booked))}",
        )

    hold_query = db.query(SeatHold).filter(
        SeatHold.showtime_id == showtime.id,
        SeatHold.seat_code.in_(requested_codes),
    )
    if payload.holder_key:
        hold_query = hold_query.filter(SeatHold.holder_key != payload.holder_key)
    conflicting_holds = {row.seat_code for row in hold_query.all()}
    if conflicting_holds:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Seats temporarily held by another guest: {', '.join(sorted(conflicting_holds))}",
        )

    snapshot = [
        {"seat_code": code, "seat_tier": tier, "price": price}
        for code, tier, price in seat_items
    ]

    booking = Booking(
        booking_ref=f"CV-{datetime.now().year}-{secrets.token_hex(3).upper()}",
        user_id=current_user.id,
        showtime_id=showtime.id,
        seats_snapshot=json.dumps(snapshot),
        subtotal_tickets=quote.subtotal_tickets,
        discount_amount=quote.discount_amount,
        convenience_fee=quote.convenience_fee,
        total_amount=quote.total_amount,
        promo_code=promo_obj.code if promo_obj else None,
        payment_method=payload.payment_method.strip() or "UPI (GPay / PhonePe)",
        status="confirmed",
    )

    try:
        db.add(booking)
        db.flush()

        for code, tier, price in seat_items:
            db.add(
                BookedSeat(
                    booking_id=booking.id,
                    showtime_id=showtime.id,
                    seat_code=code,
                    seat_tier=tier,
                    price=price,
                )
            )

        if promo_obj:
            promo_obj.used_count += 1

        # Release holds held by this user or for these newly booked seats
        db.query(SeatHold).filter(
            SeatHold.showtime_id == showtime.id,
            SeatHold.seat_code.in_(requested_codes),
        ).delete(synchronize_session=False)
        if payload.holder_key:
            db.query(SeatHold).filter(
                SeatHold.showtime_id == showtime.id,
                SeatHold.holder_key == payload.holder_key,
            ).delete(synchronize_session=False)

        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="One or more selected seats were just booked by another guest. Please pick different seats.",
        )

    full_booking = _load_booking_with_relations(db, booking.booking_ref)
    return serialize_booking(full_booking)


@router.get("/my", response_model=List[BookingOut])
def get_my_bookings(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return all bookings for the signed-in user, newest first."""
    bookings = (
        db.query(Booking)
        .options(
            joinedload(Booking.user),
            joinedload(Booking.showtime).joinedload(Showtime.movie),
            joinedload(Booking.showtime).joinedload(Showtime.screen),
        )
        .filter(Booking.user_id == current_user.id)
        .order_by(Booking.created_at.desc(), Booking.id.desc())
        .all()
    )
    return [serialize_booking(b) for b in bookings]


@router.get("/{booking_ref}", response_model=BookingOut)
def get_booking_detail(
    booking_ref: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Fetch a single booking ticket pass (owner or admin only)."""
    booking = _load_booking_with_relations(db, booking_ref)
    if booking.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")
    return serialize_booking(booking)


@router.post("/{booking_ref}/cancel", response_model=BookingOut)
def cancel_booking(
    booking_ref: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Cancel a confirmed booking and release its seats back to the seat map."""
    booking = _load_booking_with_relations(db, booking_ref)
    if booking.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")
    if booking.status == "cancelled":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Booking is already cancelled.")
    if booking.status == "checked_in" and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Checked-in tickets cannot be cancelled.")
    if booking.showtime.start_time < datetime.now() and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Showtime has already started.")

    booking.status = "cancelled"
    db.query(BookedSeat).filter(BookedSeat.booking_id == booking.id).delete(synchronize_session=False)
    db.commit()

    refreshed = _load_booking_with_relations(db, booking.booking_ref)
    return serialize_booking(refreshed)
