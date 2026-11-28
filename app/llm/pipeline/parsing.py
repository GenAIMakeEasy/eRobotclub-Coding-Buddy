"""Turns raw model text into JSON: fence stripping, truncation and reconstruction of partial answers."""

from __future__ import annotations

import json
import re
from typing import Optional


def _field_max_length(spec: dict) -> Optional[int]:
    """`maxLength` sits directly on a required string field's schema, but
    under `anyOf` for an `Optional[str]` field (nullable — `note`,
    `image_note`) — check both shapes."""
    if "maxLength" in spec:
        return spec["maxLength"]
    for branch in spec.get("anyOf", []):
        if "maxLength" in branch:
            return branch["maxLength"]
    return None


def _truncate_oversized_strings(payload: dict, model_cls: type) -> None:
    """A backend's own structured-output enforcement isn't always as
    strict as Ollama's true grammar-constrained decoding — observed live,
    Gemini let a `message` string through well past the schema's
    `maxLength`, which then hard-failed Pydantic validation into a
    ModelUnavailable the student just saw as "something went wrong".
    Truncating oversized strings against the SAME schema before validation
    means a backend's looser enforcement degrades to a clipped answer, not
    a crash."""
    for key, spec in model_cls.model_json_schema().get("properties", {}).items():
        limit = _field_max_length(spec)
        value = payload.get(key)
        if limit and isinstance(value, str) and len(value) > limit:
            payload[key] = value[: limit - 1].rstrip() + "…"


_JSON_FENCE_RE = re.compile(r"```(?:json)?\s*\n(.*?)\n?```", re.DOTALL)


def _extract_json_object(text: str) -> Optional[str]:
    """Recovers a JSON object from text that isn't PURELY JSON -- caught
    live: `response_format: {"type": "json_schema", "strict": True}` is a
    request to the backend, not a guarantee every OpenRouter-routed
    provider actually honours it. A real response came back as a prose
    preamble ("We'll build the main Forever loop...") followed by the real
    answer inside a ```json ...``` fence -- the JSON was right there,
    valid, just wrapped in exactly the conversational habit `strict` is
    supposed to suppress. Tried in order: a fenced code block first (most
    specific, least likely to grab the wrong thing), then a bare
    first-'{'-to-last-'}' slice as a looser fallback. Returns None if
    neither shape is found; the caller still needs to try `json.loads` on
    whatever this returns, since finding a `{...}`-shaped slice doesn't
    guarantee it's valid JSON."""
    fence_match = _JSON_FENCE_RE.search(text)
    if fence_match:
        return fence_match.group(1)
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end != -1 and end > start:
        return text[start : end + 1]
    return None


def _reconstruct_build_answer_from_bare_blocks_array(text: str) -> Optional[dict]:
    """Last-resort recovery, BUILD mode only: the model wrote a prose
    explanation followed by a ```json fence containing just the raw
    `blocks` array -- not the full required answer object
    (kind/voice/message/blocks). Caught live, specifically at the hardest
    generation point this app has (the main decision-chain loop -- see
    `_is_self_nested_forever`/`_is_condition_count_mismatch` for other
    failure shapes at that SAME generation point): `_extract_json_object`
    correctly finds the fence but declines to use it, since a bare list
    isn't the expected object shape -- this reconstructs a real answer
    around it instead of giving up, using the model's own prose (written
    before the fence) as the message/voice text. That prose is usually a
    perfectly reasonable summary on its own, just written in the wrong
    place structurally -- reusing it beats discarding a genuinely good
    explanation just because it arrived attached to a malformed envelope.

    Deliberately narrow: BUILD mode only (Debug's answer shape doesn't
    have this same message+blocks split), and only when there's real
    prose to reuse -- an empty prose prefix means there's nothing honest
    to put in message/voice, so this declines rather than inventing text
    from nothing. Always reconstructs as `kind: "complete"` -- the safest
    choice, since guessing `"phase"` would also require guessing
    phase_number/phase_total with no real basis for either."""
    match = _JSON_FENCE_RE.search(text)
    if not match:
        return None
    try:
        candidate = json.loads(match.group(1))
    except json.JSONDecodeError:
        return None
    if not isinstance(candidate, list) or not candidate:
        return None
    prose = text[: match.start()].strip()
    if not prose:
        return None
    first_sentence = re.split(r"(?<=[.!?])\s", prose, maxsplit=1)[0].strip()
    voice = (first_sentence or prose)[:140]
    return {
        "kind": "complete",
        "voice": voice,
        "message": prose,
        "phase_number": None,
        "phase_total": None,
        "blocks": candidate,
        "note": None,
        "image_note": None,
    }
