from datetime import datetime
import re

from job_parser import normalize_skill_list


WEIGHTS = {
    "required_skills_match_score": 50,
    "semantic_role_fit_score": 30,
    "experience_project_relevance_score": 20,
}

_WORD = re.compile(r"[a-z0-9+#.]+", re.IGNORECASE)
_STOP_WORDS = {
    "and", "for", "the", "with", "from", "this", "that", "role", "job",
    "years", "year", "experience", "required", "skills", "skill",
}


def _tokens(value):
    if not isinstance(value, str):
        return set()
    return {
        token.lower()
        for token in _WORD.findall(value)
        if len(token) > 2 and token.lower() not in _STOP_WORDS
    }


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
    explicit = re.search(r"(\d+(?:\.\d+)?)\s*\+?\s*years?", duration, re.I)
    return float(explicit.group(1)) if explicit else None


def _required_years(requirement):
    if not isinstance(requirement, str):
        return None
    if "up to" in requirement.lower():
        return None
    match = re.search(r"(\d+(?:\.\d+)?)", requirement)
    return float(match.group(1)) if match else None


def calculate_job_fit(resume_data, title, description, required_skills, matched_skills, experience_requirement):
    resume_data = resume_data if isinstance(resume_data, dict) else {}
    ai_analysis = resume_data.get("ai_analysis")
    structured = (
        ai_analysis.get("structured_resume")
        if isinstance(ai_analysis, dict) else None
    ) or resume_data
    raw_experience = structured.get("experience", [])
    experience_items = raw_experience if isinstance(raw_experience, list) else []
    raw_projects = structured.get("projects", [])
    projects = raw_projects if isinstance(raw_projects, list) else []

    skills_score = (
        round(len(matched_skills) / len(required_skills) * 100)
        if required_skills else None
    )
    candidate_role_text = " ".join(
        str(value)
        for value in [
            structured.get("summary", ""),
            *[item.get("role", "") for item in experience_items if isinstance(item, dict)],
            *[
                item.get("description", "")
                for item in projects
                if isinstance(item, dict)
            ],
            *[
                detail
                for item in experience_items
                if isinstance(item, dict)
                for detail in item.get("responsibilities", [])
                if isinstance(detail, str)
            ],
            *(
                resume_data.get("suggested_roles", [])
                if isinstance(resume_data.get("suggested_roles"), list) else []
            ),
        ]
    )
    target_role_text = f"{title} {' '.join(required_skills)}"
    candidate_tokens = _tokens(candidate_role_text)
    target_tokens = _tokens(target_role_text)
    role_score = (
        round(len(candidate_tokens & target_tokens) / len(target_tokens) * 100)
        if candidate_tokens and target_tokens else None
    )

    experience_items = [item for item in experience_items if isinstance(item, dict)]
    projects = [item for item in projects if isinstance(item, dict)]
    evidence_scores = []
    required_years = _required_years(experience_requirement)
    durations = [
        years for years in (_duration_years(item.get("duration")) for item in experience_items)
        if years is not None
    ]
    if required_years is not None and durations:
        evidence_scores.append(
            min(100, round(sum(durations) / max(required_years, 1) * 100))
        )

    if projects and required_skills:
        project_skills = normalize_skill_list([
            skill
            for project in projects
            for skill in project.get("technologies", [])
            if isinstance(skill, str)
        ])
        if project_skills:
            evidence_scores.append(
                round(len(set(project_skills) & set(required_skills)) / len(required_skills) * 100)
            )
    experience_score = round(sum(evidence_scores) / len(evidence_scores)) if evidence_scores else None

    components = {
        "required_skills_match_score": skills_score,
        "semantic_role_fit_score": role_score,
        "experience_project_relevance_score": experience_score,
    }
    available = [(components[key], weight) for key, weight in WEIGHTS.items() if components[key] is not None]
    ats_score = (
        round(sum(score * weight for score, weight in available) / sum(weight for _, weight in available))
        if len(available) == len(WEIGHTS) else None
    )
    basis = (
        "ATS score is withheld until skills, role keywords, and experience/project evidence are all available."
        if len(available) < len(WEIGHTS) else
        "Weighted ATS score uses all three available evidence dimensions (50/30/20)."
    )
    if (
        required_years is not None
        and durations
        and isinstance(experience_requirement, str)
        and experience_requirement.lower().startswith("estimated from role title:")
    ):
        basis += " Job experience range is estimated from the role title."
    return {
        **components,
        "ats_score": ats_score,
        "score_basis": basis,
        "experience_requirement": experience_requirement,
    }
