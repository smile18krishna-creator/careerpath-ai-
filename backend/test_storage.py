from pathlib import Path
from types import SimpleNamespace

import pytest

from storage import (
    StorageError,
    create_signed_upload_token,
    download_object,
    remove_object,
    remove_objects,
    upload_object,
)


def test_local_storage_round_trip(monkeypatch, tmp_path):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("ENVIRONMENT", raising=False)
    monkeypatch.setattr("storage.UPLOAD_DIR", tmp_path)

    upload_object("test-resume.pdf", b"%PDF-test", "application/pdf")

    assert download_object("test-resume.pdf") == b"%PDF-test"
    remove_object("test-resume.pdf")
    assert not (Path(tmp_path) / "test-resume.pdf").exists()


def test_local_storage_removes_multiple_objects(monkeypatch, tmp_path):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.delenv("ENVIRONMENT", raising=False)
    monkeypatch.setattr("storage.UPLOAD_DIR", tmp_path)
    for key in ("users/1/old-a.pdf", "users/1/old-b.pdf"):
        stored_file = Path(tmp_path) / key
        stored_file.parent.mkdir(parents=True, exist_ok=True)
        stored_file.write_bytes(b"test")

    remove_objects(["users/1/old-a.pdf", "users/1/old-b.pdf"])

    assert not (Path(tmp_path) / "users/1/old-a.pdf").exists()
    assert not (Path(tmp_path) / "users/1/old-b.pdf").exists()


def test_supabase_storage_removes_multiple_objects_in_one_request(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "server-only-key")
    request = {}

    class FakeResponse:
        status_code = 200

    def fake_remove(method, url, **kwargs):
        request["method"] = method
        request["url"] = url
        request.update(kwargs)
        return FakeResponse()

    monkeypatch.setattr("storage.httpx.request", fake_remove)
    monkeypatch.setattr(
        "storage.httpx.post",
        lambda *_args, **_kwargs: pytest.fail("object removal must use DELETE"),
    )

    remove_objects(["users/1/old-a.pdf", "users/1/old-b.pdf"])

    assert request["url"] == "https://project.supabase.co/storage/v1/object/resumes"
    assert request["method"] == "DELETE"
    assert request["json"]["prefixes"] == [
        "users/1/old-a.pdf",
        "users/1/old-b.pdf",
    ]


def test_supabase_storage_removes_single_object(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "server-only-key")
    request = {}

    class FakeResponse:
        status_code = 200

    def fake_remove(method, url, **kwargs):
        request["method"] = method
        request["url"] = url
        request.update(kwargs)
        return FakeResponse()

    monkeypatch.setattr("storage.httpx.request", fake_remove)
    monkeypatch.setattr(
        "storage.httpx.post",
        lambda *_args, **_kwargs: pytest.fail("object removal must use DELETE"),
    )

    remove_object("users/1/old.pdf")

    assert request["method"] == "DELETE"
    assert request["json"]["prefixes"] == ["users/1/old.pdf"]


def test_storage_rejects_traversal_keys():
    with pytest.raises(ValueError):
        upload_object("../outside.pdf", b"not allowed", "application/pdf")


def test_signed_upload_token_is_extracted_from_supabase_url(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "server-only-key")
    monkeypatch.setenv("SUPABASE_STORAGE_BUCKET", "resumes")

    class FakeResponse:
        status_code = 200

        def raise_for_status(self):
            return None

        def json(self):
            return {"url": "/storage/v1/object/upload/sign/resumes/users/1/a.pdf?token=signed-token"}

    monkeypatch.setattr("storage.httpx.post", lambda *args, **kwargs: FakeResponse())
    monkeypatch.setattr("storage.httpx.get", lambda *args, **kwargs: FakeResponse())

    assert create_signed_upload_token("users/1/a.pdf") == "signed-token"


def test_signed_upload_requires_all_supabase_settings(monkeypatch):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.delenv("SUPABASE_STORAGE_BUCKET", raising=False)

    with pytest.raises(StorageError, match="SUPABASE_URL"):
        create_signed_upload_token("users/1/a.pdf")


def test_signed_upload_reports_missing_bucket(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "server-only-key")
    monkeypatch.setenv("SUPABASE_STORAGE_BUCKET", "missing-bucket")

    class NotFoundResponse:
        status_code = 404

    monkeypatch.setattr(
        "storage.httpx.get",
        lambda *args, **kwargs: NotFoundResponse(),
    )

    with pytest.raises(StorageError, match="bucket 'missing-bucket' was not found"):
        create_signed_upload_token("users/1/a.pdf")


def test_signed_upload_accepts_token_response_field(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://project.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "server-only-key")
    monkeypatch.setenv("SUPABASE_STORAGE_BUCKET", "resumes")

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"token": "signed-token"}

    monkeypatch.setattr("storage.httpx.get", lambda *args, **kwargs: FakeResponse())
    monkeypatch.setattr("storage.httpx.post", lambda *args, **kwargs: FakeResponse())

    assert create_signed_upload_token("users/1/a.pdf") == "signed-token"
