
from sqlalchemy import (
    Column, Float, Integer, String, Text, DateTime,
    ForeignKey, Table, JSON, UniqueConstraint
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from database import Base
from job_parser import get_job_experience_requirement


# Many-to-many: users and skills
user_skills = Table(
    "user_skills",
    Base.metadata,
    Column("user_id", Integer, ForeignKey("users.id"), primary_key=True),
    Column("skill_id", Integer, ForeignKey("skills.id"), primary_key=True)
)


# Many-to-many: jobs and required skills
job_skills = Table(
    "job_skills",
    Base.metadata,
    Column("job_id", Integer, ForeignKey("jobs.id"), primary_key=True),
    Column("skill_id", Integer, ForeignKey("skills.id"), primary_key=True)
)


# 1. USERS TABLE
class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String(100), nullable=False)
    email = Column(String(150), unique=True, index=True, nullable=False)
    location = Column(String(150))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    resumes = relationship("Resume", back_populates="user")
    skills = relationship(
        "Skill",
        secondary=user_skills,
        back_populates="users"
    )
    applications = relationship("Application", back_populates="user")


# 2. RESUMES TABLE
class Resume(Base):
    __tablename__ = "resumes"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    original_filename = Column(String(255), nullable=False)
    stored_filename = Column(String(255))
    file_path = Column(String(500))
    parsed_data = Column(JSON)
    status = Column(String(50), default="uploaded")
    uploaded_at = Column(DateTime(timezone=True), server_default=func.now())

    user = relationship("User", back_populates="resumes")


# 3. JOBS TABLE
class Job(Base):
    __tablename__ = "jobs"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(150), nullable=False)
    company = Column(String(150), nullable=False)
    location = Column(String(150))
    job_type = Column(String(50))
    description = Column(Text)
    source_url = Column(String(500))
    experience_min_years = Column(Float)
    experience_max_years = Column(Float)
    experience_level = Column(
        String(32),
        nullable=True,
    )
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    @property
    def experience_requirement(self):
        return get_job_experience_requirement(
            self.description,
            self.source_url,
            self.title,
            self.company,
        )

    required_skills = relationship(
        "Skill",
        secondary=job_skills,
        back_populates="jobs"
    )
    applications = relationship("Application", back_populates="job")


# 4. SKILLS TABLE
class Skill(Base):
    __tablename__ = "skills"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, nullable=False)

    users = relationship(
        "User",
        secondary=user_skills,
        back_populates="skills"
    )
    jobs = relationship(
        "Job",
        secondary=job_skills,
        back_populates="required_skills"
    )


# 5. APPLICATIONS TABLE
class Application(Base):
    __tablename__ = "applications"

    __table_args__ = (
        UniqueConstraint("user_id", "job_id", name="unique_user_job"),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    job_id = Column(Integer, ForeignKey("jobs.id"), nullable=False)
    status = Column(String(50), default="saved")
    applied_at = Column(DateTime(timezone=True))
    notes = Column(Text)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    user = relationship("User", back_populates="applications")
    job = relationship("Job", back_populates="applications")
