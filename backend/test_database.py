import pytest

import database


def test_missing_database_url_fails_clearly(monkeypatch):
    monkeypatch.setattr(database, "load_dotenv", lambda **_kwargs: None)
    monkeypatch.delenv("DATABASE_URL", raising=False)

    with pytest.raises(RuntimeError, match="DATABASE_URL is required"):
        database._configured_database_url()


def test_sqlite_database_url_is_rejected(monkeypatch):
    monkeypatch.setattr(database, "load_dotenv", lambda **_kwargs: None)
    monkeypatch.setenv("DATABASE_URL", "sqlite:///./careerpath.db")

    with pytest.raises(RuntimeError, match="must use PostgreSQL"):
        database._configured_database_url()


def test_postgres_urls_use_psycopg(monkeypatch):
    monkeypatch.setattr(database, "load_dotenv", lambda **_kwargs: None)
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:password@db.example.com/postgres")

    assert database._configured_database_url() == (
        "postgresql+psycopg://user:password@db.example.com/postgres"
    )
