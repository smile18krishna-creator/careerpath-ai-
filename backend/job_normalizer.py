import re
from typing import Any, Sequence

from career_ai import enrich_job_with_gemini

PLACEHOLDER_VALUES = {
    "",
    "not specified",
    "n/a",
    "na",
    "none",
    "null",
    "unknown",
    "-",
    "--",
}

KNOWN_JOB_SKILLS: tuple[tuple[str, str], ...] = (
    (r"\bpython\b", "Python"),
    (r"\bjava\b", "Java"),
    (r"\bjavascript\b|\bjs\b", "JavaScript"),
    (r"\btypescript\b|\bts\b", "TypeScript"),
    (r"\breact(?:\.js|js)?\b", "React"),
    (r"\bnext\.?js\b", "Next.js"),
    (r"\bvue(?:\.js)?\b", "Vue.js"),
    (r"\bangular\b", "Angular"),
    (r"\bnode(?:\.js|js)?\b", "Node.js"),
    (r"\bfast\s?api\b", "FastAPI"),
    (r"\bdjango\b", "Django"),
    (r"\bflask\b", "Flask"),
    (r"\bspring(?:\s+boot)?\b", "Spring Boot"),
    (r"\bsql\b", "SQL"),
    (r"\bpostgres(?:ql)?\b", "PostgreSQL"),
    (r"\bmysql\b", "MySQL"),
    (r"\bmongo(?:db)?\b", "MongoDB"),
    (r"\bredis\b", "Redis"),
    (r"\bhtml5?\b", "HTML"),
    (r"\bcss3?\b", "CSS"),
    (r"\btailwind\b", "Tailwind CSS"),
    (r"\bgraphql\b", "GraphQL"),
    (r"\brest(?:ful)?\s*apis?\b|\bapis?\b", "REST APIs"),
    (r"\bmicroservices\b", "Microservices"),
    (r"\bdocker\b", "Docker"),
    (r"\bkubernetes\b|\bk8s\b", "Kubernetes"),
    (r"\baws\b", "AWS"),
    (r"\bazure\b", "Azure"),
    (r"\bgcp\b|\bgoogle cloud\b", "GCP"),
    (r"\bci/cd\b", "CI/CD"),
    (r"\bgit\b", "Git"),
    (r"\bgithub\b", "GitHub"),
    (r"\blinux\b", "Linux"),
    (r"\bmachine learning\b|\bml\b", "Machine Learning"),
    (r"\bdeep learning\b", "Deep Learning"),
    (r"\b(?:generative ai|gen ai|llm|llms|artificial intelligence|\bai\b)\b", "LLMs"),
    (r"\brag\b", "RAG"),
    (r"\bdata analysis\b|\banalytics\b", "Data Analysis"),
    (r"\bpandas\b", "Pandas"),
    (r"\bnumpy\b", "NumPy"),
    (r"\bpower\s*bi\b", "Power BI"),
    (r"\btableau\b", "Tableau"),
    (r"\bexcel\b", "Excel"),
    (r"(?<![a-z0-9])c\+\+(?![a-z0-9])", "C++"),
    (r"(?<![a-z0-9])c#(?![a-z0-9])", "C#"),
    (r"\bflexcube\b", "Oracle FLEXCUBE"),
    (r"\bfinacle\b", "Finacle"),
    (r"\bpl/sql\b", "PL/SQL"),
)

ROLE_FALLBACK_SKILLS: tuple[tuple[str, tuple[str, ...]], ...] = (
    (r"\bfull[- ]?stack\b", ("JavaScript", "React", "Python", "SQL")),
    (r"\bfront[- ]?end\b|\bui\b", ("JavaScript", "React", "HTML", "CSS")),
    (r"\bback[- ]?end\b|\bapi\b", ("Python", "SQL", "REST APIs", "Git")),
    (r"\bdata\b|\banalyst\b|\banalytics\b|\bmis\b", ("Python", "SQL", "Data Analysis", "Excel")),
    (r"\bai\b|\bml\b|\bmachine learning\b|\bintelligence\b", ("Python", "Machine Learning", "LLMs", "APIs")),
    (r"\bdevops\b|\bcloud\b|\bsre\b|\binfrastructure\b", ("Docker", "Kubernetes", "AWS", "CI/CD")),
    (r"\bmobile\b|\bandroid\b|\bios\b|\bflutter\b|\breact native\b", ("Mobile Development", "REST APIs", "Git")),
    (r"\bqa\b|\btest(?:ing|er)?\b|\bautomation\b", ("Software Testing", "Automation", "Git")),
)


