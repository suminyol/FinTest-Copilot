from app.llm import LLMRateLimited, LLMTimeout

REQUEST = {
    "feature_name": "Loan amount validation",
    "description": "Applicants request a personal loan through the web form.",
    "user_story": "As an applicant I want clear errors when my loan amount is outside the allowed range.",
    "acceptance_criteria": [
        "Amounts below INR 10,000 are rejected with a minimum-amount message",
        "Amounts above INR 10,00,000 are rejected with a maximum-amount message",
    ],
    "business_rules": ["Loan amount must be between INR 10,000 and INR 1,000,000"],
    "testing_types": ["BOUNDARY", "FUNCTIONAL"],
    "max_cases": 5,
    "available_scenarios": [
        {"key": "LOAN-VALID-001", "title": "Reject loan amount below minimum", "description": "UI rejects 9,999"},
    ],
}


def case(**overrides):
    base = {
        "id": "GEN-001",
        "title": "Reject INR 9,999",
        "objective": "Verify the minimum amount boundary",
        "preconditions": "Applicant is logged in",
        "steps": ["Open the application form", "Enter 9999 as the amount", "Submit"],
        "test_data": "loanAmount = 9999",
        "expected_result": "A minimum-amount error is shown",
        "priority": "HIGH",
        "test_type": "BOUNDARY",
        "scenario_type": "BOUNDARY",
        "automation_eligible": True,
        "scenario_key": "LOAN-VALID-001",
        "traces_to": ["AC-1", "BR-1"],
    }
    return {**base, **overrides}


def ok(*cases, **extra):
    return {"status": "OK", "missing_information": [], "test_cases": list(cases), "regression_suggestions": [], **extra}


def test_generates_validated_cases(client, fake):
    fake.queue(ok(case(), case(id="GEN-002", title="Accept INR 10,000", scenario_key=None, traces_to=["BR-1"])))
    res = client.post("/v1/test-cases/generate", json=REQUEST)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "SUCCEEDED"
    assert [c["id"] for c in body["test_cases"]] == ["GEN-001", "GEN-002"]
    assert body["test_cases"][0]["scenario_key"] == "LOAN-VALID-001"
    assert body["model"] == "fake-model"
    # Requirements reach the model as numbered, delimited data.
    prompt = fake.calls[0]["messages"]
    assert "[AC-1] Amounts below INR 10,000" in prompt and "[BR-1]" in prompt
    assert "LOAN-VALID-001: Reject loan amount below minimum" in prompt


def test_discards_cases_tracing_to_invented_requirements(client, fake):
    fake.queue(ok(case(), case(id="GEN-002", title="Invented rule", traces_to=["BR-7"])))
    body = client.post("/v1/test-cases/generate", json=REQUEST).json()
    assert [c["id"] for c in body["test_cases"]] == ["GEN-001"]
    assert body["discarded"] == [
        {"id": "GEN-002", "title": "Invented rule", "reason": "Refers to requirements that were not provided: BR-7"}
    ]


def test_strips_scenario_keys_not_offered_by_the_registry(client, fake):
    fake.queue(ok(case(scenario_key="AUTH-LOGIN-001"), case(id="GEN-002", automation_eligible=False)))
    body = client.post("/v1/test-cases/generate", json=REQUEST).json()
    assert [c["scenario_key"] for c in body["test_cases"]] == [None, None]


def test_rejects_code_like_scenario_keys(client, fake):
    fake.queue(ok(case(scenario_key="require('child_process')")), ok(case(scenario_key=None)))
    body = client.post("/v1/test-cases/generate", json=REQUEST).json()
    assert body["status"] == "SUCCEEDED"
    assert body["test_cases"][0]["scenario_key"] is None
    assert len(fake.calls) == 2  # the first answer failed validation and was repaired once


def test_repairs_invalid_json_once_then_fails(client, fake):
    fake.queue("not json at all", "still not json")
    res = client.post("/v1/test-cases/generate", json=REQUEST)
    assert res.status_code == 502
    assert res.json()["error"]["code"] == "LLM_INVALID_RESPONSE"
    assert "problems" not in res.json()["error"]
    assert "Problems: not valid JSON" in fake.calls[1]["messages"]


def test_rejects_schema_violations(client, fake):
    bad = case(priority="URGENT", steps=[])
    fake.queue(ok(bad), ok(bad))
    res = client.post("/v1/test-cases/generate", json=REQUEST)
    assert res.status_code == 502
    assert "priority" in res.json()["error"]["message"]


def test_insufficient_requirements_without_calling_the_model(client, fake):
    res = client.post("/v1/test-cases/generate", json={"feature_name": "Login", "description": "Users log in."})
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "INSUFFICIENT_REQUIREMENTS"
    assert body["test_cases"] == []
    assert any("acceptance criterion" in m for m in body["missing_information"])
    assert fake.calls == []


def test_insufficient_requirements_reported_by_the_model(client, fake):
    fake.queue({"status": "INSUFFICIENT_REQUIREMENTS", "missing_information": ["Allowed tenure range"], "test_cases": []})
    body = client.post("/v1/test-cases/generate", json=REQUEST).json()
    assert body["status"] == "INSUFFICIENT_REQUIREMENTS"
    assert body["missing_information"] == ["Allowed tenure range"]


def test_all_cases_invented_is_an_error(client, fake):
    fake.queue(ok(case(traces_to=["BR-9"])))
    res = client.post("/v1/test-cases/generate", json=REQUEST)
    assert res.status_code == 502


def test_rate_limit_and_timeout_are_mapped(client, fake):
    fake.queue(LLMRateLimited("slow down", retry_after=12))
    res = client.post("/v1/test-cases/generate", json=REQUEST)
    assert res.status_code == 429
    assert res.headers["retry-after"] == "12"
    assert res.json()["error"]["code"] == "LLM_RATE_LIMITED"
    fake.queue(LLMTimeout("too slow"))
    assert client.post("/v1/test-cases/generate", json=REQUEST).status_code == 504


def test_request_validation(client):
    res = client.post("/v1/test-cases/generate", json={"feature_name": "", "max_cases": 99, "extra": 1})
    assert res.status_code == 400
    paths = {d["path"] for d in res.json()["error"]["details"]}
    assert {"feature_name", "max_cases", "extra"} <= paths
