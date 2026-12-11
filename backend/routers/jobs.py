
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from job_parser import append_experience_requirement
from models import Job, Skill, User
from schemas import JobCreate, JobResponse, JobSkillCreate, SkillResponse
from security import get_current_user

router = APIRouter(
    prefix="/api/jobs",
    tags=["Jobs"]
)


# API 1: Add a new job
@router.post("/", response_model=JobResponse)
def create_job(
    job_data: JobCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    new_job = Job(
        title=job_data.title,
        company=job_data.company,
        location=job_data.location,
        job_type=job_data.job_type,
        description=append_experience_requirement(
            job_data.description,
            job_data.experience_requirement,
        ),
        source_url=job_data.source_url,
        experience_min_years=job_data.experience_min_years,
        experience_max_years=job_data.experience_max_years,
        experience_level=job_data.experience_level,
    )

    db.add(new_job)
    db.commit()
    db.refresh(new_job)

    return new_job


# API 2: View and filter jobs
@router.get("/", response_model=list[JobResponse])
def get_jobs(
    search: str | None = None,
    location: str | None = None,
    job_type: str | None = None,
    db: Session = Depends(get_db)
):
    query = db.query(Job)

    if search:
        query = query.filter(
            (Job.title.ilike(f"%{search}%")) |
            (Job.company.ilike(f"%{search}%"))
        )

    if location:
        query = query.filter(
            Job.location.ilike(f"%{location}%")
        )

    if job_type:
        query = query.filter(
            Job.job_type.ilike(f"%{job_type}%")
        )

    jobs = query.order_by(Job.id.desc()).all()

    return jobs


# API 3: Add a skill to a job
@router.post("/{job_id}/skills")
def add_job_skill(
    job_id: int,
    skill_data: JobSkillCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    job = db.query(Job).filter(Job.id == job_id).first()

    if not job:
        raise HTTPException(
            status_code=404,
            detail="Job not found"
        )

    skill_name = skill_data.skill_name.strip()

    if not skill_name:
        raise HTTPException(
            status_code=400,
            detail="Skill name cannot be empty"
        )

    skill = db.query(Skill).filter(
        Skill.name.ilike(skill_name)
    ).first()

    if not skill:
        skill = Skill(name=skill_name)
        db.add(skill)
        db.flush()

    if skill not in job.required_skills:
        job.required_skills.append(skill)

    db.commit()

    return {
        "message": "Skill added successfully",
        "job_id": job.id,
        "skill": skill.name
    }


# API 4: Get all skills for a job
@router.get("/{job_id}/skills", response_model=list[SkillResponse])
def get_job_skills(
    job_id: int,
    db: Session = Depends(get_db)
):
    job = db.query(Job).filter(Job.id == job_id).first()

    if not job:
        raise HTTPException(
            status_code=404,
            detail="Job not found"
        )

    return job.required_skills
