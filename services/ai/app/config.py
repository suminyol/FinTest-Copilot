from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    """Configuration from environment variables (or the repository .env). No secrets in code."""

    model_config = SettingsConfigDict(env_file=ROOT_ENV, extra="ignore")

    #: "groq" (default) or "mock" (deterministic, offline; for CI and demos only).
    llm_provider: str = Field(default="groq", alias="LLM_PROVIDER")
    groq_api_key: str = Field(default="", alias="GROQ_API_KEY")
    groq_model: str = Field(default="llama-3.3-70b-versatile", alias="GROQ_MODEL")
    ai_service_token: str = Field(default="", alias="AI_SERVICE_TOKEN")
    llm_timeout_seconds: float = Field(default=45.0, alias="LLM_TIMEOUT_SECONDS")
    llm_temperature: float = Field(default=0.2, alias="LLM_TEMPERATURE")
    #: Characters of logs sent to the model (the tail is kept). Originals are never modified.
    max_log_chars: int = Field(default=6000, alias="AI_MAX_LOG_CHARS")

    @property
    def llm_configured(self) -> bool:
        return self.llm_provider == "mock" or bool(self.groq_api_key.strip())

    @property
    def model_label(self) -> str | None:
        if self.llm_provider == "mock":
            return "mock-deterministic"
        return self.groq_model if self.llm_configured else None


@lru_cache
def get_settings() -> Settings:
    return Settings()
