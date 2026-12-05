from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.models.user import User
from app.routes.auth import get_current_user
from app.models.expense import Expense
from app.schemas.expense import (
    CategoryTotal,
    ExpenseCreate,
    ExpenseRead,
    ExpenseSummary,
)

router = APIRouter(prefix="/api/v1/expenses", tags=["expenses"])


@router.post("", response_model=ExpenseRead, status_code=status.HTTP_201_CREATED)
def create_expense(
    payload: ExpenseCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    expense = Expense(**payload.model_dump(), user_id=user.id)
    db.add(expense)
    db.commit()
    db.refresh(expense)
    return expense


@router.get("", response_model=list[ExpenseRead])
def list_expenses(
    start_date: date | None = None,
    end_date: date | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if start_date and end_date and start_date > end_date:
        raise HTTPException(status_code=400, detail="start_date must be before end_date")

    query = select(Expense).where(Expense.user_id == user.id)
    if start_date:
        query = query.where(Expense.expense_date >= start_date)
    if end_date:
        query = query.where(Expense.expense_date <= end_date)

    query = query.order_by(Expense.expense_date.desc(), Expense.id.desc())
    return db.scalars(query.limit(limit).offset(offset)).all()


@router.get("/summary", response_model=ExpenseSummary)
def expense_summary(
    start_date: date,
    end_date: date,
    currency: str = Query(default="INR", min_length=3, max_length=3),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if start_date > end_date:
        raise HTTPException(status_code=400, detail="start_date must be before end_date")

    rows = db.execute(
        select(Expense.category, func.sum(Expense.amount).label("total"))
        .where(
            Expense.expense_date >= start_date,
            Expense.expense_date <= end_date,
            Expense.currency == currency.upper(),
            Expense.user_id == user.id,
        )
        .group_by(Expense.category)
        .order_by(Expense.category)
    ).all()

    by_category = [CategoryTotal(category=row.category, total=row.total) for row in rows]
    return ExpenseSummary(
        currency=currency.upper(),
        total=sum((item.total for item in by_category), start=0),
        by_category=by_category,
    )
