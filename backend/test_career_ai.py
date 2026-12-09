from types import SimpleNamespace

import pytest
from google.genai import errors
from pydantic import BaseModel

from career_ai import (
    FixMyResumeResult,
    ProjectItem,
    ResumeAIEngine,
    ResumeAnalysisResult,
    ResumeLinkItem,
    StructuredResume,
    calculate_fallback_ats_score,
)


class StructuredResult(BaseModel):
    value: str


class FakeModels:
    def __init__(self, responses):
        self.responses = responses
        self.calls = []

    def generate_content(self, model, **_kwargs):
        self.calls.append(model)
        result = self.responses[model].pop(0)
        if isinstance(result, Exception):
            raise result
        return result


def _engine(responses):
    engine = object.__new__(ResumeAIEngine)
    engine.model = "gemini-3.5-flash"
    engine.fallback_models = ["gemini-3.6-flash", "gemini-3.8-flash"]
    models = FakeModels(responses)
    engine.client = SimpleNamespace(models=models)
    return engine, models


def _server_error():
    return errors.ServerError(503, {"error": {"message": "temporarily unavailable"}})


def test_retries_server_errors_three_times_before_succeeding(monkeypatch):
    engine, models = _engine({
        "gemini-3.5-flash": [
            _server_error(),
            _server_error(),
            SimpleNamespace(text='{"value":"ok"}'),
        ],
    })
    delays = []
    monkeypatch.setattr("career_ai.time.sleep", delays.append)

    result = engine._generate_structured(
        prompt="test",
        schema=StructuredResult,
        temperature=0,
        error_context="testing",
    )

    assert result.value == "ok"
    assert models.calls == ["gemini-3.5-flash"] * 3
    assert delays == [0.5, 1.0]


def test_falls_back_to_next_model_after_three_server_errors(monkeypatch):
    engine, models = _engine({
        "gemini-3.5-flash": [_server_error(), _server_error(), _server_error()],
        "gemini-3.6-flash": [SimpleNamespace(text='{"value":"fallback"}')],
    })
    delays = []
    monkeypatch.setattr("career_ai.time.sleep", delays.append)

    result = engine._generate_structured(
        prompt="test",
        schema=StructuredResult,
        temperature=0,
        error_context="testing",
    )

    assert result.value == "fallback"
    assert models.calls == [
        "gemini-3.5-flash",
        "gemini-3.5-flash",
        "gemini-3.5-flash",
        "gemini-3.6-flash",
    ]
    assert delays == [0.5, 1.0]


def test_not_found_model_moves_directly_to_fallback(monkeypatch):
    engine, models = _engine({
        "gemini-3.5-flash": [
            errors.ClientError(404, {"error": {"message": "model not found"}}),
        ],
        "gemini-3.6-flash": [SimpleNamespace(text='{"value":"fallback"}')],
    })
    monkeypatch.setattr("career_ai.time.sleep", lambda _delay: pytest.fail("unexpected retry"))

    result = engine._generate_structured(
        prompt="test",
        schema=StructuredResult,
        temperature=0,
        error_context="testing",
    )

    assert result.value == "fallback"
    assert models.calls == ["gemini-3.5-flash", "gemini-3.6-flash"]


def test_non_retryable_client_error_fails_immediately(monkeypatch):
    engine, models = _engine({
        "gemini-3.5-flash": [
            errors.ClientError(400, {"error": {"message": "invalid request"}}),
        ],
    })
    monkeypatch.setattr("career_ai.time.sleep", lambda _delay: pytest.fail("unexpected retry"))

    with pytest.raises(RuntimeError, match="Client error \\(400\\)"):
        engine._generate_structured(
            prompt="test",
            schema=StructuredResult,
            temperature=0,
            error_context="testing",
        )

    assert models.calls == ["gemini-3.5-flash"]


def test_fix_my_resume_propagates_gemini_failure_by_default():
    engine = object.__new__(ResumeAIEngine)

    def fail_generation(**_kwargs):
        raise RuntimeError("Gemini unavailable")

    engine._generate_structured = fail_generation

    with pytest.raises(RuntimeError, match="Gemini unavailable"):
        engine.fix_my_resume(StructuredResume())


