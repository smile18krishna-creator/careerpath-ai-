import io
import logging
import mimetypes
import os
import tempfile
import zipfile
from fastapi import APIRouter, UploadFile, File, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from sqlalchemy.sql import func
from pathlib import Path
from uuid import uuid4

from career_ai import ResumeAIEngine, ensure_ats_assessment, normalize_resume_url
from database import get_db
from models import Resume, User, Skill
from security import get_current_user, require_owner
from storage import (
    create_signed_upload_token,
    download_object,
    remove_object,
    remove_objects,
    StorageError,
    upload_object,
)


router = APIRouter(
    prefix="/api/resumes",
    tags=["Resumes"]
)

# Maximum file size: 10 MB
MAX_FILE_SIZE = 10 * 1024 * 1024

# Allowed formats
ALLOWED_EXTENSIONS = {".pdf", ".docx"}
logger = logging.getLogger(__name__)


def _resume_link_key(url: str) -> str:
    return url.strip().rstrip("/").lower()


class ResumeUploadIntent(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    size: int = Field(gt=0, le=MAX_FILE_SIZE)


class ResumeUploadCompletion(ResumeUploadIntent):
    path: str = Field(min_length=1, max_length=500)


def _validate_file_content(extension: str, content: bytes) -> None:
    if extension == ".pdf" and not content.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="Invalid PDF file")
    if extension != ".docx":
        return

    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            names = archive.namelist()
            if "[Content_Types].xml" not in names or "word/document.xml" not in names:
                raise HTTPException(status_code=400, detail="Invalid DOCX file")
            if archive.testzip() is not None:
                raise HTTPException(status_code=400, detail="Invalid DOCX file")
    except zipfile.BadZipFile:
        raise HTTPException(status_code=400, detail="Invalid DOCX file") from None


def _replace_user_resume(db: Session, user_id: int, resume: Resume) -> Resume:
    user = (
        db.query(User)
        .filter(User.id == user_id)
        .with_for_update()
        .first()
    )
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    previous_resumes = (
        db.query(Resume)
        .filter(Resume.user_id == user_id)
        .order_by(Resume.id.desc())
        .all()
    )
    new_path = resume.file_path or resume.stored_filename
    previous_paths = list(
        dict.fromkeys(
            previous.file_path or previous.stored_filename
            for previous in previous_resumes
            if (previous.file_path or previous.stored_filename)
            and (previous.file_path or previous.stored_filename) != new_path
        )
    )

    try:
        if previous_resumes:
            replacement = previous_resumes[0]
            replacement.original_filename = resume.original_filename
            replacement.stored_filename = resume.stored_filename
            replacement.file_path = resume.file_path
            replacement.parsed_data = None
            replacement.status = resume.status
            replacement.uploaded_at = func.now()
            for previous in previous_resumes[1:]:
                db.delete(previous)
        else:
            replacement = resume
            db.add(replacement)

        db.commit()
        db.refresh(replacement)
    except Exception:
        db.rollback()
        raise

    try:
        remove_objects(previous_paths)
    except Exception as error:
        logger.exception(
            "Unable to remove previous resume files after replacement for user_id=%s: %s",
            user_id,
            error,
        )

    return replacement


def _remove_failed_upload(path: str) -> None:
    try:
        remove_object(path)
    except Exception as error:
        logger.exception("Unable to remove failed resume upload %s: %s", path, error)
        raise HTTPException(
            status_code=503,
            detail="Resume replacement failed and the uploaded file could not be removed.",
        ) from error


def _save_replacement_resume(db: Session, resume: Resume) -> Resume:
    uploaded_path = resume.file_path or resume.stored_filename
    if not uploaded_path:
        raise HTTPException(status_code=500, detail="Uploaded resume has no storage path.")

    try:
        return _replace_user_resume(db, resume.user_id, resume)
    except Exception as error:
        db.rollback()
        logger.exception(
            "Resume replacement failed for user_id=%s: %s",
            resume.user_id,
            error,
        )
        try:
            _remove_failed_upload(uploaded_path)
        except HTTPException:
            raise
        if isinstance(error, HTTPException):
            raise
        raise HTTPException(
            status_code=503,
            detail="Unable to replace the previous resume.",
        ) from error


