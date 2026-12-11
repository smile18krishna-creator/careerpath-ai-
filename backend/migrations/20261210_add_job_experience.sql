ALTER TABLE jobs
    ADD COLUMN IF NOT EXISTS experience_min_years DOUBLE PRECISION NULL,
    ADD COLUMN IF NOT EXISTS experience_max_years DOUBLE PRECISION NULL,
    ADD COLUMN IF NOT EXISTS experience_level VARCHAR(32) NULL;

ALTER TABLE jobs
    ALTER COLUMN experience_min_years DROP NOT NULL,
    ALTER COLUMN experience_max_years DROP NOT NULL,
    ALTER COLUMN experience_level DROP NOT NULL;
