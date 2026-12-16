"""Admin management API endpoints for movies, screens, showtimes, and bookings."""

import json
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.auth import require_admin
from app.database import get_db
from app.models import BookedSeat, Booking, Movie, Screen, Showtime, User
from app.schemas import (
    BookingOut,
    BookingStatusUpdate,
    MovieCreate,
    MovieOut,
    MovieUpdate,
    ScreenCreate,
    ScreenOut,
    ScreenUpdate,
    ShowtimeCreate,
    ShowtimeOut,
    ShowtimeUpdate,
)
from app.services import build_showtime_out, serialize_booking, slugify

router = APIRouter(prefix="/api/admin", tags=["Admin"], dependencies=[Depends(require_admin)])


def _get_or_404(db: Session, model, item_id: int, label: str):
    instance = db.query(model).filter(model.id == item_id).first()
    if not instance:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{label} not found.")
    return instance


def _apply_updates(instance, payload) -> None:
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(instance, field, value)


def _unique_movie_slug(db: Session, title: str, exclude_id: Optional[int] = None) -> str:
    base = slugify(title)
    candidate = base
    suffix = 2
    while True:
        query = db.query(Movie).filter(Movie.slug == candidate)
        if exclude_id is not None:
            query = query.filter(Movie.id != exclude_id)
        if not query.first():
            return candidate
        candidate = f"{base}-{suffix}"
        suffix += 1


# --- Movies CRUD ---

@router.get("/movies", response_model=List[MovieOut])
def admin_list_movies(db: Session = Depends(get_db)):
    movies = db.query(Movie).order_by(Movie.id.desc()).all()
    results: List[MovieOut] = []
    for m in movies:
        out = MovieOut.model_validate(m)
        out.showtimes_count = db.query(Showtime).filter(Showtime.movie_id == m.id).count()
        results.append(out)
    return results


@router.post("/movies", response_model=MovieOut, status_code=status.HTTP_201_CREATED)
def admin_create_movie(payload: MovieCreate, db: Session = Depends(get_db)):
    data = payload.model_dump()
    if not data.get("poster_url", "").strip():
        data["poster_url"] = "/static/posters/default.svg"
    movie = Movie(slug=_unique_movie_slug(db, data["title"]), **data)
    db.add(movie)
    db.commit()
    db.refresh(movie)
    return MovieOut.model_validate(movie)


@router.put("/movies/{movie_id}", response_model=MovieOut)
def admin_update_movie(movie_id: int, payload: MovieUpdate, db: Session = Depends(get_db)):
    movie = _get_or_404(db, Movie, movie_id, "Movie")
    _apply_updates(movie, payload)
    if payload.title:
        movie.slug = _unique_movie_slug(db, payload.title, exclude_id=movie.id)
    if not movie.poster_url.strip():
        movie.poster_url = "/static/posters/default.svg"
    db.commit()
    db.refresh(movie)
    out = MovieOut.model_validate(movie)
    out.showtimes_count = db.query(Showtime).filter(Showtime.movie_id == movie.id).count()
    return out


@router.delete("/movies/{movie_id}")
def admin_delete_movie(movie_id: int, db: Session = Depends(get_db)):
    movie = _get_or_404(db, Movie, movie_id, "Movie")
    has_active_bookings = (
        db.query(Booking)
        .join(Showtime, Booking.showtime_id == Showtime.id)
        .filter(Showtime.movie_id == movie.id, Booking.status != "cancelled")
        .count()
    )
    if has_active_bookings > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Movie has active bookings. Set its status to 'archived' instead of deleting.",
        )
    db.delete(movie)
    db.commit()
    return {"deleted": True, "id": movie_id}


# --- Screens CRUD ---

@router.get("/screens", response_model=List[ScreenOut])
def admin_list_screens(db: Session = Depends(get_db)):
    return db.query(Screen).order_by(Screen.id.asc()).all()


@router.post("/screens", response_model=ScreenOut, status_code=status.HTTP_201_CREATED)
def admin_create_screen(payload: ScreenCreate, db: Session = Depends(get_db)):
    screen = Screen(**payload.model_dump())
    db.add(screen)
    db.commit()
    db.refresh(screen)
    return screen


@router.put("/screens/{screen_id}", response_model=ScreenOut)
def admin_update_screen(screen_id: int, payload: ScreenUpdate, db: Session = Depends(get_db)):
    screen = _get_or_404(db, Screen, screen_id, "Screen")
    _apply_updates(screen, payload)
    db.commit()
    db.refresh(screen)
    return screen


@router.delete("/screens/{screen_id}")
def admin_delete_screen(screen_id: int, db: Session = Depends(get_db)):
    screen = _get_or_404(db, Screen, screen_id, "Screen")
    active_bookings = (
        db.query(Booking)
        .join(Showtime, Booking.showtime_id == Showtime.id)
        .filter(Showtime.screen_id == screen.id, Booking.status != "cancelled")
        .count()
    )
    if active_bookings > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete a screen that has active bookings.",
        )
    db.delete(screen)
    db.commit()
    return {"deleted": True, "id": screen_id}


