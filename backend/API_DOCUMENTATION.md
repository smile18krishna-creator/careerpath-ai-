
# CareerPath AI – Backend API Documentation

## Base URL

http://localhost:8000

## Frontend Configuration

Frontend URL: http://localhost:5173

CORS is configured to allow:
- http://localhost:5173
- http://127.0.0.1:5173

Google Sign-In also requires the frontend origin to be listed under
**Authorized JavaScript origins** for the OAuth client in Google Cloud Console.

---

## 1. User Authentication

### Register User
- Method: POST
- Endpoint: `/api/users/register`
- Content-Type: application/json

Request:
```json
{
  "full_name": "John Mathew",
  "email": "john@gmail.com",
  "location": "Chennai"
}
```

### Google Sign-in
- Method: POST
- Endpoint: `/api/users/google`

Request:
```json
{
  "id_token": "GOOGLE_ID_TOKEN"
}
```

### Get Current User
- Method: GET
- Endpoint: `/api/users/me`
- Authentication: `careerpath_session` HTTP-only cookie

---

## 2. Resume Management

### Upload Resume
- Method: POST
- Endpoint: `/api/resumes/upload`
- Content-Type: multipart/form-data

Fields:
- `user_id`: integer
- `file`: PDF or DOCX file (maximum 10 MB)

### Get User Resumes
- Method: GET
- Endpoint: `/api/resumes/user/{user_id}`

### Analyze Resume
- Method: GET
- Endpoint: `/api/resumes/{resume_id}/analyze`

### Get Resume Analysis
- Method: GET
- Endpoint: `/api/resumes/{resume_id}/analysis`

Analysis responses include:
- `projects`: structured project entries with project-specific repository/demo URLs in `links`
- `profile_links`: general profile/contact links, separate from project links
- `extracted_links`: profile/contact URLs only; project URLs remain on their matching projects

### Save Resume Skills
- Method: POST
- Endpoint: `/api/resumes/{resume_id}/save-skills`

---

## 3. AI Resume Analysis

### Analyze Resume with AI
- Method: POST
- Endpoint: `/api/ai-resume/{resume_id}/analyze`
- Optional query parameter: `target_role`

Example:
`/api/ai-resume/1/analyze?target_role=Python Developer`

### Get AI Resume Analysis
- Method: GET
- Endpoint: `/api/ai-resume/{resume_id}/analysis`

---

## 4. Job Management

### Get Jobs
- Method: GET
- Endpoint: `/api/jobs/`
- Optional query parameters:
  - `search`
  - `location`
  - `job_type`

Job responses include `experience_min_years`, `experience_max_years`, and
`experience_level`. The level is one of `Entry Level`, `Mid-Level`,
`Senior Level`, `Lead/Principal`, or `Unknown`; it may be null for records
without a stored classification.

Example:
`/api/jobs/?search=Python&location=Chennai`

### Create Job
- Method: POST
- Endpoint: `/api/jobs/`
- Optional experience fields:
  - `experience_min_years`
  - `experience_max_years`
  - `experience_level` (defaults to `Unknown`)

For an existing database, run
`.\venv\Scripts\python.exe migrations\apply_job_experience.py` from
`backend\` before starting the updated API. The script creates a `pg_dump`
backup before applying `backend/migrations/20261210_add_job_experience.sql`;
it aborts if the backup fails or an existing column has an incompatible type.
`Base.metadata.create_all()` does not add columns to an existing `jobs` table.

### Add Job Skill
- Method: POST
- Endpoint: `/api/jobs/{job_id}/skills`

Request:
```json
{
  "skill_name": "Python"
}
```

### Get Job Skills
- Method: GET
- Endpoint: `/api/jobs/{job_id}/skills`

---

## 5. User Skills

### Add User Skill
- Method: POST
- Endpoint: `/api/users/{user_id}/skills`

Request:
```json
{
  "skill_name": "Python"
}
```

### Get User Skills
- Method: GET
- Endpoint: `/api/users/{user_id}/skills`

---

## 6. Job Matching

### Match User with All Jobs
- Method: GET
- Endpoint: `/api/matching/{user_id}`

Returns an array with each job's:
- `job_id`
- `job_title`
- `match_percentage`
- `matching_skills`
- `missing_skills`

### Match User with Job
- Method: GET
- Endpoint: `/api/matching/{user_id}/{job_id}`

Response includes:
- `match_percentage`
- `matching_skills`
- `missing_skills`

---

## 7. Skill Gap Analysis

### Analyze Skill Gap
- Method: GET
- Endpoint: `/api/skill-gap/{user_id}/{job_id}`

Response includes:
- `current_skills`
- `matching_skills`
- `missing_skills`
- `skill_gap_count`
- `completion_percentage`

---

## 8. Learning Recommendations

### Get Learning Recommendations
- Method: GET
- Endpoint: `/api/learning/{user_id}/{job_id}`

Response includes:
- `missing_skills`
- `total_recommendations`
- `recommendations`

---

## 9. Application Tracking

### Save Application
- Method: POST
- Endpoint: `/api/applications/{user_id}/{job_id}`

Request:
```json
{
  "notes": "Interested in this job"
}
```

### Get User Applications
- Method: GET
- Endpoint: `/api/applications/user/{user_id}`

### Update Application Status
- Method: PATCH
- Endpoint: `/api/applications/{application_id}/status`

Request:
```json
{
  "status": "applied"
}
```

Allowed statuses:
- saved
- applied
- interview
- rejected
- accepted

---

## 10. GitHub Integration

### Get GitHub Profile
- Method: GET
- Endpoint: `/api/github/{username}`

---

## 11. Utility Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/` | Backend welcome message |
| GET | `/health` | Health check |
| GET | `/db-status` | Database status |

---

## Important Notes

1. All JSON requests should use `Content-Type: application/json`, except resume uploads.
2. Resume uploads use `multipart/form-data`.
3. Replace `{user_id}`, `{job_id}`, `{resume_id}` and `{application_id}` with actual database IDs.
4. The frontend should use the exact HTTP methods and endpoint paths documented above.
5. Backend CORS allows the frontend at `http://localhost:5173`.
6. The frontend and backend must agree on these routes before integration.
