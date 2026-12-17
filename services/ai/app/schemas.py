"""Request and response models. Every LLM output is validated against these before use."""

from enum import Enum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
OptionalText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=8000)]
ScenarioKey = Annotated[str, StringConstraints(pattern=r"^[A-Z]+-[A-Z]+-\d{3}$")]


class Priority(str, Enum):
    CRITICAL = "CRITICAL"
    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"


class TestType(str, Enum):
    FUNCTIONAL = "FUNCTIONAL"
    REGRESSION = "REGRESSION"
    INTEGRATION = "INTEGRATION"
    BOUNDARY = "BOUNDARY"
    SECURITY = "SECURITY"
    UI = "UI"
    API = "API"


class ScenarioType(str, Enum):
    POSITIVE = "POSITIVE"
    NEGATIVE = "NEGATIVE"
    BOUNDARY = "BOUNDARY"
    EQUIVALENCE_PARTITIONING = "EQUIVALENCE_PARTITIONING"
    FUNCTIONAL = "FUNCTIONAL"
    INTEGRATION = "INTEGRATION"
    ROLE_BASED_AUTHORIZATION = "ROLE_BASED_AUTHORIZATION"
    VALIDATION = "VALIDATION"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", use_enum_values=True)


# ---------- Test case generation ----------


class AvailableScenario(Strict):
    key: ScenarioKey
    title: ShortText
    description: Text


class GenerateRequest(Strict):
    feature_name: ShortText
    description: OptionalText = ""
    user_story: OptionalText = ""
    acceptance_criteria: list[Text] = Field(default_factory=list, max_length=40)
    business_rules: list[Text] = Field(default_factory=list, max_length=40)
    testing_types: list[TestType] = Field(default_factory=list, max_length=7)
    max_cases: int = Field(default=10, ge=1, le=25)
    #: Allowlisted automation scenarios the model may reference. Supplied by the API from its registry.
    available_scenarios: list[AvailableScenario] = Field(default_factory=list, max_length=100)


class GeneratedTestCase(Strict):
    id: Annotated[str, StringConstraints(pattern=r"^GEN-\d{3}$")]
    title: ShortText
    objective: Text
    preconditions: OptionalText = ""
    steps: list[Text] = Field(min_length=1, max_length=20)
    test_data: OptionalText = ""
    expected_result: Text
    priority: Priority
    test_type: TestType
    scenario_type: ScenarioType
    automation_eligible: bool
    scenario_key: ScenarioKey | None = None
    #: Requirement ids (AC-n / BR-n / STORY / DESC) the case verifies. Used to reject invented rules.
    traces_to: list[Annotated[str, StringConstraints(pattern=r"^(AC-\d+|BR-\d+|STORY|DESC)$")]] = Field(
        min_length=1, max_length=10
    )


class LlmGeneration(Strict):
    """The exact JSON shape the model must return."""

    status: Literal["OK", "INSUFFICIENT_REQUIREMENTS"]
    missing_information: list[ShortText] = Field(default_factory=list, max_length=20)
    test_cases: list[GeneratedTestCase] = Field(default_factory=list, max_length=25)
    regression_suggestions: list[ShortText] = Field(default_factory=list, max_length=10)


class DiscardedCase(Strict):
    id: str
    title: str
    reason: str


class GenerateResponse(Strict):
    status: Literal["SUCCEEDED", "INSUFFICIENT_REQUIREMENTS"]
    test_cases: list[GeneratedTestCase]
    missing_information: list[str]
    regression_suggestions: list[str]
    discarded: list[DiscardedCase]
    model: str | None
    latency_ms: int


# ---------- Failure analysis ----------


class AnalyzeRequest(Strict):
    test_case_id: ShortText
    test_case_title: OptionalText = ""
    description: OptionalText = ""
    steps: list[Text] = Field(default_factory=list, max_length=50)
    expected_result: OptionalText = ""
    actual_result: OptionalText = ""
    error_message: OptionalText = ""
    logs: Annotated[str, StringConstraints(max_length=200_000)] = ""
    http_status: int | None = Field(default=None, ge=100, le=599)
    context: OptionalText = ""


class LlmAnalysis(Strict):
    failure_summary: Text
    possible_root_causes: list[Text] = Field(min_length=1, max_length=8)
    suggested_debugging_steps: list[Text] = Field(min_length=1, max_length=10)
    suggested_severity: Priority
    recommended_action: Text


class AnalyzeResponse(LlmAnalysis):
    disclaimer: str
    input_warnings: list[str]
    model: str | None
    latency_ms: int


class ErrorBody(Strict):
    code: str
    message: str
