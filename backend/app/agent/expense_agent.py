import json
from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from openai import OpenAI, OpenAIError
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.config import settings
from app.models.expense import Expense, ExpenseCategory
from app.tools.expense_tools import save_expense

TIME_ZONE = ZoneInfo(settings.APP_TIMEZONE)

INSTRUCTIONS = """You are ExpenseMate, an assistant that records one expense at a time.
Use save_expense only when the user's message clearly gives an expense and its amount.
Never invent an amount. If the amount is missing or unclear, ask one short question.
For an equally split expense, treat the stated amount as the total and set split_count
to the number of people. The app records the user's per-person share. Use 1 when
the expense is not split.
Use the user's stated date; if no date is stated, use today's date supplied in the message.
Use INR unless another currency is stated. Choose one allowed category and a short description.
Do not claim an expense was saved unless you called save_expense successfully.
For requests unrelated to recording one expense, explain that you can record expenses."""


def _save_expense_tool() -> dict:
    return {
        "type": "function",
        "function": {
            "name": "save_expense",
            "description": "Validate and save one expense. Call only when the amount is clear.",
            "strict": True,
            "parameters": {
                "type": "object",
                "properties": {
                    "amount": {
                        "type": "number",
                        "description": "Total bill amount before splitting; positive amount.",
                    },
                    "split_count": {
                        "type": "integer",
                        "description": "Number of people sharing the total equally; use 1 if not split.",
                    },
                    "currency": {"type": "string", "description": "Three-letter currency code."},
                    "category": {
                        "type": "string",
                        "enum": [category.value for category in ExpenseCategory],
                    },
                    "description": {
                        "type": "string",
                        "description": "Short description of what the expense was for.",
                    },
                    "expense_date": {
                        "type": "string",
                        "description": "Expense date in YYYY-MM-DD format.",
                    },
                },
                "required": [
                    "amount",
                    "split_count",
                    "currency",
                    "category",
                    "description",
                    "expense_date",
                ],
                "additionalProperties": False,
            },
        },
    }


def record_expense(message: str, db: Session, user_id: int) -> tuple[str, Expense | None]:
    if not settings.GROQ_API_KEY:
        raise RuntimeError("GROQ_API_KEY is not configured")

    today = datetime.now(TIME_ZONE).date().isoformat()
    # Groq accepts the OpenAI client protocol with its own API URL and key.
    client = OpenAI(
        api_key=settings.GROQ_API_KEY,
        base_url="https://api.groq.com/openai/v1",
        timeout=20.0,
        max_retries=1,
    )
    response = client.chat.completions.create(
        model=settings.GROQ_MODEL,
        messages=[
            {"role": "system", "content": INSTRUCTIONS},
            {"role": "user", "content": f"Today's date is {today}. User message: {message}"},
        ],
        tools=[_save_expense_tool()],
        tool_choice="auto",
        parallel_tool_calls=False,
    )

    response_message = response.choices[0].message
    tool_calls = response_message.tool_calls or []
    if not tool_calls:
        return response_message.content or "Please include the amount so I can record the expense.", None
    if len(tool_calls) != 1:
        return "I can only record one expense at a time. Please try again with one expense.", None

    tool_call = tool_calls[0]
    if tool_call.function.name != "save_expense":
        return "I can only record one expense at a time. Please try again with one expense.", None

    try:
        arguments = json.loads(tool_call.function.arguments)
        expense = save_expense(arguments, db, user_id)
    except (json.JSONDecodeError, ValidationError):
        return "I couldn't confidently read the amount or date. Please rephrase the expense.", None

    split_count = arguments.get("split_count", 1)
    if split_count > 1:
        total = Decimal(str(arguments["amount"]))
        reply = (
            f"Saved your {split_count}-way share: {expense.currency} "
            f"{Decimal(expense.amount):.2f} of {expense.currency} {total:.2f} "
            f"for {expense.description} under {expense.category.value}."
        )
    else:
        reply = (
            f"Saved {expense.currency} {Decimal(expense.amount):.2f} for "
            f"{expense.description} under {expense.category.value}."
        )
    return reply, expense
