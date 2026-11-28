"""The pipeline itself: `answer()` takes one student request and returns a validated PipelineResult."""

from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass
from typing import Optional
from pydantic import ValidationError
from app import config
from app.llm.base import ChatClient, ModelUnavailable
from app.prompts.models import PromptOverrides
from app.schema.answer_contract import Answer, BuildAnswer, DebugAnswer, schema_for
from app.schema.validate import BlockError, validate_answer
from app.skills.models import SkillDoc
from app.skills.render import render_skill
from app.skills.retrieve import retrieve as retrieve_skill
from app.llm.pipeline.parsing import (
    _extract_json_object,
    _reconstruct_build_answer_from_bare_blocks_array,
    _truncate_oversized_strings,
)
from app.llm.pipeline.prompts import (
    Mode,
    _LEVEL_CONTEXT_PREFIX,
    _SKILL_CONTEXT_PREFIX,
    _level_blocks_note,
    _restrict_block_names,
    _system_prompt,
    routing_text,
)
from app.llm.pipeline.retry_checks import (
    _is_dropped_required_content,
)
from app.llm.pipeline.slot_repairs import (
    _repair_collapsed_block_names,
    _repair_stray_slots_on_slotless_blocks,
    _repair_unwrapped_compound_conditions,
    _repair_variable_slot_kinds,
)
from app.llm.pipeline.structure_repairs import (
    _repair_conditions_used_as_wrappers,
    _repair_label_blocks_used_as_wrappers,
    _repair_redundant_conditionless_if_then_wrappers,
    _repair_stray_variable_reference_blocks,
)


@dataclass
class PipelineResult:
    answer: Optional[Answer]
    errors: list[BlockError]
    raw_text: str
    model: str
    # Carried straight through from ChatResult (see app/llm/base.py) so the
    # API layer can tell a student their turn was quietly served by a
    # backup model, rather than that fact only ever showing up in the
    # server's own logs.
    used_fallback: bool = False
    fallback_reason: Optional[str] = None

    @property
    def ok(self) -> bool:
        return self.answer is not None and not self.errors


