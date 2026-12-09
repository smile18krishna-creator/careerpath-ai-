import json
import os
import re
import sys
import time
import webbrowser
from pathlib import Path
from typing import Any, List, Literal, Optional, Sequence, Type, TypeVar
from urllib.parse import unquote, urlsplit

import pymupdf
from docx import Document
from dotenv import load_dotenv
from google import genai
from google.genai import errors, types
from pydantic import BaseModel, Field

ENV_PATH = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=ENV_PATH)

MODEL_NAME = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
DEFAULT_FALLBACK = os.getenv("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash")
FALLBACK_MODELS_ENV = os.getenv(
    "GEMINI_FALLBACK_MODELS",
    "gemini-3.5-flash,gemini-3.6-flash",
)
MAX_MODEL_ATTEMPTS = 3
RETRY_DELAYS = (0.5, 1.0)
RETRYABLE_CLIENT_CODES = {429, 500, 502, 503, 504}

SchemaT = TypeVar("SchemaT", bound=BaseModel)


def _has_content(value: Any) -> bool:
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, dict):
        return any(_has_content(item) for item in value.values())
    if isinstance(value, (list, tuple)):
        return any(_has_content(item) for item in value)
    return value is not None


def calculate_fallback_ats_score(profile: dict) -> tuple[int, List[str]]:
    ai_analysis = profile.get("ai_analysis")
    nested_resume = (
        ai_analysis.get("structured_resume", {})
        if isinstance(ai_analysis, dict)
        else {}
    )
    if not isinstance(nested_resume, dict):
        nested_resume = {}

    def values_for(key: str) -> list:
        values = profile.get(key)
        if not isinstance(values, list) or not any(_has_content(item) for item in values):
            values = nested_resume.get(key)
        return values if isinstance(values, list) else []

    skills = {
        skill.strip().casefold()
        for skill in values_for("skills")
        if isinstance(skill, str) and skill.strip()
    }
    experience_count = sum(_has_content(item) for item in values_for("experience"))
    education_count = sum(_has_content(item) for item in values_for("education"))
    project_count = sum(_has_content(item) for item in values_for("projects"))
    certification_count = sum(
        _has_content(item) for item in values_for("certifications")
    )
    contact_count = 0
    for key in ("email", "phone"):
        value = profile.get(key)
        if not _has_content(value):
            value = nested_resume.get(key)
        contact_count += _has_content(value)

    score = (
        min(len(skills), 6) * 5
        + round(min(experience_count, 3) / 3 * 25)
        + round(min(education_count, 2) / 2 * 10)
        + min(project_count, 3) * 5
        + min(certification_count, 2) * 5
        + contact_count * 5
    )

    feedback = [
        f"Skills: {len(skills)} distinct skill{'' if len(skills) == 1 else 's'} found."
        if skills else "Add role-relevant skills using terms found in target job descriptions.",
        "Experience is included; add measurable outcomes where possible."
        if experience_count else "Add work experience with clear titles and measurable outcomes.",
        "Education details are present."
        if education_count else "Add education or relevant training details.",
        "Projects are included."
        if project_count else "Include relevant projects with concrete results.",
        "Contact details are present."
        if contact_count == 2 else "Include both an email address and phone number.",
    ]
    return min(max(score, 0), 100), feedback


