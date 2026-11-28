"""Predicates that decide whether a validated answer is bad enough to ask the model again."""

from __future__ import annotations

import re
from app.schema.validate import BlockError


def _is_empty_logical_and_or(error: BlockError) -> bool:
    """True for validate.py's specific "Logical And / Or" got its `and`/`or`
    dropdown but zero of its two required sensor-check operands -- see
    run_pipeline's own comment on why this ONE validation-error shape gets
    a real retry (Q16's usual "show it, don't retry" default doesn't apply
    here: the two operands are gone from the payload entirely, not just in
    the wrong shape, so no repair function can rebuild them)."""
    return error.block_name == "Logical And / Or" and "got 0" in error.message


def _is_empty_wrapper_block(error: BlockError) -> bool:
    """True for validate.py's "wraps a block sequence but has none" --
    ANY wrapper block (Forever, Repeat, if then, ...) whose catalog entry
    requires `children` but got none. Same family as
    `_is_empty_logical_and_or`: content the model was required to fill in
    is simply absent from the payload, not wrong-shaped -- no repair
    function can invent a loop or branch body out of nothing, and an
    empty wrapper is never a real program (see validate.py's own comment
    on this check -- caught live via Gemini confidently calling an empty
    `Forever` loop a finished answer)."""
    return "wraps a block sequence but has none" in error.message


def _is_wrongly_wrapping_block(error: BlockError) -> bool:
    """True for validate.py's "does not wrap a block sequence" -- a leaf
    block (never allowed `children` at all -- `End Program`, a sensor
    check, `Logical And / Or`, ...) that got them anyway. Same family as
    `_is_empty_wrapper_block`, the mirror image of it: caught live, the
    model meant "if junction_count == 7, then End Program" and produced
    the nesting backwards -- `End Program` as the outer wrapper holding an
    EMPTY `if then` inside it, instead of the `if then` wrapping `End
    Program`. 29 real occurrences across 6 different block names in
    production logs, not a one-off -- the model inverting which block
    should hold which is a recurring mistake, not incidental noise."""
    return "does not wrap a block sequence" in error.message


def _is_self_nested_forever(error: BlockError) -> bool:
    """True for validate.py's "'Forever' should never wrap another
    'Forever' directly" -- caught live, a real answer nested `Forever`
    inside itself a dozen-plus levels deep, structurally valid (nothing
    else catches it) but never a real program: the outer loop would
    restart before the inner one ever mattered. No repair function can
    guess which level of nesting was the "real" one intended -- this is
    the model getting stuck in a genuine mistake, not a reasonable-but-
    wrong shape choice, so a retry gets a real chance at a sane structure
    instead."""
    return "should never wrap another 'Forever' directly" in error.message


_CONDITION_COUNT_MISMATCH_RE = re.compile(r"expected \d+ condition slot\(s\) for '.+', got \d+")


def _is_condition_count_mismatch(error: BlockError) -> bool:
    """True for ANY "expected N condition slot(s) ..., got M" mismatch,
    not just `_is_empty_logical_and_or`'s specific Logical-And/Or-got-0
    case. Caught live: the same badly-garbled main-loop generation
    produced this on several different blocks at once -- `if then`
    missing its one required condition entirely, `Add the variable by`
    given a condition it has no slot for at all (0 expected, got 1). Both
    directions (too few, too many) are equally unrecoverable by repair --
    there's no way to guess what a missing condition should have checked,
    and no safe way to decide which of several unexpected ones to
    discard. Generalizes the older, narrower check rather than replacing
    it -- kept separately for its own historical record of the case that
    motivated the retry mechanism in the first place."""
    return bool(_CONDITION_COUNT_MISMATCH_RE.search(error.message))


def _is_dropped_required_content(error: BlockError) -> bool:
    """Union of every known-unrecoverable "the model was required to fill
    this in and simply didn't" validation-error shape -- see each specific
    check's own docstring for the live case that motivated it. Deliberately
    narrow: this is the retry-eligible allowlist, not a general exception
    to Q16."""
    return (
        _is_empty_logical_and_or(error)
        or _is_empty_wrapper_block(error)
        or _is_wrongly_wrapping_block(error)
        or _is_self_nested_forever(error)
        or _is_condition_count_mismatch(error)
    )
