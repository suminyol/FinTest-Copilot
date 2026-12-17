"""FastAPI entry point: uvicorn app.main:app --port 8000"""

import hmac
import logging
from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from . import analyzer, generator
from .config import Settings, get_settings
from .llm import GroqClient, LLMClient, LLMError
from .schemas import AnalyzeRequest, AnalyzeResponse, GenerateRequest, GenerateResponse

logger = logging.getLogger("fintest.ai")

app = FastAPI(
    title="FinTest Copilot AI service",
    version="0.1.0",
    description="Generates draft test cases and failure-analysis suggestions. Never executes anything.",
)


def default_client_factory(settings: Settings) -> LLMClient | None:
    if settings.llm_provider == "mock":
        from .mock_llm import MockLLMClient

        return MockLLMClient()
    if not settings.llm_configured:
        return None
    return GroqClient(
        settings.groq_api_key, settings.groq_model, settings.llm_timeout_seconds, settings.llm_temperature
    )


#: Replaced in tests with a factory that returns a fake client.
client_factory: Callable[[Settings], LLMClient | None] = default_client_factory


def get_client(settings: Annotated[Settings, Depends(get_settings)]) -> LLMClient | None:
    return client_factory(settings)


def require_internal_token(
    settings: Annotated[Settings, Depends(get_settings)],
    x_internal_token: Annotated[str | None, Header()] = None,
) -> None:
    """Only the FinTest API may call /v1 endpoints (shared secret, constant-time comparison)."""
    expected = settings.ai_service_token
    if not expected:
        raise HTTPException(
            503, {"code": "AI_SERVICE_TOKEN_NOT_CONFIGURED", "message": "AI_SERVICE_TOKEN is not set"}
        )
    if not x_internal_token or not hmac.compare_digest(x_internal_token.encode(), expected.encode()):
        raise HTTPException(401, {"code": "UNAUTHORIZED", "message": "Invalid internal token"})


@app.exception_handler(LLMError)
async def llm_error_handler(_req: Request, err: LLMError) -> JSONResponse:
    logger.warning("LLM error %s: %s", err.code, err)
    headers = {"Retry-After": str(err.retry_after)} if err.retry_after else None
    return JSONResponse(
        status_code=err.status, content={"error": {"code": err.code, "message": str(err)}}, headers=headers
    )


@app.exception_handler(HTTPException)
async def http_error_handler(_req: Request, err: HTTPException) -> JSONResponse:
    detail = err.detail if isinstance(err.detail, dict) else {"code": "HTTP_ERROR", "message": str(err.detail)}
    return JSONResponse(status_code=err.status_code, content={"error": detail})


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_req: Request, err: RequestValidationError) -> JSONResponse:
    details = [
        {"path": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in err.errors()[:20]
    ]
    return JSONResponse(
        status_code=400,
        content={"error": {"code": "VALIDATION_ERROR", "message": "Invalid request", "details": details}},
    )


@app.get("/health")
def health(settings: Annotated[Settings, Depends(get_settings)]) -> dict[str, object]:
    return {
        "status": "ok",
        "llmConfigured": settings.llm_configured,
        "provider": settings.llm_provider,
        "model": settings.model_label,
    }


@app.post("/v1/test-cases/generate", dependencies=[Depends(require_internal_token)])
def generate_test_cases(
    req: GenerateRequest, client: Annotated[LLMClient | None, Depends(get_client)]
) -> GenerateResponse:
    return generator.generate(client, req, client.model_name if client else None)


@app.post("/v1/defects/analyze", dependencies=[Depends(require_internal_token)])
def analyze_failure(
    req: AnalyzeRequest,
    client: Annotated[LLMClient | None, Depends(get_client)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AnalyzeResponse:
    return analyzer.analyze(client, req, settings.max_log_chars)
