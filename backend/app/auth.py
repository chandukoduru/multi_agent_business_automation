import base64
import hashlib
import hmac
import re
import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator

from . import auth_storage
from .config import settings


router = APIRouter(prefix="/api/auth", tags=["authentication"])
COOKIE_NAME = "bizagent_session"
OTP_TTL_SECONDS = 600
OTP_ATTEMPTS = 5
RESEND_COOLDOWN_SECONDS = 60
EMAIL_RATE_LIMIT = 5
IP_RATE_LIMIT = 20
RATE_WINDOW_SECONDS = 3600
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class OTPRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    purpose: Literal["signin", "signup"]
    name: str | None = Field(default=None, max_length=120)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_PATTERN.fullmatch(normalized):
            raise ValueError("Enter a valid email address.")
        return normalized

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        if len(normalized) > 120:
            raise ValueError("Name must be 120 characters or fewer.")
        return normalized


class OTPResend(BaseModel):
    challenge_id: str = Field(min_length=1, max_length=64)
    email: str = Field(min_length=3, max_length=254)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_PATTERN.fullmatch(normalized):
            raise ValueError("Enter a valid email address.")
        return normalized


class OTPVerify(BaseModel):
    challenge_id: str = Field(min_length=1, max_length=64)
    email: str = Field(min_length=3, max_length=254)
    code: str = Field(pattern=r"^\d{6}$")
    password: str | None = Field(default=None, min_length=12, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_PATTERN.fullmatch(normalized):
            raise ValueError("Enter a valid email address.")
        return normalized


class PasswordSignIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=12, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_PATTERN.fullmatch(normalized):
            raise ValueError("Enter a valid email address.")
        return normalized


def _now() -> int:
    return int(time.time())


def _pepper() -> bytes:
    configured = settings.otp_pepper.encode("utf-8")
    if len(configured) < 32:
        raise HTTPException(
            status_code=503,
            detail="OTP_PEPPER must be configured with at least 32 characters.",
        )
    return configured


def _ensure_email_configured() -> None:
    if not settings.smtp_host or not settings.smtp_from_email:
        raise HTTPException(
            status_code=503,
            detail="OTP email delivery is not configured. Set SMTP_HOST and SMTP_FROM_EMAIL.",
        )


def _code_hash(email: str, challenge_id: str, code: str, pepper: bytes) -> str:
    message = f"{email}:{challenge_id}:{code}".encode("utf-8")
    return hmac.new(pepper, message, hashlib.sha256).hexdigest()


def _password_hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=64,
    )
    salt_text = base64.urlsafe_b64encode(salt).decode("ascii").rstrip("=")
    digest_text = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return f"scrypt$16384$8$1${salt_text}${digest_text}"


def _verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, n, r, p, salt_text, digest_text = encoded.split("$")
        if (algorithm, n, r, p) != ("scrypt", "16384", "8", "1"):
            return False
        salt = base64.urlsafe_b64decode(salt_text + "=" * (-len(salt_text) % 4))
        expected = base64.urlsafe_b64decode(digest_text + "=" * (-len(digest_text) % 4))
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=2**14,
            r=8,
            p=1,
            dklen=len(expected),
        )
    except (ValueError, TypeError, MemoryError, OverflowError):
        return False
    return hmac.compare_digest(actual, expected)


def _limit_key(scope: str, identifier: str, pepper: bytes) -> str:
    return hmac.new(pepper, f"{scope}:{identifier}".encode("utf-8"), hashlib.sha256).hexdigest()


