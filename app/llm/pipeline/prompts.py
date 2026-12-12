"""System-prompt assembly: prompt files, safe generic defaults, admin overrides and level notes."""

from __future__ import annotations

from typing import Literal, Optional
from app.context.router import context_for
from app import config
from app.prompts.models import PromptOverrides
from app.schema import block_directory as bd
from app.schema.answer_contract import ProgramBlock


Mode = Literal["build", "debug"]


# --------------------------------------------------------------------------
# Prompt text lives in files, not in this module. The real instructions (block
# grammar, coaching flow, level notes) are knowledge files you get from HQ and
# put in vendor/prompts/ -- see the README. Without them the app still runs on
# the short, generic defaults below.
# --------------------------------------------------------------------------
_PROMPT_DIR = config.REPO_ROOT / "vendor" / "prompts"


def _prompt_text(name: str, default: str) -> str:
    """The text of vendor/prompts/<name>.txt, exactly as written (no stripping),
    or `default` when that file is not there."""
    path = _PROMPT_DIR / f"{name}.txt"
    return path.read_text(encoding="utf-8") if path.exists() else default


_SIMPLE_SYSTEM_TEMPLATE = (
    "You help a student with a robot block-coding task. This is a {mode_label} request. "
    "Answer in {language}. Follow the answer format you were given, and only use blocks "
    "from the reference below.\n{mode_extra}\n\nBlock reference:\n{directory_context}"
)


_SIMPLE_BUILD_EXTRA = (
    "Guide the student a little at a time: if the goal is unclear ask one short question, "
    "otherwise build the program in small steps."
)


_SIMPLE_DEBUG_EXTRA = "Find the fault, explain it simply, and show the corrected blocks."


_SIMPLE_SKILL_PREFIX = "\n\nRelevant notes for this request:\n\n"


_SIMPLE_LEVEL_PREFIX = "\n\nInstructions for this student's level:\n"


_SIMPLE_LEVEL_BLOCKS_NOTE = "\n\nUse only the blocks listed in the reference above."


_SIMPLE_NO_VARIABLES_NOTE = " Do not use variables; use plain numbers instead."


_SIMPLE_USE_VARIABLES_NOTE = " Variables are available."


_SIMPLE_USE_FUNCTIONS_NOTE = " Functions are available."


_LEVEL_CONTEXT_PREFIX = _prompt_text("level_context_prefix", _SIMPLE_LEVEL_PREFIX)


_SKILL_CONTEXT_PREFIX = _prompt_text("skill_context_prefix", _SIMPLE_SKILL_PREFIX)


_SYSTEM_TEMPLATE = _prompt_text("system_template", _SIMPLE_SYSTEM_TEMPLATE)


_MODE_LABEL = {"build": "Build (write a new program)", "debug": "Debug (fix a broken program)"}


# How the on-screen text must be written. Added in code, after the template, so it
# still applies when HQ's prompt files or an admin's own prompt replace the rest.
# The app turns lines starting with "- " into a bullet list (RichText).
_MESSAGE_STYLE_NOTE = (
    "\n\nWriting style for the on-screen text (\"message\", \"summary\" and \"fault\"; not the blocks):\n"
    "- Write it in point form, short and concise.\n"
    "- Put each point on its own line, starting with \"- \".\n"
    "- One idea per point, about 12 words or fewer. Use as few points as possible, at most 5.\n"
    "- No long paragraphs, and do not repeat what the blocks already show.\n"
    "- A clarifying question is one short point.\n"
    "- \"voice\" stays one plain spoken sentence, with no bullets.\n"
    "\n"
    "Technical words stay in English, whatever the reply language. This applies to every text field, "
    "including \"voice\". Examples: IR sensor, motor, robot, wire, cable, servo, LED, buzzer, port, variable, "
    "function, loop, threshold, block names. Write the rest of the sentence in the reply language. "
    "In Chinese, write \"用几个 IR sensor 循线？\", not \"用几个红外传感器循线？\"."
)


_BUILD_EXTRA = _prompt_text("build_extra", _SIMPLE_BUILD_EXTRA)


_DEBUG_EXTRA = _prompt_text("debug_extra", _SIMPLE_DEBUG_EXTRA)


_MODE_EXTRA = {"build": _BUILD_EXTRA, "debug": _DEBUG_EXTRA}


