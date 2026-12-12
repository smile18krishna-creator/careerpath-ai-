import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import object_session, sessionmaker
from sqlalchemy.pool import StaticPool

from career_ai import (
    FixMyResumeResult,
    ProjectItem,
    ResumeLinkItem,
    SkillGroupItem,
    StructuredResume,
)
from database import Base, get_db
from models import Job, Resume, Skill, User
from routers.ai_resume import router as ai_resume_router
import routers.job_matching as job_matching
from routers.job_matching import router as job_matching_router
from routers.resumes import router as resumes_router
from routers.user_skills import router as user_skills_router
from routers.users import router as users_router
from security import create_access_token, get_current_user
from storage import StorageError


@pytest.fixture
def client_and_users(monkeypatch):
    monkeypatch.setenv("AUTH_SECRET_KEY", "integration-test-signing-key-with-32-bytes")
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(bind=engine)
    db = session_factory()
    first_user = User(full_name="First User", email="first@example.com")
    second_user = User(full_name="Second User", email="second@example.com")
    db.add_all([first_user, second_user])
    db.commit()
    db.refresh(first_user)
    db.refresh(second_user)

    app = FastAPI()
    app.include_router(user_skills_router)
    app.include_router(job_matching_router)
    app.include_router(resumes_router)
    app.include_router(ai_resume_router)
    app.include_router(users_router)

    def override_get_db():
        yield db

    app.dependency_overrides[get_db] = override_get_db
    client = TestClient(app)
    yield client, first_user, second_user
    client.close()
    db.close()
    engine.dispose()


def test_private_route_requires_authentication(client_and_users):
    client, first_user, _second_user = client_and_users

    response = client.get(f"/api/users/{first_user.id}/skills")

    assert response.status_code == 401


def test_current_user_route_requires_authentication(client_and_users):
    client, _first_user, _second_user = client_and_users

    response = client.get("/api/users/me")

    assert response.status_code == 401


def test_current_user_route_returns_the_authenticated_profile(client_and_users):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))

    response = client.get("/api/users/me")

    assert response.status_code == 200
    assert response.json()["user"]["id"] == first_user.id
    assert response.json()["user"]["email"] == first_user.email


def test_private_route_hides_another_users_records(client_and_users):
    client, first_user, second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))

    response = client.get(f"/api/users/{second_user.id}/skills")

    assert response.status_code == 404


def test_private_route_allows_the_authenticated_owner(client_and_users):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))

    response = client.get(f"/api/users/{first_user.id}/skills")

    assert response.status_code == 200
    assert response.json() == []


def test_authenticated_skill_routes_use_the_session_user(client_and_users):
    client, first_user, second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))

    add_response = client.post(
        "/api/users/me/skills",
        json={"skill_name": "Python"},
    )

    assert add_response.status_code == 200
    skill = add_response.json()["skill"]
    assert add_response.json()["user_id"] == first_user.id
    assert skill["name"] == "Python"
    assert skill["id"]

    skills_response = client.get("/api/users/me/skills")
    assert skills_response.status_code == 200
    assert skills_response.json() == {
        "user_id": first_user.id,
        "skills": [skill],
    }

    delete_response = client.delete(f"/api/users/me/skills/{skill['id']}")
    assert delete_response.status_code == 200
    assert delete_response.json()["user_id"] == first_user.id
    assert first_user.skills == []
    assert second_user.skills == []


def test_authenticated_skill_routes_accept_the_session_bearer_token(client_and_users):
    client, first_user, _second_user = client_and_users
    token = create_access_token(first_user.id)

    response = client.get(
        "/api/users/me/skills",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    assert response.json()["user_id"] == first_user.id


def test_blank_skill_payload_is_rejected_as_validation_error(client_and_users):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))

    response = client.post(
        "/api/users/me/skills",
        json={"skill_name": "   "},
    )

    assert response.status_code == 422
    assert response.json()["detail"][0]["type"] == "string_too_short"


