"""Fixes for common model mistakes inside a single block: names, variable and function slots, compound conditions."""

from __future__ import annotations

import re
from functools import lru_cache
from app.schema import block_directory as bd


@lru_cache(maxsize=1)
def _collapsed_name_patterns() -> list[tuple[re.Pattern, "bd.Block"]]:
    """One compiled regex per catalog block with a slot, built by replacing
    each `[Dropdown]`/`[Value]` placeholder in its Exact Text with a
    capture group — used to recognize when a backend collapsed a whole
    block (name AND its slot values) into the `name` field as one literal
    string, instead of using the real catalog name with separate `slots`.

    Observed live against OpenRouter (google/gemma-4-26b-a4b-it:free, which
    otherwise handles this schema well — see openrouter_client.py's
    docstring): `name` came back as `'Run function " FORWARD "'`, the
    catalog's own Exact Text (`Run function " [Dropdown] "`) with the
    dropdown already filled in, rather than `name: "Run function"` +
    `slots: [{"kind": "dropdown", "text": "FORWARD"}]`. `strict: true` on
    `response_format` does not guarantee this can't happen — enforcement
    varies by provider (OpenRouter's own docs say as much).

    Only blocks with a real literal anchor (at least a few characters of
    fixed text once placeholders are stripped) are eligible — caught live
    in testing: `Comparison Operator`'s Exact Text is just `[Value]
    [Dropdown] [Value]`, three placeholders separated by bare spaces, so
    an unanchored `(.+?)` pattern matched almost any multi-word string at
    all (a real block name that happened to contain spaces, "Wait until
    line sensor is Black", matched five different catalog blocks). A block
    whose Exact Text is nothing but placeholders and whitespace can't be
    told apart from arbitrary text this way, so it's excluded rather than
    risk false positives."""
    patterns = []
    for block in bd.load():
        if not block.slots or len(re.sub(r"\[[^\]]+\]", "", block.exact_text).strip()) < 3:
            continue
        pieces = []
        cursor = 0
        for m in re.finditer(r"\[[^\]]+\]", block.exact_text):
            pieces.append(re.escape(block.exact_text[cursor : m.start()]))
            pieces.append(r"(.+?)")
            cursor = m.end()
        pieces.append(re.escape(block.exact_text[cursor:]))
        patterns.append((re.compile("^" + "".join(pieces) + "$"), block))
    return patterns


def _repair_collapsed_block_name(block: dict) -> None:
    name = block.get("name")
    if not isinstance(name, str) or name in bd.names():
        return
    for pattern, catalog in _collapsed_name_patterns():
        m = pattern.match(name)
        if not m or len(m.groups()) != len(catalog.slot_kinds):
            continue
        block["name"] = catalog.name
        block["slots"] = [
            {"kind": kind, "text": value.strip()} for kind, value in zip(catalog.slot_kinds, m.groups())
        ]
        return


def _repair_collapsed_block_names(payload: dict) -> None:
    """Mutates `payload["blocks"]` in place, recursively, fixing any block
    whose `name` collapsed its own slot values into one string (see
    `_collapsed_name_patterns`). A backend's structured-output enforcement
    degrading into a corrected answer, not a crash — same reasoning as
    `_truncate_oversized_strings` below."""

    def walk(block: object) -> None:
        if not isinstance(block, dict):
            return
        _repair_collapsed_block_name(block)
        for key in ("conditions", "children", "else_children"):
            for child in block.get(key) or []:
                walk(child)

    for block in payload.get("blocks") or []:
        walk(block)