# Public, non-underscore aliases -- app/api/main.py's /admin/prompts routes
# expose these as the "default" text an admin's override is compared
# against and can reset back to. The underscored names above stay the
# single source of truth this module itself uses; these are read-only
# views onto them for the admin surface, never mutated.
DEFAULT_SYSTEM_TEMPLATE = _SYSTEM_TEMPLATE


DEFAULT_BUILD_EXTRA = _BUILD_EXTRA


DEFAULT_DEBUG_EXTRA = _DEBUG_EXTRA


_REQUIRED_SYSTEM_TEMPLATE_PLACEHOLDERS = ("{mode_label}", "{language}", "{mode_extra}", "{directory_context}")


def validate_prompt_override(kind: str, text: str) -> Optional[str]:
    """Guards an admin's edit BEFORE it can ever reach a live request --
    this prompt text is `.format()`-substituted (app/api/main.py's
    /admin/prompts save path calls this), and a stray `{`/`}` or a deleted
    placeholder doesn't fail loudly, it silently breaks every single
    request (a KeyError inside the pipeline, or a `directory_context` that
    never actually gets included) until someone notices. Returns an error
    message, or None if the text is safe to save.

    Deliberately mechanical, not semantic: this catches "the template is
    broken", never "the instructions are bad advice" -- an admin could
    still save an override that changes the model's behavior in an unwise
    way, and that's the accepted trade-off of making this fully editable
    rather than addendum-only."""
    if kind == "system_template":
        missing = [p for p in _REQUIRED_SYSTEM_TEMPLATE_PLACEHOLDERS if p not in text]
        if missing:
            return f"missing required placeholder(s): {', '.join(missing)}"
        try:
            text.format(mode_label="x", language="x", mode_extra="x", directory_context="x")
        except (KeyError, IndexError, ValueError) as exc:
            return f"template does not format correctly: {exc}"
    else:  # build_extra / debug_extra
        try:
            text.format(language="x")
        except (KeyError, IndexError, ValueError) as exc:
            return f"template does not format correctly: {exc}"
    return None


def routing_text(question: str, history: Optional[list[dict]] = None) -> str:
    """The WHOLE conversation, not just this message — also used directly
    by app/api/main.py's economy-mode path to run RAG retrieval before
    deciding whether an LLM call is even needed. A confirmation reply like
    "Yes, build it please." carries none of the original request's
    keywords — routing on it alone silently drops context (e.g. which
    skill-doc applies) that was clearly relevant one turn ago. Observed
    live: this caused a real build to skip the multi-sensor line-following
    pattern and use only No.1/No.2 instead of No.3-No.6."""
    return " ".join([*(h["content"] for h in (history or [])), question])


_LEVEL_BLOCKS_NOTE = _prompt_text("level_blocks_note", _SIMPLE_LEVEL_BLOCKS_NOTE)


_NO_VARIABLES_NOTE = _prompt_text("no_variables_note", _SIMPLE_NO_VARIABLES_NOTE)


_USE_VARIABLES_NOTE = _prompt_text("use_variables_note", _SIMPLE_USE_VARIABLES_NOTE)


_USE_FUNCTIONS_NOTE = _prompt_text("use_functions_note", _SIMPLE_USE_FUNCTIONS_NOTE)


# Added in code for the same reason as the style note: the generic fallback
# prompt says nothing about structure, and the model then nests every next step
# inside the previous block.
_BLOCK_STRUCTURE_NOTE = (
    "\n\nBlock structure:\n"
    "- Blocks that run one after another go side by side in the same list, never one inside another.\n"
    "- Use \"children\" only for blocks that wrap others, such as Forever, Repeat and if then. "
    "Movement and other action blocks have no \"children\".\n"
    "- Do not put a program inside \"No.1 Block\". It is only a jump label, used with \"Jump to block\", "
    "and it needs its dropdown slot."
)


# The assistant coaches, and the app paces the program: it reveals the blocks one
# part at a time (static/js/components/blocks.jsx). Added last, so it wins over
# any rule above about splitting a program into phases.
_COACH_NOTES = {
    "build": (
        "\n\nYou are a coach. The app shows your program to the student one part at a time, "
        "so this overrides any rule above about splitting it into phases.\n"
        "- If the goal is unclear, ask one short question first.\n"
        "- Once the goal is clear, give the whole working program in one reply with kind \"complete\".\n"
        "- List the blocks in the order a student would build them. No empty Forever, Repeat or if then.\n"
        "- Keep the explanation short and in point form, and end with one thing for the student to "
        "try or observe."
    ),
    "debug": (
        "\n\nYou are a coach. Help the student learn from the fix.\n"
        "- Name the fault in one point and why it happens. Do not make the student guess.\n"
        "- Show only the blocks that need changing, not the whole program.\n"
        "- End with one thing for the student to try or observe."
    ),
}


