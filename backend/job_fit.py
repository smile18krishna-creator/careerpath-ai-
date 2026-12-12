from datetime import datetime
import re

from job_parser import normalize_skill_list


WEIGHTS = {
    "required_skills_match_score": 50,
    "semantic_role_fit_score": 30,
    "experience_project_relevance_score": 20,
}

_WORD = re.compile(r"[a-z0-9+#.]+", re.IGNORECASE)
_YEAR_RANGE = re.compile(
    r"\b(\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?)\s*(?:years?|yrs?)?\b",
    re.IGNORECASE,
)
_STOP_WORDS = {
    "and", "for", "the", "with", "from", "this", "that", "role", "job",
    "years", "year", "yrs", "yr", "experience", "required", "skills", "skill",
    "you", "your", "our", "will", "are", "who", "what", "about", "work",
}


def _tokens(value):
    if not isinstance(value, str):
        return set()
    return {
        token.lower()
        for token in _WORD.findall(value)
        if len(token) > 2 and token.lower() not in _STOP_WORDS
    }


def _strings(value):
    if isinstance(value, str):
        return [value] if value.strip() else []
    if not isinstance(value, list):
        return []
    return [
        item if isinstance(item, str) else
        item.get("name") or item.get("skill_name") or ""
        for item in value
        if isinstance(item, str) or isinstance(item, dict)
    ]


def _duration_years(duration):
    if not isinstance(duration, str):
        return None
    year_ranges = re.findall(
        r"\b(19\d{2}|20\d{2})\s*(?:-|–|—|to)\s*(19\d{2}|20\d{2}|present|current)\b",
        duration,
        re.I,
    )
    if year_ranges:
        current_year = datetime.now().year
        total = 0
        for start, end in year_ranges:
            end_year = current_year if end.lower() in {"present", "current"} else int(end)
            total += max(0, end_year - int(start))
        return total if total else None
    explicit = re.search(r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)", duration, re.I)
    return float(explicit.group(1)) if explicit else None


def _required_years(requirement):
    if not isinstance(requirement, str):
        return None
    normalized = requirement.lower()
    if any(value in normalized for value in ("not specified", "n/a", "none", "up to")):
        return None
    year_range = _YEAR_RANGE.search(requirement)
    if year_range:
        return (float(year_range.group(1)) + float(year_range.group(2))) / 2
    explicit = re.search(r"(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)", requirement, re.I)
    return float(explicit.group(1)) if explicit else None


def _candidate_years(structured, experience_items):
    for key in ("experience_years", "years_of_experience", "total_experience_years"):
        value = structured.get(key)
        if isinstance(value, (int, float)) and value >= 0:
            return float(value), True
        if isinstance(value, str):
            explicit = re.search(r"\d+(?:\.\d+)?", value)
            if explicit:
                return float(explicit.group()), True

    durations = [
        years for years in (_duration_years(item.get("duration")) for item in experience_items)
        if years is not None
    ]
    return (sum(durations), True) if durations else (0.0, False)


def _project_score(projects, target_tokens):
    projects_with_evidence = []
    relevance_scores = []
    for project in projects:
        project_text = " ".join(
            str(value)
            for value in (
                project.get("name", ""),
                project.get("title", ""),
                project.get("description", ""),
                *_strings(project.get("technologies", [])),
            )
        )
        project_tokens = _tokens(project_text)
        if not project_tokens:
            continue
        projects_with_evidence.append(project)
        relevance_scores.append(
            len(project_tokens & target_tokens) / len(target_tokens) * 100
            if target_tokens else 0
        )

    if not projects_with_evidence:
        return 0
    count_score = min(len(projects_with_evidence), 3) / 3 * 100
    relevance_score = sum(relevance_scores) / len(relevance_scores)
    return round(count_score * 0.4 + relevance_score * 0.6)


