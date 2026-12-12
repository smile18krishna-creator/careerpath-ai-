from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import career_ai
from database import Base, get_db
from import_csv_jobs import build_job_payload
from job_normalizer import (
    extract_and_infer_skills,
    infer_experience,
    infer_job_type,
    normalize_job_record,
)
from models import Job, User
from routers.jobs import router as jobs_router
from security import create_access_token


def test_infer_job_type_rules():
    assert infer_job_type("Backend Developer Intern") == "Internship"
    assert infer_job_type("Data Analyst - Contract Role") == "Contract"
    assert infer_job_type("Data Science - Part-Time Trainer") == "Part-time"
    assert infer_job_type("Software Engineer") == "Full-time"
    assert infer_job_type("Internal Platform Engineer") == "Full-time"
    assert infer_job_type("Software Engineer", raw_type="Hybrid") == "Hybrid"


def test_infer_experience_rules():
    assert infer_experience("Software Engineer Intern") == "0-1 years"
    assert infer_experience("AI Engineer - Fresher") == "0-1 years"
    assert infer_experience("Graduate Trainee") == "0-1 years"
    assert infer_experience("Junior Python Developer") == "1-2 years"
    assert infer_experience("Associate Software Engineer") == "1-2 years"
    assert infer_experience("Senior Java Developer") == "4-6 years"
    assert infer_experience("Full-Stack Lead Engineer") == "4-6 years"
    assert infer_experience("Software Developer") == "1-3 years"
    assert infer_experience("Software Developer", min_exp="7", max_exp="9") == "7-9 years"


def test_extract_and_infer_skills_never_returns_empty():
    cleaned = extract_and_infer_skills(
        "Java, SQL, Finacle Scripting Work Location: In person",
        title="Finacle Developer",
    )
    assert cleaned == ["Java", "SQL", "Finacle Scripting"]

    fallback = extract_and_infer_skills(
        "Oracle FLEXCUBE (FCUBS 14.9) implementation and technical support for enterprise clients",
        title="FLEXCUBE Developer",
    )
    assert len(fallback) >= 1
    assert "Oracle FLEXCUBE" in fallback

    generic_fallback = extract_and_infer_skills("", title="Operations Coordinator")
    assert len(generic_fallback) >= 1


def test_normalize_job_record_eliminates_nulls_and_builds_payload():
    normalized = normalize_job_record(
        {
            "title": "Full Stack Web Developer Intern (Remote)",
            "company": "Dexterz Technology",
            "city": "Not Specified",
            "state": "Not Specified",
            "country": "Not Specified",
            "min_experience_years": "Not Specified",
            "max_experience_years": "Not Specified",
            "skills": "",
            "description": None,
            "link": "https://example.com/jobs/1",
        }
    )

    assert normalized["location"] == "Remote"
    assert normalized["job_type"] == "Internship"
    assert normalized["experience"] == "0-1 years"
    assert "Dexterz Technology is hiring" in normalized["description"]
    assert len(normalized["skills"]) >= 1

    payload = build_job_payload(normalized, include_experience=True)
    assert payload["experience"] == "0-1 years"
    assert payload["job_type"] == "Internship"
    assert payload["description"]


def test_normalize_job_record_optional_gemini_enrichment(monkeypatch):
    monkeypatch.setattr(
        "job_normalizer.enrich_job_with_gemini",
        lambda **_kwargs: SimpleNamespace(
            description="Build and maintain FastAPI microservices and React dashboards.",
            skills=["Python", "FastAPI", "React"],
        ),
    )

    normalized = normalize_job_record(
        {"title": "Full Stack Engineer", "company": "Acme Corp"},
        enrich_with_ai=True,
    )

    assert normalized["description"] == "Build and maintain FastAPI microservices and React dashboards."
    assert "FastAPI" in normalized["skills"]
    assert career_ai.MODEL_NAME == "gemini-3.5-flash-lite"


def test_jobs_router_normalizes_create_and_legacy_null_rows(monkeypatch):
    monkeypatch.setenv("AUTH_SECRET_KEY", "integration-test-signing-key-with-32-bytes")
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(bind=engine)
    db = session_factory()

    user = User(full_name="Test User", email="test@example.com")
    legacy_job = Job(
        title="Senior Backend Engineer",
        company="Legacy Corp",
        location=None,
        job_type=None,
        experience=None,
        description=None,
    )
    db.add_all([user, legacy_job])
    db.commit()
    db.refresh(user)

    app = FastAPI()
    app.include_router(jobs_router)

    def override_get_db():
        yield db

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    client.cookies.set("careerpath_session", create_access_token(user.id))

    try:
        create_res = client.post(
            "/api/jobs/",
            json={"title": "Frontend Developer Intern", "company": "Startup Co"},
        )
        assert create_res.status_code == 200
        created = create_res.json()
        assert created["job_type"] == "Internship"
        assert created["experience"] == "0-1 years"
        assert created["location"] == "Not specified"
        assert "Startup Co is hiring" in created["description"]

        skills_res = client.get(f"/api/jobs/{created['id']}/skills")
        assert skills_res.status_code == 200
        assert len(skills_res.json()) >= 1

        list_res = client.get("/api/jobs/")
        assert list_res.status_code == 200
        by_id = {row["id"]: row for row in list_res.json()}
        legacy_row = by_id[legacy_job.id]
        assert legacy_row["job_type"] == "Full-time"
        assert legacy_row["experience"] == "4-6 years"
        assert legacy_row["location"] == "Not specified"
        assert "Legacy Corp is hiring" in legacy_row["description"]
    finally:
        client.close()
        db.close()
        engine.dispose()
