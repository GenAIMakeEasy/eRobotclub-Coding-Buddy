"""Rebuilds the model's conversation history from a student's stored session turns."""

from __future__ import annotations

from typing import Optional
from app.session.store import Session


def _summarize_stored_blocks(blocks: list[dict]) -> str:
    """Same idea as pipeline.summarize_blocks, but over the raw dicts a
    session turn stores (already-serialized JSON, not ProgramBlock
    instances) — so a later phase's history shows what an earlier phase
    already placed."""
    names: list[str] = []

    def walk(block_list: list[dict]) -> None:
        for b in block_list:
            names.append(b.get("name", "?"))
            walk(b.get("conditions") or [])
            walk(b.get("children") or [])
            walk(b.get("else_children") or [])

    walk(blocks)
    return ", ".join(names) if names else "(none)"


def _conversation_history(session: Optional[Session], mode: str) -> Optional[list[dict]]:
    """Prior turns of an OPEN Build thread (an `ask` or `phase` awaiting the
    student's reply), oldest first — or None to start fresh.

    Build-only by construction — Debug has its own, differently-shaped
    version (`_debug_conversation_history`, DebugAnswer's simpler two-kind
    schema uses `summary` where Build uses `message`, and has no phase
    concept). A Build thread is "open" only when the session's LAST turn is
    an assistant turn with kind in (ask, phase) — a `complete` turn closes
    it, and the next Build question starts over.
    """
    if mode != "build" or session is None or not session.turns:
        return None

    last = session.turns[-1]
    if last.get("role") != "assistant" or last.get("mode") != "build":
        return None
    if last.get("answer", {}).get("kind") not in ("ask", "phase"):
        return None

    # Walk backward, collecting this thread's turns. Stop at (and exclude)
    # the boundary of the PREVIOUS thread: a non-build turn, or a build
    # assistant turn with kind == "complete".
    open_turns: list[dict] = []
    for turn in reversed(session.turns):
        if turn.get("mode") != "build":
            break
        if turn.get("role") == "assistant" and turn.get("answer", {}).get("kind") == "complete":
            break
        open_turns.append(turn)
    open_turns.reverse()

    history: list[dict] = []
    for turn in open_turns:
        if turn.get("role") == "student":
            history.append({"role": "user", "content": turn.get("question", "")})
        else:
            turn_answer = turn.get("answer", {})
            content = turn_answer.get("message", "")
            blocks = turn_answer.get("blocks") or []
            if blocks:
                content += "\nBlocks so far: " + _summarize_stored_blocks(blocks)
            history.append({"role": "assistant", "content": content})
    return history


def _debug_conversation_history(session: Optional[Session]) -> Optional[list[dict]]:
    """Prior turns of an OPEN Debug thread -- the one clarifying question a
    Debug turn is allowed to ask (DebugAnswer.kind, app/llm/pipeline.py's
    _DEBUG_EXTRA) awaiting the student's reply. Mirrors
    `_conversation_history`'s own shape, adapted to Debug's simpler
    two-kind schema: `ask` (the question sits in `summary`, not `message`
    -- Debug has no such field) keeps the thread open, `answer` closes it,
    same reasoning as Build's `complete` closing its own thread, so the
    NEXT Debug question starts fresh rather than dragging in stale context
    from a problem already diagnosed."""
    if session is None or not session.turns:
        return None

    last = session.turns[-1]
    if last.get("role") != "assistant" or last.get("mode") != "debug":
        return None
    if last.get("answer", {}).get("kind") != "ask":
        return None

    open_turns: list[dict] = []
    for turn in reversed(session.turns):
        if turn.get("mode") != "debug":
            break
        if turn.get("role") == "assistant" and turn.get("answer", {}).get("kind") == "answer":
            break
        open_turns.append(turn)
    open_turns.reverse()

    history: list[dict] = []
    for turn in open_turns:
        if turn.get("role") == "student":
            history.append({"role": "user", "content": turn.get("question", "")})
        else:
            history.append({"role": "assistant", "content": turn.get("answer", {}).get("summary", "")})
    return history


def _is_if_then_wrapper(block: dict) -> bool:
    return block.get("name") == "if then" and bool(block.get("children") or block.get("else_children"))