def _candidate_profile_text(resume_data, structured, experience_items, projects, matched_skills):
    ai_analysis = resume_data.get("ai_analysis")
    ai_analysis = ai_analysis if isinstance(ai_analysis, dict) else {}
    values = [
        resume_data.get("summary", ""),
        resume_data.get("headline", ""),
        resume_data.get("professional_title", ""),
        structured.get("summary", ""),
        structured.get("headline", ""),
        structured.get("professional_title", ""),
        *_strings(resume_data.get("skills")),
        *_strings(resume_data.get("normalized_skills")),
        *_strings(structured.get("skills")),
        *_strings(matched_skills),
        *_strings(resume_data.get("suggested_roles")),
        *_strings(resume_data.get("target_roles")),
        *_strings(resume_data.get("suggested_role_categories")),
        *_strings(ai_analysis.get("suggested_roles")),
        *_strings(ai_analysis.get("suggested_role_categories")),
    ]
    for experience in experience_items:
        values.extend([
            experience.get("role", ""),
            experience.get("title", ""),
            *_strings(experience.get("responsibilities", [])),
            *_strings(experience.get("achievements", [])),
            *_strings(experience.get("highlights", [])),
        ])
    for project in projects:
        values.extend([
            project.get("name", ""),
            project.get("title", ""),
            project.get("description", ""),
            *_strings(project.get("technologies", [])),
        ])
    return " ".join(value for value in values if isinstance(value, str))


def calculate_job_fit(
    resume_data,
    title,
    description,
    required_skills,
    matched_skills,
    experience_requirement,
    role=None,
):
    resume_data = resume_data if isinstance(resume_data, dict) else {}
    ai_analysis = resume_data.get("ai_analysis")
    ai_analysis = ai_analysis if isinstance(ai_analysis, dict) else {}
    structured = ai_analysis.get("structured_resume")
    structured = structured if isinstance(structured, dict) else resume_data

    raw_experience = structured.get("experience", [])
    experience_items = [
        item for item in raw_experience if isinstance(item, dict)
    ] if isinstance(raw_experience, list) else []
    raw_projects = structured.get("projects", [])
    projects = [
        item for item in raw_projects if isinstance(item, dict)
    ] if isinstance(raw_projects, list) else []

    normalized_required_skills = normalize_skill_list(required_skills)
    normalized_matched_skills = normalize_skill_list(matched_skills)
    skills_score = (
        round(len(set(normalized_matched_skills) & set(normalized_required_skills))
              / len(set(normalized_required_skills)) * 100)
        if normalized_required_skills else 0
    )

    target_text = " ".join(
        value for value in (title, role, description)
        if isinstance(value, str)
    )
    target_tokens = _tokens(target_text)
    candidate_text = _candidate_profile_text(
        resume_data, structured, experience_items, projects, normalized_matched_skills,
    )
    candidate_tokens = _tokens(candidate_text)
    role_score = None
    if target_tokens and candidate_tokens:
        role_score = round(len(target_tokens & candidate_tokens) / len(target_tokens) * 100)

    required_years = _required_years(experience_requirement)
    candidate_years, has_experience_data = _candidate_years(structured, experience_items)
    project_score = _project_score(projects, target_tokens)
    has_project_data = any(
        _tokens(" ".join([
            str(project.get("name", "")),
            str(project.get("title", "")),
            str(project.get("description", "")),
            *_strings(project.get("technologies", [])),
        ]))
        for project in projects
    )
    experience_score = None
    if required_years is not None:
        if has_experience_data or has_project_data:
            years_score = (
                min(100, candidate_years / required_years * 100)
                if required_years > 0 else 100
            )
            experience_score = round(years_score * 0.7 + project_score * 0.3)
    elif has_experience_data and has_project_data:
        years_score = min(100, candidate_years / 3 * 100)
        experience_score = round((years_score + project_score) / 2)
    elif has_experience_data:
        experience_score = round(min(100, candidate_years / 3 * 100))
    elif has_project_data:
        experience_score = project_score

    ats_score = None
    if role_score is not None and experience_score is not None:
        ats_score = round(
            0.50 * skills_score
            + 0.30 * role_score
            + 0.20 * experience_score
        )
    basis = "Weighted ATS score uses all three dimensions: skills, role keywords, and experience/project evidence (50/30/20)."
    if (
        required_years is not None
        and isinstance(experience_requirement, str)
        and experience_requirement.lower().startswith("estimated from role title:")
    ):
        basis += " Job experience range is estimated from the role title."

    return {
        "skills_score": skills_score,
        "required_skills_match_score": skills_score,
        "role_score": role_score,
        "semantic_score": role_score,
        "semantic_role_fit_score": role_score,
        "experience_score": experience_score,
        "experience_project_relevance_score": experience_score,
        "ats_score": ats_score,
        "score_basis": basis,
        "experience_requirement": experience_requirement,
    }
