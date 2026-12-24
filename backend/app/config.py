from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field


class Settings(BaseSettings):
    groq_api_key: str = Field(default="")
    groq_model: str = "openai/gpt-oss-20b"
    use_local_storage: bool = True
    firebase_service_account_path: str = ""
    firebase_collection: str = "business_tasks"
    backend_cors_origins: str = "http://127.0.0.1:5173,http://localhost:5173"
    otp_pepper: str = ""
    auth_database_path: str = "/tmp/bizagent-auth.sqlite3"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""
    smtp_use_tls: bool = True
    smtp_use_ssl: bool = False
    auth_session_ttl_seconds: int = 2_592_000

    model_config = SettingsConfigDict(
        env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origins(self) -> list[str]:
        origins = [x.strip() for x in self.backend_cors_origins.split(",") if x.strip()]
        if "*" in origins:
            raise ValueError("BACKEND_CORS_ORIGINS must not contain a wildcard.")
        if "http://127.0.0.1:5173" not in origins:
            origins.insert(0, "http://127.0.0.1:5173")
        return list(dict.fromkeys(origins))


settings = Settings()
