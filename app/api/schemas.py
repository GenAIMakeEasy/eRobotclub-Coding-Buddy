"""Request and response models for every HTTP endpoint."""

from __future__ import annotations

from typing import Any, Optional
from pydantic import BaseModel, Field


class AskRequest(BaseModel):
    device_id: str = Field(min_length=1, max_length=128)
    mode: str = Field(pattern="^(build|debug)$")
    language: str = "English"
    question: str = Field(min_length=1, max_length=2000)
    image_base64: Optional[str] = None
    # Build only (app/llm/economy.py) — Debug always ignores this, since
    # diagnosing a student's own broken code has no canned answer to fall
    # back to.
    economy: bool = False
    # True from index.html's `reply`/`followUp` (continuing an open thread
    # or reacting to an answer already on screen) -- False (the default)
    # from a fresh top-level question on the entry screen. Distinguishes
    # "extend/adjust what I just got" from "this is unrelated", which
    # session turns alone can't: a `kind=complete` turn deliberately closes
    # the thread (BuildAnswer's own docstring) so a genuinely new question
    # doesn't drag stale blocks into an unrelated build, but a student
    # asking to add one more thing to a program they just received needs
    # exactly that stale-looking context carried forward on purpose. See
    # _continuation_history_after_complete.
    continue_thread: bool = False
    # A levels_store.Level id picked from the entry screen's dropdown; its
    # admin-written prompt is added to the system prompt. Unknown/None
    # means no level (same as before this existed).
    level: Optional[str] = Field(default=None, max_length=128)


class LevelOut(BaseModel):
    id: str
    name: str


class LevelAdminIn(BaseModel):
    id: Optional[str] = Field(default=None, max_length=128)
    name: str = Field(min_length=1, max_length=60)
    prompt: str = Field(default="", max_length=20000)
    directory_keys: list[str] = Field(default_factory=list, max_length=100)


class DirectoryEntryIn(BaseModel):
    key: str = Field(min_length=1, max_length=60)
    value: str = Field(default="", max_length=50000)


class DirectoryActionOut(BaseModel):
    entries: list[DirectoryEntryIn]
    note: str


class LevelAdminOut(LevelAdminIn):
    id: str


class AskResponse(BaseModel):
    job_id: int
    position: int
    estimated_wait_seconds: Optional[list[float]] = None


class EconomyAnswerOut(BaseModel):
    skill_id: str
    skill_name: str
    message: str
    code_text: str
    # Real R Block JSON, pre-rendered at admin save-time (app/skills/demo.py)
    # -- empty for a skill saved before this existed, or if that render
    # attempt failed; the frontend falls back to `code_text` either way.
    render: list[dict[str, Any]] = Field(default_factory=list)


class AnswerResponse(BaseModel):
    status: str
    position: Optional[int] = None
    estimated_wait_seconds: Optional[list[float]] = None
    answer: Optional[dict[str, Any]] = None
    render: Optional[list[dict[str, Any]]] = None
    errors: Optional[list[dict[str, Any]]] = None
    error_message: Optional[str] = None
    economy: Optional[EconomyAnswerOut] = None
    # Set when this turn was quietly served by OPENROUTER_FALLBACK_MODEL
    # after the configured primary model failed (see openrouter_client.py's
    # chat()) -- a plain-language reason for the frontend to show as a
    # transient notice, not the raw exception text (that stays in the
    # server log for an admin, via LogWriter's own "model"/fallback fields).
    fallback_notice: Optional[str] = None


class AdminLoginRequest(BaseModel):
    password: str


class SiteLoginRequest(BaseModel):
    password: str


class AdminLoginResponse(BaseModel):
    token: str


class AdminSettingsResponse(BaseModel):
    openrouter_model: str
    openrouter_api_key_set: bool
    # TTS for the assistant's own clarifying/
    # plan-confirmation questions, not one of the Build/Debug model choices.
    elevenlabs_api_key_set: bool
    elevenlabs_voice_id: str


class AdminSettingsUpdate(BaseModel):
    openrouter_model: Optional[str] = Field(default=None, max_length=200)
    openrouter_api_key: Optional[str] = Field(default=None, max_length=500)
    elevenlabs_api_key: Optional[str] = Field(default=None, max_length=500)
    elevenlabs_voice_id: Optional[str] = Field(default=None, max_length=200)


class AdminRestartRequest(BaseModel):
    # False (the default) means "check first" -- /admin/restart 409s with
    # how many student requests are still in flight rather than dropping
    # them silently; the admin panel re-sends with force=True only after
    # showing that number to the coach and getting a confirm().
    force: bool = False


class AdminRestartResponse(BaseModel):
    restarting: bool
    active_jobs: int


class PromptsResponse(BaseModel):
    # EFFECTIVE active text (what's actually sent to the model right now)
    # plus the EFFECTIVE default (a teacher's own saved default via "Set as
    # default", or the hardcoded original if they've never set one) --
    # PromptOverrides' two-layer model, see its own docstring. `*_is_default`
    # is true when the active text equals the effective default (no active
    # override saved), regardless of whether that default is custom or
    # original. `default_*_is_custom` distinguishes "reset goes back to a
    # teacher's own saved default" from "reset goes back to the original
    # code text" -- the admin page shows this so "Reset to default" doesn't
    # read as a stronger promise (a return to the ORIGINAL) than it is.
    system_template: str
    system_template_is_default: bool
    default_system_template: str
    default_system_template_is_custom: bool
    build_extra: str
    build_extra_is_default: bool
    default_build_extra: str
    default_build_extra_is_custom: bool
    debug_extra: str
    debug_extra_is_default: bool
    default_debug_extra: str
    default_debug_extra_is_custom: bool