def test_ats_score_schema_and_fallback_for_legacy_resume_data():
    result = ResumeAnalysisResult(
        ats_score=82,
        ats_score_breakdown=["Clear skills section"],
    )
    assert result.ats_score == 82
    assert result.ats_score_breakdown == ["Clear skills section"]

    score, breakdown = calculate_fallback_ats_score({
        "skills": ["Python", "SQL", "Python"],
        "experience": [{"role": "Analyst"}],
        "education": ["Statistics"],
        "projects": [{"name": "Forecasting"}],
        "email": "candidate@example.com",
    })
    assert score == 33
    assert any("distinct skills" in item for item in breakdown)
    assert any("phone number" in item for item in breakdown)


def test_pipeline_separates_project_links_from_profile_links(monkeypatch):
    profile_github = "https://github.com/candidate"
    linkedin = "https://linkedin.com/in/candidate"
    portfolio = "https://candidate.dev"
    vmwatt_repo = "https://github.com/candidate/vmwatt"
    keylog_demo = "https://keylog-demo.vercel.app"
    cypics_repo = "https://github.com/candidate/cypics"
    detected_links = [
        profile_github,
        linkedin,
        portfolio,
        vmwatt_repo,
        keylog_demo,
        cypics_repo,
    ]
    structured = StructuredResume(
        email="candidate@example.com",
        github_url=profile_github,
        linkedin_url=linkedin,
        portfolio_url=portfolio,
        links=[
            ResumeLinkItem(label="GitHub", url=profile_github),
            ResumeLinkItem(label="LinkedIn", url=linkedin),
            ResumeLinkItem(label="Portfolio", url=portfolio),
            ResumeLinkItem(label="GitHub", url=vmwatt_repo),
            ResumeLinkItem(label="Live Demo", url=keylog_demo),
            ResumeLinkItem(label="GitHub", url=cypics_repo),
        ],
        projects=[
            ProjectItem(name="VMWatt"),
            ProjectItem(name="KeyLog"),
            ProjectItem(name="Cypics"),
        ],
    )
    resume_text = "\n".join([
        f"GitHub Profile: {profile_github}",
        f"LinkedIn: {linkedin}",
        f"Portfolio: {portfolio}",
        "VMWatt GitHub: " + vmwatt_repo,
        "KeyLog Live Demo: " + keylog_demo,
        "Cypics GitHub: " + cypics_repo,
    ])
    engine = object.__new__(ResumeAIEngine)
    monkeypatch.setattr(engine, "_generate_structured", lambda **_kwargs: structured)
    monkeypatch.setattr(
        "career_ai.extract_resume_content",
        lambda _path: (resume_text, detected_links),
    )
    monkeypatch.setattr(
        engine,
        "analyze_resume",
        lambda _resume: SimpleNamespace(
            missing_information=[],
            strengths=[],
            suggested_role_categories=["Frontend Engineer", "UI Engineer"],
            normalized_skills=["Python"],
            skill_groups=[],
        ),
    )
    monkeypatch.setattr(
        engine,
        "fix_my_resume",
        lambda *_args, **_kwargs: FixMyResumeResult(),
    )

    result = engine.run_pipeline("resume.pdf")

    projects = result["resume_section"]["structured_resume"].projects
    assert {project.name: project.links for project in projects} == {
        "VMWatt": [vmwatt_repo],
        "KeyLog": [keylog_demo],
        "Cypics": [cypics_repo],
    }
    profile_links = result["resume_section"]["profile_links"]
    assert {link["label"] for link in profile_links} == {
        "GitHub Profile",
        "LinkedIn",
        "Portfolio",
        "Email",
    }
    assert {link["url"] for link in profile_links} == {
        profile_github,
        linkedin,
        portfolio,
        "mailto:candidate@example.com",
    }
    assert result["main_section"]["important_features"]["suggested_roles"] == [
        "Frontend Engineer",
        "UI Engineer",
    ]
    assert 0 <= result["ats_score"] <= 100
    assert result["ats_score_breakdown"]
    assert set(result["resume_section"]["extracted_links"]) == {
        link["url"] for link in profile_links
    }
