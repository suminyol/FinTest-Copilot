"""AI failure analysis. Output is advisory only; callers never change statuses based on it."""

import time

from fastapi import HTTPException

from .llm import LLMClient, LLMInvalidResponse, LLMNotConfigured
from .parsing import ParseFailure, parse_json_model
from .prompts import ANALYSIS_PROMPT, with_repair
from .schemas import AnalyzeRequest, AnalyzeResponse, LlmAnalysis

DISCLAIMER = (
    "AI-generated suggestions for triage. They are not a diagnosis and do not change any "
    "execution result or defect status."
)


def input_warnings(req: AnalyzeRequest) -> list[str]:
    warnings: list[str] = []
    if not req.expected_result.strip():
        warnings.append("No expected result was provided.")
    if not req.logs.strip():
        warnings.append("No logs were provided; the analysis relies on the error message only.")
    if req.http_status is None:
        warnings.append("No HTTP status was provided.")
    return warnings


def format_failure(req: AnalyzeRequest, max_log_chars: int) -> str:
    logs = req.logs.strip()
    if len(logs) > max_log_chars:
        logs = f"[... {len(logs) - max_log_chars} earlier characters omitted ...]\n{logs[-max_log_chars:]}"
    steps = "\n".join(f"  {i}. {s}" for i, s in enumerate(req.steps, start=1)) or "  (not provided)"
    return "\n".join(
        [
            f"Test case: {req.test_case_id} {req.test_case_title}".strip(),
            f"Description: {req.description or '(not provided)'}",
            f"Steps:\n{steps}",
            f"Expected result: {req.expected_result or '(not provided)'}",
            f"Actual result: {req.actual_result or '(not provided)'}",
            f"Error message: {req.error_message or '(not provided)'}",
            f"HTTP status: {req.http_status if req.http_status is not None else '(not provided)'}",
            f"Context: {req.context or '(not provided)'}",
            f"Logs:\n{logs or '(not provided)'}",
        ]
    )


def analyze(client: LLMClient | None, req: AnalyzeRequest, max_log_chars: int) -> AnalyzeResponse:
    if not (req.actual_result.strip() or req.error_message.strip() or req.logs.strip()):
        raise HTTPException(
            status_code=422,
            detail={
                "code": "INSUFFICIENT_FAILURE_DATA",
                "message": "Provide at least an actual result, an error message or logs to analyze.",
            },
        )
    if client is None:
        raise LLMNotConfigured("The AI provider is not configured (GROQ_API_KEY)")

    started = time.monotonic()
    variables = {"failure": format_failure(req, max_log_chars)}
    raw = client.complete(ANALYSIS_PROMPT, variables)
    try:
        result = parse_json_model(raw, LlmAnalysis)
    except ParseFailure as first:
        repaired = client.complete(
            with_repair(ANALYSIS_PROMPT, raw),
            {**variables, "previous_answer": raw[:8000], "problems": first.problems},
        )
        try:
            result = parse_json_model(repaired, LlmAnalysis)
        except ParseFailure as second:
            raise LLMInvalidResponse(
                f"The AI response did not match the required format: {second.problems}"
            ) from second

    return AnalyzeResponse(
        **result.model_dump(),
        disclaimer=DISCLAIMER,
        input_warnings=input_warnings(req),
        model=client.model_name,
        latency_ms=int((time.monotonic() - started) * 1000),
    )
