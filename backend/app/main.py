from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database.base import Base
from app.database.migrations import ensure_user_columns
from app.database.session import engine
from app.models.expense import Expense  # noqa: F401 - registers model metadata
from app.models.goal import SavingsGoal  # noqa: F401 - registers model metadata
from app.models.user import AuthSession, User  # noqa: F401 - registers model metadata
from app.routes.auth import router as auth_router
from app.routes.agent import router as agent_router
from app.routes.expenses import router as expenses_router
from app.routes.goals import router as goals_router


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Convenient for local development; use Alembic migrations for deployment.
    Base.metadata.create_all(bind=engine)
    ensure_user_columns(engine)
    yield


app = FastAPI(
    title="ExpenseMate AI",
    description="AI-powered Personal Expense Tracking Agent",
    version="1.0.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_URL],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)
app.include_router(expenses_router)
app.include_router(agent_router)
app.include_router(goals_router)
app.include_router(auth_router)


@app.get("/")
def home():
    return {"message": "Welcome to ExpenseMate AI", "status": "running"}


@app.get("/health")
def health_check():
    return {"status": "healthy"}
