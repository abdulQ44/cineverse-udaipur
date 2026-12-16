"""End-to-end integration tests for CineVerse FastAPI backend."""

from datetime import datetime, timedelta
import os
from pathlib import Path
import tempfile

import pytest
from fastapi.testclient import TestClient

# Point DATABASE_URL to an isolated temporary SQLite file before importing app
_TEMP_DIR = tempfile.TemporaryDirectory()
os.environ["DATABASE_URL"] = f"sqlite:///{(Path(_TEMP_DIR.name) / 'test_cineverse.db').as_posix()}"

from app.database import engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client
    engine.dispose()
    _TEMP_DIR.cleanup()


def _login(client: TestClient, email: str, password: str) -> dict:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_pages_and_health(client: TestClient):
    assert client.get("/api/health").json()["status"] == "ok"
    home = client.get("/")
    assert home.status_code == 200
    assert "CineVerse" in home.text

    admin_page = client.get("/admin")
    assert admin_page.status_code == 200
    assert "Admin" in admin_page.text


def test_auth_register_and_login(client: TestClient):
    res = client.post(
        "/api/auth/register",
        json={"name": "Jordan Blake", "email": "jordan@example.com", "password": "Password123"},
    )
    assert res.status_code == 201
    data = res.json()
    assert data["user"]["role"] == "customer"
    assert data["access_token"]

    # Duplicate email returns 409
    dup = client.post(
        "/api/auth/register",
        json={"name": "Jordan Two", "email": "jordan@example.com", "password": "Password123"},
    )
    assert dup.status_code == 409

    # Protected route rejects missing token
    assert client.get("/api/bookings/my").status_code == 401


def test_movie_catalog_and_seat_booking_lifecycle(client: TestClient):
    movies = client.get("/api/movies?status=now_showing").json()
    assert len(movies) >= 4
    first_movie_id = movies[0]["id"]

    detail = client.get(f"/api/movies/{first_movie_id}").json()
    assert len(detail["showtimes"]) >= 1
    showtime_id = detail["showtimes"][0]["id"]

    # Inspect seat map and pick two available seats (one regular, one VIP)
    seat_map = client.get(f"/api/showtimes/{showtime_id}/seats").json()
    avail_reg = next(s for s in seat_map["seats"] if s["status"] == "available" and s["tier"] == "Regular")
    avail_vip = next(s for s in seat_map["seats"] if s["status"] == "available" and s["tier"] == "VIP")
    chosen_codes = [avail_reg["seat_code"], avail_vip["seat_code"]]

    # Guest A holds seats
    hold_res = client.post(
        f"/api/showtimes/{showtime_id}/hold",
        json={"seat_codes": chosen_codes, "holder_key": "holder_a_123"},
    )
    assert hold_res.status_code == 200

    # Guest B cannot hold the same seat
    conflict_hold = client.post(
        f"/api/showtimes/{showtime_id}/hold",
        json={"seat_codes": [avail_reg["seat_code"]], "holder_key": "holder_b_456"},
    )
    assert conflict_hold.status_code == 409

    # Preview quote with CINE20 promo
    quote_res = client.post(
        "/api/bookings/quote",
        json={
            "showtime_id": showtime_id,
            "seat_codes": chosen_codes,
            "promo_code": "CINE20",
        },
    )
    assert quote_res.status_code == 200
    quote = quote_res.json()
    assert quote["promo_applied"] == "CINE20"
    assert quote["discount_amount"] > 0

    # Book seats as Jordan
    headers = _login(client, "jordan@example.com", "Password123")
    booking_res = client.post(
        "/api/bookings",
        headers=headers,
        json={
            "showtime_id": showtime_id,
            "seat_codes": chosen_codes,
            "promo_code": "CINE20",
            "holder_key": "holder_a_123",
            "payment_method": "UPI (GPay / PhonePe)",
        },
    )
    assert booking_res.status_code == 201, booking_res.text
    booking = booking_res.json()
    assert booking["booking_ref"].startswith("CV-")
    assert booking["qr_svg_data_uri"].startswith("data:image/svg+xml;base64,")
    assert booking["total_amount"] == quote["total_amount"]

    # Double-booking same seat must fail with 409
    double_res = client.post(
        "/api/bookings",
        headers=headers,
        json={"showtime_id": showtime_id, "seat_codes": [chosen_codes[0]]},
    )
    assert double_res.status_code == 409

    # My Bookings includes the new booking
    my_list = client.get("/api/bookings/my", headers=headers).json()
    assert any(b["booking_ref"] == booking["booking_ref"] for b in my_list)

    # Cancel booking and confirm seats become available again
    cancel_res = client.post(f"/api/bookings/{booking['booking_ref']}/cancel", headers=headers)
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "cancelled"

    refreshed_map = client.get(f"/api/showtimes/{showtime_id}/seats").json()
    seat_after = next(s for s in refreshed_map["seats"] if s["seat_code"] == chosen_codes[0])
    assert seat_after["status"] == "available"


