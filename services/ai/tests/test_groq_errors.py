"""Groq SDK errors must reach the user with Groq's own reason, never with secrets."""

import httpx
import groq

from app.llm import LLMInvalidResponse, LLMNotConfigured, LLMRateLimited, LLMUpstreamError, map_groq_error

REQ = httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions")


def status_error(cls, status: int, body: object, headers: dict[str, str] | None = None):
    res = httpx.Response(status, request=REQ, headers=headers or {}, json=body)
    return cls(f"Error code: {status}", response=res, body=body)


def test_bad_request_carries_groq_code_and_message():
    err = status_error(
        groq.BadRequestError,
        400,
        {"error": {"message": "The model `old-model` has been decommissioned.", "type": "invalid_request_error", "code": "model_decommissioned"}},
    )
    mapped = map_groq_error(err)
    assert isinstance(mapped, LLMUpstreamError)
    assert "400" in str(mapped) and "model_decommissioned" in str(mapped)
    assert "has been decommissioned" in str(mapped)


def test_invalid_json_generation_is_reported_as_invalid_response_without_the_generation():
    err = status_error(
        groq.BadRequestError,
        400,
        {"error": {"message": "Failed to generate JSON.", "type": "invalid_request_error", "code": "json_validate_failed", "failed_generation": "{not json SECRET-LOOKING"}},
    )
    mapped = map_groq_error(err)
    assert isinstance(mapped, LLMInvalidResponse)
    assert "json_validate_failed" in str(mapped)
    assert "SECRET-LOOKING" not in str(mapped)


def test_long_provider_messages_are_truncated():
    err = status_error(groq.BadRequestError, 400, {"error": {"message": "x" * 2000, "code": "bad"}})
    assert len(str(map_groq_error(err))) < 400


def test_unexpected_body_shapes_still_give_the_status():
    err = status_error(groq.InternalServerError, 500, "upstream exploded")
    mapped = map_groq_error(err)
    assert isinstance(mapped, LLMUpstreamError) and "500" in str(mapped)


def test_rate_limit_and_auth_mapping_is_unchanged():
    rl = map_groq_error(status_error(groq.RateLimitError, 429, {"error": {"message": "slow down"}}, {"retry-after": "12"}))
    assert isinstance(rl, LLMRateLimited) and rl.retry_after == 12
    auth = map_groq_error(status_error(groq.AuthenticationError, 401, {"error": {"message": "Invalid API Key gsk_abc"}}))
    assert isinstance(auth, LLMNotConfigured)
    assert "gsk_" not in str(auth)
