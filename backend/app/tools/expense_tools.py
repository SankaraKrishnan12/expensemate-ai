from decimal import Decimal, ROUND_HALF_UP

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.models.expense import Expense
from app.schemas.expense import ExpenseCreate


class SplitCount(BaseModel):
    model_config = ConfigDict(strict=True)

    value: int = Field(ge=1, le=100)


def save_expense(arguments: dict, db: Session, user_id: int) -> Expense:
    """Validate and save expense fields provided by the agent."""
    data = dict(arguments)
    split_count = SplitCount.model_validate({"value": data.pop("split_count", 1)}).value
    payload = ExpenseCreate.model_validate(data)

    if split_count > 1:
        share = (payload.amount / split_count).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        suffix = f" (split {split_count} ways)"
        data.update(
            amount=share,
            description=f"{payload.description[:255 - len(suffix)]}{suffix}",
        )
        payload = ExpenseCreate.model_validate(data)

    expense = Expense(**payload.model_dump(), user_id=user_id)
    db.add(expense)
    db.commit()
    db.refresh(expense)
    return expense
