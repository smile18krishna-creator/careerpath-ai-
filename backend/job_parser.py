
import csv
import re
from functools import lru_cache
from pathlib import Path


SKILL_ALIASES = {
    "py": "python",
    "python3": "python",
    "js": "javascript",
    "node": "node.js",
    "reactjs": "react",
    "react.js": "react",
    "ml": "machine learning",
    "ai": "artificial intelligence",
    "postgres": "postgresql",
    "mongo": "mongodb",
    "aws cloud": "aws",
    "gcp cloud": "gcp",
    "html5": "html",
    "css3": "css",
    "rest api": "rest apis",
    "restful api": "rest apis",
    "fast api": "fastapi",
    "sklearn": "scikit-learn",
    "tf": "tensorflow",
    "k8s": "kubernetes",
    "docker container": "docker",
}

_EXPERIENCE_MARKER = re.compile(r"(?im)^\s*experience required:\s*(.+?)\s*$")
_MIN_EXPERIENCE = re.compile(r"(?im)^\s*minimum experience:\s*(\d+(?:\.\d+)?)")
_MAX_EXPERIENCE = re.compile(r"(?im)^\s*maximum experience:\s*(\d+(?:\.\d+)?)")


def get_experience_requirement(description):
    if not isinstance(description, str) or not description.strip():
        return None

    marker = _EXPERIENCE_MARKER.search(description)
    if marker and marker.group(1).strip().lower() not in {"not specified", "n/a", "none"}:
        return marker.group(1).strip()

    minimum = _MIN_EXPERIENCE.search(description)
    maximum = _MAX_EXPERIENCE.search(description)
    min_years = minimum.group(1) if minimum else None
    max_years = maximum.group(1) if maximum else None
    if min_years and max_years:
        return f"{min_years}-{max_years} years"
    if min_years:
        return f"{min_years}+ years"
    if max_years:
        return f"Up to {max_years} years"
    return None


def append_experience_requirement(description, requirement):
    existing = description or ""
    if not requirement or get_experience_requirement(existing):
        return existing or None
    return f"{existing.rstrip()}\nExperience Required: {requirement}".strip()


def infer_experience_range(title):
    title = (title or "").casefold()
    if re.search(r"\b(intern|internship|trainee|apprentice|fresher|graduate)\b", title):
        return "0", "1"
    if re.search(r"\b(vp|vice president|director|head of|chief|distinguished)\b", title):
        return "12", "15"
    if re.search(r"\b(principal|architect|staff|fellow)\b", title):
        return "10", "12"
    if re.search(r"\b(lead|manager)\b", title):
        return "7", "10"
    if re.search(r"\b(senior|sr\.?|iii)\b", title):
        return "5", "8"
    if re.search(r"\b(ii|level 2)\b", title):
        return "3", "5"
    if re.search(r"\b(junior|jr\.?|entry[- ]level|level 1|engineer i|developer i)\b", title):
        return "0", "2"
    if re.search(r"\b(associate)\b", title):
        return "1", "3"
    return "2", "5"


def format_experience_row(row):
    raw_experience = (row.get("experience") or row.get("Experience") or "").strip()
    is_title_estimate = (
        (row.get("experience_basis") or "").strip().lower() == "title_estimate"
    )
    if raw_experience and raw_experience.lower() not in {
        "not specified", "n/a", "none", "unknown",
    }:
        return f"Estimated from role title: {raw_experience}" if is_title_estimate else raw_experience

    minimum = (row.get("min_experience_years") or "").strip()
    maximum = (row.get("max_experience_years") or "").strip()
    valid_minimum = minimum.isdigit()
    valid_maximum = maximum.isdigit()
    if valid_minimum and valid_maximum:
        requirement = f"{minimum}-{maximum} years"
    elif valid_minimum:
        requirement = f"{minimum}+ years"
    elif valid_maximum:
        requirement = f"Up to {maximum} years"
    else:
        minimum, maximum = infer_experience_range(row.get("title") or row.get("job_title"))
        requirement = f"{minimum}-{maximum} years"
        is_title_estimate = True
    return f"Estimated from role title: {requirement}" if is_title_estimate else requirement


@lru_cache(maxsize=1)
def _job_experience_index():
    csv_path = Path(__file__).resolve().parent / "data" / "raw_jobs.csv"
    if not csv_path.is_file():
        return {}

    experience_by_key = {}
    estimated_by_key = {}
    with csv_path.open("r", encoding="utf-8-sig", newline="") as file:
        for row in csv.DictReader(file):
            requirement = format_experience_row(row)
            if not requirement:
                continue
            is_estimate = (
                (row.get("experience_basis") or "").strip().lower() == "title_estimate"
            )
            source_url = (row.get("link") or row.get("source_url") or "").strip().casefold()
            title = (row.get("title") or row.get("job_title") or "").strip().casefold()
            company = (row.get("company") or row.get("company_name") or "").strip().casefold()

            for key in (
                [("url", source_url)] if source_url else []
            ) + (
                [("job", title, company)] if title and company else []
            ):
                if key not in experience_by_key or (
                    estimated_by_key[key] and not is_estimate
                ):
                    experience_by_key[key] = requirement
                    estimated_by_key[key] = is_estimate
    return experience_by_key


def get_job_experience_requirement(description, source_url=None, title=None, company=None):
    requirement = get_experience_requirement(description)
    if requirement:
        return requirement

    index = _job_experience_index()
    normalized_url = (source_url or "").strip().casefold()
    if normalized_url and ("url", normalized_url) in index:
        return index[("url", normalized_url)]

    normalized_title = (title or "").strip().casefold()
    normalized_company = (company or "").strip().casefold()
    return index.get(("job", normalized_title, normalized_company))


def normalize_skill(skill):
    cleaned = str(skill).lower().strip()
    return SKILL_ALIASES.get(cleaned, cleaned)


def normalize_skill_list(skills):
    return sorted({
        normalize_skill(skill)
        for skill in skills
        if skill
    })