def clean_job_text(value: Any, max_length: int | None = None) -> str:
    """Return trimmed text, converting placeholder strings and None to ''."""
    if value is None:
        return ""
    text = str(value).strip()
    if text.lower() in PLACEHOLDER_VALUES:
        return ""
    return text[:max_length].strip() if max_length else text


def infer_job_type(title: str, raw_type: Any = "", raw_exp: Any = "") -> str:
    """Infer non-empty job_type from explicit type or job title."""
    explicit_type = clean_job_text(raw_type)
    if explicit_type:
        lowered = explicit_type.lower()
        if re.search(r"\bintern(?:ship|s)?\b", lowered):
            return "Internship"
        if re.search(r"\bcontract(?:or)?\b|\bfreelance\b|\btemporary\b", lowered):
            return "Contract"
        if re.search(r"\bpart[- ]?time\b", lowered):
            return "Part-time"
        if re.search(r"\bfull[- ]?time\b|\bpermanent\b", lowered):
            return "Full-time"
        if re.search(r"\bon[- ]?site\b", lowered):
            return "On-site"
        if "hybrid" in lowered:
            return "Hybrid"
        if "remote" in lowered:
            return "Remote"
        return explicit_type[:50]

    combined = f"{clean_job_text(raw_exp)} {clean_job_text(title)}".lower()
    if re.search(r"\bintern(?:ship|s)?\b", combined):
        return "Internship"
    if re.search(r"\bcontract(?:or)?\b", combined):
        return "Contract"
    if re.search(r"\bpart[- ]?time\b", combined):
        return "Part-time"
    return "Full-time"


def _parse_non_negative_int(value: Any) -> int | None:
    text = clean_job_text(value)
    if text.isdigit():
        return int(text)
    return None


def infer_experience(
    title: str,
    raw_exp: Any = "",
    min_exp: Any = None,
    max_exp: Any = None,
) -> str:
    """Infer non-empty experience level from explicit values or job title."""
    explicit_exp = clean_job_text(raw_exp, max_length=50)
    if explicit_exp:
        return explicit_exp

    min_years = _parse_non_negative_int(min_exp)
    max_years = _parse_non_negative_int(max_exp)
    if min_years is not None and max_years is not None:
        return f"{min_years}-{max_years} years"
    if min_years is not None:
        return f"{min_years}+ years"
    if max_years is not None:
        return f"Up to {max_years} years"

    lowered = clean_job_text(title).lower()
    if re.search(r"\b(?:intern|internship|fresher|freshers|trainee)\b", lowered):
        return "0-1 years"
    if re.search(r"\b(?:senior|sr|lead|principal|staff)\b", lowered):
        return "4-6 years"
    if re.search(r"\b(?:junior|jr|associate)\b", lowered):
        return "1-2 years"
    return "1-3 years"


def infer_location(
    title: str = "",
    raw_location: Any = "",
    city: Any = "",
    state: Any = "",
    country: Any = "",
) -> str:
    """Infer a non-empty location string."""
    explicit = clean_job_text(raw_location, max_length=150)
    if explicit:
        return explicit

    parts = [clean_job_text(part) for part in (city, state, country)]
    joined = ", ".join(part for part in parts if part)
    if joined:
        return joined[:150]

    if re.search(r"\bremote\b", clean_job_text(title).lower()):
        return "Remote"
    return "Not specified"


def _dedupe_skills(items: Sequence[str], limit: int = 15) -> list[str]:
    valid: list[str] = []
    seen: set[str] = set()
    for raw_item in items:
        skill = clean_job_text(raw_item)
        if not skill or len(skill) < 2 or len(skill) > 35:
            continue
        key = skill.lower()
        if key not in seen:
            seen.add(key)
            valid.append(skill)
        if len(valid) >= limit:
            break
    return valid