def _update_rate_counter(
    db,
    scope: str,
    key_hash: str,
    now: int,
    maximum: int,
) -> int:
    row = db.execute(
        "SELECT window_started, request_count, last_request "
        "FROM auth_rate_limits WHERE scope = ? AND key_hash = ?",
        (scope, key_hash),
    ).fetchone()
    if row is None:
        window_started, request_count, last_request = now, 0, None
        db.execute(
            "INSERT INTO auth_rate_limits(scope,key_hash,window_started,request_count,last_request) "
            "VALUES(?,?,?,?,?)",
            (scope, key_hash, window_started, request_count, last_request),
        )
    else:
        window_started = row["window_started"]
        request_count = row["request_count"]
        last_request = row["last_request"]
        if now - window_started >= RATE_WINDOW_SECONDS:
            window_started, request_count = now, 0

    request_count += 1
    retry_after = max(0, RATE_WINDOW_SECONDS - (now - window_started)) if request_count > maximum else 0
    db.execute(
        "UPDATE auth_rate_limits SET window_started=?,request_count=? WHERE scope=? AND key_hash=?",
        (window_started, request_count, scope, key_hash),
    )
    if scope == "email" and last_request is not None:
        cooldown = RESEND_COOLDOWN_SECONDS - (now - last_request)
        if cooldown > 0:
            retry_after = max(retry_after, cooldown)
    if scope == "email" and retry_after == 0:
        db.execute(
            "UPDATE auth_rate_limits SET last_request=? WHERE scope=? AND key_hash=?",
            (now, scope, key_hash),
        )
    return retry_after


def _enforce_rate_limits(email: str, client_ip: str, now: int, pepper: bytes) -> None:
    with auth_storage.connection() as db:
        db.execute("BEGIN IMMEDIATE")
        ip_retry = _update_rate_counter(
            db, "ip", _limit_key("ip", client_ip, pepper), now, IP_RATE_LIMIT
        )
        email_retry = _update_rate_counter(
            db, "email", _limit_key("email", email, pepper), now, EMAIL_RATE_LIMIT
        )
        db.commit()
    retry_after = max(ip_retry, email_retry)
    if retry_after:
        raise HTTPException(
            status_code=429,
            detail="Too many code requests. Please wait before trying again.",
            headers={"Retry-After": str(retry_after)},
        )


def _enforce_password_rate_limits(email: str, client_ip: str, now: int, pepper: bytes) -> None:
    with auth_storage.connection() as db:
        db.execute("BEGIN IMMEDIATE")
        ip_retry = _update_rate_counter(
            db, "password_ip", _limit_key("password_ip", client_ip, pepper), now, IP_RATE_LIMIT
        )
        email_retry = _update_rate_counter(
            db, "password_email", _limit_key("password_email", email, pepper), now, EMAIL_RATE_LIMIT
        )
        db.commit()
    retry_after = max(ip_retry, email_retry)
    if retry_after:
        raise HTTPException(
            status_code=429,
            detail="Too many sign-in attempts. Please wait before trying again.",
            headers={"Retry-After": str(retry_after)},
        )


def _send_code(email: str, code: str) -> None:
    message = EmailMessage()
    message["Subject"] = "Your BizAgent verification code"
    message["From"] = settings.smtp_from_email
    message["To"] = email
    message.set_content(
        f"Your BizAgent verification code is {code}.\n\n"
        "It expires in 10 minutes. If you did not request this code, you can ignore this email."
    )

    context = ssl.create_default_context()
    if settings.smtp_use_ssl:
        server_factory = lambda: smtplib.SMTP_SSL(
            settings.smtp_host, settings.smtp_port, timeout=10, context=context
        )
    else:
        server_factory = lambda: smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10)

    try:
        with server_factory() as server:
            if not settings.smtp_use_ssl and settings.smtp_use_tls:
                server.starttls(context=context)
            if settings.smtp_username:
                server.login(settings.smtp_username, settings.smtp_password)
            server.send_message(message)
    except (OSError, smtplib.SMTPException) as exc:
        raise RuntimeError("Transactional email delivery failed.") from exc


