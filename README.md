# CineVerse Udaipur — Python Movie Ticket Booking & Admin Panel

A full-stack movie ticket booking web application and cinema administration panel tailored for **Udaipur cinemas** with **Indian Rupee (`₹` / INR)** pricing, powered by **Python (FastAPI + SQLAlchemy + SQLite)** and a responsive **HTML / CSS / Vanilla JavaScript** frontend.

## Features

- **Customer Booking Website (`/`)**
  - Browse **Now Showing** & **Coming Soon** movies across Udaipur multiplexes (`PVR Celebration Mall, Bhuwana`, `INOX Lake City Mall, Ashok Nagar`, `Urban Square Mall, Sukher`, `Ashoka Cinema, Surajpole`)
  - Showtime picker grouped by date, cinema venue, screen, format (`IMAX`, `Dolby Atmos`, `4DX Luxe`, `Standard 2D`), and live seat availability
  - **Interactive Cinema Seat Map** with VIP vs. Regular tiers in `₹` (INR), center aisles, booked/held states, and 5-minute temporary seat holds
  - **Promo Code Validation** (`CINE20`, `UDAIPUR100`, `VIPPASS`) & Indian demo payment methods
  - **Digital E-Ticket Pass** with a scannable **QR Code** (generated server-side via `segno`) and printable pass
  - **Customer Auth & My Bookings** with ticket history and self-service cancellation (releasing seats immediately)
- **Cinema Admin Panel (`/admin`)**
  - Role-protected JWT authentication (`require_admin`)
  - Simple cinema management tabs: **Movies** (add/edit/delete), **Showtimes** (add/edit/delete shows), **Screens & Halls**, and **Bookings** (QR view, check-in, cancel)

## Quick Start

```powershell
# Activate the virtual environment
.\.venv\Scripts\Activate.ps1

# Run the FastAPI server
uvicorn app.main:app --reload --port 8000
```

Then visit:
- Customer Website: http://127.0.0.1:8000/
- Admin Panel: http://127.0.0.1:8000/admin
- Interactive API Docs (Swagger): http://127.0.0.1:8000/docs

## Demo Accounts (Pre-Seeded)

- **Admin**: `admin@cineverse.local` / `Admin@123`
- **Customer**: `aarav@cineverse.local` / `Movie@123`
- **Promo Codes**: `CINE20` (20% off orders ₹400+), `UDAIPUR100` (₹100 off ₹500+), `VIPPASS` (15% off)

## Running Tests

```powershell
.\.venv\Scripts\pytest.exe -v
```
