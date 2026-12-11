import os
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import Float, String, inspect, text


BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from database import engine


MIGRATION_FILE = Path(__file__).with_name("20261210_add_job_experience.sql")
BACKUP_DIR = BACKEND_DIR / "backups"
EXPECTED_COLUMNS = {
    "experience_min_years": Float,
    "experience_max_years": Float,
    "experience_level": String,
}


def _columns(connection):
    inspector = inspect(connection)
    if not inspector.has_table("jobs"):
        raise RuntimeError("The configured PostgreSQL database has no jobs table.")
    return {column["name"]: column for column in inspector.get_columns("jobs")}


def _validate_columns(columns, require_nullable=False):
    for name, expected_type in EXPECTED_COLUMNS.items():
        column = columns.get(name)
        if column is None:
            continue
        if not isinstance(column["type"], expected_type):
            raise RuntimeError(
                f"jobs.{name} already exists with an incompatible type; "
                "no migration was applied."
            )
        if require_nullable and not column["nullable"]:
            raise RuntimeError(
                f"jobs.{name} already exists as NOT NULL; "
                "no migration was applied."
            )


def _create_backup():
    pg_dump = shutil.which("pg_dump")
    if not pg_dump:
        raise RuntimeError(
            "pg_dump was not found on PATH. Install PostgreSQL client tools "
            "before running this migration."
        )

    url = engine.url
    environment = {
        key: os.environ[key]
        for key in (
            "PATH",
            "SYSTEMROOT",
            "WINDIR",
            "TEMP",
            "TMP",
            "HOME",
            "USERPROFILE",
            "APPDATA",
            "PGPASSFILE",
            "PGSERVICE",
            "PGSERVICEFILE",
        )
        if key in os.environ
    }
    if url.host:
        environment["PGHOST"] = url.host
    if url.port:
        environment["PGPORT"] = str(url.port)
    if url.username:
        environment["PGUSER"] = url.username
    if url.database:
        environment["PGDATABASE"] = url.database
    if url.password:
        environment["PGPASSWORD"] = url.password

    libpq_parameters = {
        "sslmode": "PGSSLMODE",
        "sslrootcert": "PGSSLROOTCERT",
        "sslcert": "PGSSLCERT",
        "sslkey": "PGSSLKEY",
        "connect_timeout": "PGCONNECT_TIMEOUT",
        "application_name": "PGAPPNAME",
        "target_session_attrs": "PGTARGETSESSIONATTRS",
    }
    for parameter, environment_name in libpq_parameters.items():
        value = url.query.get(parameter)
        if value:
            environment[environment_name] = str(value)

    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    backup_path = BACKUP_DIR / f"careerpath_before_job_experience_{timestamp}.dump"
    subprocess.run(
        [
            pg_dump,
            "--format=custom",
            "--no-owner",
            "--no-privileges",
            "--file",
            str(backup_path),
        ],
        check=True,
        env=environment,
    )
    if not backup_path.is_file() or backup_path.stat().st_size == 0:
        raise RuntimeError("pg_dump completed without creating a valid backup file.")
    return backup_path


def apply_migration():
    if engine.dialect.name != "postgresql":
        raise RuntimeError("The job experience migration requires PostgreSQL.")

    with engine.connect() as connection:
        current_columns = _columns(connection)
        _validate_columns(current_columns)
        missing_columns = set(EXPECTED_COLUMNS) - set(current_columns)
        requires_nullable_change = any(
            not current_columns[name]["nullable"]
            for name in set(EXPECTED_COLUMNS) & set(current_columns)
        )

    if not missing_columns and not requires_nullable_change:
        print("Job experience columns already exist with compatible nullable types.")
        return

    backup_path = _create_backup()
    migration_sql = MIGRATION_FILE.read_text(encoding="utf-8")
    with engine.begin() as connection:
        current_columns = _columns(connection)
        _validate_columns(current_columns)
        missing_columns = set(EXPECTED_COLUMNS) - set(current_columns)
        requires_nullable_change = any(
            not current_columns[name]["nullable"]
            for name in set(EXPECTED_COLUMNS) & set(current_columns)
        )
        if missing_columns or requires_nullable_change:
            for statement in migration_sql.split(";"):
                if statement.strip():
                    connection.execute(text(statement))
        migrated_columns = _columns(connection)
        _validate_columns(migrated_columns, require_nullable=True)
        remaining = set(EXPECTED_COLUMNS) - set(migrated_columns)
        if remaining:
            raise RuntimeError(
                "Migration did not add expected columns: "
                + ", ".join(sorted(remaining))
            )

    print(f"Database backup created: {backup_path}")
    print("Job experience columns are present and nullable.")


if __name__ == "__main__":
    apply_migration()