def _store_challenge(
    email: str,
    purpose: str,
    name: str,
    code_hash: str,
    now: int,
    challenge_id: str,
    is_resend: bool,
) -> str:
    with auth_storage.connection() as db:
        db.execute("BEGIN IMMEDIATE")
        if is_resend:
            existing = db.execute(
                "SELECT email, consumed_at FROM otp_challenges WHERE challenge_id=?",
                (challenge_id,),
            ).fetchone()
            if existing is not None:
                if existing["email"] != email:
                    db.rollback()
                    raise HTTPException(status_code=404, detail="Verification challenge not found.")
                if existing["consumed_at"] is not None:
                    db.rollback()
                    raise HTTPException(status_code=410, detail="This verification code has already been used.")
                db.execute(
                    "UPDATE otp_challenges SET code_hash=?,expires_at=?,attempts_left=?,created_at=? "
                    "WHERE challenge_id=?",
                    (code_hash, now + OTP_TTL_SECONDS, OTP_ATTEMPTS, now, challenge_id),
                )
            else:
                db.rollback()
                raise HTTPException(status_code=404, detail="Verification challenge not found.")
        else:
            db.execute(
                "UPDATE otp_challenges SET consumed_at=? WHERE email=? AND purpose=? AND consumed_at IS NULL",
                (now, email, purpose),
            )
            db.execute(
                "INSERT INTO otp_challenges"
                "(challenge_id,email,purpose,name,code_hash,expires_at,attempts_left,created_at) "
                "VALUES(?,?,?,?,?,?,?,?)",
                (challenge_id, email, purpose, name, code_hash, now + OTP_TTL_SECONDS, OTP_ATTEMPTS, now),
            )
        db.commit()
    return challenge_id


def _invalidate_challenge(challenge_id: str, now: int) -> None:
    with auth_storage.connection() as db:
        db.execute(
            "UPDATE otp_challenges SET consumed_at=? WHERE challenge_id=? AND consumed_at IS NULL",
            (now, challenge_id),
        )


def _issue_code(
    email: str,
    purpose: str,
    name: str,
    request: Request,
    challenge_id: str | None = None,
) -> dict:
    pepper = _pepper()
    _ensure_email_configured()
    now = _now()
    client_ip = request.client.host if request.client else "unknown"
    _enforce_rate_limits(email, client_ip, now, pepper)

    if challenge_id is None:
        with auth_storage.connection() as db:
            user = db.execute("SELECT email FROM auth_users WHERE email=?", (email,)).fetchone()
        if purpose == "signin" and user is None:
            raise HTTPException(status_code=404, detail="No account was found for this email. Sign up instead.")
        if purpose == "signup" and user is not None:
            raise HTTPException(status_code=409, detail="An account already exists. Sign in instead.")

    code = str(secrets.randbelow(1_000_000)).zfill(6)
    is_resend = challenge_id is not None
    challenge_id = challenge_id or str(uuid4())
    challenge_id = _store_challenge(
        email,
        purpose,
        name,
        _code_hash(email, challenge_id, code, pepper),
        now,
        challenge_id,
        is_resend,
    )
    try:
        _send_code(email, code)
    except RuntimeError as exc:
        _invalidate_challenge(challenge_id, now)
        raise HTTPException(
            status_code=502,
            detail="Could not deliver the verification email. Please try again later.",
        ) from exc

    return {
        "challenge_id": challenge_id,
        "email": email,
        "expires_in": OTP_TTL_SECONDS,
        "resend_after_seconds": RESEND_COOLDOWN_SECONDS,
    }


@router.post("/otp/request", status_code=202)
def request_otp(payload: OTPRequest, request: Request):
    return _issue_code(payload.email, payload.purpose, payload.name or "", request)


