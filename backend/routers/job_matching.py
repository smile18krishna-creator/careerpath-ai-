from sqlalchemy import true
from job_parser import normalize_skill_list
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, aliased, sessionmaker

from database import get_db
from job_fit import calculate_job_fit
from models import Job, Resume, Skill, User, job_skills, user_skills
from security import get_current_user, require_owner

router = APIRouter(
    prefix="/api/matching",
    tags=["Job Matching"]
)


def _match_result(
    user_id: int,
    job_id: int,
    job_title: str,
    user_skill_names: set[str],
    required_skill_names: set[str],
) -> dict:
    normalized_user_skills = set(normalize_skill_list(user_skill_names))
    normalized_required_skills = set(normalize_skill_list(required_skill_names))
    matching_skills = normalized_user_skills.intersection(normalized_required_skills)
    missing_skills = normalized_required_skills - normalized_user_skills
    match_percentage = (
        round(len(matching_skills) / len(normalized_required_skills) * 100, 2)
        if normalized_required_skills
        else 0
    )

    return {
        "user_id": user_id,
        "job_id": job_id,
        "job_title": job_title,
        "match_percentage": match_percentage,
        "matching_skills": sorted(matching_skills),
        "missing_skills": sorted(missing_skills),
    }


def _resume_skill_names(resume: Resume | None) -> set[str]:
    parsed_data = resume.parsed_data if resume and isinstance(resume.parsed_data, dict) else {}
    ai_analysis = parsed_data.get("ai_analysis")
    structured = (
        ai_analysis.get("structured_resume")
        if isinstance(ai_analysis, dict) else None
    )
    skills = parsed_data.get("skills")
    if not isinstance(skills, list) and isinstance(structured, dict):
        skills = structured.get("skills")
    return {
        skill for skill in skills
        if isinstance(skill, str) and skill.strip()
    } if isinstance(skills, list) else set()


def _job_role(job: Job) -> str:
    return (
        getattr(job, "role", None)
        or getattr(job, "category", None)
        or job.title
    )


@router.get("/{user_id}")
def match_user_with_all_jobs(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_owner(user_id, current_user)

    try:
        return _query_all_job_matches(db, user_id)
    except OperationalError as error:
        if not _is_transient_disconnect(error):
            raise

        bind = db.get_bind()
        db.invalidate()
        retry_db = sessionmaker(bind=bind, autoflush=False)()
        try:
            return _query_all_job_matches(retry_db, user_id)
        finally:
            retry_db.close()


def _is_transient_disconnect(error: OperationalError) -> bool:
    if error.connection_invalidated:
        return True

    message = str(error.orig).lower()
    return any(
        marker in message
        for marker in (
            "consuming input failed",
            "ssl error: unexpected eof",
            "ssl connection has been closed",
            "server closed the connection unexpectedly",
            "connection reset by peer",
            "broken pipe",
        )
    )


def _query_all_job_matches(db: Session, user_id: int) -> list[dict]:
    required_skill = aliased(Skill)
    user_skill = aliased(Skill)
    job_rows = (
        db.query(
            Job.id.label("job_id"),
            Job.title.label("job_title"),
            required_skill.name.label("skill_name"),
        )
        .select_from(User)
        .join(Job, true())
        .outerjoin(job_skills, job_skills.c.job_id == Job.id)
        .outerjoin(required_skill, required_skill.id == job_skills.c.skill_id)
        .filter(User.id == user_id)
    )
    user_rows = (
        db.query(
            user_skill.name.label("skill_name"),
        )
        .select_from(User)
        .outerjoin(user_skills, user_skills.c.user_id == User.id)
        .outerjoin(user_skill, user_skill.id == user_skills.c.skill_id)
        .filter(User.id == user_id)
    )
    job_rows = job_rows.all()
    user_rows = user_rows.all()
    if not job_rows and not user_rows:
        raise HTTPException(status_code=404, detail="User not found")

    user_skill_names = {
        row.skill_name for row in user_rows if row.skill_name is not None
    }
    job_skills_by_id = {}
    for row in job_rows:
        job = job_skills_by_id.setdefault(
            row.job_id,
            {"title": row.job_title, "required_skills": set()},
        )
        if row.skill_name is not None:
            job["required_skills"].add(row.skill_name)

    resume = (
        db.query(Resume)
        .filter(Resume.user_id == user_id)
        .order_by(Resume.uploaded_at.desc())
        .first()
    )
    candidate_skill_names = user_skill_names | _resume_skill_names(resume)
    jobs_by_id = {
        job.id: job
        for job in db.query(Job).filter(Job.id.in_(job_skills_by_id)).all()
    } if job_skills_by_id else {}
    results = []
    for job_id, job_data in sorted(job_skills_by_id.items()):
        result = _match_result(
            user_id,
            job_id,
            job_data["title"],
            candidate_skill_names,
            job_data["required_skills"],
        )
        job = jobs_by_id.get(job_id)
        if job:
            result.update(calculate_job_fit(
                resume.parsed_data if resume else {},
                job.title,
                job.description,
                sorted(normalize_skill_list(job_data["required_skills"])),
                result["matching_skills"],
                job.experience_requirement,
                role=_job_role(job),
            ))
        results.append(result)
    return results


@router.get("/{user_id}/{job_id}")
def match_user_with_job(
    user_id: int,
    job_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_owner(user_id, current_user)

    # Find user
    user = db.query(User).filter(User.id == user_id).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    # Find job
    job = db.query(Job).filter(Job.id == job_id).first()

    if not job:
        raise HTTPException(
            status_code=404,
            detail="Job not found"
        )

    # Get user skills
    resume = (
        db.query(Resume)
        .filter(Resume.user_id == user_id)
        .order_by(Resume.uploaded_at.desc())
        .first()
    )
    candidate_skill_names = {skill.name for skill in user.skills} | _resume_skill_names(resume)
    result = _match_result(
        user.id,
        job.id,
        job.title,
        candidate_skill_names,
        {skill.name for skill in job.required_skills},
    )
    result.update(calculate_job_fit(
        resume.parsed_data if resume else {},
        job.title,
        job.description,
        sorted(normalize_skill_list({skill.name for skill in job.required_skills})),
        sorted(
            set(normalize_skill_list(candidate_skill_names))
            & set(normalize_skill_list({skill.name for skill in job.required_skills}))
        ),
        job.experience_requirement,
        role=_job_role(job),
    ))
    return result