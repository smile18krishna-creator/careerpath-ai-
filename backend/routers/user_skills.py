
import logging

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from database import get_db
from models import User, Skill
from schemas import UserSkillCreate, SkillResponse
from security import get_current_user, require_owner

router = APIRouter(
    prefix="/api/users",
    tags=["User Skills"]
)

logger = logging.getLogger(__name__)


def _add_skill(db: Session, user: User, skill_data: UserSkillCreate):
    skill_name = skill_data.skill_name.strip()
    if not skill_name:
        raise HTTPException(status_code=422, detail="Skill name cannot be empty")

    try:
        skill = db.query(Skill).filter(Skill.name.ilike(skill_name)).first()
        if not skill:
            skill = Skill(name=skill_name)
            db.add(skill)
            db.flush()

        if skill not in user.skills:
            user.skills.append(skill)
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        logger.exception("Could not add skill for user_id=%s: %s", user.id, error)
        raise HTTPException(
            status_code=503,
            detail="Could not save skill to the profile database.",
        ) from error

    return {
        "message": "Skill added successfully",
        "user_id": user.id,
        "skill": {"id": skill.id, "name": skill.name},
    }


def _remove_skill(db: Session, user: User, skill_id: int):
    skill = next((item for item in user.skills if item.id == skill_id), None)
    if not skill:
        raise HTTPException(status_code=404, detail="Skill not found in user profile")

    try:
        user.skills.remove(skill)
        db.commit()
    except SQLAlchemyError as error:
        db.rollback()
        logger.exception(
            "Could not remove skill_id=%s for user_id=%s: %s",
            skill_id,
            user.id,
            error,
        )
        raise HTTPException(
            status_code=503,
            detail="Could not remove skill from the profile database.",
        ) from error

    return {
        "message": "Skill removed successfully",
        "user_id": user.id,
        "skill_id": skill_id,
    }


@router.get("/me/skills")
def get_my_skills(current_user: User = Depends(get_current_user)):
    return {
        "user_id": current_user.id,
        "skills": [
            SkillResponse.model_validate(skill).model_dump()
            for skill in current_user.skills
        ],
    }


@router.post("/me/skills")
def add_my_skill(
    skill_data: UserSkillCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _add_skill(db, current_user, skill_data)


@router.delete("/me/skills/{skill_id}")
def remove_my_skill(
    skill_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _remove_skill(db, current_user, skill_id)


# API 1: Add skill to a user
@router.post("/{user_id}/skills")
def add_user_skill(
    user_id: int,
    skill_data: UserSkillCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_owner(user_id, current_user)
    user = db.query(User).filter(
        User.id == user_id
    ).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    return _add_skill(db, user, skill_data)


# API 2: Get all skills of a user
@router.get("/{user_id}/skills",
            response_model=list[SkillResponse])
def get_user_skills(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_owner(user_id, current_user)
    user = db.query(User).filter(
        User.id == user_id
    ).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    return user.skills


@router.delete("/{user_id}/skills/{skill_id}")
def remove_user_skill(
    user_id: int,
    skill_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_owner(user_id, current_user)
    user = db.query(User).filter(User.id == user_id).first()

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    return _remove_skill(db, user, skill_id)