@router.post("/otp/resend", status_code=202)
def resend_otp(payload: OTPResend, request: Request):
    with auth_storage.connection() as db:
        challenge = db.execute(
            "SELECT purpose,name,consumed_at FROM otp_challenges WHERE challenge_id=? AND email=?",
            (payload.challenge_id, payload.email),
        ).fetchone()
    if challenge is None:
        raise HTTPException(status_code=404, detail="Verification challenge not found.")
    if challenge["consumed_at"] is not None:
        raise HTTPException(status_code=410, detail="This verification challenge has already been used.")
    return _issue_code(
        payload.email,
        challenge["purpose"],
        challenge["name"],
        request,
        payload.challenge_id,
    )


def _set_session_cookie(response: Response, request: Request, session_token: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=session_token,
        max_age=settings.auth_session_ttl_seconds,
        httponly=True,
        secure=not (
            request.url.scheme == "http"
            and request.url.hostname in {"localhost", "127.0.0.1", "::1"}
        ),
        samesite="lax",
        path="/",
    )


@router.post("/otp/verify")
def verify_otp(payload: OTPVerify, request: Request, response: Response):
    pepper = _pepper()
    now = _now()
    session_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(session_token.encode("utf-8")).hexdigest()
    failure: HTTPException | None = None
    user_data = None

    with auth_storage.connection() as db:
        db.execute("BEGIN IMMEDIATE")
        challenge = db.execute(
            "SELECT email,purpose,name,code_hash,expires_at,attempts_left,consumed_at "
            "FROM otp_challenges WHERE challenge_id=?",
            (payload.challenge_id,),
        ).fetchone()
        if challenge is None or challenge["email"] != payload.email:
            db.rollback()
            raise HTTPException(status_code=404, detail="Verification challenge not found.")
        if challenge["consumed_at"] is not None:
            db.rollback()
            raise HTTPException(status_code=410, detail="This verification code has already been used.")
        if challenge["expires_at"] <= now:
            db.rollback()
            raise HTTPException(status_code=410, detail="Verification code expired. Request a new code.")
        if challenge["attempts_left"] <= 0:
            db.rollback()
            raise HTTPException(status_code=429, detail="Too many incorrect codes. Request a new code.")

        submitted_hash = _code_hash(payload.email, payload.challenge_id, payload.code, pepper)
        if not hmac.compare_digest(submitted_hash, challenge["code_hash"]):
            attempts_left = challenge["attempts_left"] - 1
            db.execute(
                "UPDATE otp_challenges SET attempts_left=?,consumed_at=? WHERE challenge_id=?",
                (attempts_left, now if attempts_left == 0 else None, payload.challenge_id),
            )
            db.commit()
            failure = HTTPException(
                status_code=400,
                detail="Incorrect verification code." if attempts_left else "Too many incorrect codes. Request a new code.",
            )
        else:
            existing_user = db.execute(
                "SELECT name FROM auth_users WHERE email=?",
                (payload.email,),
            ).fetchone()
            if challenge["purpose"] == "signin" and existing_user is None:
                db.execute(
                    "UPDATE otp_challenges SET consumed_at=? WHERE challenge_id=?",
                    (now, payload.challenge_id),
                )
                db.commit()
                failure = HTTPException(status_code=404, detail="No account was found for this email.")
            else:
                if challenge["purpose"] == "signup":
                    signup_password_hash = (
                        _password_hash(payload.password) if payload.password is not None else None
                    )
                    db.execute(
                        "INSERT INTO auth_users(email,name,email_verified,created_at,updated_at,password_hash) "
                        "VALUES(?,?,1,?,?,?) "
                        "ON CONFLICT(email) DO UPDATE SET "
                        "name=CASE WHEN excluded.name <> '' THEN excluded.name ELSE auth_users.name END,"
                        "email_verified=1,updated_at=excluded.updated_at,"
                        "password_hash=COALESCE(excluded.password_hash,auth_users.password_hash)",
                        (payload.email, challenge["name"], now, now, signup_password_hash),
                    )
                else:
                    db.execute(
                        "UPDATE auth_users SET email_verified=1,updated_at=? WHERE email=?",
                        (now, payload.email),
                    )
                user = db.execute(
                    "SELECT email,name,email_verified FROM auth_users WHERE email=?",
                    (payload.email,),
                ).fetchone()
                db.execute(
                    "UPDATE otp_challenges SET consumed_at=? WHERE challenge_id=?",
                    (now, payload.challenge_id),
                )
                db.execute(
                    "INSERT INTO auth_sessions(token_hash,email,created_at,expires_at) VALUES(?,?,?,?)",
                    (token_hash, payload.email, now, now + settings.auth_session_ttl_seconds),
                )
                db.commit()
                user_data = {
                    "email": user["email"],
                    "name": user["name"],
                    "email_verified": bool(user["email_verified"]),
                }

    if failure:
        raise failure

    _set_session_cookie(response, request, session_token)
    return {"user": user_data, "expires_in": settings.auth_session_ttl_seconds}


