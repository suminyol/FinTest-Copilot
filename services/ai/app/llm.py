"""LLM access behind a small interface, so tests can use a fake and nothing else changes."""

from typing import Protocol

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate


class LLMError(Exception):
    code = "LLM_ERROR"
    status = 502

    def __init__(self, message: str, retry_after: int | None = None):
        super().__init__(message)
        self.retry_after = retry_after


class LLMNotConfigured(LLMError):
    code, status = "LLM_NOT_CONFIGURED", 503


class LLMRateLimited(LLMError):
    code, status = "LLM_RATE_LIMITED", 429


class LLMTimeout(LLMError):
    code, status = "LLM_TIMEOUT", 504


class LLMUpstreamError(LLMError):
    code, status = "LLM_UPSTREAM_ERROR", 502


class LLMInvalidResponse(LLMError):
    code, status = "LLM_INVALID_RESPONSE", 502


class LLMClient(Protocol):
    model_name: str

    def complete(self, prompt: ChatPromptTemplate, variables: dict[str, str]) -> str:
        """Returns the raw model text for a prompt (expected to be a JSON object)."""
        ...


class GroqClient:
    """Groq chat model through LangChain, in JSON mode."""

    def __init__(self, api_key: str, model: str, timeout: float, temperature: float):
        if not api_key:
            raise LLMNotConfigured("GROQ_API_KEY is not set")
        from langchain_groq import ChatGroq  # imported lazily: not needed when unconfigured

        self.model_name = model
        self._llm = ChatGroq(
            model=model,
            api_key=api_key,
            temperature=temperature,
            timeout=timeout,
            max_retries=1,
            model_kwargs={"response_format": {"type": "json_object"}},
        )

    def complete(self, prompt: ChatPromptTemplate, variables: dict[str, str]) -> str:
        import groq

        chain = prompt | self._llm | StrOutputParser()
        try:
            return chain.invoke(variables)
        except groq.GroqError as err:
            raise map_groq_error(err) from err


_MAX_DETAIL = 240


def _provider_detail(err: Exception) -> tuple[str, str]:
    """Groq's own error code and message from an API error body, shortened.

    The body may also hold "failed_generation" (the model's raw output); it is
    deliberately left out, as is anything else, so only code and message pass.
    """
    body = getattr(err, "body", None)
    info = body.get("error", body) if isinstance(body, dict) else None
    if not isinstance(info, dict):
        return "", ""
    code = str(info.get("code") or info.get("type") or "")[:60]
    message = " ".join(str(info.get("message") or "").split())
    if len(message) > _MAX_DETAIL:
        message = message[: _MAX_DETAIL - 1] + "…"
    return code, message


def map_groq_error(err: Exception) -> LLMError:
    """Maps a Groq SDK error to an LLMError whose message says what the provider objected to."""
    import groq

    if isinstance(err, groq.RateLimitError):
        retry = err.response.headers.get("retry-after") if err.response is not None else None
        return LLMRateLimited(
            "The AI provider rate limit was reached. Try again shortly.",
            retry_after=int(float(retry)) if retry else 30,
        )
    if isinstance(err, groq.AuthenticationError):
        # Never echo the provider message here: it can quote part of the key.
        return LLMNotConfigured("The AI provider rejected the configured API key")
    if isinstance(err, groq.APITimeoutError):
        return LLMTimeout("The AI provider did not respond in time")
    if isinstance(err, groq.APIStatusError):
        code, message = _provider_detail(err)
        where = f"HTTP {err.status_code}" + (f" {code}" if code else "")
        if code == "json_validate_failed":
            return LLMInvalidResponse(
                f"The model did not produce valid JSON ({where}). Try again, or ask for fewer suggestions."
            )
        return LLMUpstreamError(
            f"The AI provider rejected the request ({where})" + (f": {message}" if message else "")
        )
    if isinstance(err, groq.APIConnectionError):
        return LLMUpstreamError("The AI provider could not be reached")
    return LLMUpstreamError(f"The AI provider request failed: {type(err).__name__}")