def ensure_ats_assessment(analysis: dict) -> dict:
    result = dict(analysis)
    ai_analysis = result.get("ai_analysis")
    if not isinstance(ai_analysis, dict):
        ai_analysis = {}
    important_features = (
        ai_analysis.get("main_section", {}).get("important_features", {})
        if isinstance(ai_analysis.get("main_section"), dict)
        else {}
    )
    if not isinstance(important_features, dict):
        important_features = {}

    scores = (
        result.get("ats_score"),
        ai_analysis.get("ats_score"),
        important_features.get("ats_score"),
    )
    score = next(
        (
            candidate
            for candidate in scores
            if isinstance(candidate, int)
            and not isinstance(candidate, bool)
            and 0 <= candidate <= 100
        ),
        None,
    )
    breakdowns = (
        result.get("ats_score_breakdown"),
        ai_analysis.get("ats_score_breakdown"),
        important_features.get("ats_score_breakdown"),
    )
    breakdown = []
    for candidate in breakdowns:
        if not isinstance(candidate, list):
            continue
        cleaned = [
            item.strip()
            for item in candidate
            if isinstance(item, str) and item.strip()
        ]
        if cleaned:
            breakdown = cleaned
            break

    fallback_score, fallback_breakdown = calculate_fallback_ats_score(result)
    result["ats_score"] = score if score is not None else fallback_score
    result["ats_score_breakdown"] = breakdown or fallback_breakdown
    return result


def _parse_fallback_models(primary: str, single_fallback: str, multi_env: str) -> List[str]:
    candidates: List[str] = []
    if multi_env.strip():
        candidates.extend([m.strip() for m in multi_env.split(",") if m.strip()])
    elif single_fallback.strip():
        candidates.append(single_fallback.strip())

    ordered: List[str] = []
    seen = {primary.strip()}
    for m in candidates:
        if m not in seen:
            seen.add(m)
            ordered.append(m)
    return ordered


def _normalize_url(raw_url: str) -> Optional[str]:
    cleaned = raw_url.strip().rstrip(".,);]>\"'")
    if not cleaned:
        return None
    if cleaned.lower().startswith(("mailto:", "tel:")):
        return cleaned
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", cleaned):
        if re.match(r"^(www\.|github\.com/|linkedin\.com/|gitlab\.com/|huggingface\.co/|drive\.google\.com/|docs\.google\.com/)", cleaned, re.IGNORECASE):
            cleaned = f"https://{cleaned}"
        elif "." in cleaned and " " not in cleaned:
            cleaned = f"https://{cleaned}"
        else:
            return None
    return cleaned


def _dedupe_preserve_order(items: List[str]) -> List[str]:
    seen = set()
    result: List[str] = []
    for item in items:
        val = item.strip()
        if not val:
            continue
        key = val.lower()
        if key not in seen:
            seen.add(key)
            result.append(val)
    return result


def normalize_resume_url(raw_url: str, allow_contact: bool = False) -> Optional[str]:
    if not isinstance(raw_url, str):
        return None
    normalized = _normalize_url(raw_url)
    if not normalized:
        return None

    parsed = urlsplit(normalized)
    allowed_schemes = {"http", "https"}
    if allow_contact:
        allowed_schemes.update({"mailto", "tel"})
    if parsed.scheme.lower() not in allowed_schemes:
        return None
    if parsed.scheme.lower() in {"http", "https"} and not parsed.netloc:
        return None
    if parsed.scheme.lower() in {"mailto", "tel"} and not parsed.path:
        return None
    return parsed.geturl()


def _link_context(resume_text: str, url: str) -> str:
    lowered_text = resume_text.lower()
    parsed = urlsplit(url)
    search_terms = (
        url.lower(),
        f"{parsed.netloc}{parsed.path}".lower(),
    )
    position = next(
        (lowered_text.find(term) for term in search_terms if term and lowered_text.find(term) >= 0),
        -1,
    )
    if position < 0:
        return ""

    line_start = max(
        resume_text.rfind("\n", 0, position),
        resume_text.rfind("\r", 0, position),
    ) + 1
    line_end = resume_text.find("\n", position)
    if line_end < 0:
        line_end = len(resume_text)
    return resume_text[max(line_start, position - 180):min(line_end, position + len(url) + 60)]


