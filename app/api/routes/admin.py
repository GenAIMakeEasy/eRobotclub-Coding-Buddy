"""Admin login, runtime settings (backend, models, API keys) and restart."""

from __future__ import annotations

import asyncio
from fastapi import HTTPException, Request
from app import config
from app.llm.openrouter_client import OpenRouterClient
from app.tts.elevenlabs_client import ElevenLabsTTS
from fastapi import APIRouter
from app.api.deps import (
    require_admin,
)
from app.api.schemas import (
    AdminLoginRequest,
    AdminLoginResponse,
    AdminRestartRequest,
    AdminRestartResponse,
    AdminSettingsResponse,
    AdminSettingsUpdate,
)


router = APIRouter()


@router.post("/admin/login", response_model=AdminLoginResponse)
async def admin_login(payload: AdminLoginRequest, request: Request) -> AdminLoginResponse:
    token = request.app.state.admin_auth.login(payload.password)
    if token is None:
        raise HTTPException(status_code=401, detail="wrong password, or admin login is not configured")
    return AdminLoginResponse(token=token)


@router.get("/admin/settings", response_model=AdminSettingsResponse)
async def get_admin_settings(request: Request) -> AdminSettingsResponse:
    require_admin(request)
    s = request.app.state.admin_settings
    return AdminSettingsResponse(
        openrouter_model=s["openrouter_model"],
        openrouter_api_key_set=s["openrouter_api_key_set"],
        elevenlabs_api_key_set=s["elevenlabs_api_key_set"],
        elevenlabs_voice_id=s["elevenlabs_voice_id"],
    )


@router.post("/admin/settings", response_model=AdminSettingsResponse)
async def update_admin_settings(payload: AdminSettingsUpdate, request: Request) -> AdminSettingsResponse:
    require_admin(request)
    state = request.app.state
    s = state.admin_settings

    new_openrouter_model = payload.openrouter_model or s["openrouter_model"]
    new_openrouter_key_set = s["openrouter_api_key_set"] or bool(payload.openrouter_api_key)
    new_elevenlabs_key_set = s["elevenlabs_api_key_set"] or bool(payload.elevenlabs_api_key)
    new_elevenlabs_voice_id = payload.elevenlabs_voice_id or s["elevenlabs_voice_id"]

    env_updates = {}
    if payload.openrouter_model:
        env_updates["OPENROUTER_MODEL"] = payload.openrouter_model
    if payload.openrouter_api_key:
        env_updates["OPENROUTER_API_KEY"] = payload.openrouter_api_key
    if payload.elevenlabs_api_key:
        env_updates["ELEVENLABS_API_KEY"] = payload.elevenlabs_api_key
    if payload.elevenlabs_voice_id:
        env_updates["ELEVENLABS_VOICE_ID"] = payload.elevenlabs_voice_id
    config.write_dotenv_updates(env_updates, path=request.app.state.env_path)

    s["openrouter_model"] = new_openrouter_model
    s["openrouter_api_key_set"] = new_openrouter_key_set
    s["elevenlabs_api_key_set"] = new_elevenlabs_key_set
    s["elevenlabs_voice_id"] = new_elevenlabs_voice_id

    # Hot-swap the voice client.
    # Either a new key OR just a new voice should take effect
    # immediately, not only when the key itself changes.
    if payload.elevenlabs_api_key or payload.elevenlabs_voice_id:
        state.tts_client = ElevenLabsTTS(
            api_key=payload.elevenlabs_api_key or state.tts_client.api_key,
            voice_id=new_elevenlabs_voice_id,
            model_id=state.tts_client.model_id,
            timeout_seconds=state.tts_client.timeout_seconds,
        )

    # Hot-swap: takes effect on the very next /ask, no restart needed. Only when
    # something about the AI client changed, not on a voice-only save.
    if payload.openrouter_api_key or payload.openrouter_model:
        state.client = OpenRouterClient(
            api_key=payload.openrouter_api_key or config.OPENROUTER_API_KEY, model=new_openrouter_model
        )

    return AdminSettingsResponse(
        openrouter_model=s["openrouter_model"],
        openrouter_api_key_set=s["openrouter_api_key_set"],
        elevenlabs_api_key_set=s["elevenlabs_api_key_set"],
        elevenlabs_voice_id=s["elevenlabs_voice_id"],
    )


@router.post("/admin/restart", response_model=AdminRestartResponse)
async def restart_server(payload: AdminRestartRequest, request: Request) -> AdminRestartResponse:
    """Re-execs this process in place (see _default_restart) -- the
    remote equivalent of what an admin would otherwise do by hand in
    the Terminal window running the server. Picks up a code change or
    a hand-edited .env; does NOT survive if the ORIGINAL launch command
    itself was broken (it just repeats that same command).

    Any student mid-request when this fires is dropped with no graceful
    drain -- same as Ctrl+C'ing the terminal today. force=False (the
    default) surfaces that as a 409 with the real count instead of
    restarting blind, so the admin panel can show a coach exactly what
    they're about to interrupt before they confirm."""
    require_admin(request)
    state = request.app.state
    active_jobs = state.queue.active_job_count()
    if active_jobs and not payload.force:
        raise HTTPException(
            status_code=409,
            detail=f"{active_jobs} student request(s) still in progress -- retry with force to restart anyway",
        )

    async def _delayed_restart() -> None:
        # Long enough for this response to actually reach the browser
        # before the process disappears -- a restart that raced its own
        # HTTP response would look like a network failure, not a
        # confirmed restart.
        await asyncio.sleep(0.5)
        state.restart_fn()

    asyncio.create_task(_delayed_restart())
    return AdminRestartResponse(restarting=True, active_jobs=active_jobs)
