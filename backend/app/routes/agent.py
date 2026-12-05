from fastapi import APIRouter, Depends, HTTPException
from openai import OpenAIError
from sqlalchemy.orm import Session

from app.agent.expense_agent import record_expense
from app.database.session import get_db
from app.models.user import User
from app.routes.auth import get_current_user
from app.schemas.agent import ExpenseAgentRequest, ExpenseAgentResponse
from app.schemas.expense import ExpenseRead

router = APIRouter(prefix="/api/v1/agent", tags=["agent"])


@router.post("/expense", response_model=ExpenseAgentResponse)
def chat_about_expense(
    payload: ExpenseAgentRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    try:
        reply, expense = record_expense(payload.message, db, user.id)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=503,
            detail="AI is not configured. Add GROQ_API_KEY to backend/.env.",
        ) from exc
    except OpenAIError as exc:
        raise HTTPException(
            status_code=502,
            detail="The AI service could not process this request. Please try again.",
        ) from exc

    return ExpenseAgentResponse(
        reply=reply,
        expense=ExpenseRead.model_validate(expense) if expense else None,
    )