def test_user_can_remove_only_their_own_skill(client_and_users):
    client, first_user, second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    db = object_session(first_user)
    skill = Skill(name="Python")
    first_user.skills.append(skill)
    db.commit()
    db.refresh(skill)

    response = client.delete(f"/api/users/{first_user.id}/skills/{skill.id}")

    assert response.status_code == 200
    assert response.json()["skill_id"] == skill.id
    assert first_user.skills == []
    assert db.query(Skill).filter(Skill.id == skill.id).one().name == "Python"

    other_user_response = client.delete(
        f"/api/users/{second_user.id}/skills/{skill.id}"
    )
    assert other_user_response.status_code == 404


def test_batch_job_matching_returns_scores_for_all_jobs(client_and_users):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    db = object_session(first_user)

    python = Skill(name="Python")
    python3 = Skill(name="Python3")
    react = Skill(name="React")
    reactjs = Skill(name="ReactJS")
    sql = Skill(name="SQL")
    first_user.skills.extend([python3, reactjs])
    jobs = [
        Job(
            title="Full Stack Engineer",
            company="Example Co",
            required_skills=[python, react, sql],
        ),
        Job(
            title="Frontend Engineer",
            company="Example Co",
            required_skills=[react],
        ),
        Job(title="Generalist", company="Example Co"),
    ]
    db.add_all(jobs)
    db.commit()
    matching_queries = []

    def capture_matching_query(_connection, _cursor, statement, _parameters, _context, _many):
        if "job_skills" in statement.lower() or "user_skills" in statement.lower():
            matching_queries.append(statement)

    event.listen(db.get_bind(), "before_cursor_execute", capture_matching_query)

    try:
        response = client.get(f"/api/matching/{first_user.id}")
    finally:
        event.remove(db.get_bind(), "before_cursor_execute", capture_matching_query)

    assert response.status_code == 200
    assert len(matching_queries) == 2
    assert all("UNION ALL" not in statement.upper() for statement in matching_queries)
    matches = {match["job_id"]: match for match in response.json()}
    assert len(matches) == len(jobs)
    full_stack_match = matches[jobs[0].id]
    assert full_stack_match["match_percentage"] == 66.67
    assert full_stack_match["matching_skills"] == ["python", "react"]
    assert full_stack_match["missing_skills"] == ["sql"]
    assert full_stack_match["required_skills_match_score"] == 67
    assert full_stack_match["ats_score"] is None
    assert matches[jobs[1].id]["match_percentage"] == 100
    assert matches[jobs[2].id]["match_percentage"] == 0
    assert matches[jobs[2].id]["required_skills_match_score"] == 0
    assert matches[jobs[2].id]["ats_score"] is None

    single_match = client.get(f"/api/matching/{first_user.id}/{jobs[0].id}")
    assert single_match.status_code == 200
    assert single_match.json() == full_stack_match


def test_batch_job_matching_retries_transient_ssl_disconnect(
    client_and_users,
    monkeypatch,
):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    db = object_session(first_user)
    python = Skill(name="Python")
    first_user.skills.append(python)
    job = Job(
        title="Backend Engineer",
        company="Example Co",
        required_skills=[python],
    )
    db.add(job)
    db.commit()
    query_sessions = []
    query_matches = job_matching._query_all_job_matches
    invalidations = []

    def release_in_memory_session():
        invalidations.append(True)
        db.rollback()

    monkeypatch.setattr(db, "invalidate", release_in_memory_session)

    def fail_once_then_query(session, user_id):
        query_sessions.append(session)
        if len(query_sessions) == 1:
            raise OperationalError(
                "SELECT matching rows",
                {},
                Exception("consuming input failed: SSL error: unexpected eof while reading"),
            )
        return query_matches(session, user_id)

    monkeypatch.setattr(
        "routers.job_matching._query_all_job_matches",
        fail_once_then_query,
    )

    response = client.get(f"/api/matching/{first_user.id}")

    assert response.status_code == 200
    assert len(query_sessions) == 2
    assert query_sessions[0] is not query_sessions[1]
    assert invalidations == [True]
    match = response.json()[0]
    assert match["job_id"] == job.id
    assert match["match_percentage"] == 100
    assert match["matching_skills"] == ["python"]
    assert match["missing_skills"] == []


