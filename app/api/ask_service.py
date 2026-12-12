"""What happens to one /ask job once the queue runs it.

handle_ask() reads top to bottom: pick the conversation history, try Economy mode,
otherwise run the full AI pipeline, then save the session turn and the log line.
"""

from __future__ import annotations

import time
from typing import Optional

from app.api.history import (
    _continuation_history_after_complete,
    _conversation_history,
    _debug_conversation_history,
)
from app.api.schemas import AskRequest
from app.llm.economy import try_economy_answer
from app.llm.base import ModelUnavailable
from app.llm.pipeline import answer as run_pipeline, routing_text
from app.schema import block_directory as block_directory_module


# _DEBUG_EXTRA's "ask AT MOST ONE question" rule is soft prompt guidance, not
# schema-enforced -- DebugAnswer.kind allows a second "ask" turn structurally,
# nothing stops it. Caught live: a real thread asked a clarifying question, the
# student answered it, and the very next turn asked ANOTHER question instead of
# committing to a diagnosis. A reminder tied to the EXACT fact that this specific
# thread already has one open question is a much stronger signal than the general
# system-prompt rule alone, which the model has to recall unaided turns later.
# Appended only to what the MODEL sees -- the student's own turn is still logged
# as their real words (see _record_full_turn).
_DEBUG_ANSWER_NOW_REMINDER = (
    '\n\n(You already asked your one allowed clarifying question in '
    'this thread and the student just answered it. You MUST respond '
    'with kind="answer" now -- a real diagnosis with a real `fault` '
    'and corrected `blocks` -- not another question, even if some '
    'detail is still unclear.)'
)


def _level_directory_context(state, level) -> Optional[str]:
    if not level or not level.directory_keys:
        return None
    by_key = {e["key"]: e["value"] for e in state.directory}
    return "\n\n".join(by_key[k] for k in level.directory_keys if by_key.get(k)) or None


def _level_block_names(level) -> Optional[list[str]]:
    """Block names a level may use: those of its picked directory tabs.
    None (no restriction) when it picked none, or only custom keys that
    match no real tab."""
    if not level or not level.directory_keys:
        return None
    names = [b.name for b in block_directory_module.load() if b.tab in level.directory_keys]
    return names or None


def _question_and_history(session, payload: AskRequest):
    """Returns (the question as the model should see it, the history to send)."""
    if payload.mode == "debug":
        history = _debug_conversation_history(session)
        if history is not None:
            return payload.question + _DEBUG_ANSWER_NOW_REMINDER, history
        return payload.question, history

    history = _conversation_history(session, payload.mode)
    if payload.continue_thread and payload.mode == "build":
        # Only overrides when there's actually a completed program to extend --
        # an open ask/phase thread already got its correct history above, and
        # continue_thread being set on a stale/nonexistent session just leaves
        # `history` as the `None` _conversation_history already returned.
        history = _continuation_history_after_complete(session) or history
    return payload.question, history


def _log_entry(payload: AskRequest, **extra) -> dict:
    return {
        "device_id": payload.device_id,
        "mode": payload.mode,
        "language": payload.language,
        "question": payload.question,
        # The level changes what the model is told; None means no level chosen.
        "level": payload.level,
        **extra,
    }


def _record_economy_turn(state, payload: AskRequest, economy_answer, started: float) -> None:
    state.sessions.append_turn(
        payload.device_id,
        {"role": "student", "mode": "build", "question": payload.question, "image_note": None},
        language=payload.language,
    )
    # Deliberately no "answer" key (unlike the full-AI turn) --
    # _conversation_history() treats that as a closed thread, so a follow-up
    # starts fresh rather than trying to continue a non-existent ask/phase
    # conversation. Matches the design: each economy request is an independent
    # RAG lookup, not a multi-turn thread.
    state.sessions.append_turn(
        payload.device_id,
        {"role": "assistant", "mode": "build", "economy": vars(economy_answer)},
    )
    state.log.append(
        _log_entry(payload, had_image=False, economy=vars(economy_answer), latency_seconds=time.monotonic() - started)
    )


def _record_full_turn(state, payload: AskRequest, result, started: float) -> None:
    student_turn = {
        "role": "student",
        "mode": payload.mode,
        "question": payload.question,
        "image_note": result.answer.image_note if result.answer else None,
    }
    state.sessions.append_turn(payload.device_id, student_turn, language=payload.language)
    if result.answer:
        state.sessions.append_turn(
            payload.device_id,
            {"role": "assistant", "mode": payload.mode, "answer": result.answer.model_dump(mode="json")},
        )

    state.log.append(
        _log_entry(
            payload,
            had_image=payload.image_base64 is not None,
            answer=result.answer.model_dump(mode="json") if result.answer else None,
            validation_errors=[e.__dict__ for e in result.errors],
            model=result.model,
            used_fallback=result.used_fallback,
            fallback_reason=result.fallback_reason,
            latency_seconds=time.monotonic() - started,
        )
    )


async def handle_ask(state, payload: AskRequest):
    """`state` is app.state. Returns an EconomyAnswer or a PipelineResult."""
    started = time.monotonic()
    session = state.sessions.load(payload.device_id)
    question_for_model, history = _question_and_history(session, payload)

    # Economy mode: Build only, and only when a skill-doc actually matches well
    # enough to serve directly (app/llm/economy.py) -- a miss falls straight
    # through to the normal full-AI path below, same as if the toggle were off.
    # No LLM call at all on a hit, so this branch never touches state.client.
    if payload.mode == "build" and payload.economy:
        economy_answer = await try_economy_answer(
            routing_text(payload.question, history), state.skills
        )
        if economy_answer is not None:
            _record_economy_turn(state, payload, economy_answer, started)
            return economy_answer

    level = next((lv for lv in state.levels if lv.id == payload.level), None)
    try:
        result = await run_pipeline(
            client=state.client,
            mode=payload.mode,
            question=question_for_model,
            language=payload.language,
            image_base64=payload.image_base64,
            history=history,
            skills=state.skills,
            prompts=state.prompts,
            level_prompt=level.prompt if level else None,
            directory_context=_level_directory_context(state, level),
            allowed_block_names=_level_block_names(level),
        )
    except ModelUnavailable as exc:
        state.log.append(_log_entry(payload, had_image=payload.image_base64 is not None, error=str(exc)))
        raise

    _record_full_turn(state, payload, result, started)
    return result
