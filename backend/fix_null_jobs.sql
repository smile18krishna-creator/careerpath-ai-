-- CareerPath AI migration & cleanup script for Supabase SQL Editor
-- Ensures public.jobs has an experience column and backfills NULL/blank values
-- across location, job_type, experience, description, and public.job_skills.

BEGIN;

-- 1. Ensure the experience column exists on public.jobs (matches backend/models.py)
ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS experience VARCHAR(50);

ALTER TABLE public.jobs
  ALTER COLUMN job_type SET DEFAULT 'Full-time',
  ALTER COLUMN experience SET DEFAULT '1-3 years';

-- 2. Backfill NULL or placeholder location values
UPDATE public.jobs
SET location = CASE
  WHEN title ~* '(^|[^a-z0-9])remote([^a-z0-9]|$)' THEN 'Remote'
  ELSE 'Not specified'
END
WHERE location IS NULL
   OR btrim(location) = ''
   OR lower(btrim(location)) IN ('not specified', 'n/a', 'na', 'none', 'null', 'unknown', '-', '--');

-- 3. Backfill NULL or placeholder job_type values from title
UPDATE public.jobs
SET job_type = CASE
  WHEN title ~* '(^|[^a-z0-9])intern(ship|s)?([^a-z0-9]|$)' THEN 'Internship'
  WHEN title ~* '(^|[^a-z0-9])contract(or)?([^a-z0-9]|$)' THEN 'Contract'
  WHEN title ~* '(^|[^a-z0-9])part[- ]?time([^a-z0-9]|$)' THEN 'Part-time'
  ELSE 'Full-time'
END
WHERE job_type IS NULL
   OR btrim(job_type) = ''
   OR lower(btrim(job_type)) IN ('not specified', 'n/a', 'na', 'none', 'null', 'unknown', '-', '--');

-- 4. Backfill NULL or placeholder experience values from title
UPDATE public.jobs
SET experience = CASE
  WHEN title ~* '(^|[^a-z0-9])(intern|internship|fresher|freshers|trainee)([^a-z0-9]|$)' THEN '0-1 years'
  WHEN title ~* '(^|[^a-z0-9])(senior|sr|lead|principal|staff)([^a-z0-9]|$)' THEN '4-6 years'
  WHEN title ~* '(^|[^a-z0-9])(junior|jr|associate)([^a-z0-9]|$)' THEN '1-2 years'
  ELSE '1-3 years'
END
WHERE experience IS NULL
   OR btrim(experience) = ''
   OR lower(btrim(experience)) IN ('not specified', 'n/a', 'na', 'none', 'null', 'unknown', '-', '--');

-- 5. Backfill NULL or placeholder description values using title, company, location, job_type, and experience
UPDATE public.jobs
SET description = format(
  '%s is hiring a %s (%s, %s experience) in %s.',
  company,
  title,
  job_type,
  experience,
  location
)
WHERE description IS NULL
   OR btrim(description) = ''
   OR lower(btrim(description)) IN ('not specified', 'n/a', 'na', 'none', 'null', 'unknown', '-', '--');

-- 6. Seed fallback skills in public.skills if missing (case-insensitive)
INSERT INTO public.skills (name)
SELECT v.skill_name
FROM (
  VALUES
    ('Python'),
    ('Java'),
    ('JavaScript'),
    ('TypeScript'),
    ('React'),
    ('Node.js'),
    ('SQL'),
    ('PostgreSQL'),
    ('Docker'),
    ('Kubernetes'),
    ('AWS'),
    ('Azure'),
    ('Machine Learning'),
    ('LLMs'),
    ('Data Analysis'),
    ('HTML'),
    ('CSS'),
    ('REST APIs'),
    ('Git'),
    ('Software Engineering')
) AS v(skill_name)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.skills s
  WHERE lower(btrim(s.name)) = lower(v.skill_name)
);

-- 7. Populate public.job_skills for jobs that currently have zero linked skills
WITH jobs_without_skills AS (
  SELECT j.id, j.title, COALESCE(j.description, '') AS description
  FROM public.jobs j
  WHERE NOT EXISTS (
    SELECT 1 FROM public.job_skills js WHERE js.job_id = j.id
  )
),
matched_patterns AS (
  SELECT
    j.id AS job_id,
    m.skill_name
  FROM jobs_without_skills j
  CROSS JOIN (
    VALUES
      ('(^|[^a-z0-9])python([^a-z0-9]|$)', 'Python'),
      ('(^|[^a-z0-9])java([^a-z0-9]|$)', 'Java'),
      ('(^|[^a-z0-9])(javascript|js)([^a-z0-9]|$)', 'JavaScript'),
      ('(^|[^a-z0-9])(typescript|ts)([^a-z0-9]|$)', 'TypeScript'),
      ('(^|[^a-z0-9])react(\.?js)?([^a-z0-9]|$)', 'React'),
      ('(^|[^a-z0-9])node(\.?js)?([^a-z0-9]|$)', 'Node.js'),
      ('(^|[^a-z0-9])(sql|pl/sql)([^a-z0-9]|$)', 'SQL'),
      ('(^|[^a-z0-9])postgres(ql)?([^a-z0-9]|$)', 'PostgreSQL'),
      ('(^|[^a-z0-9])docker([^a-z0-9]|$)', 'Docker'),
      ('(^|[^a-z0-9])(kubernetes|k8s)([^a-z0-9]|$)', 'Kubernetes'),
      ('(^|[^a-z0-9])aws([^a-z0-9]|$)', 'AWS'),
      ('(^|[^a-z0-9])azure([^a-z0-9]|$)', 'Azure'),
      ('(^|[^a-z0-9])(machine learning|ml)([^a-z0-9]|$)', 'Machine Learning'),
      ('(^|[^a-z0-9])(ai|llm|llms|generative ai)([^a-z0-9]|$)', 'LLMs'),
      ('(^|[^a-z0-9])(data|analytics|analyst)([^a-z0-9]|$)', 'Data Analysis'),
      ('(^|[^a-z0-9])(frontend|front-end|html)([^a-z0-9]|$)', 'HTML'),
      ('(^|[^a-z0-9])(frontend|front-end|css)([^a-z0-9]|$)', 'CSS'),
      ('(^|[^a-z0-9])(backend|back-end|api|apis|rest)([^a-z0-9]|$)', 'REST APIs')
  ) AS m(pattern, skill_name)
  WHERE (j.title || ' ' || j.description) ~* m.pattern
),
fallback_patterns AS (
  SELECT j.id AS job_id, d.skill_name
  FROM jobs_without_skills j
  CROSS JOIN (VALUES ('Software Engineering'), ('Git')) AS d(skill_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM matched_patterns mp WHERE mp.job_id = j.id
  )
),
all_target_links AS (
  SELECT job_id, skill_name FROM matched_patterns
  UNION
  SELECT job_id, skill_name FROM fallback_patterns
)
INSERT INTO public.job_skills (job_id, skill_id)
SELECT DISTINCT atl.job_id, s.id
FROM all_target_links atl
JOIN public.skills s
  ON lower(btrim(s.name)) = lower(atl.skill_name)
ON CONFLICT (job_id, skill_id) DO NOTHING;

COMMIT;
