"""Health check, text-to-speech and the student site login."""

from __future__ import annotations

from fastapi import HTTPException, Request, Response
from app import config
from app.site_auth import COOKIE_NAME
from app.llm.base import ModelUnavailable
from fastapi import APIRouter
from app.api.schemas import (
    SiteLoginRequest,
    TTSRequest,
)


router = APIRouter()


@router.get("/health")
async def health(request: Request) -> dict:
    state = request.app.state
    return {
        "status": "ok",
        "model": getattr(state.client, "model", None),
        # Drives the "Ready" badge: any reply means the server can take questions.
        "warm": True,
        # Answers "is this actually running today's edit?" -- see
        # config.py's STARTED_AT/CODE_FINGERPRINT docstring. started_at
        # is Unix seconds (not a human string) so it's trivial to diff
        # against "now" from the command line with no parsing.
        "started_at": config.STARTED_AT,
        "code_fingerprint": config.CODE_FINGERPRINT,
        "tts_available": bool(state.tts_client.api_key),
    }


@router.post("/tts")
async def text_to_speech(payload: TTSRequest, request: Request) -> Response:
    """Voice for the assistant's own non-code turns (a clarifying
    question, a plan-confirmation message) -- never for a phase/complete
    turn's blocks, which the frontend never sends here (see index.html's
    `speakIfEnabled`, only called for `kind === "ask"`). Public, no admin
    auth, same as /ask -- this is a normal part of a student's turn, not
    an admin function. 503 (not a 500) when no key is configured, so the
    frontend can treat "TTS not set up" as a quiet no-op rather than a
    real error."""
    state = request.app.state
    try:
        result = await state.tts_client.synthesize(payload.text)
    except ModelUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return Response(content=result.audio_bytes, media_type=result.content_type)


@router.post("/site-login")
async def site_login(payload: SiteLoginRequest, request: Request) -> Response:
    cookie_value = request.app.state.site_auth.issue_cookie(payload.password)
    if cookie_value is None:
        raise HTTPException(status_code=401, detail="wrong password, or site login is not configured")
    response = Response(status_code=200)
    response.set_cookie(
        COOKIE_NAME,
        cookie_value,
        max_age=int(request.app.state.site_auth.ttl_seconds),
        httponly=True,
        samesite="lax",
    )
    return response