def test_batch_job_matching_accepts_job_model_without_role_category(client_and_users):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    db = object_session(first_user)
    job = Job(title="Backend Engineer", company="Example Co")
    db.add(job)
    db.commit()
    db.refresh(job)

    response = client.get(f"/api/matching/{first_user.id}")

    assert response.status_code == 200
    assert response.json()[0]["job_id"] == job.id
    assert response.json()[0]["job_title"] == "Backend Engineer"


def test_signed_upload_intent_is_authenticated_and_user_scoped(client_and_users, monkeypatch):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    monkeypatch.setattr(
        "routers.resumes.create_signed_upload_token",
        lambda object_key: f"signed:{object_key}",
    )

    response = client.post(
        "/api/resumes/upload-url",
        json={"filename": "resume.pdf", "size": 32},
    )

    assert response.status_code == 200
    assert response.json()["path"].startswith(f"users/{first_user.id}/")
    assert response.json()["token"].startswith("signed:")
    assert response.json()["bucket"] == "resumes"


def test_prepare_upload_reports_missing_supabase_configuration(client_and_users, monkeypatch):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_STORAGE_BUCKET", raising=False)

    response = client.post(
        "/api/resumes/prepare-upload",
        json={"filename": "resume.pdf", "size": 32},
    )

    assert response.status_code == 503
    assert "SUPABASE_URL" in response.json()["detail"]


def test_prepare_upload_reports_missing_user_record(client_and_users):
    client, _first_user, _second_user = client_and_users
    client.app.dependency_overrides[get_current_user] = lambda: User(
        id=999,
        full_name="Missing User",
        email="missing@example.com",
    )

    response = client.post(
        "/api/resumes/prepare-upload",
        json={"filename": "resume.pdf", "size": 32},
    )

    assert response.status_code == 404
    assert "user record was not found" in response.json()["detail"]


def test_prepare_upload_returns_bucket_error_details(client_and_users, monkeypatch):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))

    def fail_upload(_path):
        raise StorageError("Supabase Storage bucket 'resumes' was not found or is inaccessible.")

    monkeypatch.setattr("routers.resumes.create_signed_upload_token", fail_upload)

    response = client.post(
        "/api/resumes/prepare-upload",
        json={"filename": "resume.pdf", "size": 32},
    )

    assert response.status_code == 503
    assert "bucket 'resumes' was not found" in response.json()["detail"]


def test_signed_upload_completion_validates_and_records_resume(client_and_users, monkeypatch):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    content = b"%PDF-test"
    object_key = f"users/{first_user.id}/resume.pdf"
    monkeypatch.setattr("routers.resumes.download_object", lambda _key: content)
    monkeypatch.setattr("routers.resumes.remove_object", lambda _key: None)

    response = client.post(
        "/api/resumes/complete-upload",
        json={"path": object_key, "filename": "resume.pdf", "size": len(content)},
    )

    assert response.status_code == 200
    assert response.json()["filename"] == "resume.pdf"


def test_signed_upload_replaces_previous_resumes_and_storage(client_and_users, monkeypatch):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    db = object_session(first_user)
    first_user.resumes.extend([
        Resume(
            original_filename="old-one.pdf",
            stored_filename="old-one.pdf",
            file_path=f"users/{first_user.id}/old-one.pdf",
            parsed_data={"skills": ["Python"]},
            status="analyzed",
        ),
        Resume(
            original_filename="old-two.pdf",
            stored_filename="old-two.pdf",
            file_path=f"users/{first_user.id}/old-two.pdf",
            parsed_data={"skills": ["Java"]},
            status="analyzed",
        ),
    ])
    db.commit()
    previous_resume_ids = [
        resume.id
        for resume in db.query(Resume)
        .filter(Resume.user_id == first_user.id)
        .all()
    ]
    content = b"%PDF-test"
    removed_paths = []
    monkeypatch.setattr("routers.resumes.download_object", lambda _key: content)

    def remove_previous_files(paths):
        remaining_ids = [
            resume.id
            for resume in db.query(Resume)
            .filter(Resume.user_id == first_user.id)
            .all()
        ]
        assert remaining_ids == [max(previous_resume_ids)]
        removed_paths.extend(paths)

    monkeypatch.setattr("routers.resumes.remove_objects", remove_previous_files)

    response = client.post(
        "/api/resumes/complete-upload",
        json={
            "path": f"users/{first_user.id}/new.pdf",
            "filename": "new.pdf",
            "size": len(content),
        },
    )

    assert response.status_code == 200
    remaining = db.query(Resume).filter(Resume.user_id == first_user.id).all()
    assert len(remaining) == 1
    assert remaining[0].id == max(previous_resume_ids)
    assert remaining[0].original_filename == "new.pdf"
    assert remaining[0].parsed_data is None
    assert set(removed_paths) == {
        f"users/{first_user.id}/old-one.pdf",
        f"users/{first_user.id}/old-two.pdf",
    }


