import os
from collections.abc import Iterable
from pathlib import Path, PurePosixPath
from urllib.parse import parse_qs, quote, urlsplit

import httpx


UPLOAD_DIR = Path(__file__).resolve().parent / "uploads"


class StorageError(RuntimeError):
    pass


def _supabase_settings() -> tuple[str, str, str] | None:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    bucket = os.getenv("SUPABASE_STORAGE_BUCKET", "resumes").strip()
    if url and key:
        if not bucket:
            raise StorageError("SUPABASE_STORAGE_BUCKET is configured but empty.")
        return url, key, bucket
    return None


def _required_supabase_settings() -> tuple[str, str, str]:
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    if not url:
        raise StorageError("SUPABASE_URL is not configured in the backend environment.")

    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not key:
        raise StorageError(
            "SUPABASE_SERVICE_ROLE_KEY is not configured in the backend environment."
        )

    bucket = os.getenv("SUPABASE_STORAGE_BUCKET", "").strip()
    if not bucket:
        raise StorageError(
            "SUPABASE_STORAGE_BUCKET is not configured in the backend environment."
        )

    parsed_url = urlsplit(url)
    if parsed_url.scheme not in {"http", "https"} or not parsed_url.netloc:
        raise StorageError("SUPABASE_URL must be a valid HTTP or HTTPS project URL.")

    return url, key, bucket


def _raise_storage_response_error(
    response: httpx.Response,
    operation: str,
    bucket: str,
) -> None:
    status_code = response.status_code
    if status_code in {401, 403}:
        raise StorageError(
            "Supabase Storage rejected the service-role key. Verify "
            "SUPABASE_SERVICE_ROLE_KEY and its Storage permissions."
        )
    if status_code == 404:
        raise StorageError(
            f"Supabase Storage bucket '{bucket}' was not found or is inaccessible."
        )
    if status_code >= 500 or status_code == 429:
        raise StorageError(
            f"Supabase Storage is temporarily unavailable while {operation} "
            f"(HTTP {status_code})."
        )
    if not 200 <= status_code < 300:
        raise StorageError(
            f"Supabase Storage failed while {operation} (HTTP {status_code})."
        )


def _check_storage_bucket(url: str, key: str, bucket: str) -> None:
    try:
        response = httpx.get(
            f"{url}/storage/v1/bucket/{quote(bucket, safe='')}",
            headers={"Authorization": f"Bearer {key}", "apikey": key},
            timeout=10.0,
        )
    except httpx.RequestError as error:
        raise StorageError(
            "Could not connect to Supabase Storage. Verify SUPABASE_URL and network access."
        ) from error

    _raise_storage_response_error(response, "verifying the Storage bucket", bucket)


def _object_key(key: str) -> str:
    path = PurePosixPath(key)
    if path.is_absolute() or not path.parts or any(part in {".", ".."} for part in path.parts):
        raise ValueError("Invalid storage key")
    return str(path)


def _is_production() -> bool:
    return os.getenv("VERCEL") == "1" or os.getenv("ENVIRONMENT") == "production"


def upload_object(key: str, content: bytes, content_type: str) -> str:
    safe_key = _object_key(key)
    settings = _supabase_settings()
    if settings:
        url, service_key, bucket = settings
        response = httpx.post(
            f"{url}/storage/v1/object/{quote(bucket, safe="")}/{quote(safe_key, safe="/")}",
            headers={
                "Authorization": f"Bearer {service_key}",
                "apikey": service_key,
                "Content-Type": content_type,
                "x-upsert": "false",
            },
            content=content,
            timeout=30.0,
        )
        response.raise_for_status()
        return safe_key

    if _is_production():
        raise RuntimeError("Supabase Storage must be configured in production")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    (UPLOAD_DIR / safe_key).write_bytes(content)
    return safe_key


def create_signed_upload_token(key: str) -> str:
    safe_key = _object_key(key)
    url, service_key, bucket = _required_supabase_settings()
    _check_storage_bucket(url, service_key, bucket)

    try:
        response = httpx.post(
            f"{url}/storage/v1/object/upload/sign/{quote(bucket, safe='')}/{quote(safe_key, safe='/')}",
            headers={
                "Authorization": f"Bearer {service_key}",
                "apikey": service_key,
                "Content-Type": "application/json",
            },
            json={},
            timeout=15.0,
        )
    except httpx.RequestError as error:
        raise StorageError(
            "Could not connect to Supabase Storage while creating the signed upload."
        ) from error

    _raise_storage_response_error(response, "creating the signed upload URL", bucket)

    try:
        result = response.json()
    except ValueError as error:
        raise StorageError(
            "Supabase Storage returned an invalid signed-upload response."
        ) from error

    if not isinstance(result, dict):
        raise StorageError("Supabase Storage returned an invalid signed-upload response.")

    signed_url = result.get("url") or result.get("signedURL") or ""
    if not isinstance(signed_url, str):
        signed_url = ""
    token = result.get("token")
    if not isinstance(token, str) or not token:
        token = parse_qs(urlsplit(signed_url).query).get("token", [None])[0]
    if not token:
        raise StorageError(
            "Supabase Storage did not return a signed upload token. Check its Storage API response."
        )
    return token


def download_object(key: str) -> bytes:
    settings = _supabase_settings()
    if settings:
        safe_key = _object_key(key)
        url, service_key, bucket = settings
        response = httpx.get(
            f"{url}/storage/v1/object/{quote(bucket, safe="")}/{quote(safe_key, safe="/")}",
            headers={
                "Authorization": f"Bearer {service_key}",
                "apikey": service_key,
            },
            timeout=30.0,
        )
        response.raise_for_status()
        return response.content

    if _is_production():
        raise RuntimeError("Supabase Storage must be configured in production")

    legacy_path = Path(key)
    local_path = legacy_path if legacy_path.is_absolute() else UPLOAD_DIR / _object_key(key)
    return local_path.read_bytes()


def remove_objects(keys: Iterable[str]) -> None:
    safe_keys = list(dict.fromkeys(_object_key(key) for key in keys))
    if not safe_keys:
        return

    settings = _supabase_settings()
    if settings:
        url, service_key, bucket = settings
        try:
            response = httpx.request(
                "DELETE",
                f"{url}/storage/v1/object/{quote(bucket, safe="")}",
                headers={
                    "Authorization": f"Bearer {service_key}",
                    "apikey": service_key,
                    "Content-Type": "application/json",
                },
                json={"prefixes": safe_keys},
                timeout=30.0,
            )
        except httpx.RequestError as error:
            raise StorageError(
                "Could not connect to Supabase Storage while removing resume files."
            ) from error

        _raise_storage_response_error(response, "removing resume files", bucket)
        return

    if _is_production():
        raise RuntimeError("Supabase Storage must be configured in production")

    for safe_key in safe_keys:
        local_path = UPLOAD_DIR / safe_key
        local_path.unlink(missing_ok=True)


def remove_object(key: str) -> None:
    remove_objects([key])