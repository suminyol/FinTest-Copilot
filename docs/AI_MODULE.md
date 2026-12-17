# AI module

The AI module helps with two tasks:

1. **Test case generation**: turns a requirement description into suggested test cases.
2. **Defect analysis**: summarises a failure and suggests root causes and debugging steps.

In both, the AI only **suggests**. It never saves or approves a test case, never executes anything, never sets an execution status and never changes or closes a defect. Every suggestion goes through a person.

```mermaid
flowchart LR
  UI[QA platform] -->|POST /api/qa/ai/generate<br/>POST /api/qa/defects/:id/analyze| API[Express API]
  API -->|X-Internal-Token<br/>+ allowlisted scenarios| SVC[AI service<br/>FastAPI]
  SVC -->|prompt + JSON mode| LLM[(Groq via LangChain<br/>or mock provider)]
  LLM -->|raw text| SVC
  SVC -->|Pydantic validation,<br/>one repair attempt,<br/>traceability filter| API
  API -->|stored in qa.ai_generations /<br/>qa.ai_defect_analyses| DB[(PostgreSQL)]
  API --> UI
  UI -->|person reviews, edits,<br/>saves as DRAFT| TC[qa.test_cases]
  TC -->|ADMIN approves| APPROVED[Approved]
```

## Components

| Part          | File                                       | Role                                                                                                                          |
| ------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Settings      | `services/ai/app/config.py`                | All configuration comes from environment variables.                                                                           |
| Schemas       | `services/ai/app/schemas.py`               | Strict Pydantic models for requests, LLM output and responses. Unknown fields are rejected.                                   |
| LLM client    | `services/ai/app/llm.py`                   | LangChain `ChatGroq` in JSON mode (`prompt \| llm \| StrOutputParser`). Maps provider failures to typed errors.               |
| Prompts       | `services/ai/app/prompts.py`               | Generation and analysis prompts, plus the repair prompt.                                                                      |
| Parsing       | `services/ai/app/parsing.py`               | Extracts and validates JSON against a model.                                                                                  |
| Generator     | `services/ai/app/generator.py`             | Pre-check, generation, repair, traceability filter.                                                                           |
| Analyzer      | `services/ai/app/analyzer.py`              | Input check, log trimming, warnings, disclaimer.                                                                              |
| Mock provider | `services/ai/app/mock_llm.py`              | Deterministic, offline output for development and CI. Clearly labelled `mock-deterministic`.                                  |
| API client    | `apps/api/src/modules/qa/ai/aiClient.ts`   | Timeout, internal token and error mapping.                                                                                    |
| API service   | `apps/api/src/modules/qa/ai/ai.service.ts` | Supplies the scenario registry, stores every attempt (including failures), builds defect-analysis input from stored evidence. |

## Configuration

| Variable                                                     | Where              | Meaning                                                                                                      |
| ------------------------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------ |
| `LLM_PROVIDER`                                               | AI service         | `groq` (default) or `mock`                                                                                   |
| `GROQ_API_KEY`                                               | AI service         | Groq key. Never stored in the database, never sent to the browser.                                           |
| `GROQ_MODEL`                                                 | AI service         | Default `llama-3.3-70b-versatile`                                                                            |
| `LLM_TIMEOUT_SECONDS`, `LLM_TEMPERATURE`, `AI_MAX_LOG_CHARS` | AI service         | Defaults 45 s, 0.2 and 6000 characters                                                                       |
| `AI_SERVICE_TOKEN`                                           | API and AI service | Shared secret sent as `X-Internal-Token`. The AI service refuses requests (503) when no token is configured. |
| `AI_SERVICE_URL`, `AI_SERVICE_TIMEOUT_MS`                    | API                | Where the service is. An empty URL disables AI endpoints.                                                    |

## Test case generation

**Input:** feature name, description, user story, acceptance criteria, business rules, testing types and the maximum number of cases. The API adds the allowlisted automation scenarios from the registry.

Each requirement gets an id (`AC-1…`, `BR-1…`, `STORY`, `DESC`). The model must say which ids each case verifies (`traces_to`).

**Guardrails, in order:**

1. **Insufficient requirements.** No acceptance criterion or business rule, or too little text, returns `INSUFFICIENT_REQUIREMENTS` with a list of what is missing, without calling the model. The model can also answer `INSUFFICIENT_REQUIREMENTS` itself, and is told to do so rather than guess.
2. **No invented rules.** The prompt forbids rules that are not in the input. Any case that traces to an id the user did not provide is discarded, and the reason is shown in the UI.
3. **Strict schema.** Output must validate against `LlmGeneration`. For example: ids must match `GEN-\d{3}`, 1 to 20 steps, and priority, type and scenario type must come from closed enums. If validation fails, the model gets **one** repair attempt with the validation errors. After that, the request fails with `LLM_INVALID_RESPONSE` (502).
4. **No executable output.** The schema has no field for code. A case can only _reference_ an automation scenario key. A key the registry did not offer is removed, and the API checks the key again when the case is saved (`UNSUPPORTED_SCENARIO`).
5. **Nothing is saved automatically.** The result is stored in `qa.ai_generations`. A person reviews each suggestion, can edit it, and saves it as a **Draft** test case with `source = AI`. Only an ADMIN can approve it. Only an approved case mapped to a registered Playwright test can run.

