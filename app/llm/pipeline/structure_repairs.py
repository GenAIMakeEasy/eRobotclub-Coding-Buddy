"""Fixes for common model mistakes in how blocks are nested: stray references and misused wrappers."""

from __future__ import annotations

from typing import Optional
from app.schema import block_directory as bd


# A jump label. It holds no blocks, but its catalog name reads like a generic
# "block", and the model has used it as a box around a whole program.
_LABEL_BLOCK_NAME = "No.1 Block"


def _splice_label_wrappers(blocks: object) -> None:
    """Replaces each empty label used as a box with the blocks inside it, in
    place and in order. Safe because such a label carries nothing: no label
    number, no condition, no else branch. A label that does have any of those
    is left for validation to judge."""
    if not isinstance(blocks, list):
        return
    i = 0
    while i < len(blocks):
        block = blocks[i]
        if not isinstance(block, dict):
            i += 1
            continue
        if (
            block.get("name") == _LABEL_BLOCK_NAME
            and block.get("children")
            and not (block.get("slots") or block.get("conditions") or block.get("else_children"))
        ):
            blocks[i : i + 1] = block["children"]
            continue  # look again at this position: it may be another box
        for key in ("children", "else_children"):
            _splice_label_wrappers(block.get(key))
        i += 1


def _repair_label_blocks_used_as_wrappers(payload: dict) -> None:
    _splice_label_wrappers(payload.get("blocks"))


# The one catalog block whose entire purpose is reading a variable's
# current value (Exact Text `[Dropdown]`, one slot) — see
# `_repair_stray_variable_reference_block`'s docstring for why it shows up
# where it shouldn't despite the system prompt now explicitly forbidding it.
_VARIABLE_REFERENCE_BLOCK_NAME = "variable_1 (oval reference)"


def _repair_stray_variable_reference_block(block: dict) -> None:
    """Mutates `block["conditions"]` in place: a `variable_1 (oval
    reference)` block sitting alongside the real comparison is folded into
    that comparison's own leading `slots` entry and removed, instead of
    being left as a second, illegal `conditions` item.

    Caught live: asked to compare a variable against a literal ("if count
    == 5"), the model put the comparison's `==`/`5` in one `conditions`
    entry and a SEPARATE `variable_1 (oval reference)` block (holding
    "count") in another — `if then` allows exactly one condition block, so
    this both over-filled `conditions` (validate.py: "expected 1 condition
    slot(s) ... got 2") and left the comparison itself short a slot
    ("wraps a block sequence but has none" was a knock-on symptom of the
    same root cause elsewhere in that same answer). This is the same
    underlying confusion `_repair_variable_slot_kind` fixes -- the catalog
    genuinely documents this block as the "correct" way to read a
    variable, but the Answer Contract has no field to nest a whole block
    inside another block's value slot, so the ONLY valid representation is
    the flat "variable name as slot text" the system prompt teaches. A
    model reaching for the catalog's own dedicated block instead is a
    reasonable mistake, not a wild one, and worth repairing rather than
    just rejecting."""
    conditions = block.get("conditions")
    if not isinstance(conditions, list) or len(conditions) < 2:
        return
    ref_index = next(
        (i for i, c in enumerate(conditions) if isinstance(c, dict) and c.get("name") == _VARIABLE_REFERENCE_BLOCK_NAME),
        None,
    )
    if ref_index is None:
        return
    ref_slots = conditions[ref_index].get("slots") or []
    if not ref_slots or not isinstance(ref_slots[0], dict):
        return
    var_name = ref_slots[0].get("text")
    if not var_name:
        return

    sibling = next((c for i, c in enumerate(conditions) if i != ref_index and isinstance(c, dict)), None)
    if sibling is None:
        return
    sibling.setdefault("slots", [])
    if not isinstance(sibling["slots"], list):
        return
    sibling["slots"].insert(0, {"kind": "value", "text": var_name})
    conditions.pop(ref_index)


def _repair_stray_variable_reference_blocks(payload: dict) -> None:
    """Recursive walk counterpart to `_repair_variable_slot_kinds`, same
    in-place-payload-before-validation shape."""

    def walk(block: object) -> None:
        if not isinstance(block, dict):
            return
        _repair_stray_variable_reference_block(block)
        for key in ("conditions", "children", "else_children"):
            for child in block.get(key) or []:
                walk(child)

    for block in payload.get("blocks") or []:
        walk(block)


