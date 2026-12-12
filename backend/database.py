import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.orm import sessionmaker, declarative_base
from sqlalchemy.pool import NullPool


def _configured_database_url() -> str:
    load_dotenv(dotenv_path=Path(__file__).resolve().with_name(".env"))
    database_url = os.getenv("DATABASE_URL", "").strip()
    if not database_url:
        raise RuntimeError(
            "DATABASE_URL is required. Set it in backend/.env or the deployment environment."
        )

    if database_url.startswith("postgres://"):
        database_url = database_url.replace(
            "postgres://", "postgresql+psycopg://", 1
        )
    elif database_url.startswith("postgresql://"):
        database_url = database_url.replace(
            "postgresql://", "postgresql+psycopg://", 1
        )

    try:
        parsed_url = make_url(database_url)
    except ArgumentError:
        raise RuntimeError(
            "DATABASE_URL must be a valid PostgreSQL connection URL."
        ) from None

    if parsed_url.drivername != "postgresql+psycopg":
        raise RuntimeError(
            "DATABASE_URL must use PostgreSQL with the psycopg driver."
        )
    if not parsed_url.host or not parsed_url.database:
        raise RuntimeError(
            "DATABASE_URL must include a PostgreSQL host and database name."
        )

    return database_url


DATABASE_URL = _configured_database_url()
IS_SERVERLESS = os.getenv("VERCEL") == "1" or os.getenv("ENVIRONMENT") == "production"

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_recycle=300,
    connect_args={"connect_timeout": 10},
    **({"poolclass": NullPool} if IS_SERVERLESS else {}),
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine
)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()