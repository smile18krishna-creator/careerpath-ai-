from job_fit import calculate_job_fit
from job_parser import (
    append_experience_requirement,
    format_experience_row,
    get_experience_requirement,
    get_job_experience_requirement,
    infer_experience_range,
)
from models import Job
from schemas import JobResponse


def test_experience_requirement_reads_importer_and_legacy_metadata():
    assert get_experience_requirement("Experience Required: 3-5 years") == "3-5 years"
    assert get_experience_requirement(
        "Minimum Experience: 2 years\nMaximum Experience: 4 years"
    ) == "2-4 years"
    assert get_experience_requirement("No structured experience details") is None
    assert format_experience_row({
        "min_experience_years": "3",
        "max_experience_years": "5",
    }) == "3-5 years"
    assert format_experience_row({
        "title": "Senior Software Engineer",
        "min_experience_years": "Not Specified",
        "max_experience_years": "Not Specified",
        "experience_basis": "title_estimate",
    }) == "Estimated from role title: 5-8 years"
    assert infer_experience_range("Software Engineer Intern") == ("0", "1")
    assert infer_experience_range("VP DevOps Engineer") == ("12", "15")
    assert get_job_experience_requirement(
        "",
        "https://in.indeed.com/viewjob?jk=e659e2bc1b97a795",
    ) == "7-9 years"


def test_experience_metadata_is_added_without_overwriting_existing_description():
    description = append_experience_requirement("Role details", "2+ years")

    assert description == "Role details\nExperience Required: 2+ years"
    assert append_experience_requirement(description, "4+ years") == description


def test_job_response_exposes_experience_requirement_without_database_column():
    response = JobResponse.model_validate(Job(
        id=1,
        title="Backend Engineer",
        company="Example Co",
        description="Role details\nExperience Required: 3+ years",
    ))

    assert response.experience_requirement == "3+ years"
    csv_backed_response = JobResponse.model_validate(Job(
        id=2,
        title="FLEXCUBE Developer",
        company="Ashra Technology",
        source_url="https://in.indeed.com/viewjob?jk=43a0f78dcc90b662",
    ))
    assert csv_backed_response.experience_requirement == "Estimated from role title: 2-5 years"


def test_job_ats_score_uses_only_available_dimensions_and_normalizes_weights():
    result = calculate_job_fit(
        {
            "skills": ["Python"],
            "suggested_roles": ["Data Analyst"],
            "ai_analysis": {
                "structured_resume": {
                    "summary": "Python data analyst",
                    "experience": [],
                    "projects": [{"name": "Forecast", "technologies": ["Python"]}],
                },
            },
        },
        "Data Analyst",
        "Analyze data",
        ["python", "sql"],
        ["python"],
        None,
    )

    assert result["required_skills_match_score"] == 50
    assert result["semantic_role_fit_score"] is not None
    assert result["experience_project_relevance_score"] == 50
    assert result["ats_score"] == 58
    assert "all three" in result["score_basis"]


def test_skill_overlap_alone_is_not_mislabeled_as_an_ats_score():
    result = calculate_job_fit(
        {},
        "Software Engineer",
        "",
        ["python"],
        ["python"],
        None,
    )

    assert result["required_skills_match_score"] == 100
    assert result["semantic_role_fit_score"] is None
    assert result["experience_project_relevance_score"] is None
    assert result["ats_score"] is None


def test_missing_experience_dimension_does_not_inflate_weighted_ats_score():
    result = calculate_job_fit(
        {
            "ai_analysis": {
                "structured_resume": {
                    "summary": "Software Engineer with Python",
                    "experience": [],
                    "projects": [],
                },
            },
        },
        "Software Engineer",
        "",
        ["python"],
        ["python"],
        "Estimated from role title: 2-5 years",
    )

    assert result["required_skills_match_score"] == 100
    assert result["semantic_role_fit_score"] == 100
    assert result["experience_project_relevance_score"] is None
    assert result["ats_score"] is None


def test_title_estimated_experience_requirement_affects_score_with_clear_basis():
    result = calculate_job_fit(
        {
            "ai_analysis": {
                "structured_resume": {
                    "summary": "Software Engineer with Python",
                    "experience": [{
                        "role": "Software Engineer",
                        "duration": "2 years",
                        "responsibilities": [],
                    }],
                    "projects": [],
                },
            },
        },
        "Software Engineer",
        "",
        ["python"],
        ["python"],
        "Estimated from role title: 5-8 years",
    )

    assert result["experience_project_relevance_score"] == 40
    assert result["ats_score"] == 88
    assert "estimated from the role title" in result["score_basis"]