def _format_block_line(b: dict, pad: str) -> str:
    name = b.get("name", "?")
    slot_text = " ".join(f"[{s.get('text', '')}]" for s in (b.get("slots") or []))
    conditions = b.get("conditions") or []
    cond_text = ""
    if conditions:
        parts = []
        for c in conditions:
            c_slots = " ".join(f"[{s.get('text', '')}]" for s in (c.get("slots") or []))
            parts.append(f"{c.get('name', '?')} {c_slots}".strip())
        cond_text = " condition=(" + "; ".join(parts) + ")"
    return f"{pad}{name} {slot_text}{cond_text}".rstrip()


def _render_blocks_as_text(blocks: list[dict], indent: int = 0) -> list[str]:
    """The full completed program, as readable structured text (block
    names, EVERY slot's real value, and real nesting via `children`/
    `else_children`) -- unlike `_summarize_stored_blocks`'s flat
    comma-separated names (enough to show phase-by-phase progress, not
    enough to correctly PLACE a new addition into an already-finished
    program). Used only by `_continuation_history_after_complete`, where
    the model needs to know exactly what it already built, not just that
    it built something.

    Flattens an if/elif/.../else chain to the SAME indentation for every
    branch, matching CBlock's own chain-fusing logic (index.html) that the
    real student app already renders with. Caught live: an earlier version
    of this function indented one level deeper per `else_children` --
    technically true to the raw JSON (R Block's own containment shape
    nests each elif one level into the previous one's else_children), but
    reads as increasingly nested code instead of a normal flat
    if/elif/elif/else, exactly what a coach flagged as hard to read."""
    lines: list[str] = []
    for b in blocks:
        pad = "  " * indent
        chain = [b]
        while True:
            else_children = chain[-1].get("else_children") or []
            if len(else_children) == 1 and _is_if_then_wrapper(else_children[0]):
                chain.append(else_children[0])
            else:
                break
        tail_else = chain[-1].get("else_children") or []

        for seg in chain:
            lines.append(_format_block_line(seg, pad))
            lines.extend(_render_blocks_as_text(seg.get("children") or [], indent + 1))
        if tail_else:
            lines.append(f"{pad}else:")
            lines.extend(_render_blocks_as_text(tail_else, indent + 1))
    return lines


def _continuation_history_after_complete(session: Optional[Session]) -> Optional[list[dict]]:
    """For a follow-up from the ANSWER SCREEN (AskRequest.continue_thread)
    after a `kind=complete` turn -- a different case from
    `_conversation_history`'s multi-phase thread walk: there is no
    in-progress thread to resume, just ONE finished program the student
    now wants adjusted ("now add end program at count 3"). Returns a
    single synthetic assistant turn carrying that program's real block
    detail, or None if the session's last turn isn't actually a completed
    build -- the caller falls back to `_conversation_history` in that case,
    which already handles an open ask/phase thread correctly.

    Caught live: a student got a real, correct 15-block program (kind=
    complete), then asked to add one more thing to it -- the model had no
    way to see what it had just built (a `complete` turn closes the thread
    on purpose, so the next question started from nothing) and could only
    ask "which program?". `continue_thread` exists specifically so the
    reply box already shown under a finished answer ("ask a follow-up if
    you want the AI to adjust it") means what it says."""
    if session is None or not session.turns:
        return None
    last = session.turns[-1]
    if last.get("role") != "assistant" or last.get("mode") != "build":
        return None
    answer = last.get("answer") or {}
    if answer.get("kind") != "complete":
        return None
    blocks = answer.get("blocks") or []
    content = answer.get("message", "")
    if blocks:
        content += "\n\nThe program as it currently stands:\n" + "\n".join(_render_blocks_as_text(blocks))
    # Caught live: returning ONLY this assistant turn means the real request
    # sent to the model is system -> assistant -> user (the follow-up),
    # with no user turn ever preceding that assistant one -- every other
    # history path in this codebase alternates user/assistant properly.
    # Observed failure: the model treated the bare assistant turn as its
    # own message to keep writing, and replied in prose ("Phase 3: ...")
    # instead of a fresh JSON answer, tripping the "model did not return
    # valid JSON" error on a request that should have succeeded. A
    # synthetic user turn ahead of it restores normal alternation.
    return [
        {"role": "user", "content": "Show me the program you just built."},
        {"role": "assistant", "content": content},
    ]
