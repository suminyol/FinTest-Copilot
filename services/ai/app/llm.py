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
        except groq.RateLimitError as err:
            retry = err.response.headers.get("retry-after") if err.response is not None else None
            raise LLMRateLimited(
                "The AI provider rate limit was reached. Try again shortly.",
                retry_after=int(float(retry)) if retry else 30,
            ) from err
        except groq.AuthenticationError as err:
            raise LLMNotConfigured("The AI provider rejected the configured API key") from err
        except groq.APITimeoutError as err:
            raise LLMTimeout("The AI provider did not respond in time") from err
        except (groq.APIConnectionError, groq.APIStatusError) as err:
            raise LLMUpstreamError(f"The AI provider request failed: {type(err).__name__}") from err
