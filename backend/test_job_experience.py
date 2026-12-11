import pytest
from sqlalchemy import Float, String

from job_experience import classify_job_experience
from models import Job


def test_job_experience_columns_have_nullable_database_types():
    columns = Job.__table__.c

    assert isinstance(columns.experience_min_years.type, Float)
    assert columns.experience_min_years.nullable
    assert isinstance(columns.experience_max_years.type, Float)
    assert columns.experience_max_years.nullable
    assert isinstance(columns.experience_level.type, String)
    assert columns.experience_level.nullable


@pytest.mark.parametrize(
    ("minimum", "maximum", "expected_level"),
    [
        ("0", "2", "Entry Level"),
        ("2", "5", "Mid-Level"),
        ("5", "8", "Senior Level"),
        ("8", "12", "Lead/Principal"),
        ("7", "9", "Senior Level"),
    ],
)
def test_explicit_experience_uses_minimum_requirement(minimum, maximum, expected_level):
    result = classify_job_experience({
        "title": "Principal Engineer",
        "min_experience_years": minimum,
        "max_experience_years": maximum,
    })

    assert result == {
        "experience_min_years": float(minimum) if "." in minimum else int(minimum),
        "experience_max_years": float(maximum) if "." in maximum else int(maximum),
        "experience_level": expected_level,
    }


@pytest.mark.parametrize(
    ("title", "expected_level", "minimum", "maximum"),
    [
        ("Backend Developer Intern", "Entry Level", 0, 2),
        ("Mid-Level Data Engineer", "Mid-Level", 2, 5),
        ("Senior Software Engineer", "Senior Level", 5, 8),
        ("Associate Principal Engineer", "Lead/Principal", 8, None),
        ("Software Engineer", "Unknown", None, None),
    ],
)
def test_title_inference_is_limited_to_clear_seniority_markers(
    title,
    expected_level,
    minimum,
    maximum,
):
    result = classify_job_experience({
        "title": title,
        "min_experience_years": "Not Specified",
        "max_experience_years": "Not Specified",
    })

    assert result == {
        "experience_min_years": minimum,
        "experience_max_years": maximum,
        "experience_level": expected_level,
    }


def test_invalid_explicit_range_fails_instead_of_silently_reclassifying():
    with pytest.raises(ValueError, match="Maximum experience"):
        classify_job_experience({
            "title": "Software Engineer",
            "min_experience_years": "5",
            "max_experience_years": "3",
        })


def test_existing_inferred_classification_is_idempotent():
    row = {
        "title": "Backend Developer Intern",
        "min_experience_years": "Not Specified",
        "max_experience_years": "Not Specified",
        "experience_min_years": "0",
        "experience_max_years": "2",
        "experience_level": "Entry Level",
    }

    assert classify_job_experience(row) == {
        "experience_min_years": 0,
        "experience_max_years": 2,
        "experience_level": "Entry Level",
    }
