from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.models.goal import SavingsGoal
from app.models.user import User
from app.routes.auth import get_current_user
from app.schemas.goal import (
    SavingsContributionCreate,
    SavingsGoalCreate,
    SavingsGoalRead,
)

router = APIRouter(prefix="/api/v1/goals", tags=["goals"])


@router.get("", response_model=list[SavingsGoalRead])
def list_goals(
    db: Session = Depends(get_db), user: User = Depends(get_current_user)
):
    return db.scalars(
        select(SavingsGoal).where(SavingsGoal.user_id == user.id).order_by(SavingsGoal.id.desc())
    ).all()


@router.post("", response_model=SavingsGoalRead, status_code=status.HTTP_201_CREATED)
def create_goal(
    payload: SavingsGoalCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    goal = SavingsGoal(**payload.model_dump(), user_id=user.id)
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return goal


@router.post("/{goal_id}/contributions", response_model=SavingsGoalRead)
def add_contribution(
    goal_id: int,
    payload: SavingsContributionCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    goal = db.scalar(
        select(SavingsGoal)
        .where(SavingsGoal.id == goal_id, SavingsGoal.user_id == user.id)
        .with_for_update()
    )
    if goal is None:
        raise HTTPException(status_code=404, detail="Savings goal not found.")

    goal.saved_amount += payload.amount
    db.commit()
    db.refresh(goal)
    return goal
