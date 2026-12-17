import json
from typing import TypeVar

from pydantic import BaseModel, ValidationError

M = TypeVar("M", bound=BaseModel)


class ParseFailure(Exception):
    def __init__(self, problems: str):
        super().__init__(problems)
        self.problems = problems


def parse_json_model(raw: str, model: type[M]) -> M:
    """Parses model output as JSON and validates it. Tolerates a ```json fence, nothing more."""
    text = raw.strip()
    if text.startswith("```"):
        text = text.strip("`")
        text = text[4:] if text.lower().startswith("json") else text
    try:
        data = json.loads(text)
    except json.JSONDecodeError as err:
        raise ParseFailure(f"not valid JSON ({err.msg} at position {err.pos})") from err
    if not isinstance(data, dict):
        raise ParseFailure("the answer must be a JSON object")
    try:
        return model.model_validate(data)
    except ValidationError as err:
        problems = "; ".join(
            f"{'.'.join(str(p) for p in e['loc']) or '(root)'}: {e['msg']}" for e in err.errors()[:15]
        )
        raise ParseFailure(problems) from err