@router.post("/password/signin")
def password_signin(payload: PasswordSignIn, request: Request, response: Response):
    pepper = _pepper()
    now = _now()
    client_ip = request.client.host if request.client else "unknown"
    _enforce_password_rate_limits(payload.email, client_ip, now, pepper)

    session_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(session_token.encode("utf-8")).hexdigest()
    with auth_storage.connection() as db:
        user = db.execute(
            "SELECT email,name,email_verified,password_hash FROM auth_users WHERE email=?",
            (payload.email,),
        ).fetchone()
        if (
            user is None
            or not user["email_verified"]
            or not user["password_hash"]
            or not _verify_password(payload.password, user["password_hash"])
        ):
            raise HTTPException(status_code=401, detail="Invalid email or password.")
        db.execute(
            "INSERT INTO auth_sessions(token_hash,email,created_at,expires_at) VALUES(?,?,?,?)",
            (token_hash, user["email"], now, now + settings.auth_session_ttl_seconds),
        )

    _set_session_cookie(response, request, session_token)
    return {
        "user": {
            "email": user["email"],
            "name": user["name"],
            "email_verified": bool(user["email_verified"]),
        },
        "expires_in": settings.auth_session_ttl_seconds,
    }


def _session_user(request: Request):
    session_token = request.cookies.get(COOKIE_NAME)
    if not session_token:
        raise HTTPException(status_code=401, detail="Not authenticated.")
    token_hash = hashlib.sha256(session_token.encode("utf-8")).hexdigest()
    now = _now()
    with auth_storage.connection() as db:
        session = db.execute(
            "SELECT email FROM auth_sessions WHERE token_hash=? AND expires_at>?",
            (token_hash, now),
        ).fetchone()
        if session is None:
            db.execute("DELETE FROM auth_sessions WHERE token_hash=?", (token_hash,))
            raise HTTPException(status_code=401, detail="Not authenticated.")
        user = db.execute(
            "SELECT email,name,email_verified FROM auth_users WHERE email=?",
            (session["email"],),
        ).fetchone()
    if user is None:
        raise HTTPException(status_code=401, detail="Not authenticated.")
    return {
        "email": user["email"],
        "name": user["name"],
        "email_verified": bool(user["email_verified"]),
    }


@router.get("/me")
def get_current_user(request: Request):
    return {"user": _session_user(request)}


@router.post("/logout")
def logout(request: Request, response: Response):
    session_token = request.cookies.get(COOKIE_NAME)
    if session_token:
        token_hash = hashlib.sha256(session_token.encode("utf-8")).hexdigest()
        with auth_storage.connection() as db:
            db.execute("DELETE FROM auth_sessions WHERE token_hash=?", (token_hash,))
    response.delete_cookie(
        key=COOKIE_NAME,
        path="/",
        httponly=True,
        secure=not (
            request.url.scheme == "http"
            and request.url.hostname in {"localhost", "127.0.0.1", "::1"}
        ),
        samesite="lax",
    )
    return {"logged_out": True}
