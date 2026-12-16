"""Database initialization and idempotent seed data tailored for Udaipur (INR)."""

from datetime import datetime, timedelta
import json
import secrets

from sqlalchemy.orm import Session

from app.auth import hash_password
from app.config import CONVENIENCE_FEE_PER_TICKET
from app.models import (
    BookedSeat,
    Booking,
    Movie,
    PromoCode,
    Screen,
    Showtime,
    User,
    utcnow,
)
from app.services import get_screen_seat_catalog, slugify


def _build_booking_record(
    db: Session,
    user: User,
    showtime: Showtime,
    seat_codes: list[str],
    status: str = "confirmed",
    promo_code: str | None = None,
    discount_amount: float = 0.0,
    payment_method: str = "UPI (GPay / PhonePe)",
    created_offset_hours: int = 0,
) -> Booking:
    """Create a fully populated seed booking with BookedSeat rows."""
    catalog = get_screen_seat_catalog(showtime.screen, showtime.base_price, showtime.vip_price)
    snapshot = []
    subtotal_tickets = 0.0
    for code in seat_codes:
        _, _, tier, price = catalog[code]
        snapshot.append({"seat_code": code, "seat_tier": tier, "price": price})
        subtotal_tickets += price

    convenience_fee = round(len(seat_codes) * CONVENIENCE_FEE_PER_TICKET, 2)
    total_amount = round(max(0.0, subtotal_tickets + convenience_fee - discount_amount), 2)

    booking = Booking(
        booking_ref=f"CV-{datetime.now().year}-{secrets.token_hex(3).upper()}",
        user_id=user.id,
        showtime_id=showtime.id,
        seats_snapshot=json.dumps(snapshot),
        subtotal_tickets=round(subtotal_tickets, 2),
        discount_amount=round(discount_amount, 2),
        convenience_fee=convenience_fee,
        total_amount=total_amount,
        promo_code=promo_code,
        payment_method=payment_method,
        status=status,
        created_at=utcnow() - timedelta(hours=created_offset_hours),
    )
    db.add(booking)
    db.flush()

    if status != "cancelled":
        for item in snapshot:
            db.add(
                BookedSeat(
                    booking_id=booking.id,
                    showtime_id=showtime.id,
                    seat_code=item["seat_code"],
                    seat_tier=item["seat_tier"],
                    price=item["price"],
                )
            )

    return booking