def test_admin_permissions_and_crud(client: TestClient):
    # Customer cannot access admin routes
    cust_headers = _login(client, "aarav@cineverse.local", "Movie@123")
    assert client.get("/api/admin/movies", headers=cust_headers).status_code == 403

    admin_headers = _login(client, "admin@cineverse.local", "Admin@123")

    # Create movie, screen, and showtime via Admin CRUD
    new_movie = client.post(
        "/api/admin/movies",
        headers=admin_headers,
        json={
            "title": "Orbit Nine",
            "synopsis": "A lone engineer defends a crumbling orbital elevator above Earth.",
            "genre": "Sci-Fi / Thriller",
            "language": "English",
            "duration_mins": 115,
            "rating": "UA 13+",
            "score": 8.6,
            "status": "now_showing",
        },
    )
    assert new_movie.status_code == 201
    movie_id = new_movie.json()["id"]

    new_screen = client.post(
        "/api/admin/screens",
        headers=admin_headers,
        json={
            "theater_name": "CineVerse Fateh Sagar",
            "name": "Studio 9",
            "format": "Dolby Atmos",
            "rows": 5,
            "cols": 8,
            "vip_rows": "E",
            "aisle_after_col": 4,
        },
    )
    assert new_screen.status_code == 201
    screen_id = new_screen.json()["id"]

    future_dt = (datetime.now() + timedelta(days=2)).strftime("%Y-%m-%dT19:00:00")
    new_st = client.post(
        "/api/admin/showtimes",
        headers=admin_headers,
        json={
            "movie_id": movie_id,
            "screen_id": screen_id,
            "start_time": future_dt,
            "base_price": 240.0,
            "vip_price": 420.0,
        },
    )
    assert new_st.status_code == 201
    st_id = new_st.json()["id"]
    assert new_st.json()["total_seats"] == 40

    # Edit showtime pricing
    updated_st = client.put(
        f"/api/admin/showtimes/{st_id}",
        headers=admin_headers,
        json={"base_price": 260.0},
    )
    assert updated_st.status_code == 200
    assert updated_st.json()["base_price"] == 260.0

    # Admin check-in on a booking
    bookings_list = client.get("/api/admin/bookings?status=confirmed", headers=admin_headers).json()
    assert len(bookings_list) >= 1
    target_id = bookings_list[0]["id"]
    checkin = client.patch(
        f"/api/admin/bookings/{target_id}/status",
        headers=admin_headers,
        json={"status": "checked_in"},
    )
    assert checkin.status_code == 200
    assert checkin.json()["status"] == "checked_in"

    # Cleanup test items
    assert client.delete(f"/api/admin/showtimes/{st_id}", headers=admin_headers).status_code == 200
    assert client.delete(f"/api/admin/screens/{screen_id}", headers=admin_headers).status_code == 200
    assert client.delete(f"/api/admin/movies/{movie_id}", headers=admin_headers).status_code == 200
