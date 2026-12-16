"""FastAPI application entrypoint: mounts API routers, initializes DB, and serves web UI."""

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.database import Base, SessionLocal, engine
from app.routers import admin, auth, bookings, catalog, movies, showtimes
from app.seed import seed_database

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Create tables and populate seed data on startup if database is empty."""
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield
    engine.dispose()


app = FastAPI(
    title="CineVerse Movie Ticket Booking API",
    description="Python FastAPI + SQLite movie ticket booking platform with customer storefront and admin dashboard.",
    version="1.0.0",
    lifespan=lifespan,
)

app.include_router(auth.router)
app.include_router(movies.router)
app.include_router(showtimes.router)
app.include_router(catalog.router)
app.include_router(bookings.router)
app.include_router(admin.router)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/api/health")
def health_check():
    """Simple healthcheck endpoint."""
    return {"status": "ok", "service": "cineverse"}


@app.get("/", include_in_schema=False)
def serve_customer_app():
    """Serve the main customer movie ticket booking web application."""
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/admin", include_in_schema=False)
def serve_admin_panel():
    """Serve the dedicated cinema administration dashboard."""
    return FileResponse(STATIC_DIR / "admin.html")