def test_resume_replacement_logs_database_and_cleanup_errors(
    client_and_users,
    monkeypatch,
    caplog,
):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    monkeypatch.setattr("routers.resumes.download_object", lambda _key: b"%PDF-test")

    def fail_replacement(*_args):
        raise RuntimeError("resume foreign key constraint failed")

    def fail_cleanup(_path):
        raise RuntimeError("Supabase rejected object removal")

    monkeypatch.setattr("routers.resumes._replace_user_resume", fail_replacement)
    monkeypatch.setattr("routers.resumes.remove_object", fail_cleanup)

    response = client.post(
        "/api/resumes/complete-upload",
        json={
            "path": f"users/{first_user.id}/new.pdf",
            "filename": "new.pdf",
            "size": len(b"%PDF-test"),
        },
    )

    assert response.status_code == 503
    assert "resume foreign key constraint failed" in caplog.text
    assert "Supabase rejected object removal" in caplog.text


def test_resume_analysis_uses_gemini_skills_for_profile(client_and_users, monkeypatch):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    db = object_session(first_user)
    resume = Resume(
        user_id=first_user.id,
        original_filename="resume.pdf",
        stored_filename="resume.pdf",
        file_path=f"users/{first_user.id}/resume.pdf",
        status="uploaded",
    )
    db.add(resume)
    db.commit()
    db.refresh(resume)
    structured = StructuredResume(
        full_name="Candidate",
        email="candidate@example.com",
        skills=["React"],
        education=["Computer Science"],
        links=[
            ResumeLinkItem(label="GitHub", url="https://github.com/candidate"),
            ResumeLinkItem(label="LinkedIn", url="https://linkedin.com/in/candidate"),
            ResumeLinkItem(label="Portfolio", url="https://candidate.example.com"),
            ResumeLinkItem(label="Email", url="mailto:candidate@example.com"),
        ],
        github_url="https://github.com/candidate",
        linkedin_url="https://linkedin.com/in/candidate",
        portfolio_url="https://candidate.example.com",
        projects=[
            ProjectItem(
                name="VMWatt",
                links=[
                    "https://github.com/candidate/vmwatt",
                    "javascript://unsafe.example",
                ],
            ),
            ProjectItem(
                name="KeyLog",
                links=["https://keylog-demo.vercel.app"],
            ),
        ],
    )
    strengths = ["Strong React experience", "Clear project ownership"]
    extracted_links = [
        "https://github.com/candidate",
        "https://linkedin.com/in/candidate",
        "https://candidate.example.com",
        "https://example.com/publication",
        "https://github.com/candidate/vmwatt",
        "https://keylog-demo.vercel.app",
    ]
    profile_links = [link.model_dump(mode="json") for link in structured.links]
    profile_extracted_links = [
        "https://github.com/candidate",
        "https://linkedin.com/in/candidate",
        "https://candidate.example.com",
        "https://example.com/publication",
        "mailto:candidate@example.com",
    ]

    class FakeResumeAIEngine:
        def run_pipeline(self, file_path, strict_fail):
            assert strict_fail is True
            return {
                "resume_section": {
                    "char_count": 120,
                    "extracted_links": extracted_links,
                    "profile_links": profile_links,
                    "structured_resume": structured,
                    "skill_groups": [
                        SkillGroupItem(category="Frontend", skills=["React"])
                    ],
                    "normalized_skills": ["React", "TypeScript"],
                },
                "main_section": {
                    "target_role": None,
                    "candidate_name": "Candidate",
                    "missed_in_resume": [],
                    "fix_my_resume": FixMyResumeResult(),
                    "important_features": {
                        "key_strengths": strengths,
                        "suggested_roles": ["Frontend Engineer", "UI Engineer"],
                    },
                },
            }

    monkeypatch.setattr("routers.resumes.download_object", lambda _key: b"%PDF-test")
    monkeypatch.setattr("routers.resumes.ResumeAIEngine", FakeResumeAIEngine)

    response = client.get(f"/api/resumes/{resume.id}/analyze")

    assert response.status_code == 200
    assert response.json()["status"] == "ai_analyzed"
    assert response.json()["analysis"]["skills"] == ["React", "TypeScript"]
    analysis = response.json()["analysis"]
    assert analysis["strengths"] == strengths
    assert analysis["suggested_roles"] == ["Frontend Engineer", "UI Engineer"]
    assert isinstance(analysis["ats_score"], int)
    assert 0 <= analysis["ats_score"] <= 100
    assert analysis["ats_score_breakdown"]
    assert analysis["extracted_links"] == profile_extracted_links
    expected_links = [link.model_dump(mode="json") for link in structured.links]
    assert analysis["links"] == expected_links
    assert analysis["github_url"] == "https://github.com/candidate"
    assert analysis["linkedin_url"] == "https://linkedin.com/in/candidate"
    assert analysis["portfolio_url"] == "https://candidate.example.com"
    assert analysis["projects"][0]["name"] == "VMWatt"
    assert analysis["projects"][0]["links"] == ["https://github.com/candidate/vmwatt"]
    assert analysis["projects"][1]["links"] == ["https://keylog-demo.vercel.app"]
    assert analysis["profile_links"] == profile_links
    assert not {
        "https://github.com/candidate/vmwatt",
        "https://keylog-demo.vercel.app",
    }.intersection(analysis["extracted_links"])
    db.refresh(resume)
    assert resume.parsed_data["strengths"] == strengths
    assert resume.parsed_data["suggested_roles"] == ["Frontend Engineer", "UI Engineer"]
    assert resume.parsed_data["extracted_links"] == profile_extracted_links
    assert resume.parsed_data["links"] == expected_links
    assert resume.parsed_data["github_url"] == "https://github.com/candidate"
    assert resume.parsed_data["linkedin_url"] == "https://linkedin.com/in/candidate"
    assert resume.parsed_data["portfolio_url"] == "https://candidate.example.com"
    assert resume.parsed_data["projects"][0]["links"] == ["https://github.com/candidate/vmwatt"]
    assert resume.parsed_data["profile_links"] == profile_links

    saved_response = client.get(f"/api/resumes/{resume.id}/analysis")
    assert saved_response.status_code == 200
    assert saved_response.json()["analysis"]["strengths"] == strengths
    assert saved_response.json()["analysis"]["suggested_roles"] == [
        "Frontend Engineer",
        "UI Engineer",
    ]
    assert saved_response.json()["analysis"]["ats_score"] == analysis["ats_score"]
    assert saved_response.json()["analysis"]["extracted_links"] == profile_extracted_links

    save_response = client.post(f"/api/resumes/{resume.id}/save-skills")

    assert save_response.status_code == 200
    assert save_response.json()["added_skills"] == ["React", "TypeScript"]
    assert {skill.name for skill in first_user.skills} == {"React", "TypeScript"}