class PromptsUpdate(BaseModel):
    # None (the default, if omitted from the request) means "leave this
    # field unchanged" -- matches AdminSettingsUpdate's own convention for
    # optional fields. An explicit empty string means "reset to default"
    # (see the /admin/prompts handler), not "save an empty prompt" -- an
    # empty prompt would fail validate_prompt_override anyway.
    system_template: Optional[str] = Field(default=None, max_length=20000)
    build_extra: Optional[str] = Field(default=None, max_length=20000)
    debug_extra: Optional[str] = Field(default=None, max_length=20000)
    # "Set as default" -- promotes the accompanying field's text (or, if
    # that field is omitted, whatever is currently ACTIVE for it) into
    # being this field's new default. Mutually exclusive in practice with
    # sending "" for the same field in the same request (reset vs. set-as-
    # default), but nothing stops both being sent -- the handler applies
    # the plain value first, then the set-as-default promotion, so a
    # request combining both ends up with the new default AND the active
    # override cleared to match it (see the handler for the exact order).
    system_template_set_as_default: bool = False
    build_extra_set_as_default: bool = False
    debug_extra_set_as_default: bool = False
    # The escape hatch "Set as default" needs: once a field has its own
    # custom default, "Reset to default" only ever reaches THAT text --
    # this clears `<field>_default` back to None too, so the field goes
    # all the way back to the ORIGINAL text this app shipped with. Wins
    # over every other flag for the same field if sent together.
    system_template_restore_original: bool = False
    build_extra_restore_original: bool = False
    debug_extra_restore_original: bool = False


class TTSRequest(BaseModel):
    # Bounded the same way BuildAnswer.message already is (700 chars) --
    # this endpoint is only ever meant to speak one of the assistant's own
    # kind="ask" messages, never arbitrary long text, so a generous but
    # finite cap protects against a broken/malicious client running up
    # ElevenLabs' per-character billing.
    text: str = Field(min_length=1, max_length=800)


class FunctionIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    body: str = Field(default="", max_length=2000)
    # Teacher-authored, student-facing — shown as-is in Economy mode
    # (app/llm/economy.py) with no LLM call, unlike `body` (model context
    # only, never shown to a student directly).
    usage_note: str = Field(default="", max_length=400)


class SkillDocIn(BaseModel):
    """The admin panel's CRUD payload — a skill is just a name plus a set
    of named functions, each a plain pseudocode body a teacher writes
    free-form (if/elif/else, calls to other functions by name). Never
    carries `demo_render`: that's made server-side on every save, not something a teacher
    hand-edits."""

    id: str = Field(min_length=1, max_length=60, pattern=r"^[a-z0-9-]+$")
    name: str = Field(min_length=1, max_length=100)
    triggers: list[str] = Field(default_factory=list)
    # Caught live: 1200 (the original cap) was already too tight for real
    # content -- the line-following skill's own intro (its "REQUIRED
    # PROGRAM SHAPE" rules, written earlier to fix a real student-facing
    # bug) runs to ~2000 characters, and GET /admin/skills started 500ing
    # outright the moment that intro existed, because SkillDocOut shares
    # this same constraint on the way back OUT, not just in. 3000 leaves
    # real headroom rather than picking a number just past today's content.
    intro: str = Field(default="", max_length=3000)
    functions: list[FunctionIn] = Field(default_factory=list)


class SkillPreviewOut(BaseModel):
    """What a save actually produces, in both places this skill-doc is
    ever used -- so a coach previewing a save sees the real thing, not a
    guess at it. `ai_context` is the exact prose render_skill() hands the
    model as context (app/skills/render.py, including its structural
    boilerplate); `student_message`/`student_code` is exactly what a
    student sees in Economy mode (app/llm/economy.py) with no LLM call at
    all -- the same two functions the live paths call, not a re-implementation."""

    ai_context: str
    student_message: str
    student_code: str
    # Same data as EconomyAnswerOut.render -- real R Block JSON a coach can
    # see rendered as actual blocks, not just pseudocode text, right after
    # saving.
    student_render: list[dict[str, Any]] = Field(default_factory=list)


class SkillDocOut(SkillDocIn):
    updated_at: str = ""
    # Only ever populated on a save response -- listing many skills
    # (GET /admin/skills) has no reason to pay for computing a preview of
    # each one.
    preview: Optional[SkillPreviewOut] = None


class SkillDraftRequest(BaseModel):
    """A coach's raw material for drafting a new skill: a photo of a
    reference program (the same image_base64 shape /ask already accepts),
    plus an optional note the photo alone can't convey (e.g. which sensor
    ports, or a rule the coach wants kept even though it's not visible)."""

    image_base64: str = Field(min_length=1)
    note: str = Field(default="", max_length=300)


class SkillDraftFunctionOut(BaseModel):
    # Field(...) with no `default=` is required in the generated JSON
    # Schema -- unlike FunctionIn's fields above, this schema is sent
    # straight to the model as its `format`, so leaving `name`/`body`
    # required (rather than defaulted) is what stops it from skipping
    # them, the same reasoning as answer_contract.py's `blocks` fix.
    name: str = Field(max_length=60)
    body: str = Field(max_length=2000)
    usage_note: str = Field(default="", max_length=400)


class SkillDraftOut(BaseModel):
    """A DRAFT for a coach to review and edit in the editor -- never
    written to the skills store directly (there's no endpoint that saves
    this as-is). Same shape as SkillDocIn minus `id`, which the coach
    picks themselves."""

    name: str = Field(max_length=100)
    intro: str = Field(default="", max_length=3000)  # matches SkillDocIn.intro's own cap, see its comment
    triggers: list[str] = Field(default_factory=list)
    functions: list[SkillDraftFunctionOut]
