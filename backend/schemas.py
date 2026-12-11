
from pydantic import BaseModel, Field, ConfigDict, field_validator
from typing import Literal, Optional


ExperienceLevel = Literal[
    "Entry Level",
    "Mid-Level",
    "Senior Level",
    "Lead/Principal",
    "Unknown",
]


# Data received during registration
class UserCreate(BaseModel):

    full_name: str = Field(min_length=2, max_length=100)

    email: str = Field(
        pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
    )

    location: Optional[str] = None


class GoogleAuthRequest(BaseModel):
    id_token: str = Field(min_length=1)


# Data returned after registration
class UserResponse(BaseModel):

    id: int
    full_name: str
    email: str
    location: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

# from typing import Optional
# from pydantic import BaseModel, Field, ConfigDict


# Information required to create a job
class JobCreate(BaseModel):

    title: str = Field(min_length=2, max_length=150)
    company: str = Field(min_length=2, max_length=150)

    location: Optional[str] = None
    job_type: Optional[str] = None
    description: Optional[str] = None
    source_url: Optional[str] = None
    experience_requirement: Optional[str] = None
    experience_min_years: Optional[float] = None
    experience_max_years: Optional[float] = None
    experience_level: Optional[ExperienceLevel] = "Unknown"


# Information returned by the API
class JobResponse(BaseModel):

    id: int
    title: str
    company: str
    location: Optional[str] = None
    job_type: Optional[str] = None
    description: Optional[str] = None
    source_url: Optional[str] = None
    experience_requirement: Optional[str] = None
    experience_min_years: Optional[float] = None
    experience_max_years: Optional[float] = None
    experience_level: Optional[ExperienceLevel] = None

    model_config = ConfigDict(from_attributes=True)
class JobSkillCreate(BaseModel):
    skill_name: str = Field(min_length=1, max_length=100)


class SkillResponse(BaseModel):
    id: int
    name: str

    model_config = ConfigDict(from_attributes=True)


class UserSkillCreate(BaseModel):
    skill_name: str = Field(min_length=1, max_length=100)

    @field_validator("skill_name", mode="before")
    @classmethod
    def trim_skill_name(cls, value):
        return value.strip() if isinstance(value, str) else value

class ApplicationCreate(BaseModel):
    notes: Optional[str] = None


class ApplicationStatusUpdate(BaseModel):
    status: str = Field(
        pattern="^(saved|applied|interview|rejected|accepted)$"
    )


class ApplicationResponse(BaseModel):
    id: int
    user_id: int
    job_id: int
    status: str
    notes: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)