async def answer(
    client: ChatClient,
    mode: Mode,
    question: str,
    language: str = "English",
    image_base64: Optional[str] = None,
    history: Optional[list[dict]] = None,
    skills: Optional[list[SkillDoc]] = None,
    prompts: Optional[PromptOverrides] = None,
    level_prompt: Optional[str] = None,
    directory_context: Optional[str] = None,
    allowed_block_names: Optional[list[str]] = None,
) -> PipelineResult:
    routing = routing_text(question, history)
    system = _system_prompt(mode, language, routing, prompts, directory_context)

    # An admin-written, per-level instruction (app/levels/store.py) the
    # student picked on the entry screen. Appended verbatim, never
    # `.format()`-ed, so stray braces in it can't break the request.
    if level_prompt and level_prompt.strip():
        system += _LEVEL_CONTEXT_PREFIX + level_prompt.strip()

    # Opt-in, not defaulted to a real store here — matches this
    # module's existing dependency style (ChatClient is also passed in, not
    # constructed). The real /ask path (app/api/main.py) wires in the
    # teacher-maintained skill library; tests generally don't.
    if skills:
        matched = retrieve_skill(routing, skills)
        if matched:
            system += _SKILL_CONTEXT_PREFIX + render_skill(matched)

    schema = schema_for(mode)

    # A level that picked specific directory tabs may use ONLY those tabs'
    # blocks: shrink the block-name enum the model is constrained to (the
    # prompt text alone is not enough -- the base rules and matched skill
    # docs still talk about e.g. functions), and say so in the prompt.
    if allowed_block_names:
        schema = _restrict_block_names(schema, allowed_block_names)
        system += _level_blocks_note(allowed_block_names)

    # One retry, ONLY for unparseable/empty output — not a general retry
    # policy (Q16 is explicit that a structurally-wrong-but-valid answer is
    # shown to the student, not retried, since a retry under a serialised
    # queue costs wall-clock time exactly when the class is busiest). This
    # is different in kind: caught live against OpenRouter's free tier
    # (which routes to rotating third-party providers), a call that
    # produced empty/unparseable text once succeeded immediately on a bare
    # retry with identical input — a transient provider hiccup, not the
    # model trying and getting the shape wrong.
    #
    # Caught live again, this time with `temperature=0` everywhere: a real
    # request had the model drop the JSON schema entirely and write a
    # plain-language "recap" instead (a genuine, repeatable behavior at the
    # "build looks finished" moment, not a one-off provider hiccup). With
    # temperature 0 the model is deterministic, so retrying with the exact
    # same input just reproduces the exact same wrong answer -- the retry
    # above did nothing for this failure mode. Attempt 2 nudges temperature
    # up specifically so a repeat of the SAME mistake isn't guaranteed.
    for attempt in range(2):
        # config.ASK_ATTEMPT_TIMEOUT_SECONDS: abandon a slow first attempt
        # and use the retry on it; the retry gets double the time (0 = no
        # per-attempt limit).
        attempt_timeout = config.ASK_ATTEMPT_TIMEOUT_SECONDS * (attempt + 1)
        try:
            result = await asyncio.wait_for(
                client.chat(
                    system=system,
                    user=question,
                    schema=schema,
                    image_base64=image_base64,
                    history=history,
                    temperature=0 if attempt == 0 else 0.4,
                ),
                timeout=attempt_timeout or None,
            )
        except asyncio.TimeoutError as exc:
            if attempt == 1:
                raise ModelUnavailable(
                    f"model took longer than {config.ASK_ATTEMPT_TIMEOUT_SECONDS:g}s, then {attempt_timeout:g}s on the retry"
                ) from exc
            continue
        try:
            payload = json.loads(result.text)
            if not isinstance(payload, dict):
                # Caught live: the text parsed as valid JSON, but as a bare
                # top-level array, not the expected object -- every repair
                # function and Pydantic model below assumes a dict, and
                # crashed with a raw `'list' object has no attribute 'get'`
                # that leaked straight to the student as "something went
                # wrong" with no useful detail. Treated the same as an
                # unparseable response: retry-eligible, same diagnostic
                # preview on final failure, never a bare Python traceback
                # surfacing through the API.
                raise json.JSONDecodeError(f"parsed as {type(payload).__name__}, not an object", result.text, 0)
        except (json.JSONDecodeError, RecursionError) as exc:
            # Caught live: a response that was technically well-formed
            # JSON but pathologically, uselessly deep (the model stuck in
            # some repetition, nesting the same shape thousands of levels
            # instead of ever closing it) blew Python's recursive-descent
            # JSON decoder's own call stack -- `RecursionError`, a bare
            # "maximum recursion depth exceeded" leaking straight to the
            # student with none of the handling below (repair, retry,
            # diagnostic preview) ever running, since it isn't a
            # JSONDecodeError and this except clause didn't catch it
            # before now. Same treatment as any other unparseable
            # response -- there is no real program hiding in a JSON
            # structure a thousand levels deep either way.
            #
            # Before burning the one retry: the JSON may just be WRAPPED
            # (a prose preamble, a markdown fence) rather than actually
            # malformed -- see _extract_json_object's docstring for the
            # real live case this recovers. Cheap to try, no extra call.
            extracted = _extract_json_object(result.text)
            recovered = False
            if extracted is not None:
                try:
                    candidate = json.loads(extracted)
                    if isinstance(candidate, dict):
                        payload = candidate
                        recovered = True
                except (json.JSONDecodeError, RecursionError):
                    pass
            if not recovered and mode == "build":
                # See _reconstruct_build_answer_from_bare_blocks_array's
                # own docstring -- the fence held just the `blocks` array,
                # not the full object; reuse the model's own prose instead
                # of discarding a genuinely good explanation just because
                # it arrived attached to a malformed envelope.
                reconstructed = _reconstruct_build_answer_from_bare_blocks_array(result.text)
                if reconstructed is not None:
                    payload = reconstructed
                    recovered = True
            if not recovered:
                if attempt == 1:
                    # Diagnostic only: the parse error itself ("char 0")
                    # never said what the model actually sent -- markdown
                    # code fences around the JSON, a leading apology, or
                    # genuinely empty text all fail identically otherwise,
                    # and this run of errors had no way to tell them apart
                    # after the fact.
                    preview = repr(result.text[:200]) if result.text else "<empty>"
                    raise ModelUnavailable(
                        f"model did not return valid JSON: {exc} -- raw text preview: {preview}"
                    ) from exc
                continue  # attempt 0 only -- try again with attempt 1

        _repair_collapsed_block_names(payload)
        _repair_label_blocks_used_as_wrappers(payload)
        _repair_conditions_used_as_wrappers(payload)
        _repair_stray_variable_reference_blocks(payload)
        _repair_variable_slot_kinds(payload)
        _repair_stray_slots_on_slotless_blocks(payload)
        _repair_unwrapped_compound_conditions(payload)
        _repair_redundant_conditionless_if_then_wrappers(payload)

        model_cls = BuildAnswer if mode == "build" else DebugAnswer
        _truncate_oversized_strings(payload, model_cls)

        try:
            parsed = model_cls.model_validate(payload)
        except ValidationError as exc:
            # The schema should make this unreachable via Ollama's
            # constrained decoding, but a misbehaving/non-conforming
            # backend must still fail safely rather than crash the
            # request.
            raise ModelUnavailable(f"model output did not match the Answer Contract: {exc}") from exc

        validation = validate_answer(parsed)
        if (
            validation.errors
            and attempt == 0
            and all(_is_dropped_required_content(e) for e in validation.errors)
        ):
            # Narrow, deliberate exception to Q16 ("a structurally-wrong-
            # but-valid answer is shown to the student, not retried") --
            # that policy is about the model making a genuine, arbitrary
            # choice it got wrong, where a retry is just as likely to be
            # wrong differently. This is different: both errors this
            # covers (see _is_dropped_required_content) are the model
            # being REQUIRED to fill something in and simply not doing
            # so -- an entire line-tracing generation once emitted SIX
            # separate `Logical And / Or` blocks with their sensor-check
            # operands missing; separately, an empty `Forever`/`if then`
            # body is never a real program either. Not a shape
            # disagreement to show and move on from -- no repair function
            # can invent content that was never emitted anywhere in the
            # payload. Retrying (bumped temperature, same as the
            # unparseable-JSON retry) is worth the wall-clock cost here
            # because the alternative is handing a student a program
            # that's red-boxed and broken outright.
            continue

        return PipelineResult(
            answer=parsed,
            errors=validation.errors,
            raw_text=result.text,
            model=result.model,
            used_fallback=result.used_fallback,
            fallback_reason=result.fallback_reason,
        )
