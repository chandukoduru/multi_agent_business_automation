import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from .config import settings


_SCHEMA = """
CREATE TABLE IF NOT EXISTS auth_users (
    email TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    email_verified INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    password_hash TEXT
);
CREATE TABLE IF NOT EXISTS otp_challenges (
    challenge_id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('signin', 'signup')),
    name TEXT NOT NULL DEFAULT '',
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts_left INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    consumed_at INTEGER
);
CREATE INDEX IF NOT EXISTS otp_challenges_email_idx ON otp_challenges(email, purpose);
CREATE TABLE IF NOT EXISTS auth_rate_limits (
    scope TEXT NOT NULL,
    key_hash TEXT NOT NULL,
    window_started INTEGER NOT NULL,
    request_count INTEGER NOT NULL,
    last_request INTEGER,
    PRIMARY KEY (scope, key_hash)
);
CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL REFERENCES auth_users(email) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry_idx ON auth_sessions(expires_at);
"""


def database_path() -> Path:
    if settings.auth_database_path:
        return Path(settings.auth_database_path).expanduser()
    return Path(__file__).resolve().parent.parent / "auth.sqlite3"


@contextmanager
def connection() -> Iterator[sqlite3.Connection]:
    path = database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=10, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("PRAGMA busy_timeout = 10000")
    db.executescript(_SCHEMA)
    user_columns = {
        row["name"] for row in db.execute("PRAGMA table_info(auth_users)").fetchall()
    }
    if "password_hash" not in user_columns:
        db.execute("ALTER TABLE auth_users ADD COLUMN password_hash TEXT")
    try:
        yield db
    finally:
        db.close()


def initialize() -> None:
    with connection():
        pass
