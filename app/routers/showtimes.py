"""Showtime seat map and temporary seat-hold endpoints."""

from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session, joinedload

from app.config import SEAT_HOLD_MINUTES
from app.database import get_db
from app.models import BookedSeat, SeatHold, Showtime, utcnow
from app.schemas import SeatHoldRequest, SeatMapOut
from app.services import build_seat_map, get_screen_seat_catalog, purge_expired_holds

router = APIRouter(prefix="/api/showtimes", tags=["Showtimes & Seats"])


def _get_showtime_or_404(db: Session, showtime_id: int) -> Showtime:
    showtime = (
        db.query(Showtime)
        .options(joinedload(Showtime.movie), joinedload(Showtime.screen))
        .filter(Showtime.id == showtime_id)
        .first()
    )
    if not showtime:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Showtime not found.")
    return showtime


@router.get("/{showtime_id}/seats", response_model=SeatMapOut)
def get_seat_map(
    showtime_id: int,
    holder_key: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """Return the interactive seat map and live seat statuses for a showtime."""
    showtime = _get_showtime_or_404(db, showtime_id)
    seat_map = build_seat_map(db, showtime, holder_key=holder_key)
    db.commit()
    return seat_map


@router.post("/{showtime_id}/hold", response_model=SeatMapOut)
def hold_seats(showtime_id: int, payload: SeatHoldRequest, db: Session = Depends(get_db)):
    """Temporarily hold selected seats for a checkout session (released automatically after TTL)."""
    showtime = _get_showtime_or_404(db, showtime_id)
    if showtime.status != "scheduled":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This showtime is not active.")

    purge_expired_holds(db, showtime.id)

    # Clear existing holds by this holder on this showtime so seat changes stay clean
    db.query(SeatHold).filter(
        SeatHold.showtime_id == showtime.id,
        SeatHold.holder_key == payload.holder_key,
    ).delete(synchronize_session=False)
    db.flush()

    catalog = get_screen_seat_catalog(showtime.screen, showtime.base_price, showtime.vip_price)
    requested = []
    for raw in payload.seat_codes:
        code = raw.strip().upper()
        if code not in catalog:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid seat '{code}'.")
        if code not in requested:
            requested.append(code)

    if requested:
        booked = {
            row[0]
            for row in db.query(BookedSeat.seat_code)
            .filter(BookedSeat.showtime_id == showtime.id, BookedSeat.seat_code.in_(requested))
            .all()
        }
        if booked:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Seats already booked: {', '.join(sorted(booked))}",
            )

        held_by_others = {
            row[0]
            for row in db.query(SeatHold.seat_code)
            .filter(SeatHold.showtime_id == showtime.id, SeatHold.seat_code.in_(requested))
            .all()
        }
        if held_by_others:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Seats currently held by another guest: {', '.join(sorted(held_by_others))}",
            )

        expires_at = utcnow() + timedelta(minutes=SEAT_HOLD_MINUTES)
        for code in requested:
            db.add(
                SeatHold(
                    showtime_id=showtime.id,
                    seat_code=code,
                    holder_key=payload.holder_key,
                    expires_at=expires_at,
                )
            )

    db.commit()
    return build_seat_map(db, showtime, holder_key=payload.holder_key)


@router.delete("/{showtime_id}/hold/{holder_key}")
def release_seat_holds(showtime_id: int, holder_key: str, db: Session = Depends(get_db)):
    """Explicitly release all seat holds belonging to a client session."""
    deleted = (
        db.query(SeatHold)
        .filter(SeatHold.showtime_id == showtime_id, SeatHold.holder_key == holder_key)
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"released": deleted}
