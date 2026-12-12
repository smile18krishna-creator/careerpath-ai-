<div align="center">
  <img src="public/careerpath-logo.png" alt="CareerPath AI" width="84" />
  <h1>CareerPath AI</h1>
  <p>A career planning workspace for resume insights, skill gaps, job matching, learning paths, and application tracking.</p>
  <p>
    <a href="https://github.com/smile18krishna-creator/careerpath-ai-/actions/workflows/ci.yml"><img src="https://github.com/smile18krishna-creator/careerpath-ai-/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
    <img src="https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi&logoColor=white" alt="FastAPI" />
    <img src="https://img.shields.io/badge/Database-Supabase-3ECF8E?logo=supabase&logoColor=white" alt="Supabase" />
    <img src="https://img.shields.io/badge/Deploy-Vercel-black?logo=vercel&logoColor=white" alt="Vercel" />
  </p>
</div>

## Overview

CareerPath AI connects resume parsing and AI-assisted feedback with practical career workflows. Sign in with Google, upload a resume, review extracted skills, compare your profile with job requirements, get learning recommendations, and track applications.

## Features

- Google sign-in with a short-lived, HTTP-only API session cookie
- PDF and DOCX resume parsing, private file storage, and Gemini-powered feedback
- Job discovery with skill matching, experience requirements, and a weighted ATS score only when all three evidence dimensions are available; title-inferred experience ranges are labeled as estimates
- Learning recommendations based on missing skills
- Application tracking and public GitHub profile analysis
- Separate Vercel deployments for the React frontend and FastAPI API

## Architecture

```mermaid
flowchart LR
    person["Candidate"] --> browser["React 19 + Vite"]
    browser <-->|"HTTPS, HTTP-only session cookie"| api["FastAPI on Vercel"]
    api -->|"SQLAlchemy over PostgreSQL pooler"| database[("Supabase Postgres")]
    browser -->|"Signed upload URL"| storage[("Private Supabase Storage")]
    api -->|"Validate upload and analyze file"| storage
    api -->|"Resume feedback"| gemini["Gemini API"]
    browser -->|"Google ID token"| api
    api -->|"Verify identity"| google["Google Identity Services"]
    api -->|"Public repository data"| github["GitHub API"]
```

### Resume Upload Flow

```mermaid
sequenceDiagram
    actor Candidate
    participant Web as React Frontend
    participant API as FastAPI API
    participant Storage as Private Supabase Storage
    participant DB as Supabase Postgres

    Candidate->>Web: Select PDF or DOCX
    Web->>API: Request upload URL (session cookie)
    API->>Storage: Create signed URL for user's object path
    Storage-->>API: Signed token and object path
    API-->>Web: Upload intent
    Web->>Storage: Upload file directly
    Web->>API: Complete upload (path and size)
    API->>Storage: Download and validate file
    API->>Storage: Remove prior resume files for this user
    API->>DB: Replace prior resume record and save new metadata
    API-->>Web: Resume ID
    Web->>API: Analyze resume
    API->>Storage: Read private resume
    API->>Gemini: Extract structured resume and normalized skills
    API->>DB: Save AI analysis and skills
```

## Technology

| Area | Technologies |
| --- | --- |
| Frontend | React 19, Vite, React Router, Axios, Lucide |
| Backend API | Python 3.12, FastAPI, Pydantic, SQLAlchemy |
| Data | Supabase Postgres, private Supabase Storage |
| Integrations | Google Identity Services, Gemini API, GitHub REST API |
| Hosting | Vercel Functions and Vercel static hosting |
| Quality | ESLint, pytest, GitHub Actions |

## Repository Layout

```text
.
├── backend/                 # FastAPI app, SQLAlchemy models, parsers, and tests
├── src/                     # React app, pages, components, and API clients
├── public/                  # Static assets
├── .github/workflows/       # CI checks
├── vercel.json              # React Router SPA fallback
├── .env.example             # Frontend environment template
└── README.md
```

## Local Development

Requirements: Node.js 22+ and Python 3.12+.

