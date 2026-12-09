import os
from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import APIKeyCookie, HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from database import get_db
from models import User


session_cookie = APIKeyCookie(name="careerpath_session", auto_error=False)
bearer_token = HTTPBearer(auto_error=False)
TOKEN_ISSUER = "careerpath-api"
TOKEN_AUDIENCE = "careerpath-web"
TOKEN_LIFETIME = timedelta(hours=8)


def _secret_key() -> str:
    secret = os.getenv("AUTH_SECRET_KEY")
    if secret:
        if len(secret.encode("utf-8")) < 32:
            raise RuntimeError("AUTH_SECRET_KEY must contain at least 32 bytes")
        return secret

    if os.getenv("VERCEL") == "1" or os.getenv("ENVIRONMENT") == "production":
        raise RuntimeError("AUTH_SECRET_KEY must be configured in production")

    return "local-development-only-change-before-deploy"


def create_access_token(user_id: int) -> str:
    now = datetime.now(timezone.utc)
    claims = {
        "sub": str(user_id),
        "iss": TOKEN_ISSUER,
        "aud": TOKEN_AUDIENCE,
        "iat": now,
        "exp": now + TOKEN_LIFETIME,
    }
    return jwt.encode(claims, _secret_key(), algorithm="HS256")


def get_current_user(
    token: str | None = Depends(session_cookie),
    db: Session = Depends(get_db),
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_token),
) -> User:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required",
    )
    access_token = token or getattr(credentials, "credentials", None)
    if access_token is None:
        raise unauthorized

    try:
        claims = jwt.decode(
            access_token,
            _secret_key(),
            algorithms=["HS256"],
            audience=TOKEN_AUDIENCE,
            issuer=TOKEN_ISSUER,
        )
        user_id = int(claims["sub"])
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError, RuntimeError):
        raise unauthorized from None

    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise unauthorized
    return user


def require_owner(requested_user_id: int, current_user: User) -> None:
    if requested_user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Resource not found")


def get_current_admin(current_user: User = Depends(get_current_user)) -> User:
    allowed_emails = {
        email.strip().lower()
        for email in os.getenv("ADMIN_EMAILS", "").split(",")
        if email.strip()
    }
    if current_user.email.lower() not in allowed_emails:
        raise HTTPException(status_code=403, detail="Administrator access required")
    return current_user