def _wrap_condition_used_as_if_then(block: dict) -> Optional[dict]:
    """If `block` is a leaf condition catalog block (no condition slot of
    its own, not a wrapper, no else per the real catalog -- e.g. "If the IR
    sensor value") but carries `children` and/or `else_children` anyway,
    it's being used AS the if/then control-flow wrapper instead of being
    seated inside one. Returns a real `if then` wrapper with this block
    (its own erroneous `children`/`else_children`/`conditions` stripped)
    as the sole condition, or None if `block` doesn't match that pattern.

    Caught live: a whole if/elif/.../else chain built entirely out of
    "If the IR sensor value" blocks directly holding `children`/
    `else_children`, with no `if then` wrapper anywhere in the answer at
    all -- validation correctly flagged every one of them ("does not wrap
    a block sequence", "has no else branch"), but the deeper problem was
    that the intended chain never existed as real blocks to begin with.
    This is the structural-repair counterpart to the system prompt bullet
    added alongside it: a block whose own name happens to start with "If"
    is not the if/then wrapper, and never gets `children` of its own.

    Scoped to blocks named literally "If ..." (the catalog's own naming
    convention for its four Sensing condition-checks: "If the IR sensor
    value", "If detected sound count", "If the remote signal is", "If the
    start button is pressed") -- NOT any leaf with condition_count==0 and
    no children/else of its own, which describes nearly every ordinary
    statement block in the whole catalog ("Move robot's", "Stop robot",
    ...). An earlier, broader version of this check wrongly "repaired" a
    genuinely-misused "Move robot's" (a real, different bug -- a plain
    action block wrongly given children) into a nonsense if/then whose
    condition was an action statement, masking that bug as if it were this
    one. See `_collapsed_name_patterns`' own docstring for the same
    over-repair lesson learned earlier this project."""
    name = block.get("name")
    if not isinstance(name, str) or not name.startswith("If "):
        return None
    catalog = bd.by_name().get(name)
    if not catalog or catalog.condition_count or catalog.has_children or catalog.has_else:
        return None
    children = block.get("children")
    else_children = block.get("else_children")
    if not children and not else_children:
        return None

    block.pop("children", None)
    block.pop("else_children", None)
    block.pop("conditions", None)  # any nested condition here is equally spurious -- no slot for it
    return {
        "name": "if then",
        "slots": [],
        "conditions": [block],
        "children": children or [],
        "else_children": else_children or [],
    }


def _repair_conditions_used_as_wrappers(payload: dict) -> None:
    """List-based walk (not the dict-only shape the other repairs use)
    because fixing this requires REPLACING an item in place, not just
    mutating its fields -- see `_wrap_condition_used_as_if_then`."""

    def walk_list(blocks: object) -> None:
        if not isinstance(blocks, list):
            return
        for i, block in enumerate(blocks):
            if not isinstance(block, dict):
                continue
            wrapped = _wrap_condition_used_as_if_then(block)
            if wrapped is not None:
                blocks[i] = wrapped
                block = wrapped
            for key in ("conditions", "children", "else_children"):
                walk_list(block.get(key))

    walk_list(payload.get("blocks"))


def _unwrap_redundant_conditionless_if_then(else_children: list) -> Optional[list]:
    """If `else_children` is exactly one `if then` block with an EMPTY
    `conditions` list, that block is a spurious wrapper around what should
    just be the else branch's own contents directly -- an unconditional
    "if" gates nothing an else branch doesn't already gate on its own.
    Returns the wrapper's own `children` + `else_children` spliced
    together (both would run unconditionally once the outer else fires),
    or None if `else_children` doesn't match that shape.

    Caught live: DeepSeek V4 Flash (app/config.py's OPENROUTER_MODEL),
    asked to build the same six-branch elif chain Qwen3-30B had already
    been verified clean on, wrapped its final `else: call forward` (and a
    nested `else: call cross_forward`) in an EXTRA `if then` with no
    condition at all, instead of just placing `Call function` directly in
    `else_children` -- surfaced to a student as "expected 1 condition
    slot(s) for 'if then', got 0" on an otherwise-correct program.

    Scoped to `else_children` specifically, not `children` generally: a
    conditionless `if then` sitting in `children` alongside other siblings
    is genuinely ambiguous -- it could just as easily be a real missing
    condition worth surfacing as an error, the same over-repair risk
    `_wrap_condition_used_as_if_then`'s own docstring already flags for a
    different pattern. One seated as the WHOLE of an else branch has no
    other plausible reading: there is nothing else that position could
    have meant besides "these blocks, unconditionally, in the else arm"."""
    if len(else_children) != 1:
        return None
    wrapper = else_children[0]
    if not isinstance(wrapper, dict) or wrapper.get("name") != "if then":
        return None
    if wrapper.get("conditions"):  # a real condition here means this ISN'T redundant
        return None
    return list(wrapper.get("children") or []) + list(wrapper.get("else_children") or [])


def _repair_redundant_conditionless_if_then_wrappers(payload: dict) -> None:
    """Same list-based-walk shape as `_repair_conditions_used_as_wrappers`
    -- see `_unwrap_redundant_conditionless_if_then`'s own docstring for
    what this catches. Looped (not a single check) so a wrapper found
    immediately inside another unwrapped wrapper -- not seen live, but
    cheap to guard against -- also gets flattened, not just the outermost
    one."""

    def walk(block: dict) -> None:
        for key in ("conditions", "children"):
            for child in block.get(key) or []:
                if isinstance(child, dict):
                    walk(child)
        while True:
            unwrapped = _unwrap_redundant_conditionless_if_then(block.get("else_children") or [])
            if unwrapped is None:
                break
            block["else_children"] = unwrapped
        for child in block.get("else_children") or []:
            if isinstance(child, dict):
                walk(child)

    for block in payload.get("blocks") or []:
        if isinstance(block, dict):
            walk(block)