def test_legacy_saved_resume_analysis_includes_fallback_ats_score(client_and_users):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    db = object_session(first_user)
    resume = Resume(
        user_id=first_user.id,
        original_filename="legacy-resume.pdf",
        stored_filename="legacy-resume.pdf",
        file_path=f"users/{first_user.id}/legacy-resume.pdf",
        status="ai_analyzed",
        parsed_data={
            "skills": ["Python", "SQL"],
            "experience": [{"role": "Data Analyst"}],
            "education": ["Statistics"],
            "projects": [{"name": "Forecasting"}],
            "certifications": [],
            "email": "candidate@example.com",
            "phone": None,
        },
    )
    db.add(resume)
    db.commit()
    db.refresh(resume)

    response = client.get(f"/api/resumes/{resume.id}/analysis")

    assert response.status_code == 200
    assert response.json()["analysis"]["ats_score"] == 33
    assert response.json()["analysis"]["ats_score_breakdown"]
    db.refresh(resume)
    assert "ats_score" not in resume.parsed_data


def test_gemini_failure_does_not_fall_back_to_keyword_analysis(client_and_users, monkeypatch):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    db = object_session(first_user)
    resume = Resume(
        user_id=first_user.id,
        original_filename="resume.pdf",
        stored_filename="resume.pdf",
        file_path=f"users/{first_user.id}/resume.pdf",
        status="uploaded",
    )
    db.add(resume)
    db.commit()
    db.refresh(resume)

    class FailingResumeAIEngine:
        def run_pipeline(self, **_kwargs):
            raise RuntimeError("model unavailable")

    monkeypatch.setattr("routers.resumes.download_object", lambda _key: b"%PDF-test")
    monkeypatch.setattr("routers.resumes.ResumeAIEngine", FailingResumeAIEngine)

    response = client.get(f"/api/resumes/{resume.id}/analyze")

    assert response.status_code == 503
    db.refresh(resume)
    assert resume.status == "uploaded"
    assert resume.parsed_data is None


