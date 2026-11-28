"""Admin editing of the system prompts."""

from __future__ import annotations

from fastapi import HTTPException, Request
from app.llm import pipeline as pipeline_module
from app.prompts import store as prompts_store
from app.prompts.models import PromptOverrides
from fastapi import APIRouter
from app.api.deps import (
    require_admin,
)
from app.api.schemas import (
    PromptsResponse,
    PromptsUpdate,
)


router = APIRouter()


_PROMPT_FIELDS = ("system_template", "build_extra", "debug_extra")


_PROMPT_HARDCODED_DEFAULTS = {
    "system_template": lambda: pipeline_module.DEFAULT_SYSTEM_TEMPLATE,
    "build_extra": lambda: pipeline_module.DEFAULT_BUILD_EXTRA,
    "debug_extra": lambda: pipeline_module.DEFAULT_DEBUG_EXTRA,
}


def _prompts_response(overrides: PromptOverrides) -> PromptsResponse:
    kwargs = {}
    for field in _PROMPT_FIELDS:
        hardcoded = _PROMPT_HARDCODED_DEFAULTS[field]()
        effective_default = overrides.effective_default(field, hardcoded)
        kwargs[field] = overrides.effective(field, hardcoded)
        kwargs[f"{field}_is_default"] = getattr(overrides, field) is None
        kwargs[f"default_{field}"] = effective_default
        kwargs[f"default_{field}_is_custom"] = getattr(overrides, f"{field}_default") is not None
    return PromptsResponse(**kwargs)


@router.get("/admin/prompts", response_model=PromptsResponse)
async def get_admin_prompts(request: Request) -> PromptsResponse:
    require_admin(request)
    return _prompts_response(request.app.state.prompts)


@router.post("/admin/prompts", response_model=PromptsResponse)
async def update_admin_prompts(payload: PromptsUpdate, request: Request) -> PromptsResponse:
    """Full-replace, guarded: an admin can rewrite any of these three
    prompt pieces entirely (not just append tone guidance), but nothing
    gets saved without first passing validate_prompt_override -- a
    broken template would otherwise fail silently on the very next
    student request, not here where there's still a chance to fix it.
    Applies immediately (state.prompts, read by every /ask call), same
    "no restart needed" pattern as /admin/settings' hot-swapped client.

    Two independent actions per field, both optional, both go through
    the SAME validation: setting the active text (or "" to reset it to
    this field's current default), and "set as default" (promotes text
    into `<field>_default`, PromptOverrides' second layer -- see its
    own docstring for why "reset" needs a second layer at all).
    """
    require_admin(request)
    state = request.app.state
    overrides = state.prompts

    for field in _PROMPT_FIELDS:
        if getattr(payload, f"{field}_restore_original"):
            # Wins over everything else for this field -- clears BOTH
            # layers, no validation needed (None is always valid).
            setattr(overrides, field, None)
            setattr(overrides, f"{field}_default", None)
            continue

        value = getattr(payload, field)
        set_as_default = getattr(payload, f"{field}_set_as_default")

        if value is not None:
            value = value.strip()
            if not value:
                setattr(overrides, field, None)  # explicit empty string = reset to default
            else:
                error = pipeline_module.validate_prompt_override(field, value)
                if error:
                    raise HTTPException(status_code=400, detail=f"{field}: {error}")
                setattr(overrides, field, value)

        if set_as_default:
            # Promotes whatever text is ACTIVE for this field right now
            # (just-applied above if `value` was sent this same
            # request, otherwise whatever was already active) into the
            # new default. Already valid -- it's either the
            # just-validated `value`, or text that passed validation on
            # a previous save -- but re-validated anyway rather than
            # trusting that invariant across a save this module doesn't
            # fully control the shape of.
            hardcoded = _PROMPT_HARDCODED_DEFAULTS[field]()
            new_default = overrides.effective(field, hardcoded)
            error = pipeline_module.validate_prompt_override(field, new_default)
            if error:
                raise HTTPException(status_code=400, detail=f"{field}: {error}")
            setattr(overrides, f"{field}_default", new_default)
            setattr(overrides, field, None)  # now IS the default -- no active override needed

    prompts_store.save(overrides, state.prompts_path)
    state.prompts = overrides
    return _prompts_response(overrides)
