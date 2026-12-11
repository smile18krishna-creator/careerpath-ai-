import os
from dotenv import load_dotenv
from supabase import create_client
from job_experience import classify_job_experience

load_dotenv(encoding="utf-8-sig")

url = (os.getenv("SUPABASE_URL") or "").strip()
key = (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or os.getenv("SUPABASE_KEY") or "").strip()

print("Loaded URL:", repr(url))  # இது சரியா வருதான்னு காட்டும்
supabase = create_client(url, key)
jobs_data = [
    {
        "title": "Full Stack Web Developer Intern",
        "company": "Dexterz Technology",
        "location": "Remote",
        "job_type": "Internship",
        "description": "Build modern web apps using React, FastAPI, Python, and SQL.",
        "source_url": "https://www.linkedin.com/jobs/",
        "skills": ["React", "FastAPI", "Python", "SQL"],
    },
    {
        "title": "AI Engineer - Fresher",
        "company": "Identixweb",
        "location": "India",
        "job_type": "Full-time",
        "description": "Develop LLM, RAG pipelines, and AI integrations in Python.",
        "source_url": "https://www.linkedin.com/jobs/",
        "skills": ["Python", "LLMs", "RAG", "APIs"],
    },
    {
        "title": "Backend Developer Intern",
        "company": "ThinkNovaa Pvt. Ltd.",
        "location": "Bengaluru, Karnataka",
        "job_type": "Internship",
        "description": "Work on REST APIs, Python backend services, and PostgreSQL.",
        "source_url": "https://www.linkedin.com/jobs/",
        "skills": ["Python", "FastAPI", "PostgreSQL", "Git"],
    },
    {
        "title": "Software Developer",
        "company": "Classic Technologies",
        "location": "Chennai, Tamil Nadu",
        "job_type": "Full-time",
        "description": "Full-stack software development with React, Node.js, and Python.",
        "source_url": "https://www.indeed.com/",
        "skills": ["React", "JavaScript", "Python", "SQL"],
    },
]

def get_or_create_skill(skill_name: str) -> int:
    existing = supabase.table("skills").select("id").ilike("name", skill_name).execute()
    if existing.data:
        return existing.data[0]["id"]
    created = supabase.table("skills").insert({"name": skill_name}).execute()
    return created.data[0]["id"]

inserted_jobs = 0
for item in jobs_data:
    skill_list = item.pop("skills")
    experience = classify_job_experience(item)
    job_res = supabase.table("jobs").insert({**item, **experience}).execute()
    job_id = job_res.data[0]["id"]
    inserted_jobs += 1

    for s_name in skill_list:
        skill_id = get_or_create_skill(s_name)
        supabase.table("job_skills").insert({"job_id": job_id, "skill_id": skill_id}).execute()

print(f"Successfully inserted {inserted_jobs} jobs with skills!")