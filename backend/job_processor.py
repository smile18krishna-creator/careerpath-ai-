
import csv
from pathlib import Path

from database import SessionLocal
from job_experience import classify_job_experience
from models import Job, Skill
from job_parser import (
    append_experience_requirement,
    format_experience_row,
    get_experience_requirement,
    normalize_skill,
)


CSV_FILE = Path(__file__).parent / "data" / "raw_jobs.csv"


def clean_value(value):
    value = (value or "").strip()

    if value.lower() in ("", "not specified", "n/a", "none"):
        return ""

    return value


def process_jobs():
    db = SessionLocal()

    imported = 0
    skipped = 0
    skills_added = 0
    experience_updated = 0

    try:
        with open(CSV_FILE, "r", encoding="utf-8-sig", newline="") as file:
            reader = csv.DictReader(file)

            for row in reader:

                title = clean_value(row.get("title"))
                company = clean_value(row.get("company"))
                link = clean_value(row.get("link"))

                if not title or not company:
                    skipped += 1
                    continue

                experience = classify_job_experience(row)

                city = clean_value(row.get("city"))
                state = clean_value(row.get("state"))
                country = clean_value(row.get("country"))

                location = ", ".join(
                    part for part in [city, state, country] if part
                )

                # Prevent duplicate imports
                if link:
                    existing_job = db.query(Job).filter(
                        Job.source_url == link
                    ).first()
                else:
                    existing_job = db.query(Job).filter(
                        Job.title == title,
                        Job.company == company,
                        Job.location == location
                    ).first()

                experience_requirement = format_experience_row(row)
                if existing_job:
                    if (
                        experience_requirement
                        and not get_experience_requirement(existing_job.description)
                    ):
                        existing_job.description = append_experience_requirement(
                            existing_job.description,
                            experience_requirement,
                        )
                    existing_job.experience_min_years = experience["experience_min_years"]
                    existing_job.experience_max_years = experience["experience_max_years"]
                    existing_job.experience_level = experience["experience_level"]
                    experience_updated += 1
                    skipped += 1
                    continue

                # Store additional information in description
                description = (
                    f"Source: {clean_value(row.get('source'))}\n"
                    f"Original Job ID: {clean_value(row.get('job_id'))}\n"
                    f"Experience Required: {experience_requirement or 'Not specified'}\n"
                    f"Minimum Experience: {clean_value(row.get('min_experience_years'))} years\n"
                    f"Maximum Experience: {clean_value(row.get('max_experience_years'))} years\n"
                    f"Required Degree: {clean_value(row.get('degree_required'))}\n"
                    f"Specialization: {clean_value(row.get('specialization_required'))}\n"
                    f"Collected At: {clean_value(row.get('collected_at'))}"
                )

                new_job = Job(
                    title=title,
                    company=company,
                    location=location or None,
                    description=description,
                    source_url=link or None,
                    experience_min_years=experience["experience_min_years"],
                    experience_max_years=experience["experience_max_years"],
                    experience_level=experience["experience_level"],
                )

                # Add job to database
                db.add(new_job)
                db.flush()

                # Add required skills
                raw_skills = clean_value(row.get("skills"))

                # Remove extra job metadata from the skills field
                raw_skills = raw_skills.split("Work Location:")[0].strip()

                for item in raw_skills.split(","):
                    skill_name = normalize_skill(item)

                    if not skill_name:
                        continue

                    if len(skill_name) > 100:
                        continue

                    skill = db.query(Skill).filter(
                        Skill.name.ilike(skill_name)
                    ).first()

                    if not skill:
                        skill = Skill(name=skill_name)
                        db.add(skill)
                        db.flush()
                        skills_added += 1

                    if skill not in new_job.required_skills:
                        new_job.required_skills.append(skill)

                imported += 1

        db.commit()

        print("JOB IMPORT COMPLETED")
        print("Jobs imported:", imported)
        print("Existing jobs updated with experience:", experience_updated)
        print("Jobs skipped:", skipped)
        print("New skills added:", skills_added)

    except Exception as error:
        db.rollback()
        print("Import failed:", error)

    finally:
        db.close()


if __name__ == "__main__":
    process_jobs()
