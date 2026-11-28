"""Admin management of the skill library."""

from __future__ import annotations

import json
from fastapi import HTTPException, Request
from pydantic import ValidationError
from app.llm.economy import build_economy_answer
from app.llm.base import ModelUnavailable
from app.skills import store as skills_store
from app.skills.demo import render_demo_blocks
from app.skills.models import Function, SkillDoc
from app.skills.render import render_skill
from fastapi import APIRouter
from app.api.deps import (
    require_admin,
)
from app.api.schemas import (
    FunctionIn,
    SkillDocIn,
    SkillDocOut,
    SkillDraftOut,
    SkillDraftRequest,
    SkillPreviewOut,
)


router = APIRouter()


_SKILL_DRAFT_SYSTEM_PROMPT = """You are helping a robotics coach turn a photo of a reference ROBOTIS R+ Ollo block program into a reusable skill doc for the R Block Coding Buddy app's skill library. A student's question later gets matched against these skill docs and shown this content directly (or used as context by the assistant), so read the photo's blocks carefully and describe the SAME logic and structure actually shown -- do not invent behaviour the photo doesn't show, and do not simplify away a branch or condition that is visibly there.

Write:
- `name`: a short, plain name for the technique (e.g. "Line Following").
- `intro`: 2-4 sentences a coach would want every student to see before building this -- fixed rules the photo makes clear (which sensors/ports, any required order or threshold), not generic advice.
- `triggers`: 4-8 lowercase keyword phrases a student might type that match this technique.
- `functions`: plain pseudocode, written like a coach sketching it on a whiteboard -- if/elif/else, `call OTHER_FUNCTION` to reuse another function listed below it, comparisons against named variables (never raw numbers repeated inline). The FIRST function must be the program's main loop body (what runs every cycle inside the outermost repeat/forever block); every function after it is a separate reusable helper the main loop calls by name. Give each function a short `usage_note`: one sentence of tuning advice for a student adapting this to their own robot, or "" if there's nothing worth adding.

Example of the pseudocode STYLE expected in `body` (do not copy this content, only the style):
    if IR3 < IR_value and IR4 < IR_value:
      add 1 to junction_count
      if junction_count == 1: call turn_right
      else: call cross_forward
    elif IR3 > IR_value and IR4 < IR_value:
      call turn_right
    else:
      call forward

This is a DRAFT a human coach will review and edit before anything is saved -- get the structure and logic right; exact wording matters less."""


def _skill_from_payload(payload: SkillDocIn) -> SkillDoc:
    return SkillDoc(
        id=payload.id,
        name=payload.name,
        triggers=list(payload.triggers),
        intro=payload.intro,
        functions=[Function(name=f.name, body=f.body, usage_note=f.usage_note) for f in payload.functions],
    )


def _skill_to_out(doc: SkillDoc) -> SkillDocOut:
    return SkillDocOut(
        id=doc.id,
        name=doc.name,
        triggers=doc.triggers,
        intro=doc.intro,
        functions=[FunctionIn(name=f.name, body=f.body, usage_note=f.usage_note) for f in doc.functions],
        updated_at=doc.updated_at,
    )


@router.get("/admin/skills", response_model=list[SkillDocOut])
async def list_skills(request: Request) -> list[SkillDocOut]:
    require_admin(request)
    return [_skill_to_out(s) for s in request.app.state.skills]


@router.post("/admin/skills", response_model=SkillDocOut)
async def save_skill(payload: SkillDocIn, request: Request) -> SkillDocOut:
    require_admin(request)
    state = request.app.state
    doc = _skill_from_payload(payload)
    try:
        # The one AI call in the whole save path: renders this skill's
        # reference program into real R Block JSON ONCE now, so Economy
        # mode never needs to call the model again for it (see
        # app/skills/demo.py and app/llm/economy.py's own comments).
        # Best-effort -- a
        # save with the AI service down still saves (Economy mode
        # falls back to plain pseudocode text for this skill until the
        # next successful save), rather than blocking the coach's edit.
        doc.demo_render = await render_demo_blocks(doc, state.client)
    except ModelUnavailable:
        doc.demo_render = []
    skills_store.upsert(doc, path=state.skills_path)
    state.skills = skills_store.load_all(state.skills_path)
    saved = skills_store.get(doc.id, state.skills_path)
    out = _skill_to_out(saved)
    # Render it back through the SAME two functions the live paths call
    # (not a re-implementation) so what the admin sees after saving is
    # exactly what a real turn would produce -- the AI's own context and
    # the Economy-mode student view, side by side.
    economy = build_economy_answer(saved)
    out.preview = SkillPreviewOut(
        ai_context=render_skill(saved),
        student_message=economy.message,
        student_code=economy.code_text,
        student_render=economy.render,
    )
    return out


@router.delete("/admin/skills/{skill_id}")
async def delete_skill(skill_id: str, request: Request) -> dict:
    require_admin(request)
    state = request.app.state
    if not skills_store.delete(skill_id, path=state.skills_path):
        raise HTTPException(status_code=404, detail="unknown skill id")
    state.skills = skills_store.load_all(state.skills_path)
    return {"deleted": skill_id}


@router.post("/admin/skills/draft-from-image", response_model=SkillDraftOut)
async def draft_skill_from_image(payload: SkillDraftRequest, request: Request) -> SkillDraftOut:
    """A complement to the manual editor: a coach attaches a photo of a
    reference program, the AI writes a first-pass skill doc from it, and
    the coach reviews/edits before ever saving -- this endpoint never
    touches the skills store itself, it only returns a draft."""
    require_admin(request)
    state = request.app.state
    system = _SKILL_DRAFT_SYSTEM_PROMPT
    note = payload.note.strip()
    if note:
        system += f"\n\nThe coach also wrote this note about the photo: {note}"
    schema = SkillDraftOut.model_json_schema()
    user = "Read the attached photo of a reference block program and draft the skill doc."

    # Same "one retry, only for unparseable output" policy as the main
    # pipeline (app/llm/pipeline.py's answer()) -- a transient provider
    # hiccup is worth one bare retry; a real shape problem is not.
    try:
        for attempt in range(2):
            result = await state.client.chat(
                system=system, user=user, schema=schema, image_base64=payload.image_base64
            )
            try:
                raw = json.loads(result.text)
                break
            except json.JSONDecodeError as exc:
                if attempt == 1:
                    raise HTTPException(
                        status_code=502, detail=f"model did not return valid JSON: {exc}"
                    ) from exc
    except ModelUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    try:
        return SkillDraftOut.model_validate(raw)
    except ValidationError as exc:
        raise HTTPException(
            status_code=502, detail=f"model draft did not match the expected shape: {exc}"
        ) from exc