def extract_and_infer_skills(
    raw_skills: Any = None,
    *,
    title: str = "",
    description: str = "",
    specialization: str = "",
) -> list[str]:
    """Parse explicit skills and fall back to title/description inference so skills are never empty."""
    parsed: list[str] = []
    if isinstance(raw_skills, (list, tuple, set)):
        parsed = _dedupe_skills([str(item) for item in raw_skills])
    elif isinstance(raw_skills, str):
        cleaned = re.split(r"work location\s*:", raw_skills, maxsplit=1, flags=re.IGNORECASE)[0]
        cleaned = re.sub(r"[\[\]'\"]", "", cleaned)
        tokens = [s.strip() for s in re.split(r"[,;|/]", cleaned) if s.strip()]
        parsed = _dedupe_skills(tokens)

    if parsed:
        return parsed

    combined = " ".join(
        part
        for part in (
            clean_job_text(title),
            clean_job_text(specialization),
            clean_job_text(description),
            clean_job_text(raw_skills) if isinstance(raw_skills, str) else "",
        )
        if part
    )
    lowered = combined.lower()

    inferred: list[str] = []
    for pattern, skill_name in KNOWN_JOB_SKILLS:
        if re.search(pattern, lowered):
            inferred.append(skill_name)

    if not inferred:
        for pattern, defaults in ROLE_FALLBACK_SKILLS:
            if re.search(pattern, lowered):
                inferred.extend(defaults)
                break

    if not inferred:
        inferred = ["Software Engineering", "Problem Solving", "Git"]

    return _dedupe_skills(inferred)


def build_fallback_description(
    *,
    title: str,
    company: str,
    location: str,
    job_type: str,
    experience: str,
    skills: Sequence[str] = (),
    degree_required: Any = "",
    specialization_required: Any = "",
) -> str:
    """Generate a clean fallback job description without leaving blanks or NULLs."""
    sentences = [
        f"{company} is hiring a {title} ({job_type}, {experience} experience) in {location}."
    ]
    if skills:
        sentences.append(f"Key required skills include {', '.join(skills[:8])}.")
    clean_spec = clean_job_text(specialization_required)
    clean_degree = clean_job_text(degree_required)
    if clean_spec:
        sentences.append(f"Focus area: {clean_spec}.")
    if clean_degree:
        sentences.append(f"Preferred qualification: {clean_degree}.")
    return " ".join(sentences)[:4000]


def normalize_job_record(
    raw: dict[str, Any],
    *,
    enrich_with_ai: bool = False,
) -> dict[str, Any]:
    """Normalize a raw job payload so location, job_type, experience, description, and skills are non-NULL."""
    title = clean_job_text(
        raw.get("title") or raw.get("job_title") or raw.get("Title"),
        max_length=150,
    )
    company = clean_job_text(
        raw.get("company") or raw.get("company_name") or raw.get("Company"),
        max_length=150,
    )
    location = infer_location(
        title=title,
        raw_location=raw.get("location") or raw.get("Location"),
        city=raw.get("city"),
        state=raw.get("state"),
        country=raw.get("country"),
    )
    experience = infer_experience(
        title=title,
        raw_exp=raw.get("experience") or raw.get("Experience"),
        min_exp=raw.get("min_experience_years"),
        max_exp=raw.get("max_experience_years"),
    )
    job_type = infer_job_type(
        title=title,
        raw_type=raw.get("job_type") or raw.get("type"),
        raw_exp=experience,
    )
    raw_description = clean_job_text(
        raw.get("description") or raw.get("job_description"),
        max_length=4000,
    )
    specialization = clean_job_text(raw.get("specialization_required"))
    degree_required = clean_job_text(raw.get("degree_required"))
    skills = extract_and_infer_skills(
        raw.get("skills") or raw.get("Skills") or raw.get("key_skills"),
        title=title,
        description=raw_description,
        specialization=specialization,
    )

    description = raw_description
    if not description and enrich_with_ai and title and company:
        enriched = enrich_job_with_gemini(
            title=title,
            company=company,
            location=location,
            job_type=job_type,
            experience=experience,
            skills=skills,
        )
        if enriched:
            ai_desc = clean_job_text(enriched.description, max_length=4000)
            if ai_desc:
                description = ai_desc
            ai_skills = _dedupe_skills([*skills, *enriched.skills])
            if ai_skills:
                skills = ai_skills

    if not description:
        description = build_fallback_description(
            title=title or "Software Engineer",
            company=company or "Hiring Partner",
            location=location,
            job_type=job_type,
            experience=experience,
            skills=skills,
            degree_required=degree_required,
            specialization_required=specialization,
        )

    source_url = clean_job_text(
        raw.get("source_url")
        or raw.get("url")
        or raw.get("job_url")
        or raw.get("apply_link")
        or raw.get("link"),
        max_length=500,
    )

    return {
        "title": title,
        "company": company,
        "location": location,
        "job_type": job_type,
        "experience": experience,
        "description": description,
        "source_url": source_url or None,
        "skills": skills,
    }