def _repair_variable_slot_kind(block: dict) -> None:
    """Mutates `block["slots"]` in place: a slot the catalog expects to be
    `value` but that came back `dropdown` is coerced to `value`, text
    untouched.

    Caught live: asked to compare a variable against a literal (`if count
    == 1`), the model emitted `Comparison Operator`'s first slot as
    `{"kind": "dropdown", "text": "count"}` instead of `{"kind": "value",
    "text": "count"}` — reasonable-looking, since PICKING a variable to
    update elsewhere in the same catalog (`Add the variable [Dropdown] by
    [Value]`) really is a dropdown choice, but READING a variable's current
    value into a value slot isn't a menu selection, it's the value slot's
    normal job (Value slots take "constant numeric attributes, manual
    numbers, typed text strings, or rounded reporter variables" per the
    directory's own Slot type legend). This is validation-blocking on
    every backend, constrained decoding or not, since it's a length-
    preserving KIND mismatch, not an invented block or a missing slot.

    Deliberately one-directional (dropdown -> value only, never the
    reverse) — a value emitted where a real dropdown choice (e.g. an IR
    sensor port number, a comparison operator) was expected is a different,
    more suspicious error that repairing here would silently paper over,
    the same over-repair concern `_collapsed_name_patterns` documents for
    unanchored patterns."""
    name = block.get("name")
    catalog = bd.by_name().get(name) if isinstance(name, str) else None
    slots = block.get("slots")
    if not catalog or not isinstance(slots, list) or len(slots) != len(catalog.slot_kinds):
        return
    for slot, expected_kind in zip(slots, catalog.slot_kinds):
        if isinstance(slot, dict) and expected_kind == "value" and slot.get("kind") == "dropdown":
            slot["kind"] = "value"


# `_repair_variable_slot_kind` above is deliberately one-directional
# (dropdown -> value only) -- a `value` where a real dropdown CHOICE was
# expected is usually a more suspicious error (an invented option, a
# number where a fixed menu item belongs) that repairing blind would
# paper over. `Run function`/`Call function` are a narrow, safe exception
# to that same-direction rule: their one slot is a function NAME the
# student already defined elsewhere in the very same payload via `Create
# a function` -- not an arbitrary value, a real identifier that already
# exists, easy to tell apart from a plausible-but-wrong invention. Caught
# live: 13 real occurrences across 2 separate student requests, every
# `Run function`/`Call function` in the whole program emitted as
# `{"kind": "value", "text": "faster_turn_left"}` instead of
# `{"kind": "dropdown", ...}` -- the exact function name, just the wrong
# slot kind, not a shape the model was actually confused about.
_FUNCTION_REFERENCE_BLOCK_NAMES = frozenset({"Run function", "Call function"})


def _repair_function_reference_slot_kind(block: dict) -> None:
    """Mutates `block["slots"]` in place: `Run function`/`Call function`'s
    one slot, emitted `value` instead of the catalog's `dropdown`, is
    coerced back — text (the function name) untouched. See the comment
    above this function for why this direction is safe here specifically,
    unlike the general dropdown->value-only rule."""
    if block.get("name") not in _FUNCTION_REFERENCE_BLOCK_NAMES:
        return
    slots = block.get("slots")
    if not isinstance(slots, list) or len(slots) != 1:
        return
    slot = slots[0]
    if isinstance(slot, dict) and slot.get("kind") == "value":
        slot["kind"] = "dropdown"


def _repair_variable_slot_kinds(payload: dict) -> None:
    """Recursive walk counterpart to `_repair_collapsed_block_names`, same
    in-place-payload-before-validation shape — see
    `_repair_variable_slot_kind` for what it fixes."""

    def walk(block: object) -> None:
        if not isinstance(block, dict):
            return
        _repair_variable_slot_kind(block)
        _repair_function_reference_slot_kind(block)
        for key in ("conditions", "children", "else_children"):
            for child in block.get(key) or []:
                walk(child)

    for block in payload.get("blocks") or []:
        walk(block)


