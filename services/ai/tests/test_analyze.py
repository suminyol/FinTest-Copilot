from fastapi.testclient import TestClient

from app import main
from app.config import Settings, get_settings
from app.main import default_client_factory

FAILURE = {
    "test_case_id": "TC-0018",
    "test_case_title": "Credit score eligibility boundary (649 / 650)",
    "expected_result": "649 is NOT_ELIGIBLE",
    "actual_result": "649 was ELIGIBLE",
    "error_message": "Expected: NOT_ELIGIBLE Received: ELIGIBLE",
    "logs": "line\n" * 5000,
    "http_status": 200,
}
ANALYSIS = {
    "failure_summary": "The credit score boundary accepts 649.",
    "possible_root_causes": ["Possibly an off-by-one comparison on the minimum credit score"],
    "suggested_debugging_steps": ["Check the comparison operator in the eligibility rule"],
    "suggested_severity": "HIGH",
    "recommended_action": "Fix the boundary and rerun LOAN-ELIG-002",
}


def test_returns_advisory_analysis(client, fake):
    fake.queue(ANALYSIS)
    res = client.post("/v1/defects/analyze", json=FAILURE)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["suggested_severity"] == "HIGH"
    assert "do not change any execution result or defect status" in body["disclaimer"]
    assert body["input_warnings"] == []
    # Long logs are trimmed to the tail for the model; the request itself is not altered.
    prompt = fake.calls[0]["messages"]
    assert "earlier characters omitted" in prompt
    assert len(prompt) < 12_000


def test_requires_some_failure_evidence(client, fake):
    res = client.post("/v1/defects/analyze", json={"test_case_id": "TC-1"})
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "INSUFFICIENT_FAILURE_DATA"
    assert fake.calls == []


def test_warns_about_missing_inputs(client, fake):
    fake.queue(ANALYSIS)
    body = client.post("/v1/defects/analyze", json={"test_case_id": "TC-1", "error_message": "500"}).json()
    assert len(body["input_warnings"]) == 3


def test_invalid_analysis_is_rejected(client, fake):
    fake.queue({"failure_summary": "x"}, {"failure_summary": "x", "suggested_severity": "BAD"})
    res = client.post("/v1/defects/analyze", json=FAILURE)
    assert res.status_code == 502
    assert res.json()["error"]["code"] == "LLM_INVALID_RESPONSE"


def test_internal_token_required(client):
    res = client.post("/v1/defects/analyze", json=FAILURE, headers={"X-Internal-Token": "wrong"})
    assert res.status_code == 401
    res = client.post("/v1/test-cases/generate", json={}, headers={"X-Internal-Token": ""})
    assert res.status_code == 401


def test_health_reports_configuration_without_secrets(client):
    body = client.get("/health").json()
    assert body == {"status": "ok", "llmConfigured": False, "provider": "groq", "model": None}


def test_unconfigured_llm_returns_503():
    settings = Settings(LLM_PROVIDER="groq", GROQ_API_KEY="", AI_SERVICE_TOKEN="t" * 20, _env_file=None)
    main.app.dependency_overrides[get_settings] = lambda: settings
    try:
        assert default_client_factory(settings) is None
        with TestClient(main.app) as c:
            res = c.post("/v1/defects/analyze", json=FAILURE, headers={"X-Internal-Token": "t" * 20})
            assert res.status_code == 503
            assert res.json()["error"]["code"] == "LLM_NOT_CONFIGURED"
    finally:
        main.app.dependency_overrides.clear()


def test_service_refuses_calls_when_no_token_configured():
    settings = Settings(LLM_PROVIDER="groq", GROQ_API_KEY="", AI_SERVICE_TOKEN="", _env_file=None)
    main.app.dependency_overrides[get_settings] = lambda: settings
    try:
        with TestClient(main.app) as c:
            res = c.post("/v1/defects/analyze", json=FAILURE, headers={"X-Internal-Token": ""})
            assert res.status_code == 503
    finally:
        main.app.dependency_overrides.clear()


def test_mock_provider_is_labelled_and_validated():
    from tests.test_generate import REQUEST

    settings = Settings(LLM_PROVIDER="mock", AI_SERVICE_TOKEN="t" * 20, _env_file=None)
    main.app.dependency_overrides[get_settings] = lambda: settings
    try:
        with TestClient(main.app) as c:
            c.headers.update({"X-Internal-Token": "t" * 20})
            assert c.get("/health").json()["model"] == "mock-deterministic"
            gen = c.post("/v1/test-cases/generate", json=REQUEST).json()
            assert gen["status"] == "SUCCEEDED" and gen["model"] == "mock-deterministic"
            assert {t for c_ in gen["test_cases"] for t in c_["traces_to"]} <= {"AC-1", "AC-2", "BR-1"}
            ana = c.post("/v1/defects/analyze", json=FAILURE).json()
            assert ana["failure_summary"].startswith("[Mock analysis]")
    finally:
        main.app.dependency_overrides.clear()