## Defect analysis

**Input:** built by the API from stored evidence only: the defect, the linked execution's expected result, actual result and error, its logs (trimmed to `AI_MAX_LOG_CHARS`) and the test case steps. An HTTP status is extracted from the error text when present.

**Output (strict JSON):**

```json
{
  "failure_summary": "…",
  "possible_root_causes": ["…"],
  "suggested_debugging_steps": ["…"],
  "suggested_severity": "CRITICAL | HIGH | MEDIUM | LOW",
  "recommended_action": "…"
}
```

The service adds a fixed `disclaimer` and `input_warnings`, for example "No logs were provided". With no actual result, error or logs at all, it returns 422 `INSUFFICIENT_FAILURE_DATA` instead of guessing.

Every analysis, successful or failed, is stored in `qa.ai_defect_analyses` and listed on the defect page under the heading "Suggestions only". The suggested severity is shown next to the current one; changing it is a separate, manual edit.

## Error handling

| Situation                             | HTTP | Code                                            |
| ------------------------------------- | ---- | ----------------------------------------------- |
| No API key / provider not configured  | 503  | `LLM_NOT_CONFIGURED` / `AI_NOT_CONFIGURED`      |
| Provider rate limit                   | 429  | `LLM_RATE_LIMITED`                              |
| Provider timeout                      | 504  | `LLM_TIMEOUT` / `AI_TIMEOUT`                    |
| Provider error or network failure     | 502  | `LLM_UPSTREAM_ERROR` / `AI_SERVICE_UNAVAILABLE` |
| Invalid JSON after one repair attempt | 502  | `LLM_INVALID_RESPONSE`                          |
| Not enough failure data               | 422  | `INSUFFICIENT_FAILURE_DATA`                     |

The UI shows these as errors. Failed generations stay visible in the generation history with their code.

## Mock provider

`LLM_PROVIDER=mock` returns deterministic output derived only from the input text. For example, "Satisfies AC-1: …" and "Violates AC-1: …" for each requirement. It exists so that CI and local development can exercise the whole flow without a key or network access. The UI labels mock output everywhere it appears.

## Testing

- `services/ai/tests/` (pytest, 20 tests, with a fake LLM): schema validation, the repair path, invented-requirement filtering, scenario-key stripping (including code-like keys), insufficient requirements, rate-limit and timeout mapping, the internal token, health output without secrets, and analyzer input checks.
- `apps/api/test/integration/qaAi.test.ts` (8 tests, with a stub HTTP AI service): registry sent with each request, successful and failed attempts stored, no test case created by generation, analysis leaving the defect unchanged, rate-limit pass-through, unknown upstream failures mapped to 502, 503 when unconfigured, and viewers refused.
- End to end through the browser: generate → review → save as draft → admin approves. Then: failure → defect → analysis stored, defect status unchanged.

## Limitations

- **Live Groq was verified by hand for both features, not in CI.** The development container could not reach `api.groq.com`, so the Groq path was first covered only by unit tests with a fake client. The project owner then ran a generation on their own machine with `GROQ_MODEL=openai/gpt-oss-120b`. It succeeded with 8 suggestions for the "amount and tenure validation" requirements:
  - every suggestion traced to the correct acceptance criteria and business rules;
  - the 4 scenario links (LOAN-VALID-001, LOAN-VALID-002, LOAN-VALID-004 twice) were all correct;
  - the 3 "accept at the boundary" cases were left manual-only, although LOAN-API-001 and LOAN-API-002 cover them (a reviewer can link them when saving);
  - no rule absent from the input was added.
- An earlier attempt with the default `llama-3.3-70b-versatile` was rejected by Groq with HTTP 400. The service did not keep Groq's reason at that time; it now reports Groq's code and message. If that model is retired, set `GROQ_MODEL` to a current model.
- **Defect analysis** was then run against live Groq (`openai/gpt-oss-120b`) by the project owner, on the defect logged from the controlled-fault demo (TC-0021, `LOAN-ELIG-002`, execution EXE-00022, `credit score 649 must not be eligible`). It succeeded, and the reported output was:
  - a correct summary: 649 was expected to be NOT_ELIGIBLE but the API returned ELIGIBLE;
  - four possible root causes. The second, "minimum credit score set incorrectly (649 instead of 650)", is exactly how the fault is built (`minCreditScore: LOAN_RULES.minCreditScore - 1` in `applications.service.ts`). The first, an off-by-one comparison, has the same effect;
  - debugging steps that lead to the comparison and threshold first, then manual 649/650 requests;
  - suggested severity Critical, matching the defect;
  - a note that no HTTP status was available in the evidence, reported as an input warning rather than guessed;
  - the defect's status was not changed by the analysis.
- CI and the automated tests never call Groq (they use the mock provider or a fake LLM), so a change on Groq's side is only noticed when someone uses the AI pages.
- Output quality from a real model will vary. The guardrails stop invented requirement ids and malformed output, but a person still has to judge whether a suggestion is correct. That is why everything starts as a draft.
- Prompt injection inside requirement text can influence the wording of suggestions. It cannot cause code execution or automatic changes, because the output is data validated against a closed schema and nothing is acted on without review.
