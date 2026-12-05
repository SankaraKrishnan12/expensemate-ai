from pydantic import BaseModel, Field, field_validator

from app.schemas.expense import ExpenseRead


class ExpenseAgentRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)

    @field_validator("message")
    @classmethod
    def require_non_whitespace(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("message cannot be blank")
        return value


class ExpenseAgentResponse(BaseModel):
    reply: str
    expense: ExpenseRead | None = None
