from sqlalchemy import literal, true
from job_parser import normalize_skill_list
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, aliased

from database import get_db
from models import Job, Skill, User, job_skills, user_skills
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


@router.get("/{user_id}")
def match_user_with_all_jobs(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_owner(user_id, current_user)

    required_skill = aliased(Skill)
    user_skill = aliased(Skill)
    job_rows = (
        db.query(
            User.id.label("user_id"),
            Job.id.label("job_id"),
            Job.title.label("job_title"),
            required_skill.name.label("skill_name"),
            literal("required").label("skill_type"),
        )
        .select_from(User)
        .join(Job, true())
        .outerjoin(job_skills, job_skills.c.job_id == Job.id)
        .outerjoin(required_skill, required_skill.id == job_skills.c.skill_id)
        .filter(User.id == user_id)
    )
    user_rows = (
        db.query(
            User.id.label("user_id"),
            literal(None, type_=Job.id.type).label("job_id"),
            literal(None, type_=Job.title.type).label("job_title"),
            user_skill.name.label("skill_name"),
            literal("user").label("skill_type"),
        )
        .select_from(User)
        .outerjoin(user_skills, user_skills.c.user_id == User.id)
        .outerjoin(user_skill, user_skill.id == user_skills.c.skill_id)
        .filter(User.id == user_id)
    )
    rows = job_rows.union_all(user_rows).all()
    if not rows:
        raise HTTPException(status_code=404, detail="User not found")

    user_skill_names = set()
    job_skills_by_id = {}
    for row in rows:
        if row.skill_type == "user":
            if row.skill_name is not None:
                user_skill_names.add(row.skill_name)
            continue
        if row.job_id is None:
            continue

        job = job_skills_by_id.setdefault(
            row.job_id,
            {"title": row.job_title, "required_skills": set()},
        )
        if row.skill_name is not None:
            job["required_skills"].add(row.skill_name)

    return [
        _match_result(
            user_id,
            job_id,
            job["title"],
            user_skill_names,
            job["required_skills"],
        )
        for job_id, job in sorted(job_skills_by_id.items())
    ]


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
    return _match_result(
        user.id,
        job.id,
        job.title,
        {skill.name for skill in user.skills},
        {skill.name for skill in job.required_skills},
    )