def seed_database(db: Session) -> None:
    """Populate initial Udaipur demo users, movies, screens, showtimes, promos, and bookings."""
    if db.query(User).count() > 0:
        return

    admin = User(
        name="CineVerse Udaipur Admin",
        email="admin@cineverse.local",
        password_hash=hash_password("Admin@123"),
        role="admin",
    )
    aarav = User(
        name="Aarav Rathore",
        email="aarav@cineverse.local",
        password_hash=hash_password("Movie@123"),
        role="customer",
    )
    meera = User(
        name="Meera Sharma",
        email="meera@cineverse.local",
        password_hash=hash_password("Movie@123"),
        role="customer",
    )
    db.add_all([admin, aarav, meera])
    db.flush()

    movies_data = [
        {
            "title": "Mewar Rising",
            "synopsis": (
                "An epic historical action drama inspired by the valor of the Aravalli forts, "
                "chronicling a young strategist uniting mountain garrisons before monsoon."
            ),
            "genre": "Historical / Action",
            "language": "Hindi",
            "duration_mins": 152,
            "rating": "UA 13+",
            "score": 9.1,
            "director": "Vikramaditya Singh",
            "cast": "Ranveer Chauhan, Tara Sisodia, Kabir Joshi",
            "poster_url": "/static/posters/mewar-rising.svg",
            "release_date": "2026-12-11",
            "status": "now_showing",
        },
        {
            "title": "Solaris Horizon",
            "synopsis": (
                "When a deep-space relay detects an impossible pulse from an uncharted binary star, "
                "commander Elena Vance leads a four-person crew across a collapsing wormhole."
            ),
            "genre": "Sci-Fi / Adventure",
            "language": "English / Hindi",
            "duration_mins": 148,
            "rating": "UA 13+",
            "score": 8.9,
            "director": "Denis Laurent",
            "cast": "Clara Voss, Julian Cho, Idris Sterling",
            "poster_url": "/static/posters/solaris-horizon.svg",
            "release_date": "2026-12-04",
            "status": "now_showing",
        },
        {
            "title": "Monsoon over Pichola",
            "synopsis": (
                "Two classical musicians from opposite cities reunite during Udaipur's first monsoon rains "
                "and compose a timeless symphony across the lakeside ghats."
            ),
            "genre": "Romance / Musical",
            "language": "Hindi",
            "duration_mins": 128,
            "rating": "U",
            "score": 8.7,
            "director": "Ananya Bhargava",
            "cast": "Ishaan Verma, Kavya Mehta",
            "poster_url": "/static/posters/monsoon-pichola.svg",
            "release_date": "2026-12-06",
            "status": "now_showing",
        },
        {
            "title": "The Velvet Cipher",
            "synopsis": (
                "A forensic cryptographer in 1970s Vienna uncovers an encrypted ledger hidden inside an opera house archive, "
                "pulling her into a high-stakes chase across Europe."
            ),
            "genre": "Thriller / Mystery",
            "language": "English",
            "duration_mins": 126,
            "rating": "A",
            "score": 8.5,
            "director": "Nadia Okafor",
            "cast": "Helena Novak, Mateo Silva, Arthur Reid",
            "poster_url": "/static/posters/velvet-cipher.svg",
            "release_date": "2026-11-27",
            "status": "now_showing",
        },
        {
            "title": "Apex Velocity",
            "synopsis": (
                "Forced out of retirement after a radical regulation overhaul, a veteran endurance driver pairs with a fearless telemetry prodigy "
                "to conquer the legendary 24-hour Alpine circuit."
            ),
            "genre": "Action / Drama",
            "language": "Hindi / English",
            "duration_mins": 134,
            "rating": "UA 13+",
            "score": 8.2,
            "director": "Marcus Thorne",
            "cast": "Liam Cross, Sofia Alverez, Devon Brooks",
            "poster_url": "/static/posters/apex-velocity.svg",
            "release_date": "2026-12-08",
            "status": "now_showing",
        },
        {
            "title": "Echoes Beneath",
            "synopsis": (
                "Deep beneath an Antarctic research station, a glaciology team drills into a subglacial cavern untouched for three million years—"
                "and awakens an acoustic phenomenon that mimics human voices."
            ),
            "genre": "Sci-Fi / Horror",
            "language": "English",
            "duration_mins": 122,
            "rating": "A",
            "score": 8.0,
            "director": "Kieran Frost",
            "cast": "Naomi Park, Henrik Lindqvist",
            "poster_url": "/static/posters/echoes-beneath.svg",
            "release_date": "2027-01-15",
            "status": "coming_soon",
        },
    ]

    movies = []
    for data in movies_data:
        movie = Movie(slug=slugify(data["title"]), **data)
        db.add(movie)
        movies.append(movie)
    db.flush()

    screens = [
        Screen(
            name="Audi 1 (Laser)",
            theater_name="PVR Celebration Mall, Bhuwana",
            format="IMAX",
            rows=8,
            cols=12,
            vip_rows="G,H",
            aisle_after_col=6,
        ),
        Screen(
            name="Audi 2 (Insignia)",
            theater_name="INOX Lake City Mall, Ashok Nagar",
            format="Dolby Atmos",
            rows=7,
            cols=10,
            vip_rows="F,G",
            aisle_after_col=5,
        ),
        Screen(
            name="Audi 3 (Prime)",
            theater_name="Urban Square Mall, Sukher",
            format="Standard 2D",
            rows=6,
            cols=10,
            vip_rows="F",
            aisle_after_col=5,
        ),
        Screen(
            name="Royal Heritage Hall",
            theater_name="Ashoka Cinema, Surajpole",
            format="4DX Luxe",
            rows=6,
            cols=8,
            vip_rows="E,F",
            aisle_after_col=4,
        ),
    ]
    db.add_all(screens)
    db.flush()

    now_local = datetime.now()
    base_day = now_local.replace(hour=0, minute=0, second=0, microsecond=0)

    def slot(day_offset: int, hour: int, minute: int) -> datetime:
        return base_day + timedelta(days=day_offset, hours=hour, minutes=minute)

    showtime_specs = [
        (movies[0], screens[0], slot(0, 14, 0), 280.0, 490.0),
        (movies[0], screens[0], slot(0, 18, 30), 320.0, 550.0),
        (movies[0], screens[1], slot(0, 21, 15), 260.0, 440.0),
        (movies[0], screens[2], slot(1, 15, 0), 220.0, 380.0),
        (movies[0], screens[0], slot(1, 19, 30), 320.0, 550.0),
        (movies[0], screens[3], slot(2, 18, 0), 250.0, 420.0),
        (movies[1], screens[0], slot(0, 16, 15), 340.0, 580.0),
        (movies[1], screens[0], slot(0, 21, 45), 350.0, 590.0),
        (movies[1], screens[1], slot(1, 18, 45), 290.0, 480.0),
        (movies[1], screens[0], slot(2, 20, 0), 340.0, 580.0),
        (movies[2], screens[2], slot(0, 13, 30), 210.0, 350.0),
        (movies[2], screens[1], slot(0, 17, 45), 250.0, 410.0),
        (movies[2], screens[3], slot(1, 16, 30), 230.0, 390.0),
        (movies[2], screens[2], slot(2, 19, 0), 220.0, 360.0),
        (movies[3], screens[1], slot(0, 20, 30), 270.0, 450.0),
        (movies[3], screens[2], slot(1, 20, 15), 230.0, 370.0),
        (movies[3], screens[3], slot(2, 21, 0), 260.0, 430.0),
        (movies[4], screens[3], slot(0, 15, 30), 290.0, 480.0),
        (movies[4], screens[3], slot(1, 19, 45), 310.0, 510.0),
        (movies[4], screens[0], slot(2, 17, 15), 330.0, 550.0),
    ]

    showtimes = []
    for movie, screen, start_dt, base_p, vip_p in showtime_specs:
        if start_dt <= now_local + timedelta(minutes=15):
            start_dt = start_dt + timedelta(days=3)
        st = Showtime(
            movie_id=movie.id,
            screen_id=screen.id,
            start_time=start_dt,
            base_price=base_p,
            vip_price=vip_p,
            status="scheduled",
        )
        db.add(st)
        showtimes.append(st)
    db.flush()

    promos = [
        PromoCode(
            code="CINE20",
            description="20% off orders of ₹400 or more",
            discount_type="percent",
            discount_value=20.0,
            min_order=400.0,
            max_uses=500,
            used_count=2,
            is_active=True,
        ),
        PromoCode(
            code="UDAIPUR100",
            description="₹100 flat discount on bookings over ₹500",
            discount_type="fixed",
            discount_value=100.0,
            min_order=500.0,
            max_uses=1000,
            used_count=1,
            is_active=True,
        ),
        PromoCode(
            code="VIPPASS",
            description="15% off any VIP or Regular ticket booking",
            discount_type="percent",
            discount_value=15.0,
            min_order=0.0,
            max_uses=None,
            used_count=0,
            is_active=True,
        ),
    ]
    db.add_all(promos)
    db.flush()

    _build_booking_record(
        db,
        aarav,
        showtimes[1],
        ["G5", "G6", "G7"],
        status="confirmed",
        promo_code="CINE20",
        discount_amount=330.0,
        payment_method="UPI (GPay / PhonePe)",
        created_offset_hours=3,
    )
    _build_booking_record(
        db,
        meera,
        showtimes[1],
        ["D4", "D5"],
        status="checked_in",
        payment_method="RuPay / Visa •••• 4242",
        created_offset_hours=18,
    )
    _build_booking_record(
        db,
        meera,
        showtimes[6],
        ["F3", "F4"],
        status="confirmed",
        promo_code="UDAIPUR100",
        discount_amount=100.0,
        payment_method="UPI (GPay / PhonePe)",
        created_offset_hours=26,
    )
    _build_booking_record(
        db,
        aarav,
        showtimes[10],
        ["C4", "C5", "C6"],
        status="checked_in",
        payment_method="HDFC NetBanking",
        created_offset_hours=45,
    )
    _build_booking_record(
        db,
        meera,
        showtimes[14],
        ["E3", "E4"],
        status="confirmed",
        payment_method="Paytm Wallet",
        created_offset_hours=8,
    )

    db.commit()