def _repair_stray_slots_on_a_slotless_block(block: dict) -> None:
    """Mutates `block["slots"]` in place: a block the catalog says takes NO
    slots at all (`slot_kinds == []` — e.g. `Forever`, `Stop robot`) but
    that came back with slot data anyway is stripped back to `[]`.

    Caught live: `Forever` emitted with `slots: [{"kind": "value", "text":
    "0"}]` — plausibly the model reaching for something like a loop
    counter or confusing it with `Repeat time(s)` (which DOES take a
    [Value] slot), but `Forever`'s Exact Text is just the bare word
    "Forever", no placeholder at all. Unlike `_repair_variable_slot_kind`
    (which fixes a slot's KIND when the right number of slots is already
    present), there is no correct interpretation of stray slot data on a
    block with no slot to hold it — dropping it is the only sound repair,
    scoped tightly to the zero-slots case specifically so it can't paper
    over an actual slot-count mismatch on a block that legitimately takes
    some slots."""
    name = block.get("name")
    catalog = bd.by_name().get(name) if isinstance(name, str) else None
    if not catalog or catalog.slot_kinds:
        return
    if block.get("slots"):
        block["slots"] = []


def _repair_stray_slots_on_slotless_blocks(payload: dict) -> None:
    """Recursive walk counterpart to `_repair_variable_slot_kinds`, same
    in-place-payload-before-validation shape — see
    `_repair_stray_slots_on_a_slotless_block` for what it fixes."""

    def walk(block: object) -> None:
        if not isinstance(block, dict):
            return
        _repair_stray_slots_on_a_slotless_block(block)
        for key in ("conditions", "children", "else_children"):
            for child in block.get(key) or []:
                walk(child)

    for block in payload.get("blocks") or []:
        walk(block)


def _repair_unwrapped_compound_condition(block: dict) -> None:
    """Mutates `block["conditions"]` in place: a block that seats exactly
    ONE condition (`if then`, `Repeat until`, ...) but was handed TWO gets
    them wrapped in the `Logical And / Or` block that was missing.

    Caught live, four times in one answer: asked for the standard
    line-following chain, the model wrapped the FIRST branch's two sensor
    checks correctly (`Logical And / Or` holding both operands) and then,
    for the next four branches, dropped both checks straight into `if
    then`'s own `conditions` as siblings -- "expected 1 condition slot(s)
    for 'if then', got 2", the same mistake four times while clearly
    knowing the right shape one branch earlier.

    Defaults the joiner to "and", which is an ASSUMPTION and the reason
    this repair is scoped as tightly as it is (exactly 2 conditions on a
    block that takes exactly 1 -- never a different count, never a block
    that legitimately seats 2 like `Logical And / Or` itself). Two sensor
    thresholds tested together in one branch of a mutually-exclusive chain
    are an AND in every strategy pattern this app ships, and the
    alternative is not "get it right" but "hard-fail into a red box", so
    the assumption buys a working program rather than papering over a
    subtler error. If a genuine OR ever shows up here, this is the line
    that would need to become smarter rather than more permissive."""
    name = block.get("name")
    catalog = bd.by_name().get(name) if isinstance(name, str) else None
    if not catalog or catalog.condition_count != 1:
        return
    conditions = block.get("conditions")
    if not isinstance(conditions, list) or len(conditions) != 2:
        return
    if not all(isinstance(c, dict) for c in conditions):
        return
    block["conditions"] = [
        {
            "name": "Logical And / Or",
            "slots": [{"kind": "dropdown", "text": "and"}],
            "conditions": conditions,
        }
    ]


def _repair_unwrapped_compound_conditions(payload: dict) -> None:
    """Recursive walk counterpart to `_repair_stray_slots_on_slotless_blocks`,
    same in-place-payload-before-validation shape — see
    `_repair_unwrapped_compound_condition` for what it fixes."""

    def walk(block: object) -> None:
        if not isinstance(block, dict):
            return
        _repair_unwrapped_compound_condition(block)
        for key in ("conditions", "children", "else_children"):
            for child in block.get(key) or []:
                walk(child)

    for block in payload.get("blocks") or []:
        walk(block)
