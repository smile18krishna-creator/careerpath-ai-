import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from database import Base, engine
from routers import ai_resume, applications, github, job_matching, jobs
from routers import learning_recommendations, resume_analysis, resumes, skill_gap
from routers import user_skills, users
import models


IS_PRODUCTION = os.getenv("VERCEL") == "1" or os.getenv("ENVIRONMENT") == "production"
required_production_settings = {
    "AUTH_SECRET_KEY",
    "DATABASE_URL",
    "FRONTEND_ORIGINS",
    "GOOGLE_CLIENT_ID",
    "GEMINI_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
}
missing_settings = sorted(
    name for name in required_production_settings if not os.getenv(name)
)
if IS_PRODUCTION and missing_settings:
    raise RuntimeError(
        "Missing required production settings: " + ", ".join(missing_settings)
    )
if IS_PRODUCTION and len(os.environ["AUTH_SECRET_KEY"].encode("utf-8")) < 32:
    raise RuntimeError("AUTH_SECRET_KEY must contain at least 32 bytes")

Base.metadata.create_all(bind=engine)

allowed_origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv(
        "FRONTEND_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if origin.strip()
]

app = FastAPI(
    title="CareerPath AI API",
    description="Backend API for CareerPath AI",
    version="1.0.0",
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.middleware("http")
async def validate_write_origin(request: Request, call_next):
    if IS_PRODUCTION and request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        if request.headers.get("origin") not in allowed_origins:
            return JSONResponse(status_code=403, content={"detail": "Invalid request origin"})
    return await call_next(request)


app.include_router(users.router)
app.include_router(resumes.router)
app.include_router(jobs.router)
app.include_router(user_skills.router)
app.include_router(job_matching.router)
app.include_router(skill_gap.router)
app.include_router(learning_recommendations.router)
app.include_router(applications.router)
app.include_router(resume_analysis.router)
app.include_router(ai_resume.router)
app.include_router(github.router)


@app.get("/")
def home():
    return {
        "message": "Welcome to CareerPath AI Backend!",
        "status": "Running successfully",
    }


@app.get("/health")
def health_check():
    return {"status": "healthy"}