# --- Showtimes CRUD ---

@router.get("/showtimes")
def admin_list_showtimes(db: Session = Depends(get_db)):
    showtimes = (
        db.query(Showtime)
        .options(joinedload(Showtime.movie), joinedload(Showtime.screen))
        .order_by(Showtime.start_time.desc())
        .all()
    )
    results = []
    for st in showtimes:
        out = build_showtime_out(db, st).model_dump()
        out["movie_title"] = st.movie.title
        results.append(out)
    return results


@router.post("/showtimes", response_model=ShowtimeOut, status_code=status.HTTP_201_CREATED)
def admin_create_showtime(payload: ShowtimeCreate, db: Session = Depends(get_db)):
    _get_or_404(db, Movie, payload.movie_id, "Movie")
    _get_or_404(db, Screen, payload.screen_id, "Screen")
    st = Showtime(**payload.model_dump())
    db.add(st)
    db.commit()
    loaded = (
        db.query(Showtime)
        .options(joinedload(Showtime.screen))
        .filter(Showtime.id == st.id)
        .first()
    )
    return build_showtime_out(db, loaded)


@router.put("/showtimes/{showtime_id}", response_model=ShowtimeOut)
def admin_update_showtime(showtime_id: int, payload: ShowtimeUpdate, db: Session = Depends(get_db)):
    st = _get_or_404(db, Showtime, showtime_id, "Showtime")
    if payload.movie_id is not None:
        _get_or_404(db, Movie, payload.movie_id, "Movie")
    if payload.screen_id is not None:
        _get_or_404(db, Screen, payload.screen_id, "Screen")
    _apply_updates(st, payload)
    db.commit()
    loaded = (
        db.query(Showtime)
        .options(joinedload(Showtime.screen))
        .filter(Showtime.id == st.id)
        .first()
    )
    return build_showtime_out(db, loaded)


@router.delete("/showtimes/{showtime_id}")
def admin_delete_showtime(showtime_id: int, db: Session = Depends(get_db)):
    st = _get_or_404(db, Showtime, showtime_id, "Showtime")
    active = db.query(Booking).filter(Booking.showtime_id == st.id, Booking.status != "cancelled").count()
    if active > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete showtime with active bookings; cancel the showtime instead.",
        )
    db.delete(st)
    db.commit()
    return {"deleted": True, "id": showtime_id}


# --- Bookings Management ---

@router.get("/bookings", response_model=List[BookingOut])
def admin_list_bookings(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    q: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    query = db.query(Booking).options(
        joinedload(Booking.user),
        joinedload(Booking.showtime).joinedload(Showtime.movie),
        joinedload(Booking.showtime).joinedload(Showtime.screen),
    )
    if status_filter and status_filter != "all":
        query = query.filter(Booking.status == status_filter)
    if q and q.strip():
        term = f"%{q.strip()}%"
        query = (
            query.join(User, Booking.user_id == User.id)
            .join(Showtime, Booking.showtime_id == Showtime.id)
            .join(Movie, Showtime.movie_id == Movie.id)
            .filter(
                or_(
                    Booking.booking_ref.ilike(term),
                    User.name.ilike(term),
                    User.email.ilike(term),
                    Movie.title.ilike(term),
                )
            )
        )

    bookings = query.order_by(Booking.created_at.desc(), Booking.id.desc()).all()
    return [serialize_booking(b) for b in bookings]


@router.patch("/bookings/{booking_id}/status", response_model=BookingOut)
def admin_update_booking_status(
    booking_id: int,
    payload: BookingStatusUpdate,
    db: Session = Depends(get_db),
):
    booking = (
        db.query(Booking)
        .options(
            joinedload(Booking.user),
            joinedload(Booking.showtime).joinedload(Showtime.movie),
            joinedload(Booking.showtime).joinedload(Showtime.screen),
        )
        .filter(Booking.id == booking_id)
        .first()
    )
    if not booking:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found.")

    old_status = booking.status
    new_status = payload.status
    if old_status == new_status:
        return serialize_booking(booking)

    if new_status == "cancelled":
        booking.status = "cancelled"
        db.query(BookedSeat).filter(BookedSeat.booking_id == booking.id).delete(synchronize_session=False)
        db.commit()
    elif old_status == "cancelled" and new_status in {"confirmed", "checked_in"}:
        snapshot = json.loads(booking.seats_snapshot)
        try:
            for item in snapshot:
                db.add(
                    BookedSeat(
                        booking_id=booking.id,
                        showtime_id=booking.showtime_id,
                        seat_code=item["seat_code"],
                        seat_tier=item["seat_tier"],
                        price=item["price"],
                    )
                )
            booking.status = new_status
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Cannot reinstate booking because one or more seats were already booked by someone else.",
            )
    else:
        booking.status = new_status
        db.commit()

    db.refresh(booking)
    return serialize_booking(booking)