def _matching_project(
    url: str,
    label: str,
    resume_text: str,
    projects: List["ProjectItem"],
) -> Optional["ProjectItem"]:
    parsed = urlsplit(url)
    hostname = (parsed.hostname or "").lower()
    if parsed.scheme.lower() in {"mailto", "tel"} or "linkedin.com" in hostname:
        return None

    path_segments = [
        re.sub(r"[^a-z0-9]+", "", unquote(segment).lower())
        for segment in parsed.path.split("/")
        if segment
    ]
    project_path_segments = path_segments[1:] if hostname == "github.com" and len(path_segments) > 1 else (
        [] if hostname == "github.com" else path_segments
    )
    context_tokens = set(re.findall(r"[a-z0-9]+", f"{label} {_link_context(resume_text, url)}".lower()))
    context_compact = re.sub(r"[^a-z0-9]+", "", f"{label} {_link_context(resume_text, url)}".lower())
    matches = []

    for project in projects:
        project_tokens = re.findall(r"[a-z0-9]+", project.name.lower())
        project_compact = "".join(project_tokens)
        if not project_compact:
            continue

        context_match = (
            project_compact in context_compact
            if len(project_compact) >= 4
            else all(token in context_tokens for token in project_tokens)
        )
        context_match = context_match or any(
            len(token) >= 4 and token in context_tokens
            for token in project_tokens
        )
        path_match = any(
            segment == project_compact
            or (len(project_compact) >= 4 and project_compact in segment)
            or (
                len(project_compact) < 4
                and all(token in re.findall(r"[a-z0-9]+", segment) for token in project_tokens)
            )
            for segment in project_path_segments
        )
        if context_match or path_match:
            matches.append((len(project_compact), project))

    if matches:
        return max(matches, key=lambda match: match[0])[1]
    if hostname == "github.com" and len(path_segments) > 1 and len(projects) == 1:
        return projects[0]
    return None


def _profile_link_label(url: str, label: str) -> str:
    parsed = urlsplit(url)
    hostname = (parsed.hostname or "").lower()
    label_lower = label.lower()
    path_segments = [segment for segment in parsed.path.split("/") if segment]

    if parsed.scheme.lower() == "mailto":
        return "Email"
    if "github.com" in hostname:
        if len(path_segments) <= 1 or "profile" in label_lower:
            return "GitHub Profile"
        return "GitHub Repository"
    if "linkedin.com" in hostname:
        return "LinkedIn"
    if (
        "portfolio" in label_lower
        or any(host in hostname for host in ("vercel.app", "netlify.app", "github.io"))
    ):
        return "Portfolio"
    if label and label.lower() not in {"link", "other link", "resume link"}:
        return label
    return "Other link"


# ---------------------------------------------------------
# 1. Structured Schemas (Share with Member 2 & Member 4)
# ---------------------------------------------------------
class ResumeLinkItem(BaseModel):
    label: str = Field(default="Link", description="e.g., GitHub, LinkedIn, Portfolio, Project Demo, Website")
    url: str


class ExperienceItem(BaseModel):
    role: str = ""
    company: str = ""
    duration: str = ""
    responsibilities: List[str] = Field(default_factory=list)
    achievements: List[str] = Field(default_factory=list)
    highlights: List[str] = Field(default_factory=list)


class ProjectItem(BaseModel):
    name: str = ""
    description: str = ""
    technologies: List[str] = Field(default_factory=list)
    links: List[str] = Field(default_factory=list)


class StructuredResume(BaseModel):
    full_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    location: Optional[str] = None
    summary: Optional[str] = None
    github_url: Optional[str] = None
    linkedin_url: Optional[str] = None
    portfolio_url: Optional[str] = None
    links: List[ResumeLinkItem] = Field(default_factory=list)
    education: List[str] = Field(default_factory=list)
    experience: List[ExperienceItem] = Field(default_factory=list)
    responsibilities: List[str] = Field(default_factory=list)
    achievements: List[str] = Field(default_factory=list)
    projects: List[ProjectItem] = Field(default_factory=list)
    certifications: List[str] = Field(default_factory=list)
    skills: List[str] = Field(default_factory=list)


class SkillGroupItem(BaseModel):
    category: str = Field(description="e.g., Programming Languages, Backend, Tools")
    skills: List[str] = Field(default_factory=list)


