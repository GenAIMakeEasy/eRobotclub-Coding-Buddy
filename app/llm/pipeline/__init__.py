"""Turns one student Enquiry into a validated Answer.

Wires together the pieces built so far: the router picks which tabs of the
Block Directory go into context (ADR-0002), the client calls the model
constrained to the Answer Contract's JSON Schema for the chosen mode
(ADR-0001), and the result is parsed and structurally validated
(app/schema/validate.py) before it ever reaches a student. A validation
failure is not retried (Q16) — it comes back alongside the answer so the UI
can red-box the offending block.

Build follows the vendored skill's protocol (ollo-r-block-assistant.md):
ask a focused question if the request is unclear, confirm the plan, then
build phase by phase for a long program — never dump the whole thing at
once. `history` carries that conversation forward across calls; the caller
(app/api/main.py) is responsible for assembling it from session state and
for knowing when a thread has closed (kind == "complete").

Debug asks AT MOST one clarifying question before committing to a real
diagnosis (DebugAnswer.kind) — reversed from the original single-shot-only
design after live coach feedback that a student whose report was too vague
to diagnose was simply left stuck, never asked anything. `history` carries
that one question/reply exchange forward the same way Build's does; a
`kind == "answer"` turn closes the thread, same shape as Build's
`"complete"`. What does NOT change: once the fault is actually known, Debug
still states it directly — never a second question, never making the
student guess it themselves.
"""

from app.llm.pipeline.prompts import routing_text, summarize_blocks, validate_prompt_override, DEFAULT_SYSTEM_TEMPLATE, DEFAULT_BUILD_EXTRA, DEFAULT_DEBUG_EXTRA, _level_blocks_note, _restrict_block_names
from app.llm.pipeline.runner import answer, PipelineResult

__all__ = [
    "answer",
    "PipelineResult",
    "routing_text",
    "summarize_blocks",
    "validate_prompt_override",
    "DEFAULT_SYSTEM_TEMPLATE",
    "DEFAULT_BUILD_EXTRA",
    "DEFAULT_DEBUG_EXTRA",
]
