import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import auth_storage
from app.config import settings
from app.main import app


class OTPAuthTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.original_settings = {
            "otp_pepper": settings.otp_pepper,
            "auth_database_path": settings.auth_database_path,
            "smtp_host": settings.smtp_host,
            "smtp_from_email": settings.smtp_from_email,
        }
        settings.otp_pepper = "test-pepper-with-at-least-32-characters"
        settings.auth_database_path = str(Path(self.temp_dir.name) / "auth.sqlite3")
        settings.smtp_host = "smtp.example.test"
        settings.smtp_from_email = "BizAgent <no-reply@example.test>"
        self.client = TestClient(app, base_url="http://localhost:8000")
        self.sender = patch("app.auth._send_code")
        self.send_code = self.sender.start()

    def tearDown(self):
        self.sender.stop()
        for key, value in self.original_settings.items():
            setattr(settings, key, value)
        self.client.close()
        self.temp_dir.cleanup()

    def request_code(self, purpose="signup", email="user@example.com", name="Test User"):
        response = self.client.post(
            "/api/auth/otp/request",
            json={"email": email, "purpose": purpose, "name": name},
        )
        self.assertEqual(response.status_code, 202, response.text)
        return response.json(), self.send_code.call_args.args[1]

    def test_signup_verify_session_and_logout(self):
        result, code = self.request_code(email="  User@Example.com  ")
        self.assertEqual(result["email"], "user@example.com")
        self.assertNotIn("code", result)

        with auth_storage.connection() as db:
            challenge = db.execute(
                "SELECT code_hash,attempts_left FROM otp_challenges WHERE challenge_id=?",
                (result["challenge_id"],),
            ).fetchone()
        self.assertNotEqual(challenge["code_hash"], code)
        self.assertEqual(challenge["attempts_left"], 5)

        verified = self.client.post(
            "/api/auth/otp/verify",
            json={"challenge_id": result["challenge_id"], "email": result["email"], "code": code},
        )
        self.assertEqual(verified.status_code, 200, verified.text)
        self.assertTrue(verified.json()["user"]["email_verified"])
        cookie = verified.headers["set-cookie"].lower()
        self.assertIn("httponly", cookie)
        self.assertIn("samesite=lax", cookie)
        self.assertNotIn("secure", cookie)
        self.assertEqual(self.client.get("/api/auth/me").json()["user"]["email"], "user@example.com")

        self.assertEqual(self.client.post("/api/auth/logout").status_code, 200)
        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)

    def test_password_signup_and_signin_keep_otp_available(self):
        password = "correct-horse-battery-staple"
        now = [2_000_000_000]
        with patch("app.auth._now", side_effect=lambda: now[0]):
            result, code = self.request_code()
            verified = self.client.post(
                "/api/auth/otp/verify",
                json={
                    "challenge_id": result["challenge_id"],
                    "email": result["email"],
                    "code": code,
                    "password": password,
                },
            )
            self.assertEqual(verified.status_code, 200, verified.text)
            with auth_storage.connection() as db:
                user = db.execute(
                    "SELECT password_hash FROM auth_users WHERE email=?",
                    (result["email"],),
                ).fetchone()
            self.assertTrue(user["password_hash"].startswith("scrypt$"))
            self.assertNotIn(password, user["password_hash"])

            self.client.post("/api/auth/logout")
            wrong_password = self.client.post(
                "/api/auth/password/signin",
                json={"email": result["email"], "password": "wrong-password-value"},
            )
            self.assertEqual(wrong_password.status_code, 401)

            password_signin = self.client.post(
                "/api/auth/password/signin",
                json={"email": result["email"], "password": password},
            )
            self.assertEqual(password_signin.status_code, 200, password_signin.text)
            self.assertEqual(self.client.get("/api/auth/me").json()["user"]["email"], result["email"])

            self.client.post("/api/auth/logout")
            now[0] += 60
            otp_result, otp_code = self.request_code(purpose="signin", email=result["email"])
            otp_signin = self.client.post(
                "/api/auth/otp/verify",
                json={
                    "challenge_id": otp_result["challenge_id"],
                    "email": otp_result["email"],
                    "code": otp_code,
                },
            )
            self.assertEqual(otp_signin.status_code, 200, otp_signin.text)

    def test_existing_auth_users_table_gets_password_hash_column(self):
        with closing(sqlite3.connect(auth_storage.database_path())) as db:
            db.execute(
                "CREATE TABLE auth_users ("
                "email TEXT PRIMARY KEY,"
                "name TEXT NOT NULL DEFAULT '',"
                "email_verified INTEGER NOT NULL DEFAULT 0,"
                "created_at INTEGER NOT NULL,"
                "updated_at INTEGER NOT NULL)"
            )
            db.commit()

        with auth_storage.connection() as db:
            columns = {row["name"] for row in db.execute("PRAGMA table_info(auth_users)")}
        self.assertIn("password_hash", columns)

    def test_wrong_code_decrements_attempts_and_resend_replaces_code(self):
        now = [2_000_000_000]
        with patch("app.auth._now", side_effect=lambda: now[0]):
            result, original_code = self.request_code()
            wrong_code = "123456" if original_code != "123456" else "654321"
            mismatch = self.client.post(
                "/api/auth/otp/verify",
                json={
                    "challenge_id": result["challenge_id"],
                    "email": result["email"],
                    "code": wrong_code,
                },
            )
            self.assertEqual(mismatch.status_code, 400)
            with auth_storage.connection() as db:
                row = db.execute(
                    "SELECT attempts_left,code_hash FROM otp_challenges WHERE challenge_id=?",
                    (result["challenge_id"],),
                ).fetchone()
            self.assertEqual(row["attempts_left"], 4)
            original_hash = row["code_hash"]

            blocked = self.client.post(
                "/api/auth/otp/resend",
                json={"challenge_id": result["challenge_id"], "email": result["email"]},
            )
            self.assertEqual(blocked.status_code, 429)
            self.assertEqual(blocked.headers["retry-after"], "60")

            now[0] += 60
            resent = self.client.post(
                "/api/auth/otp/resend",
                json={"challenge_id": result["challenge_id"], "email": result["email"]},
            )
            self.assertEqual(resent.status_code, 202, resent.text)
            resent_code = self.send_code.call_args.args[1]
            with auth_storage.connection() as db:
                row = db.execute(
                    "SELECT code_hash,attempts_left FROM otp_challenges WHERE challenge_id=?",
                    (result["challenge_id"],),
                ).fetchone()
            self.assertNotEqual(row["code_hash"], original_hash)
            self.assertEqual(row["attempts_left"], 5)

            accepted = self.client.post(
                "/api/auth/otp/verify",
                json={
                    "challenge_id": result["challenge_id"],
                    "email": result["email"],
                    "code": resent_code,
                },
            )
            self.assertEqual(accepted.status_code, 200, accepted.text)

    def test_expired_code_and_explicit_cors_origin(self):
        now = [2_000_000_000]
        with patch("app.auth._now", side_effect=lambda: now[0]):
            result, code = self.request_code()
            now[0] += 601
            expired = self.client.post(
                "/api/auth/otp/verify",
                json={"challenge_id": result["challenge_id"], "email": result["email"], "code": code},
            )
        self.assertEqual(expired.status_code, 410)

        preflight = self.client.options(
            "/api/auth/otp/request",
            headers={
                "Origin": "http://127.0.0.1:5173",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        self.assertEqual(preflight.headers["access-control-allow-origin"], "http://127.0.0.1:5173")
        self.assertEqual(preflight.headers["access-control-allow-credentials"], "true")
        self.assertNotEqual(preflight.headers["access-control-allow-origin"], "*")

    def test_per_email_and_ip_request_limits(self):
        now = [2_000_000_000]
        with patch("app.auth._now", side_effect=lambda: now[0]):
            for _ in range(5):
                response = self.client.post(
                    "/api/auth/otp/request",
                    json={"email": "limited@example.com", "purpose": "signup"},
                )
                self.assertEqual(response.status_code, 202, response.text)
                now[0] += 60
            email_limited = self.client.post(
                "/api/auth/otp/request",
                json={"email": "limited@example.com", "purpose": "signup"},
            )
            self.assertEqual(email_limited.status_code, 429)

            now[0] += 3600
            for index in range(20):
                response = self.client.post(
                    "/api/auth/otp/request",
                    json={"email": f"unknown{index}@example.com", "purpose": "signin"},
                )
                self.assertEqual(response.status_code, 404)
            ip_limited = self.client.post(
                "/api/auth/otp/request",
                json={"email": "another@example.com", "purpose": "signin"},
            )
            self.assertEqual(ip_limited.status_code, 429)


if __name__ == "__main__":
    unittest.main()
