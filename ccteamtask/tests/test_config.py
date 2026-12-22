from __future__ import annotations

import os

from app import config


def test_parse_dotenv(tmp_path):
    path = tmp_path / ".env"
    path.write_text(
        "# comment\n\nA=1\nB = 'x y'\nexport C=\"z\"\nbadline\n=noname\nD=\n",
        encoding="utf-8",
    )
    assert config.parse_dotenv(path) == {"A": "1", "B": "x y", "C": "z", "D": ""}


def test_parse_dotenv_missing_file(tmp_path):
    assert config.parse_dotenv(tmp_path / "nope.env") == {}


def test_load_dotenv_does_not_override_process_env(tmp_path, monkeypatch):
    path = tmp_path / ".env"
    path.write_text("CCT_TEST_KEY=fromfile\nCCT_TEST_NEW=file\n", encoding="utf-8")
    monkeypatch.setenv("CCT_TEST_KEY", "fromenv")
    monkeypatch.delenv("CCT_TEST_NEW", raising=False)
    config.load_dotenv(path)
    try:
        assert os.environ["CCT_TEST_KEY"] == "fromenv"
        assert os.environ["CCT_TEST_NEW"] == "file"
    finally:
        os.environ.pop("CCT_TEST_NEW", None)


def test_env_getters_defaults_and_overrides(monkeypatch):
    for key in ("HOST", "PORT", "DB_PATH", "CORS_ORIGINS"):
        monkeypatch.delenv(key, raising=False)
    assert config.host() == "127.0.0.1"
    assert config.port() == 8000
    assert config.db_path() == str(config.DEFAULT_DB_PATH)
    assert config.db_path().endswith(os.path.join("ccteamtask", "data", "ccteamtask.db"))
    assert config.cors_origins() == ["*"]

    monkeypatch.setenv("HOST", "0.0.0.0")
    monkeypatch.setenv("PORT", "9000")
    monkeypatch.setenv("DB_PATH", "/tmp/x.db")
    monkeypatch.setenv("CORS_ORIGINS", "http://a.test, http://b.test")
    assert config.host() == "0.0.0.0"
    assert config.port() == 9000
    assert config.db_path() == "/tmp/x.db"
    assert config.cors_origins() == ["http://a.test", "http://b.test"]


def test_connect_creates_parent_directory(tmp_path):
    from app import db

    target = tmp_path / "nested" / "data" / "x.db"
    conn = db.connect(str(target))
    conn.close()
    assert target.parent.is_dir()