class ResumeAnalysisResult(BaseModel):
    strengths: List[str] = Field(default_factory=list)
    missing_information: List[str] = Field(default_factory=list)
    skill_groups: List[SkillGroupItem] = Field(default_factory=list)
    suggested_role_categories: List[str] = Field(default_factory=list)
    normalized_skills: List[str] = Field(default_factory=list)
    ats_score: int = Field(
        ge=0,
        le=100,
        description="Estimated ATS readiness score from 0 to 100, based only on the supplied profile.",
    )
    ats_score_breakdown: List[str] = Field(
        default_factory=list,
        description="Short reasons and practical ATS-readiness tips grounded in the supplied profile.",
    )


class ResumeImprovementItem(BaseModel):
    section: str = Field(description="e.g., Experience, Achievements, Responsibilities, Summary, Project")
    priority: Literal["High", "Medium", "Low"] = "Medium"
    original_text: str
    suggested_text: str
    reason: str
    keywords_added: List[str] = Field(default_factory=list)


class FixMyResumeResult(BaseModel):
    improvements: List[ResumeImprovementItem] = Field(default_factory=list)
    action_checklist: List[str] = Field(
        default_factory=list,
        description="Concrete next edits the candidate should make based on missing info and weak phrasing.",
    )
    general_tips: List[str] = Field(default_factory=list)


# ---------------------------------------------------------
# 2. PDF & DOCX Text + Hyperlink Extraction
# ---------------------------------------------------------
URL_PATTERN = re.compile(
    r"(?:https?://|www\.|(?:github\.com|linkedin\.com|gitlab\.com|huggingface\.co|drive\.google\.com|docs\.google\.com)/)[^\s<>\"']+",
    re.IGNORECASE,
)


def extract_text_and_links_from_pdf(file_path: str | Path) -> tuple[str, List[str]]:
    doc = pymupdf.open(str(file_path))
    try:
        pages_text: List[str] = []
        found_links: List[str] = []

        for page in doc:
            text = page.get_text("text").strip()
            if text:
                pages_text.append(text)
                found_links.extend(URL_PATTERN.findall(text))

            for link in page.get_links():
                uri = link.get("uri")
                if isinstance(uri, str) and uri.strip():
                    found_links.append(uri.strip())

        normalized_links: List[str] = []
        for raw in found_links:
            norm = _normalize_url(raw)
            if norm:
                normalized_links.append(norm)

        return "\n\n".join(pages_text).strip(), _dedupe_preserve_order(normalized_links)
    finally:
        doc.close()


def _iter_docx_paragraphs(container):
    for para in container.paragraphs:
        if para.text.strip():
            yield para.text.strip()
    for table in container.tables:
        for row in table.rows:
            row_cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
            if row_cells:
                yield " | ".join(row_cells)
            for cell in row.cells:
                yield from _iter_docx_paragraphs(cell)


def _extract_docx_hyperlinks(doc: Document) -> List[str]:
    urls: List[str] = []
    rel_map = {
        rel.rId: rel.target_ref
        for rel in doc.part.rels.values()
        if getattr(rel, "is_external", False) and getattr(rel, "target_ref", None)
    }

    for elem in doc.element.body.iter():
        if elem.tag.endswith("}hyperlink"):
            r_id = elem.attrib.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")
            if r_id and r_id in rel_map:
                urls.append(rel_map[r_id])
            link_text = "".join(t.text or "" for t in elem.iter() if t.tag.endswith("}t")).strip()
            if link_text:
                urls.append(link_text)

    normalized: List[str] = []
    for raw in urls:
        norm = _normalize_url(raw)
        if norm:
            normalized.append(norm)
    return _dedupe_preserve_order(normalized)


