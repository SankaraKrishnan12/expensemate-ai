from datetime import date
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.expense import ExpenseCategory


class ExpenseCreate(BaseModel):
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    currency: str = Field(
        default="INR", min_length=3, max_length=3, pattern="^[A-Za-z]{3}$"
    )
    category: ExpenseCategory
    description: str = Field(min_length=1, max_length=255)
    expense_date: date = Field(default_factory=date.today)

    @field_validator("currency", mode="before")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        return value.strip().upper() if isinstance(value, str) else value

    @field_validator("description")
    @classmethod
    def trim_description(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("description cannot be blank")
        return value


class ExpenseRead(ExpenseCreate):
    id: int

    model_config = ConfigDict(from_attributes=True)


class CategoryTotal(BaseModel):
    category: ExpenseCategory
    total: Decimal


class ExpenseSummary(BaseModel):
    currency: str
    total: Decimal
    by_category: list[CategoryTotal]
