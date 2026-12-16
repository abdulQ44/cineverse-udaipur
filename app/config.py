"""Application configuration loaded from environment variables with safe defaults."""

from pathlib import Path
import os

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)

DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{(DATA_DIR / 'cineverse.db').as_posix()}")
SECRET_KEY = os.getenv("CINEVERSE_SECRET_KEY", "cineverse-dev-secret-change-in-production-9f8e7d6c")
JWT_ALGORITHM = "HS256"
TOKEN_EXPIRE_HOURS = int(os.getenv("TOKEN_EXPIRE_HOURS", "72"))
SEAT_HOLD_MINUTES = int(os.getenv("SEAT_HOLD_MINUTES", "5"))
CONVENIENCE_FEE_PER_TICKET = float(os.getenv("CONVENIENCE_FEE_PER_TICKET", "30.0"))