@router.post("/prepare-upload")
@router.post("/upload-url", include_in_schema=False)
def create_resume_upload_url(
    upload: ResumeUploadIntent,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    extension = Path(upload.filename).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Only PDF and DOCX files are allowed")

    try:
        user = db.query(User).filter(User.id == current_user.id).first()
    except SQLAlchemyError:
        logger.exception(
            "Unable to verify user record for resume upload, user_id=%s",
            current_user.id,
        )
        raise HTTPException(
            status_code=503,
            detail="Unable to verify your user record. Please retry.",
        ) from None

    if not user:
        raise HTTPException(
            status_code=404,
            detail="Your user record was not found. Please sign in again.",
        )

    object_key = f"users/{user.id}/{uuid4().hex}{extension}"
    try:
        token = create_signed_upload_token(object_key)
    except StorageError as error:
        logger.warning(
            "Unable to prepare resume upload for user_id=%s: %s",
            user.id,
            error,
        )
        raise HTTPException(status_code=503, detail=str(error)) from None
    except Exception:
        logger.exception("Unexpected error preparing resume upload for user_id=%s", user.id)
        raise HTTPException(
            status_code=503,
            detail="Unexpected error preparing the signed resume upload. Check backend logs.",
        ) from None

    return {
        "path": object_key,
        "token": token,
        "bucket": os.getenv("SUPABASE_STORAGE_BUCKET", "").strip(),
    }


@router.post("/complete-upload")
def complete_resume_upload(
    upload: ResumeUploadCompletion,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if not upload.path.startswith(f"users/{current_user.id}/"):
        raise HTTPException(status_code=404, detail="Resource not found")

    extension = Path(upload.filename).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        _remove_failed_upload(upload.path)
        raise HTTPException(status_code=400, detail="Only PDF and DOCX files are allowed")

    try:
        content = download_object(upload.path)
        if not content or len(content) > MAX_FILE_SIZE or len(content) != upload.size:
            raise HTTPException(status_code=400, detail="Uploaded file size is invalid")
        _validate_file_content(extension, content)
    except HTTPException:
        _remove_failed_upload(upload.path)
        raise
    except Exception:
        _remove_failed_upload(upload.path)
        raise HTTPException(
            status_code=503,
            detail="Unable to verify the uploaded resume.",
        ) from None

    resume = Resume(
        user_id=current_user.id,
        original_filename=upload.filename,
        stored_filename=Path(upload.path).name,
        file_path=upload.path,
        status="uploaded",
    )
    resume = _save_replacement_resume(db, resume)
    return {
        "message": "Resume uploaded successfully",
        "resume_id": resume.id,
        "user_id": resume.user_id,
        "filename": resume.original_filename,
        "status": resume.status,
    }


@router.post("/upload")
def upload_resume(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):

    if os.getenv("VERCEL") == "1" or os.getenv("ENVIRONMENT") == "production":
        raise HTTPException(
            status_code=400,
            detail="Use the signed upload flow configured for production.",
        )

    # Check file extension
    extension = Path(file.filename or "").suffix.lower()

    if extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Only PDF and DOCX files are allowed"
        )

    stored_filename = f"{uuid4().hex}{extension}"
    total_size = 0
    first_chunk = True
    content = bytearray()
    uploaded = False

    try:
        while True:
            chunk = file.file.read(1024 * 1024)
            if not chunk:
                break

            if first_chunk:
                if extension == ".pdf" and not chunk.startswith(b"%PDF-"):
                    raise HTTPException(status_code=400, detail="Invalid PDF file")
                if extension == ".docx" and not chunk.startswith(b"PK"):
                    raise HTTPException(status_code=400, detail="Invalid DOCX file")
                first_chunk = False

            total_size += len(chunk)
            if total_size > MAX_FILE_SIZE:
                raise HTTPException(status_code=413, detail="File size must not exceed 10 MB")
            content.extend(chunk)

        if total_size == 0:
            raise HTTPException(status_code=400, detail="Uploaded file is empty")

        _validate_file_content(extension, bytes(content))

        upload_object(
            stored_filename,
            bytes(content),
            mimetypes.guess_type(file.filename or "")[0] or "application/octet-stream",
        )
        uploaded = True

        new_resume = Resume(
            user_id=current_user.id,
            original_filename=file.filename,
            stored_filename=stored_filename,
            file_path=stored_filename,
            status="uploaded"
        )

        uploaded = False
        new_resume = _save_replacement_resume(db, new_resume)

        return {
            "message": "Resume uploaded successfully",
            "resume_id": new_resume.id,
            "user_id": new_resume.user_id,
            "filename": new_resume.original_filename,
            "status": new_resume.status
        }

    except HTTPException:
        db.rollback()
        if uploaded:
            _remove_failed_upload(stored_filename)
        raise
    except Exception:
        db.rollback()
        if uploaded:
            _remove_failed_upload(stored_filename)
        raise HTTPException(
            status_code=503,
            detail="Unable to store or replace the resume.",
        ) from None

    finally:
        file.file.close()

@router.get("/user/{user_id}")
def get_user_resumes(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_owner(user_id, current_user)

    # Check whether user exists
    user = db.query(User).filter(
        User.id == user_id
    ).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    # Get all resumes belonging to this user
    resumes = db.query(Resume).filter(
        Resume.user_id == user_id
    ).all()

    return {
        "user_id": user_id,
        "total_resumes": len(resumes),
        "resumes": [
            {
                "resume_id": resume.id,
                "filename": resume.original_filename,
                "status": resume.status,
                "uploaded_at": resume.uploaded_at
            }
            for resume in resumes
        ]
    }

@router.get("/{resume_id}/analyze")
def analyze_uploaded_resume(
    resume_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):

    # Find the resume in the database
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
            result = ResumeAIEngine().run_pipeline(file_path=file_path, strict_fail=True)

        resume_section = result["resume_section"]
        structured_resume = resume_section["structured_resume"].model_dump(mode="json")
        projects = structured_resume["projects"]
        project_urls = set()
        for project in projects:
            safe_project_links = []
            for raw_url in project.get("links", []):
                url = normalize_resume_url(raw_url)
                if not url:
                    continue
                key = _resume_link_key(url)
                if key not in project_urls:
                    safe_project_links.append(url)
                    project_urls.add(key)
            project["links"] = safe_project_links

        raw_profile_links = (
            resume_section.get("profile_links") or structured_resume["links"]
        )
        profile_links = []
        seen_profile_links = set()
        for link in raw_profile_links:
            if not isinstance(link, dict):
                continue
            url = normalize_resume_url(link.get("url"), allow_contact=True)
            if not url:
                continue
            key = _resume_link_key(url)
            if key in project_urls or key in seen_profile_links:
                continue
            label = link.get("label")
            profile_links.append({
                "label": label if isinstance(label, str) and label.strip() else "Link",
                "url": url,
            })
            seen_profile_links.add(key)
        structured_resume["links"] = profile_links
        for field in ("github_url", "linkedin_url", "portfolio_url"):
            url = normalize_resume_url(structured_resume.get(field))
            structured_resume[field] = (
                url if url and _resume_link_key(url) not in project_urls else None
            )
        normalized_skills = (
            resume_section["normalized_skills"] or structured_resume["skills"]
        )
        main_section = result["main_section"]
        important_features = main_section["important_features"]
        strengths = important_features.get("key_strengths", [])
        extracted_links = []
        seen_extracted_links = set()
        for raw_url in [
            *resume_section.get("extracted_links", []),
            *(link["url"] for link in profile_links),
        ]:
            url = normalize_resume_url(raw_url, allow_contact=True)
            if not url:
                continue
            key = _resume_link_key(url)
            if key not in project_urls and key not in seen_extracted_links:
                extracted_links.append(url)
                seen_extracted_links.add(key)
        main_section_data = {
            "target_role": main_section["target_role"],
            "candidate_name": main_section["candidate_name"],
            "missed_in_resume": main_section["missed_in_resume"],
            "fix_my_resume": main_section["fix_my_resume"].model_dump(mode="json"),
            "important_features": important_features,
        }
        raw_suggested_roles = important_features.get("suggested_roles", [])
        suggested_roles = [
            role.strip()
            for role in raw_suggested_roles
            if isinstance(role, str) and role.strip()
        ] if isinstance(raw_suggested_roles, list) else []
        analysis = {
            "name": structured_resume["full_name"],
            "email": structured_resume["email"],
            "phone": structured_resume["phone"],
            "location": structured_resume["location"],
            "skills": normalized_skills,
            "strengths": strengths,
            "suggested_roles": suggested_roles,
            "education": structured_resume["education"],
            "experience": structured_resume["experience"],
            "projects": structured_resume["projects"],
            "certifications": structured_resume["certifications"],
            "extracted_links": extracted_links,
            "profile_links": profile_links,
            "links": profile_links,
            "github_url": structured_resume["github_url"],
            "linkedin_url": structured_resume["linkedin_url"],
            "portfolio_url": structured_resume["portfolio_url"],
            "ai_analysis": {
                "char_count": resume_section["char_count"],
                "strengths": strengths,
                "suggested_roles": suggested_roles,
                "extracted_links": extracted_links,
                "profile_links": profile_links,
                "links": profile_links,
                "github_url": structured_resume["github_url"],
                "linkedin_url": structured_resume["linkedin_url"],
                "portfolio_url": structured_resume["portfolio_url"],
                "structured_resume": structured_resume,
                "skill_groups": [
                    group.model_dump(mode="json")
                    for group in resume_section["skill_groups"]
                ],
                "normalized_skills": normalized_skills,
                "main_section": main_section_data,
            },
        }
        analysis["ats_score"] = result.get(
            "ats_score", important_features.get("ats_score")
        )
        analysis["ats_score_breakdown"] = result.get(
            "ats_score_breakdown", important_features.get("ats_score_breakdown")
        )
        analysis = ensure_ats_assessment(analysis)
        analysis["ai_analysis"]["ats_score"] = analysis["ats_score"]
        analysis["ai_analysis"]["ats_score_breakdown"] = analysis[
            "ats_score_breakdown"
        ]
        resume.parsed_data = analysis
        resume.status = "ai_analyzed"

        db.commit()
        db.refresh(resume)

        return {
            "message": "Resume analysed successfully",
            "resume_id": resume.id,
            "status": resume.status,
            "analysis": analysis
        }

    except Exception:
        db.rollback()
        logger.exception("Gemini analysis failed for resume_id=%s", resume_id)
        raise HTTPException(
            status_code=503,
            detail="Gemini resume analysis failed. Please retry.",
        ) from None


@router.get("/{resume_id}/analysis")
def get_resume_analysis(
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

    if not resume.parsed_data:
        raise HTTPException(
            status_code=404,
            detail="Resume has not been analysed yet"
        )

    analysis = ensure_ats_assessment(resume.parsed_data)
    return {
        "resume_id": resume.id,
        "filename": resume.original_filename,
        "status": resume.status,
        "analysis": analysis
    }

@router.post("/{resume_id}/save-skills")
def save_resume_skills(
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

    if not resume.parsed_data:
        raise HTTPException(
            status_code=400,
            detail="Analyse the resume first"
        )

    user = db.query(User).filter(
        User.id == resume.user_id
    ).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found"
        )

    extracted_skills = resume.parsed_data.get("skills", [])

    added_skills = []
    existing_skills = []

    for skill_name in extracted_skills:

        skill = db.query(Skill).filter(
            Skill.name.ilike(skill_name)
        ).first()

        if not skill:
            skill = Skill(name=skill_name)
            db.add(skill)
            db.flush()

        if any(s.name.lower() == skill_name.lower() for s in user.skills):
            existing_skills.append(skill_name)
        else:
            user.skills.append(skill)
            added_skills.append(skill_name)

    db.commit()

    return {
        "message": "Resume skills saved successfully",
        "user_id": user.id,
        "added_skills": added_skills,
        "already_existing": existing_skills
    }
