"""Public movie catalog and theater screen endpoints."""

from datetime import datetime, timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models import Movie, Screen, Showtime
from app.schemas import MovieDetailOut, MovieOut, ScreenOut
from app.services import build_showtime_out

router = APIRouter(prefix="/api", tags=["Movies & Screens"])


@router.get("/movies", response_model=List[MovieOut])
def list_movies(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    genre: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """List movies with optional status, genre, and keyword filtering."""
    query = db.query(Movie).filter(Movie.status != "archived")
    if status_filter and status_filter != "all":
        query = query.filter(Movie.status == status_filter)
    if genre and genre != "all":
        query = query.filter(Movie.genre.ilike(f"%{genre}%"))
    if q and q.strip():
        term = f"%{q.strip()}%"
        query = query.filter(
            or_(
                Movie.title.ilike(term),
                Movie.genre.ilike(term),
                Movie.director.ilike(term),
                Movie.cast.ilike(term),
            )
        )

    movies = query.order_by(Movie.status.desc(), Movie.score.desc(), Movie.id.asc()).all()
    cutoff = datetime.now() - timedelta(minutes=15)

    results: List[MovieOut] = []
    for movie in movies:
        showtimes_count = (
            db.query(Showtime)
            .filter(
                Showtime.movie_id == movie.id,
                Showtime.status == "scheduled",
                Showtime.start_time >= cutoff,
            )
            .count()
        )
        out = MovieOut.model_validate(movie)
        out.showtimes_count = showtimes_count
        results.append(out)
    return results


@router.get("/movies/{movie_id}", response_model=MovieDetailOut)
def get_movie_detail(movie_id: int, db: Session = Depends(get_db)):
    """Return movie details alongside upcoming scheduled showtimes and seat availability."""
    movie = db.query(Movie).filter(Movie.id == movie_id).first()
    if not movie:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Movie not found.")

    cutoff = datetime.now() - timedelta(minutes=15)
    upcoming = (
        db.query(Showtime)
        .options(joinedload(Showtime.screen))
        .filter(
            Showtime.movie_id == movie.id,
            Showtime.status == "scheduled",
            Showtime.start_time >= cutoff,
        )
        .order_by(Showtime.start_time.asc())
        .all()
    )

    showtime_outs = [build_showtime_out(db, st) for st in upcoming]
    detail = MovieDetailOut.model_validate(movie)
    detail.showtimes_count = len(showtime_outs)
    detail.showtimes = showtime_outs
    return detail


@router.get("/screens", response_model=List[ScreenOut])
def list_screens(db: Session = Depends(get_db)):
    """List all cinema screens."""
    return db.query(Screen).order_by(Screen.theater_name.asc(), Screen.id.asc()).all()
