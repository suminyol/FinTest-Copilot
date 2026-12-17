"""Deterministic stand-in for the LLM, for CI and offline demos (LLM_PROVIDER=mock).

It is not an AI model and is labelled as such ("mock-deterministic") in every
response. It only restates the requirements it is given, so its output
exercises the same validation, storage and review flow without inventing
anything and without network access.
"""

import json
import re

from langchain_core.prompts import ChatPromptTemplate

REQ_LINE = re.compile(r"^\[(AC-\d+|BR-\d+|STORY|DESC)\]\s+(.*)$")


class MockLLMClient:
    model_name = "mock-deterministic"

    def complete(self, prompt: ChatPromptTemplate, variables: dict[str, str]) -> str:
        if "requirements" in variables:
            return json.dumps(self._generation(variables))
        return json.dumps(self._analysis(variables.get("failure", "")))

    @staticmethod
    def _generation(v: dict[str, str]) -> dict[str, object]:
        reqs = [m.groups() for line in v["requirements"].splitlines() if (m := REQ_LINE.match(line.strip()))]
        testable = [(rid, text) for rid, text in reqs if rid.startswith(("AC-", "BR-"))]
        limit = int(v.get("max_cases", "10"))
        cases = []
        for rid, text in testable:
            for kind in ("POSITIVE", "NEGATIVE"):
                if len(cases) >= limit:
                    break
                n = len(cases) + 1
                positive = kind == "POSITIVE"
                cases.append(
                    {
                        "id": f"GEN-{n:03d}",
                        "title": f"{'Satisfies' if positive else 'Violates'} {rid}: {text[:150]}",
                        "objective": f"Verify requirement {rid}: {text}",
                        "preconditions": "The feature under test is available in the test environment.",
                        "steps": [
                            f"Prepare input that {'meets' if positive else 'breaks'} the requirement: {text}",
                            "Perform the action described by the requirement",
                            "Observe the system response",
                        ],
                        "test_data": "Derive values from the requirement text",
                        "expected_result": (
                            f"The behaviour required by {rid} is observed."
                            if positive
                            else f"The system refuses the input as required by {rid}."
                        ),
                        "priority": "HIGH" if rid.startswith("BR-") else "MEDIUM",
                        "test_type": "FUNCTIONAL",
                        "scenario_type": kind,
                        "automation_eligible": False,
                        "scenario_key": None,
                        "traces_to": [rid],
                    }
                )
        return {
            "status": "OK" if cases else "INSUFFICIENT_REQUIREMENTS",
            "missing_information": [] if cases else ["Acceptance criteria or business rules"],
            "test_cases": cases,
            "regression_suggestions": [],
        }

    @staticmethod
    def _analysis(failure: str) -> dict[str, object]:
        def field(name: str) -> str:
            m = re.search(rf"^{name}: (.*)$", failure, re.MULTILINE)
            return m.group(1).strip() if m else "(not provided)"

        error = field("Error message")
        return {
            "failure_summary": (
                f"[Mock analysis] Expected '{field('Expected result')[:200]}' but observed "
                f"'{field('Actual result')[:200]}'. Error: {error[:300]}"
            ),
            "possible_root_causes": [
                "Mock provider: no AI reasoning was performed. Compare the expected and actual results above."
            ],
            "suggested_debugging_steps": [
                "Reproduce the failure manually using the test case steps",
                "Review the attached logs, screenshot and trace",
            ],
            "suggested_severity": "MEDIUM",
            "recommended_action": "Configure GROQ_API_KEY for a real AI analysis; triage manually meanwhile.",
        }
