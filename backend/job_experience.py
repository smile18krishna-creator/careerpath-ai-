import math
import re
from collections.abc import Mapping


EXPERIENCE_LEVELS = {
    "Entry Level": (0, 2),
    "Mid-Level": (2, 5),
    "Senior Level": (5, 8),
    "Lead/Principal": (8, None),
    "Unknown": (None, None),
}

_NUMBER_PATTERN = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*(?:years?|yrs?)?\s*$", re.IGNORECASE)
_TITLE_LEVEL_PATTERNS = (
    ("Lead/Principal", re.compile(
        r"\b(?:lead|principal|director|vice president|vp|chief|head of)\b",
        re.IGNORECASE,
    )),
    ("Senior Level", re.compile(r"\b(?:senior|sr\.?)\b", re.IGNORECASE)),
    ("Mid-Level", re.compile(r"\b(?:mid[- ]level|intermediate)\b", re.IGNORECASE)),
    ("Entry Level", re.compile(
        r"\b(?:intern(?:ship)?|fresher|junior|jr\.?|entry[- ]level|graduate|trainee|apprentice|new grad)\b",
        re.IGNORECASE,
    )),
)


def _parse_years(value):
    if value is None:
        return None
    match = _NUMBER_PATTERN.fullmatch(str(value))
    if not match:
        return None
    years = float(match.group(1))
    if not math.isfinite(years) or years < 0:
        return None
    return int(years) if years.is_integer() else years


def _level_for_minimum(minimum):
    if minimum < 2:
        return "Entry Level"
    if minimum < 5:
        return "Mid-Level"
    if minimum < 8:
        return "Senior Level"
    return "Lead/Principal"


def classify_job_experience(job: Mapping) -> dict:
    """Prefer source experience values; infer only from clear seniority title markers."""
    minimum = _parse_years(job.get("min_experience_years"))
    maximum = _parse_years(job.get("max_experience_years"))

    if minimum is not None:
        if maximum is not None and maximum < minimum:
            raise ValueError("Maximum experience cannot be less than minimum experience.")
        return {
            "experience_min_years": minimum,
            "experience_max_years": maximum,
            "experience_level": _level_for_minimum(minimum),
        }

    existing_level = str(job.get("experience_level") or "").strip()
    existing_minimum = _parse_years(job.get("experience_min_years"))
    existing_maximum = _parse_years(job.get("experience_max_years"))
    if existing_level in EXPERIENCE_LEVELS and existing_level != "Unknown":
        return {
            "experience_min_years": existing_minimum,
            "experience_max_years": existing_maximum,
            "experience_level": existing_level,
        }

    title = str(job.get("title") or "")
    for level, pattern in _TITLE_LEVEL_PATTERNS:
        if pattern.search(title):
            inferred_minimum, inferred_maximum = EXPERIENCE_LEVELS[level]
            return {
                "experience_min_years": inferred_minimum,
                "experience_max_years": inferred_maximum,
                "experience_level": level,
            }

    return {
        "experience_min_years": None,
        "experience_max_years": maximum,
        "experience_level": "Unknown",
    }