def extract_text_and_links_from_docx(file_path: str | Path) -> tuple[str, List[str]]:
    doc = Document(str(file_path))
    parts = list(_iter_docx_paragraphs(doc))
    full_text = "\n".join(parts).strip()

    found_links = _extract_docx_hyperlinks(doc)
    found_links.extend(URL_PATTERN.findall(full_text))

    normalized_links: List[str] = []
    for raw in found_links:
        norm = _normalize_url(raw)
        if norm:
            normalized_links.append(norm)

    return full_text, _dedupe_preserve_order(normalized_links)


def extract_resume_content(file_path: str | Path) -> tuple[str, List[str]]:
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"Resume file not found: {path}")

    ext = path.suffix.lower()
    if ext == ".pdf":
        text, links = extract_text_and_links_from_pdf(path)
    elif ext == ".docx":
        text, links = extract_text_and_links_from_docx(path)
    else:
        raise ValueError(f"Unsupported file format '{ext}'. Only PDF and DOCX are supported.")

    if not text or len(text.strip()) < 20:
        raise ValueError("Resume appears empty or has too little readable text.")

    return text, links


def open_resume_links(links: Sequence[str]) -> List[str]:
    opened: List[str] = []
    for url in _dedupe_preserve_order(list(links)):
        if url.startswith(("http://", "https://")):
            webbrowser.open(url)
            opened.append(url)
    return opened


