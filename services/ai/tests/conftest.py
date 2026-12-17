import json
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app import main
from app.config import Settings, get_settings

TOKEN = "test-internal-token-0123456789"


class FakeLLM:
    """Returns queued answers (strings, dicts or exceptions) and records the prompts it saw."""

    model_name = "fake-model"

    def __init__(self) -> None:
        self.answers: list[object] = []
        self.calls: list[dict[str, str]] = []

    def queue(self, *answers: object) -> "FakeLLM":
        self.answers.extend(answers)
        return self

    def complete(self, prompt, variables):  # noqa: ANN001 - matches the LLMClient protocol
        self.calls.append({"messages": prompt.format(**variables)})
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer if isinstance(answer, str) else json.dumps(answer)


@pytest.fixture
def fake() -> FakeLLM:
    return FakeLLM()


@pytest.fixture
def settings() -> Settings:
    return Settings(LLM_PROVIDER="groq", GROQ_API_KEY="", AI_SERVICE_TOKEN=TOKEN, _env_file=None)


@pytest.fixture
def client(fake: FakeLLM, settings: Settings) -> Iterator[TestClient]:
    main.app.dependency_overrides[get_settings] = lambda: settings
    original = main.client_factory
    main.client_factory = lambda _s: fake
    with TestClient(main.app) as c:
        c.headers.update({"X-Internal-Token": TOKEN})
        yield c
    main.client_factory = original
    main.app.dependency_overrides.clear()