def test_fix_my_resume_endpoint_requires_strict_gemini_pipeline(client_and_users, monkeypatch):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))
    db = object_session(first_user)
    resume = Resume(
        user_id=first_user.id,
        original_filename="resume.pdf",
        stored_filename="resume.pdf",
        file_path=f"users/{first_user.id}/resume.pdf",
        status="uploaded",
    )
    db.add(resume)
    db.commit()
    db.refresh(resume)

    class FakeResumeAIEngine:
        def run_pipeline(self, **kwargs):
            assert kwargs["strict_fail"] is True
            return {
                "resume_section": {
                    "char_count": 120,
                    "extracted_links": [],
                    "structured_resume": StructuredResume(),
                },
                "main_section": {
                    "target_role": None,
                    "candidate_name": "Candidate",
                    "missed_in_resume": [],
                    "fix_my_resume": FixMyResumeResult(),
                    "important_features": {
                        "key_strengths": [],
                        "suggested_roles": ["Backend Engineer"],
                    },
                },
            }

    monkeypatch.setattr("routers.ai_resume.download_object", lambda _key: b"%PDF-test")
    monkeypatch.setattr("routers.ai_resume.ResumeAIEngine", FakeResumeAIEngine)

    response = client.post(f"/api/ai-resume/{resume.id}/analyze")

    assert response.status_code == 200
    assert response.json()["status"] == "ai_analyzed"
    assert response.json()["ai_analysis"]["suggested_roles"] == ["Backend Engineer"]
    db.refresh(resume)
    assert resume.parsed_data["suggested_roles"] == ["Backend Engineer"]


def test_signed_upload_completion_rejects_another_users_path(client_and_users):
    client, first_user, second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))

    response = client.post(
        "/api/resumes/complete-upload",
        json={
            "path": f"users/{second_user.id}/resume.pdf",
            "filename": "resume.pdf",
            "size": 9,
        },
    )

    assert response.status_code == 404


def test_google_login_sets_http_only_session_cookie(client_and_users, monkeypatch):
    client, first_user, _second_user = client_and_users
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-google-client")
    monkeypatch.setattr(
        "routers.users.id_token.verify_oauth2_token",
        lambda *_args, **_kwargs: {
            "email": first_user.email,
            "email_verified": True,
            "name": first_user.full_name,
        },
    )

    response = client.post("/api/users/google", json={"id_token": "google-test-token"})

    assert response.status_code == 200
    assert response.json()["user"]["id"] == first_user.id
    assert "careerpath_session=" in response.headers["set-cookie"]
    assert "httponly" in response.headers["set-cookie"].lower()


def test_logout_clears_session_cookie(client_and_users):
    client, first_user, _second_user = client_and_users
    client.cookies.set("careerpath_session", create_access_token(first_user.id))

    response = client.post("/api/users/logout")

    assert response.status_code == 200
    assert "max-age=0" in response.headers["set-cookie"].lower()