# ---------------------------------------------------------
# 3. Gemini Service Class
# ---------------------------------------------------------
class ResumeAIEngine:
    def __init__(
        self,
        api_key: Optional[str] = None,
        model: str = MODEL_NAME,
        fallback_model: Optional[str] = None,
        fallback_models: Optional[Sequence[str]] = None,
    ):
        key = (api_key or os.getenv("GEMINI_API_KEY") or "").strip().strip('"').strip("'")
        if not key:
            raise ValueError("GEMINI_API_KEY is not set in environment variables.")
        self.client = genai.Client(api_key=key)
        self.model = model.strip()

        if fallback_models is not None:
            self.fallback_models = [
                m.strip() for m in fallback_models if m.strip() and m.strip() != self.model
            ]
        elif fallback_model is not None:
            self.fallback_models = (
                [fallback_model.strip()]
                if fallback_model.strip() and fallback_model.strip() != self.model
                else []
            )
        else:
            self.fallback_models = _parse_fallback_models(
                self.model, DEFAULT_FALLBACK, FALLBACK_MODELS_ENV
            )

    def _generate_structured(
        self,
        prompt: str,
        schema: Type[SchemaT],
        temperature: float,
        error_context: str,
    ) -> SchemaT:
        models_to_try = [self.model, *self.fallback_models]
        last_error: Optional[Exception] = None

        for model_name in models_to_try:
            for attempt in range(MAX_MODEL_ATTEMPTS):
                try:
                    response = self.client.models.generate_content(
                        model=model_name,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            response_mime_type="application/json",
                            response_schema=schema,
                            temperature=temperature,
                        ),
                    )
                    if not response.text:
                        raise RuntimeError(f"Empty response from Gemini while {error_context}.")
                    return schema.model_validate_json(response.text)
                except errors.ServerError as exc:
                    last_error = exc
                    if attempt < MAX_MODEL_ATTEMPTS - 1:
                        time.sleep(RETRY_DELAYS[attempt])
                except errors.ClientError as exc:
                    last_error = exc
                    if exc.code == 404:
                        break
                    if exc.code in RETRYABLE_CLIENT_CODES:
                        if attempt < MAX_MODEL_ATTEMPTS - 1:
                            time.sleep(RETRY_DELAYS[attempt])
                        continue
                    else:
                        raise RuntimeError(
                            f"Client error ({exc.code}) while {error_context} using '{model_name}': {exc.message}"
                        ) from exc

        raise RuntimeError(
            f"Model overloaded/unavailable while {error_context} after trying {models_to_try}: {last_error}"
        ) from last_error

    def structure_resume(self, resume_text: str, extracted_links: Optional[List[str]] = None) -> StructuredResume:
        if not resume_text or not resume_text.strip():
            raise ValueError("Resume text cannot be empty.")

        detected_links = _dedupe_preserve_order(extracted_links or [])
        links_block = "\n".join(f"- {u}" for u in detected_links) if detected_links else "None detected automatically"

        prompt = f"""
Extract structured candidate information strictly from the resume text and extracted links below.
Rules:
- Do NOT invent or assume facts, dates, companies, degrees, projects, achievements, responsibilities, or skills not present in the text/links.
- Keep general profile/contact links (GitHub profile, LinkedIn profile, portfolio, email) in `links`; do not put project repository or demo links there.
- Put each project repository or demo URL in the matching `ProjectItem.links`, using the project name in its label, nearby resume text, or URL path to identify the project.
- Populate `github_url`, `linkedin_url`, and `portfolio_url` only with general profile links, never project repositories or demos.
- Separate `responsibilities` (duties, day-to-day work, ownership) and `achievements` (awards, honors, competitions, hackathons, milestones, standout accomplishments explicitly stated in the resume) both inside each `experience` item and at the top-level `responsibilities` / `achievements` lists.
- If a field is missing or unclear, leave it null or an empty list.
- Deduplicate repeated items while preserving exact terms/URLs from the resume.

DETECTED HYPERLINKS / URLS IN FILE:
{links_block}

RESUME TEXT:
\"\"\"
{resume_text}
\"\"\"
"""
        structured = self._generate_structured(
            prompt=prompt,
            schema=StructuredResume,
            temperature=0.1,
            error_context="structuring resume",
        )

        project_urls = {}
        for project in structured.projects:
            project_links = []
            for raw_url in project.links:
                url = normalize_resume_url(raw_url)
                if not url:
                    continue
                key = url.lower().rstrip("/")
                if key not in project_urls:
                    project_urls[key] = project
                if url not in project_links:
                    project_links.append(url)
            project.links = project_links

        candidates = {}

        def add_candidate(label: str, raw_url: Optional[str]) -> None:
            if not raw_url:
                return
            url = normalize_resume_url(raw_url, allow_contact=True)
            if not url and label.lower() == "email" and re.fullmatch(
                r"[^@\s]+@[^@\s]+\.[^@\s]+",
                raw_url.strip(),
            ):
                url = f"mailto:{raw_url.strip()}"
            if not url:
                return
            key = url.lower().rstrip("/")
            current_label = candidates.get(key, ("", ""))[0]
            if key not in candidates or current_label.lower() in {
                "",
                "link",
                "other link",
                "resume link",
            }:
                candidates[key] = (label, url)

        for item in structured.links:
            add_candidate(item.label, item.url)
        add_candidate("GitHub Profile", structured.github_url)
        add_candidate("LinkedIn", structured.linkedin_url)
        add_candidate("Portfolio", structured.portfolio_url)
        if structured.email:
            add_candidate("Email", f"mailto:{structured.email}")
        for raw_url in detected_links:
            add_candidate("", raw_url)

        profile_links = []
        profile_urls = set()
        for key, (label, url) in candidates.items():
            project = project_urls.get(key) or _matching_project(
                url,
                label,
                resume_text,
                structured.projects,
            )
            if project:
                project_key = url.lower().rstrip("/")
                if project_key not in project_urls:
                    project.links.append(url)
                    project_urls[project_key] = project
                continue

            if key not in profile_urls:
                profile_links.append(
                    ResumeLinkItem(label=_profile_link_label(url, label), url=url)
                )
                profile_urls.add(key)

        structured.links = profile_links
        structured.github_url = next(
            (item.url for item in profile_links if item.label == "GitHub Profile"),
            None,
        )
        structured.linkedin_url = next(
            (item.url for item in profile_links if item.label == "LinkedIn"),
            None,
        )
        structured.portfolio_url = next(
            (item.url for item in profile_links if item.label == "Portfolio"),
            None,
        )

        # Roll up experience responsibilities & achievements if top-level lists are empty
        rolled_resp: List[str] = list(structured.responsibilities)
        rolled_ach: List[str] = list(structured.achievements)
        for exp in structured.experience:
            exp.responsibilities = _dedupe_preserve_order(exp.responsibilities)
            exp.achievements = _dedupe_preserve_order(exp.achievements)
            exp.highlights = _dedupe_preserve_order(
                exp.highlights + exp.responsibilities + exp.achievements
            )
            rolled_resp.extend(exp.responsibilities)
            rolled_ach.extend(exp.achievements)

        structured.responsibilities = _dedupe_preserve_order(rolled_resp)
        structured.achievements = _dedupe_preserve_order(rolled_ach)
        return structured

    def analyze_resume(self, structured_resume: StructuredResume) -> ResumeAnalysisResult:
        profile_json = structured_resume.model_dump_json(indent=2)
        prompt = f"""
Analyze this structured candidate profile factually and concisely.
Rules:
- Base everything strictly on the provided structured profile.
- Identify key strengths, missing or incomplete profile details (check summary, links/GitHub/LinkedIn, measurable outcomes, achievements, responsibilities, contact gaps), logical skill groups,
  suggested target role categories, and a clean deduplicated `normalized_skills` list
  for job matching.
- Return an estimated `ats_score` as an integer from 0 to 100 and 3-5 concise
  `ats_score_breakdown` reasons or practical tips, grounded only in the supplied profile.
- Treat the score as an informational estimate of resume completeness and keyword readiness,
  not a guarantee of ranking or selection by any applicant tracking system.
- Do not fabricate experience or qualifications.

STRUCTURED PROFILE:
{profile_json}
"""
        result = self._generate_structured(
            prompt=prompt,
            schema=ResumeAnalysisResult,
            temperature=0.2,
            error_context="analyzing resume",
        )

        seen = set()
        clean_skills: List[str] = []
        for skill in result.normalized_skills or structured_resume.skills:
            s = skill.strip()
            key = s.lower()
            if s and key not in seen:
                seen.add(key)
                clean_skills.append(s)
        result.normalized_skills = clean_skills
        result.ats_score = min(max(result.ats_score, 0), 100)
        return result

    def fix_my_resume(
        self,
        structured_resume: StructuredResume,
        missing_information: Optional[List[str]] = None,
        target_role: Optional[str] = None,
        strict_fail: bool = True,
    ) -> FixMyResumeResult:
        profile_json = structured_resume.model_dump_json(indent=2)
        missing_json = json.dumps(missing_information or [], indent=2)
        role_hint = (
            f"Target role focus: {target_role}"
            if target_role
            else "Target role focus: General alignment with candidate's existing background."
        )

        prompt = f"""
Improve the wording and clarity of existing resume points (including responsibilities, achievements, experience, summary, and projects) without inventing any facts.
Strict truthfulness rules:
- NEVER invent new skills, metrics/percentages, employers, degrees, certifications, links, or achievements.
- Only rewrite or sharpen phrasing based on facts already present in the candidate profile.
- Assign a `priority` ("High", "Medium", or "Low") to each improvement based on recruiter impact.
- Return each suggestion with `section`, `priority`, `original_text`, `suggested_text`, `reason`, and `keywords_added` (only keywords grounded in the candidate's actual background).
- Provide a concise `action_checklist` addressing weak phrasing and the missing details listed below without fabricating data.
- {role_hint}

MISSING PROFILE DETAILS DETECTED:
{missing_json}

CANDIDATE PROFILE:
{profile_json}
"""
        try:
            return self._generate_structured(
                prompt=prompt,
                schema=FixMyResumeResult,
                temperature=0.3,
                error_context="generating resume improvements",
            )
        except RuntimeError:
            if strict_fail:
                raise
            return FixMyResumeResult(
                improvements=[],
                action_checklist=[],
                general_tips=[
                    "Resume phrasing suggestions are temporarily unavailable due to high model demand; please retry shortly."
                ],
            )

    def run_pipeline(
        self,
        file_path: str | Path,
        target_role: Optional[str] = None,
        strict_fail: bool = True,
    ) -> dict:
        raw_text, extracted_links = extract_resume_content(file_path)
        structured = self.structure_resume(raw_text, extracted_links=extracted_links)
        analysis = self.analyze_resume(structured)
        improvements = self.fix_my_resume(
            structured,
            missing_information=analysis.missing_information,
            target_role=target_role,
            strict_fail=strict_fail,
        )
        ats_assessment = ensure_ats_assessment({
            **structured.model_dump(mode="json"),
            "skills": analysis.normalized_skills or structured.skills,
            "ats_score": getattr(analysis, "ats_score", None),
            "ats_score_breakdown": getattr(analysis, "ats_score_breakdown", []),
        })

        resume_section = {
            "char_count": len(raw_text),
            "extracted_links": [item.url for item in structured.links],
            "profile_links": [
                item.model_dump(mode="json") for item in structured.links
            ],
            "structured_resume": structured,
            "skill_groups": analysis.skill_groups,
            "normalized_skills": analysis.normalized_skills,
        }

        main_section = {
            "target_role": target_role,
            "candidate_name": structured.full_name,
            "missed_in_resume": analysis.missing_information,
            "fix_my_resume": improvements,
            "important_features": {
                "key_strengths": analysis.strengths,
                "suggested_roles": analysis.suggested_role_categories,
                "ats_score": ats_assessment["ats_score"],
                "ats_score_breakdown": ats_assessment["ats_score_breakdown"],
                "top_skills": analysis.normalized_skills[:10],
                "total_links": len(structured.links),
                "total_responsibilities": len(structured.responsibilities),
                "total_achievements": len(structured.achievements),
                "total_projects": len(structured.projects),
                "total_experience_roles": len(structured.experience),
            },
        }

        return {
            "main_section": main_section,
            "resume_section": resume_section,
            "ats_score": ats_assessment["ats_score"],
            "ats_score_breakdown": ats_assessment["ats_score_breakdown"],
        }