def _level_blocks_note(allowed: list[str]) -> str:
    """The prompt note for a level that limits the blocks. Variables and
    functions are each handled by whether that tab's blocks are allowed:
    not allowed -> build without them (numbers instead of variable names);
    allowed -> use them as the skill notes describe."""
    note = _LEVEL_BLOCKS_NOTE
    for tab, use_note in (("Variable", _USE_VARIABLES_NOTE), ("Function", _USE_FUNCTIONS_NOTE)):
        tab_blocks = {b.name for b in bd.load() if b.tab == tab}
        if not tab_blocks:
            continue
        if tab == "Variable" and not tab_blocks & set(allowed):
            note += _NO_VARIABLES_NOTE
        elif tab_blocks & set(allowed):
            note += use_note
    return note


def _restrict_block_names(schema: dict, allowed: list[str]) -> dict:
    """A copy of `schema` whose block-name enum lists only `allowed`."""
    import copy

    every = set(bd.names())
    keep = [n for n in bd.names() if n in set(allowed)]

    def walk(node):
        if isinstance(node, dict):
            if isinstance(node.get("enum"), list) and set(node["enum"]) == every:
                node["enum"] = keep
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    schema = copy.deepcopy(schema)
    walk(schema)
    return schema


def _system_prompt(
    mode: Mode,
    language: str,
    routing_text: str,
    prompts: Optional[PromptOverrides] = None,
    directory_context: Optional[str] = None,
) -> str:
    # `prompts` (an admin's saved override, app/prompts/models.py) falls
    # back through TWO layers per field -- an admin's own saved "default"
    # (via the Prompts page's "Set as default"), then this module's
    # hardcoded constant -- via PromptOverrides.effective(). An admin who
    # has never touched the Prompts page gets identical behavior to before
    # this feature existed. Already validated (validate_prompt_override,
    # above) at SAVE time, not here -- re-checking on every request would
    # be pure overhead for text that can't have changed since the last
    # save.
    mode_extra_field = "build_extra" if mode == "build" else "debug_extra"
    system_template = prompts.effective("system_template", _SYSTEM_TEMPLATE) if prompts else _SYSTEM_TEMPLATE
    mode_extra_template = prompts.effective(mode_extra_field, _MODE_EXTRA[mode]) if prompts else _MODE_EXTRA[mode]

    # `mode_extra` is formatted on its own FIRST, not inserted as a raw
    # value into `system_template.format(...)` below — caught live: a
    # single outer `.format()` call does not recursively re-scan a
    # substituted value for further `{...}` placeholders, so `_BUILD_EXTRA`'s
    # own `{language}` was leaking into the real prompt as the literal
    # text "{language}", and its `{{"kind": "phase", ...}}` JSON example
    # (escaped on the assumption it WOULD go through its own format() call)
    # was leaking as literal double braces instead of valid-looking JSON.
    mode_extra = mode_extra_template.format(language=language)
    return system_template.format(
        mode_label=_MODE_LABEL[mode],
        language=language,
        mode_extra=mode_extra,
        # A level's own admin-chosen entries (app/levels/store.py), when it
        # has any; otherwise the usual keyword-routed tabs.
        directory_context=directory_context if directory_context else context_for(routing_text),
    ) + _MESSAGE_STYLE_NOTE + _BLOCK_STRUCTURE_NOTE + _COACH_NOTES[mode]


def summarize_blocks(blocks: list[ProgramBlock]) -> str:
    """A compact, flat listing of block names for conversation history — so
    a later phase knows what an earlier phase already placed, without
    re-sending the full nested JSON the model doesn't need to re-parse."""
    names: list[str] = []

    def walk(block_list: list[ProgramBlock]) -> None:
        for b in block_list:
            names.append(b.name.value)
            walk(b.conditions)
            walk(b.children)
            walk(b.else_children)

    walk(blocks)
    return ", ".join(names) if names else "(none)"
