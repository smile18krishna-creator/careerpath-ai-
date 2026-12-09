
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pathlib import Path
import tempfile

from database import get_db
from models import Resume, User
from career_ai import ResumeAIEngine, ensure_ats_assessment
from security import get_current_user
from storage import download_object

router = APIRouter(
    prefix="/api/ai-resume",
    tags=["AI Resume Analysis"]
)


@router.post("/{resume_id}/analyze")
def analyze_resume_with_ai(
    resume_id: int,
    target_role: str = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):

    # Find resume in database
    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user.id,
    ).first()

    if not resume:
        raise HTTPException(
            status_code=404,
            detail="Resume not found"
        )

    try:
        with tempfile.TemporaryDirectory() as working_dir:
            file_path = Path(working_dir) / (resume.stored_filename or "resume.pdf")
            file_path.write_bytes(download_object(resume.file_path or resume.stored_filename))
            engine = ResumeAIEngine()
            result = engine.run_pipeline(
                file_path=file_path,
                target_role=target_role,
                strict_fail=True,
            )

        raw_suggested_roles = result["main_section"]["important_features"].get(
            "suggested_roles", []
        )
        suggested_roles = [
            role.strip()
            for role in raw_suggested_roles
            if isinstance(role, str) and role.strip()
        ] if isinstance(raw_suggested_roles, list) else []
        ats_assessment = ensure_ats_assessment({
            **result["resume_section"]["structured_resume"].model_dump(mode="json"),
            "ats_score": result.get("ats_score"),
            "ats_score_breakdown": result.get("ats_score_breakdown"),
        })

        # Convert Pydantic results into JSON
        ai_result = {
            "char_count": result["resume_section"]["char_count"],
            "extracted_links": result["resume_section"]["extracted_links"],
            "structured_resume": result["resume_section"]["structured_resume"].model_dump(),
            "suggested_roles": suggested_roles,
            "ats_score": ats_assessment["ats_score"],
            "ats_score_breakdown": ats_assessment["ats_score_breakdown"],
            "main_section": {
                "target_role": result["main_section"]["target_role"],
                "candidate_name": result["main_section"]["candidate_name"],
                "missed_in_resume": result["main_section"]["missed_in_resume"],
                "fix_my_resume": result["main_section"]["fix_my_resume"].model_dump(),
                "important_features": result["main_section"]["important_features"]
            }
        }

        # Save AI results
        resume.parsed_data = {
            **(resume.parsed_data or {}),
            "suggested_roles": ai_result["suggested_roles"],
            "ats_score": ai_result["ats_score"],
            "ats_score_breakdown": ai_result["ats_score_breakdown"],
            "ai_analysis": ai_result
        }

        resume.status = "ai_analyzed"

        db.commit()
        db.refresh(resume)

        return {
            "message": "AI resume analysis completed successfully",
            "resume_id": resume.id,
            "status": resume.status,
            "ai_analysis": ai_result
        }

    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="AI resume analysis failed.") from None


@router.get("/{resume_id}/analysis")
def get_ai_resume_analysis(
    resume_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):

    resume = db.query(Resume).filter(
        Resume.id == resume_id,
        Resume.user_id == current_user.id,
    ).first()

    if not resume:
        raise HTTPException(
            status_code=404,
            detail="Resume not found"
        )

    if not resume.parsed_data or "ai_analysis" not in resume.parsed_data:
        raise HTTPException(
            status_code=404,
            detail="AI analysis not found. Analyze the resume first."
        )

    return {
        "resume_id": resume.id,
        "filename": resume.original_filename,
        "status": resume.status,
        "ai_analysis": resume.parsed_data["ai_analysis"]
    }