# ---------------------------------------------------------
# 4. Local Test Runner
# ---------------------------------------------------------
if __name__ == "__main__":
    cli_path = sys.argv[1] if len(sys.argv) > 1 else os.getenv("RESUME_PATH")
    cli_role = sys.argv[2] if len(sys.argv) > 2 else os.getenv("TARGET_ROLE", "Backend / AI Engineer")
    open_links_flag = "--open-links" in sys.argv[1:]
    resume_path = Path(cli_path or "").expanduser().resolve()

    if resume_path.exists():
        engine = ResumeAIEngine()
        result = engine.run_pipeline(resume_path, target_role=cli_role)

        main_sec = result["main_section"]
        resume_sec = result["resume_section"]

        print("=========================================================")
        print("SECTION 1: MAIN (MISSED, FIX MY RESUME & KEY FEATURES)")
        print("=========================================================")
        print("\n[1] Missed Information in Resume:")
        for item in main_sec["missed_in_resume"] or ["None detected"]:
            print(f"  - {item}")

        print("\n[2] Fix My Resume (Rewrites & Action Checklist):")
        print(main_sec["fix_my_resume"].model_dump_json(indent=2))

        print("\n[3] Important Features & Role Fit:")
        print(json.dumps(main_sec["important_features"], indent=2))

        print("\n=========================================================")
        print("SECTION 2: RESUME DATA (LINKS, ACHIEVEMENTS, RESPONSIBILITIES)")
        print("=========================================================")
        print(f"Extracted {resume_sec['char_count']} characters.")
        print("Extracted Links:", resume_sec["extracted_links"])
        print(resume_sec["structured_resume"].model_dump_json(indent=2))

        if open_links_flag:
            opened_urls = open_resume_links(resume_sec["extracted_links"])
            print("\nOpened in browser:", opened_urls)
    else:
        print(
            f"'{resume_path}' not found in {Path.cwd()}. "
            "Pass a file path (e.g. `python career_ai.py path\\to\\resume.docx`) or set `RESUME_PATH`."
        )