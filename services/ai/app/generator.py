"""AI test case generation with validation and guards against invented requirements."""

import re
import time

from .llm import LLMClient, LLMInvalidResponse
from .parsing import ParseFailure, parse_json_model
from .prompts import GENERATION_PROMPT, with_repair
from .schemas import DiscardedCase, GenerateRequest, GenerateResponse, GeneratedTestCase, LlmGeneration

MIN_REQUIREMENT_WORDS = 12


def requirement_ids(req: GenerateRequest) -> dict[str, str]:
    ids: dict[str, str] = {}
    if req.description.strip():
        ids["DESC"] = req.description.strip()
    if req.user_story.strip():
        ids["STORY"] = req.user_story.strip()
    for i, text in enumerate(req.acceptance_criteria, start=1):
        ids[f"AC-{i}"] = text
    for i, text in enumerate(req.business_rules, start=1):
        ids[f"BR-{i}"] = text
    return ids


def missing_information(req: GenerateRequest) -> list[str]:
    """Cheap pre-check: refuse to call the model when there is clearly nothing to test against."""
    words = len(re.findall(r"\w+", " ".join(requirement_ids(req).values())))
    missing: list[str] = []
    if not req.acceptance_criteria and not req.business_rules:
        missing.append("At least one acceptance criterion or business rule")
    if words < MIN_REQUIREMENT_WORDS:
        missing.append(
            f"A fuller description of the expected behaviour (only {words} words of requirements were given)"
        )
    return missing


def format_requirements(req: GenerateRequest) -> str:
    return "\n".join(f"[{rid}] {text}" for rid, text in requirement_ids(req).items())


def format_scenarios(req: GenerateRequest) -> str:
    if not req.available_scenarios:
        return "(none)"
    return "\n".join(f"{s.key}: {s.title} - {s.description}" for s in req.available_scenarios)


def _call(client: LLMClient, variables: dict[str, str]) -> LlmGeneration:
    raw = client.complete(GENERATION_PROMPT, variables)
    try:
        return parse_json_model(raw, LlmGeneration)
    except ParseFailure as first:
        # One repair attempt with the validation problems, then give up.
        repaired = client.complete(
            with_repair(GENERATION_PROMPT, raw),
            {**variables, "previous_answer": raw[:12000], "problems": first.problems},
        )
        try:
            return parse_json_model(repaired, LlmGeneration)
        except ParseFailure as second:
            raise LLMInvalidResponse(
                f"The AI response did not match the required format: {second.problems}"
            ) from second


def generate(client: LLMClient | None, req: GenerateRequest, model_name: str | None) -> GenerateResponse:
    started = time.monotonic()
    missing = missing_information(req)
    if missing:
        return GenerateResponse(
            status="INSUFFICIENT_REQUIREMENTS",
            test_cases=[],
            missing_information=missing,
            regression_suggestions=[],
            discarded=[],
            model=None,
            latency_ms=0,
        )
    if client is None:
        from .llm import LLMNotConfigured

        raise LLMNotConfigured("The AI provider is not configured (GROQ_API_KEY)")

    variables = {
        "feature_name": req.feature_name,
        "testing_types": ", ".join(req.testing_types) or "any appropriate",
        "max_cases": str(req.max_cases),
        "requirements": format_requirements(req),
        "scenarios": format_scenarios(req),
    }
    result = _call(client, variables)
    latency = int((time.monotonic() - started) * 1000)

    if result.status == "INSUFFICIENT_REQUIREMENTS":
        return GenerateResponse(
            status="INSUFFICIENT_REQUIREMENTS",
            test_cases=[],
            missing_information=result.missing_information or ["The model found the requirements insufficient"],
            regression_suggestions=[],
            discarded=[],
            model=client.model_name,
            latency_ms=latency,
        )

    known_ids = set(requirement_ids(req))
    allowed_keys = {s.key for s in req.available_scenarios}
    kept: list[GeneratedTestCase] = []
    discarded: list[DiscardedCase] = []
    for case in result.test_cases[: req.max_cases]:
        unknown = [t for t in case.traces_to if t not in known_ids]
        if unknown:
            discarded.append(
                DiscardedCase(
                    id=case.id,
                    title=case.title,
                    reason=f"Refers to requirements that were not provided: {', '.join(unknown)}",
                )
            )
            continue
        if case.scenario_key and case.scenario_key not in allowed_keys:
            # Never trust a scenario key the registry did not offer.
            case = case.model_copy(update={"scenario_key": None})
        if case.scenario_key and not case.automation_eligible:
            case = case.model_copy(update={"scenario_key": None})
        kept.append(case)

    if not kept:
        raise LLMInvalidResponse("The AI response contained no test cases that trace to the given requirements")

    return GenerateResponse(
        status="SUCCEEDED",
        test_cases=kept,
        missing_information=result.missing_information,
        regression_suggestions=result.regression_suggestions,
        discarded=discarded,
        model=client.model_name,
        latency_ms=latency,
    )
