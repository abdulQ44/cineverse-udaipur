"""Promo code validation endpoint."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import PromoValidateOut, PromoValidateRequest
from app.services import evaluate_promo_code

router = APIRouter(prefix="/api", tags=["Promos"])


@router.post("/promos/validate", response_model=PromoValidateOut)
def validate_promo(payload: PromoValidateRequest, db: Session = Depends(get_db)):
    """Validate a promo code against a given order subtotal."""
    promo, discount, message = evaluate_promo_code(db, payload.code, payload.order_subtotal)
    return PromoValidateOut(
        valid=promo is not None,
        code=promo.code if promo else payload.code.strip().upper(),
        discount_amount=discount,
        message=message,
    )