1. Copy `.env.example` to `.env`. Set the Google OAuth client ID. For direct local Supabase uploads, also set the frontend Supabase URL and publishable key.
<<<<<<< HEAD
2. Copy `backend/.env.example` to `backend/.env`. Add the Google client ID and Gemini API key. To use Supabase locally, also set the database URL, project URL, service-role key, and bucket name; otherwise the API uses local SQLite and local file storage.
3. Install frontend packages from the repository root and Start Vite from the repository root in another terminal:
=======
2. Copy `backend/.env.example` to `backend/.env`. Set the Supabase PostgreSQL `DATABASE_URL`, Google client ID, Gemini API key, project URL, service-role key, and bucket name. The API requires PostgreSQL and will fail to start if `DATABASE_URL` is missing or invalid; it does not fall back to SQLite.
3. Install frontend packages from the repository root:
>>>>>>> main

   ```sh
   npm ci
    npm run dev
   ```

4. Install and start the API from `backend/`:

   ```sh
   python -m pip install -r requirements-dev.txt
   python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
   ```

Never commit real environment files, API keys, database passwords, session-signing secrets, or uploaded resumes.

## Supabase Setup

1. Create a Supabase project. Use its PostgreSQL connection pooler URL for `DATABASE_URL`, with SSL enabled.
2. Create a **private** Storage bucket named `resumes` (or configure the same name in both the backend and frontend). Set the maximum object size to 10 MB and allow PDF and DOCX MIME types.
3. Configure the backend with `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, and `DATABASE_URL`.
4. Configure the frontend with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_SUPABASE_STORAGE_BUCKET`.

The service-role key is server-only. Do not add it to a `VITE_*` variable or expose it to the browser. The API creates missing SQLAlchemy tables at startup; back up existing data before changing database configuration.

## Vercel Deployment

Connect the repository to Vercel twice, creating separate projects for the frontend and API.

### Frontend Project

| Setting | Value |
| --- | --- |
| Root directory | Repository root |
| Framework | Vite |
| Build command | `npm run build` |
| Output directory | `dist` |

Set `VITE_API_URL` to the API's public URL, `VITE_GOOGLE_CLIENT_ID` to your Google OAuth web client ID, and the three frontend Supabase variables listed above. These values are baked into the client build, so redeploy after changing them.

### Backend Project

| Setting | Value |
| --- | --- |
| Root directory | `backend` |
| Runtime | Python 3.12 / FastAPI |
| Entry point | `main.py` |
| Dependencies | `requirements.txt` |

Set `ENVIRONMENT=production`, `AUTH_SECRET_KEY`, `DATABASE_URL`, `FRONTEND_ORIGINS`, `GOOGLE_CLIENT_ID`, `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET`. Use a unique signing key, for example:

```sh
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Set `FRONTEND_ORIGINS` to the exact deployed frontend origin. For secure browser cookies, use frontend and API custom domains under the same site, for example `app.example.com` and `api.example.com`. Add preview origins only to Vercel's Preview environment. In Google Cloud, add the deployed frontend origin as an authorized JavaScript origin.

Deploy the API first, then set its URL as `VITE_API_URL` in the frontend project and redeploy the frontend. `vercel.json` configures the SPA fallback so direct links to React Router pages resolve correctly. The signed upload flow transfers resume files directly to Supabase, avoiding Vercel Function request-body limits.

## Environment Variables

Templates are provided in [`.env.example`](.env.example) and [`backend/.env.example`](backend/.env.example). Configure real values in local environment files or Vercel Project Settings; do not commit them.

| Variable | Where | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | Frontend | Deployed FastAPI origin |
| `VITE_GOOGLE_CLIENT_ID` | Frontend | Google Identity Services client ID |
| `VITE_SUPABASE_URL` | Frontend | Supabase project URL for Storage uploads |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Frontend | Public browser key; never use the service-role key here |
| `AUTH_SECRET_KEY` | Backend | Signs API session cookies; use a random value of at least 32 bytes |
| `DATABASE_URL` | Backend | Supabase Postgres connection string |
| `GOOGLE_CLIENT_ID` | Backend | Verifies Google ID tokens; same OAuth client as the frontend |
| `GEMINI_API_KEY` | Backend | Gemini resume-analysis access |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend | Private server-side Storage access |
| `FRONTEND_ORIGINS` | Backend | Exact allowed browser origins, comma-separated |

## Quality Checks

Run from the repository root unless noted otherwise:

```sh
npm run lint
npm run build
python -m compileall -q backend
python -m pytest backend
```

GitHub Actions runs frontend lint/build and backend syntax/tests on pushes and pull requests. The local browser smoke test is opt-in and requires Playwright plus a running API; set `RUN_BROWSER_TESTS=1` to run it.
