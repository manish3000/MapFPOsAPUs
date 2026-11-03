from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    DATABASE_URL: str = "postgresql+asyncpg://cgfpo:cgfpo@localhost:5432/cgfpo"
    SECRET_KEY: str = ""
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    SUPER_ADMIN_USERNAME: str = "admin"
    SUPER_ADMIN_PASSWORD: str = ""
    SUPER_ADMIN_EMAIL: str = "admin@cgfpo.gov.in"
    ENABLE_TEST_LOGIN: bool = False
    TEST_ADMIN_USERNAME: str = "test_admin"
    TEST_ADMIN_PASSWORD: str = ""
    TEST_VIEWER_USERNAME: str = "test_viewer"
    TEST_VIEWER_PASSWORD: str = ""
    CORS_ORIGINS: str = '["http://localhost:8443"]'
    MAX_UPLOAD_ROWS: int = 5000
    MAX_UPLOAD_BYTES: int = 20_000_000

    @field_validator("SECRET_KEY")
    @classmethod
    def validate_secret(cls, value: str) -> str:
        if len(value) < 32 or value in {"change-me-in-production", "secret"}:
            raise ValueError("SECRET_KEY must be set to a random value of at least 32 characters")
        return value

    @field_validator("SUPER_ADMIN_PASSWORD")
    @classmethod
    def validate_admin_password(cls, value: str) -> str:
        if len(value) < 12 or value.startswith("replace-with-"):
            raise ValueError("Set SUPER_ADMIN_PASSWORD to a unique password of at least 12 characters")
        return value

    @field_validator("TEST_ADMIN_PASSWORD", "TEST_VIEWER_PASSWORD")
    @classmethod
    def validate_test_password(cls, value: str) -> str:
        if value and (len(value) < 12 or len(value.encode("utf-8")) > 72):
            raise ValueError("Test account passwords must be 12 to 72 bytes")
        return value


settings = Settings()

