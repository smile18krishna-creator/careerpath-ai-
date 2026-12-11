import csv
import os
import re
from dotenv import load_dotenv
from supabase import create_client
from job_parser import append_experience_requirement, format_experience_row
from job_experience import classify_job_experience

load_dotenv(encoding="utf-8-sig")

url = (os.getenv("SUPABASE_URL") or "").strip()
key = (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_KEY") or "").strip()
supabase = create_client(url, key)

CSV_PATH = os.path.join("data", "raw_jobs.csv")


def fetch_all(table: str, columns: str) -> list[dict]:
    rows = []
    start = 0
    page_size = 1000
    while True:
        batch = (
            supabase.table(table)
            .select(columns)
            .range(start, start + page_size - 1)
            .execute()
            .data
            or []
        )
        rows.extend(batch)
        if len(batch) < page_size:
            return rows
        start += page_size


# Load existing skills & jobs to prevent duplicates
existing_skills = fetch_all("skills", "id, name")
skill_cache = {row["name"].strip().lower(): row["id"] for row in existing_skills}

existing_job_ids = {}
for row in fetch_all("jobs", "id, title, company, description"):
    job_key = (row["title"].strip().lower(), row["company"].strip().lower())
    existing_job_ids.setdefault(job_key, row)

def clean_skills(raw_skills: str) -> list[str]:
    if not raw_skills:
        return []
    cleaned_str = re.sub(r"[\[\]'\"]", "", raw_skills)
    items = [s.strip() for s in re.split(r"[,;|/]", cleaned_str) if s.strip()]
    valid = []
    seen = set()
    for s in items:
        if 1 < len(s) <= 35 and s.lower() not in seen:
            seen.add(s.lower())
            valid.append(s)
    return valid[:15]

def clean_job_type(raw_exp: str, raw_type: str) -> str | None:
    text = f"{raw_exp} {raw_type}".lower()
    if "intern" in text:
        return "Internship"
    if "part" in text:
        return "Part-time"
    if "contract" in text:
        return "Contract"
    if "full-time" in text or "full time" in text or "permanent" in text:
        return "Full-time"
    return None


def format_experience(row: dict) -> str:
    return format_experience_row(row)


def format_location(row: dict) -> str:
    location = (row.get("location") or row.get("Location") or "").strip()
    if location:
        return location

    parts = [
        (row.get(column) or "").strip()
        for column in ("city", "state", "country")
    ]
    return ", ".join(
        part for part in parts if part and part.lower() not in {"not specified", "n/a", "unknown"}
    )

inserted_count = 0
skipped_count = 0
duplicate_count = 0
incomplete_count = 0
processed_count = 0
source_jobs = {}
new_jobs = []

with open(CSV_PATH, mode="r", encoding="utf-8-sig", errors="replace") as f:
    reader = csv.DictReader(f)
    print("Detected CSV columns:", reader.fieldnames)
    if not reader.fieldnames or not {"title", "company"}.issubset(reader.fieldnames):
        raise ValueError("CSV must contain title and company columns.")

    for row in reader:
        processed_count += 1
        title = (row.get("title") or row.get("job_title") or row.get("Title") or "").strip()[:200]
        company = (row.get("company") or row.get("company_name") or row.get("Company") or "").strip()[:150]
        location = format_location(row)
        raw_exp = format_experience(row)
        experience = classify_job_experience(row)
        raw_type = (row.get("job_type") or row.get("type") or "").strip()
        description = (row.get("description") or row.get("job_description") or "").strip()
        source_url = (row.get("source_url") or row.get("url") or row.get("job_url") or row.get("apply_link") or row.get("link") or "").strip()
        raw_skills = row.get("skills") or row.get("Skills") or row.get("key_skills") or ""

        if not title or not company:
            skipped_count += 1
            incomplete_count += 1
            continue

        job_key = (title.lower(), company.lower())
        if job_key in source_jobs:
            skipped_count += 1
            duplicate_count += 1
            job = source_jobs[job_key]
        elif job_key in existing_job_ids:
            skipped_count += 1
            duplicate_count += 1
            existing = existing_job_ids[job_key]
            job = {
                "key": job_key,
                "id": existing["id"],
                "payload": None,
                "description": existing.get("description") or "",
                "original_description": existing.get("description") or "",
                "experience": experience,
                "skills": {},
            }
            source_jobs[job_key] = job
        else:
            job = {
                "key": job_key,
                "id": None,
                "payload": {
                    "title": title,
                    "company": company,
                    "location": location[:150] or None,
                    "job_type": clean_job_type(raw_exp, raw_type or title),
                    "description": append_experience_requirement(
                        description[:3800],
                        raw_exp,
                    ),
                    "source_url": source_url[:500] or None,
                    **experience,
                },
                "description": append_experience_requirement(description[:3800], raw_exp) or "",
                "experience": experience,
                "skills": {},
            }
            source_jobs[job_key] = job
            new_jobs.append(job)

        if raw_exp:
            job["description"] = append_experience_requirement(job.get("description"), raw_exp) or ""
            if job["payload"] is not None:
                job["payload"]["description"] = job["description"][:4000] or None

        for skill in clean_skills(raw_skills):
            job["skills"].setdefault(skill.lower(), skill)

new_skills = {}
for job in source_jobs.values():
    for key_lower, skill in job["skills"].items():
        if key_lower not in skill_cache:
            new_skills.setdefault(key_lower, skill)

batch_size = 100
new_skill_items = list(new_skills.items())
for start in range(0, len(new_skill_items), batch_size):
    skill_batch = new_skill_items[start:start + batch_size]
    created = (
        supabase.table("skills")
        .insert([{"name": name} for _, name in skill_batch])
        .execute()
        .data
        or []
    )
    if len(created) != len(skill_batch):
        raise RuntimeError("Supabase returned an incomplete skills insert batch.")
    for skill in created:
        skill_cache[skill["name"].strip().lower()] = skill["id"]

for start in range(0, len(new_jobs), batch_size):
    job_batch = new_jobs[start:start + batch_size]
    created = (
        supabase.table("jobs")
        .insert([job["payload"] for job in job_batch])
        .execute()
        .data
        or []
    )
    if len(created) != len(job_batch):
        raise RuntimeError("Supabase returned an incomplete jobs insert batch.")

    job_ids = {
        (job["title"].strip().lower(), job["company"].strip().lower()): job["id"]
        for job in created
    }
    for job in job_batch:
        job["id"] = job_ids.get(job["key"])
        if job["id"] is None:
            raise RuntimeError("Supabase did not return an ID for an inserted job.")

    inserted_count += len(job_batch)
    print(f"Uploaded {inserted_count} jobs...")

updated_experience_count = 0
for job in source_jobs.values():
    if job["payload"] is None:
        updates = job["experience"]
        if (
            job.get("description")
            and job["description"] != job["original_description"]
        ):
            updates["description"] = job["description"][:4000]
        (
            supabase.table("jobs")
            .update(updates)
            .eq("id", job["id"])
            .execute()
        )
        updated_experience_count += 1

existing_links = {
    (row["job_id"], row["skill_id"])
    for row in fetch_all("job_skills", "job_id, skill_id")
}
links = []
for job in source_jobs.values():
    for skill_key in job["skills"]:
        pair = (job["id"], skill_cache[skill_key])
        if pair not in existing_links:
            links.append({"job_id": pair[0], "skill_id": pair[1]})

link_count = 0
for link_start in range(0, len(links), 500):
    link_batch = links[link_start:link_start + 500]
    supabase.table("job_skills").insert(link_batch).execute()
    link_count += len(link_batch)

print(
    f"Done! Processed: {processed_count} jobs | Uploaded: {inserted_count} jobs | "
    f"Existing jobs updated with experience: {updated_experience_count} | "
    f"Skipped: {skipped_count} jobs (duplicates: {duplicate_count}, "
    f"incomplete: {incomplete_count}) | Job-skill links added/repaired: {link_count}"
)