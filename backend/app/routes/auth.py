import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.database.session import get_db
from app.models.expense import Expense
from app.models.goal import SavingsGoal
from app.models.user import AuthSession, User
from app.schemas.auth import LoginRequest, SignUpRequest, UserRead

router = APIRouter(prefix="/api/v1/auth", tags=["authentication"])
SESSION_COOKIE = "expensemate_session"
SESSION_LIFETIME = timedelta(days=30)


def _hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    password_hash = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${salt.hex()}${password_hash.hex()}"


def _verify_password(password: str, encoded_hash: str) -> bool:
    try:
        algorithm, salt_hex, expected_hex = encoded_hash.split("$", maxsplit=2)
        if algorithm != "scrypt":
            return False
        actual = hashlib.scrypt(
            password.encode(), salt=bytes.fromhex(salt_hex), n=2**14, r=8, p=1
        )
        return hmac.compare_digest(actual.hex(), expected_hex)
    except (ValueError, TypeError):
        return False


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _issue_session(user: User, response: Response, db: Session) -> None:
    token = secrets.token_urlsafe(32)
    secure_cookie = settings.FRONTEND_URL.startswith("https://")
    db.add(
        AuthSession(
            token_hash=_token_hash(token),
            user_id=user.id,
            expires_at=datetime.now(timezone.utc) + SESSION_LIFETIME,
        )
    )
    db.commit()
    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        httponly=True,
        secure=secure_cookie,
        samesite="none" if secure_cookie else "lax",
        max_age=int(SESSION_LIFETIME.total_seconds()),
        path="/",
    )


def get_current_user(request: Request, db: Session = Depends(get_db)) -> User:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Please log in.")

    session = db.scalar(
        select(AuthSession).where(
            AuthSession.token_hash == _token_hash(token),
            AuthSession.expires_at > datetime.now(timezone.utc),
        )
    )
    user = db.get(User, session.user_id) if session else None
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Please log in.")
    return user


@router.post("/signup", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def sign_up(
    payload: SignUpRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    if db.scalar(select(User.id).limit(1)) is None:
        user = User(name=payload.name, email=str(payload.email), password_hash=_hash_password(payload.password))
        db.add(user)
        try:
            db.flush()
            # Existing pre-auth data belongs to the first account created.
            db.execute(update(Expense).where(Expense.user_id.is_(None)).values(user_id=user.id))
            db.execute(update(SavingsGoal).where(SavingsGoal.user_id.is_(None)).values(user_id=user.id))
            _issue_session(user, response, db)
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(status_code=409, detail="An account with this email already exists.") from exc
        return user

    user = User(name=payload.name, email=str(payload.email), password_hash=_hash_password(payload.password))
    db.add(user)
    try:
        db.flush()
        _issue_session(user, response, db)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="An account with this email already exists.") from exc
    return user


@router.post("/login", response_model=UserRead)
def log_in(
    payload: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    user = db.scalar(select(User).where(User.email == str(payload.email)))
    if user is None or not _verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")
    _issue_session(user, response, db)
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def log_out(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        session = db.scalar(select(AuthSession).where(AuthSession.token_hash == _token_hash(token)))
        if session:
            db.delete(session)
            db.commit()
    secure_cookie = settings.FRONTEND_URL.startswith("https://")
    response.delete_cookie(
        key=SESSION_COOKIE,
        path="/",
        httponly=True,
        secure=secure_cookie,
        samesite="none" if secure_cookie else "lax",
    )


@router.get("/me", response_model=UserRead)
def current_user(user: User = Depends(get_current_user)):
    return user
