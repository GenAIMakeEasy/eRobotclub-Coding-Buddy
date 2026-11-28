"""The API surface. Five screens (design/spec.md) need three things from the
server: submit a question (POST /ask), watch it move through the queue and
get the result (GET /answer/{job_id}), and know the server is alive
(GET /health).

The heavy lifting — routing, the schema, validation, the queue, sessions,
logging — all already exists as standalone, independently tested modules.
This file's only job is wiring them together and translating between HTTP
and their shapes.

State lives on `app.state`, built fresh by `create_app()`, rather than as
module-level singletons — a shared queue across the whole test session lets
one test's cancelled-mid-flight job leak stuck state into an unrelated test.

This file only wires the app together. Endpoints live in app/api/routes/.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Callable, Optional
from fastapi import FastAPI
from app import config
from app.admin.auth import AdminAuth
from app.site_auth import SiteAuth
from app.llm.base import ChatClient
from app.queue.manager import QueueManager
from app.session.log import LogWriter
from app.session.store import FileSessionStore
from app.levels import store as levels_store
from app.prompts import store as prompts_store
from app.skills import store as skills_store
from app.tts.elevenlabs_client import ElevenLabsTTS
from app.api.backends import (
    _client_for_backend,
)
from app.api.restart import (
    _default_restart,
)
from app.api.site_gate import (
    install_site_gate,
)
from app.api.static_files import (
    NoCacheStaticFiles,
)
from app.api.routes import admin, ask, levels, prompts, skills, system
from app.api.schemas import TTSRequest  # noqa: F401 -- re-exported for callers


def create_app(
    client: Optional[ChatClient] = None,
    queue: Optional[QueueManager] = None,
    sessions: Optional[FileSessionStore] = None,
    log: Optional[LogWriter] = None,
    admin_auth: Optional[AdminAuth] = None,
    site_auth: Optional[SiteAuth] = None,
    env_path: Optional[Path] = None,
    skills_path: Optional[Path] = None,
    prompts_path: Optional[Path] = None,
    levels_path: Optional[Path] = None,
    directory_path: Optional[Path] = None,
    tts_client: Optional[ElevenLabsTTS] = None,
    # Injectable so tests can verify /admin/restart's auth/queue-check logic
    # without actually re-executing the test process -- see _default_restart.
    restart_fn: Optional[Callable[[], None]] = None,
) -> FastAPI:
    env_path = env_path or (config.REPO_ROOT / ".env")
    client = client or _client_for_backend(config.MODEL_BACKEND)
    queue = queue or QueueManager(
        concurrency=config.QUEUE_CONCURRENCY,
        max_queue_depth=config.QUEUE_MAX_DEPTH,
        min_wait_seconds=config.QUEUE_MIN_WAIT_SECONDS,
        max_wait_seconds=config.QUEUE_MAX_WAIT_SECONDS,
    )
    sessions = sessions or FileSessionStore()
    log = log or LogWriter()
    # A live callable, not the frozen `config.ADMIN_PASSWORD` constant --
    # see AdminAuth.password and config.current_admin_password for why:
    # editing .env's ADMIN_PASSWORD line while the server is running now
    # takes effect on the next login attempt instead of needing a restart.
    admin_auth = admin_auth or AdminAuth(password=config.current_admin_password)
    # Same live-reload reasoning as admin_auth above -- gates the whole
    # student-facing app, not just /admin/*, for once it's reachable over
    # the public internet via a Cloudflare Tunnel rather than just the
    # school's own wifi (see app/site_auth.py's module docstring).
    #
    # Bound to env_path, NOT the process-global config.current_site_password
    # -- same reasoning as admin_settings' own "seeded from env_path
    # directly" note below. Caught immediately after adding SITE_PASSWORD to
    # the real .env: every test that hits any endpoint started 401ing,
    # because create_app was reading the developer's real .env rather than
    # the isolated tmp_path one each test passes in. An isolated env_path
    # with no SITE_PASSWORD now correctly means "gate off", while the real
    # deployment (env_path IS the real .env) is unchanged.
    site_auth = site_auth or SiteAuth(password=lambda: config.current_site_password(env_path))
    skills_path = skills_path or skills_store.DEFAULT_PATH
    prompts_path = prompts_path or prompts_store.DEFAULT_PATH
    levels_path = levels_path or levels_store.DEFAULT_PATH
    directory_path = directory_path or levels_store.DIRECTORY_PATH
    restart_fn = restart_fn or _default_restart
    tts_client = tts_client or ElevenLabsTTS(
        api_key=config.ELEVENLABS_API_KEY,
        voice_id=config.ELEVENLABS_VOICE_ID,
        model_id=config.ELEVENLABS_TTS_MODEL,
        timeout_seconds=config.ELEVENLABS_TIMEOUT_SECONDS,
    )
    # Runtime view of settings an admin can change — separate from the
    # config.* module constants (those are only the values at process
    # start). /admin/settings reads and writes this; the pipeline never
    # touches it directly, only app.state.client.
    #
    # Seeded from env_path directly (not config.* globals): config.* reflect
    # whatever .env this PROCESS happened to start with, which is not
    # necessarily env_path (e.g. a test's isolated tmp_path file) — reading
    # the same file the admin endpoints write to keeps them consistent.
    env_file_values = config.read_dotenv_file(env_path)
    admin_settings = {
        "openrouter_model": env_file_values.get("OPENROUTER_MODEL", config.OPENROUTER_MODEL),
        # No config.* fallback here specifically: whether a key is "set" must
        # answer from env_path alone, or an isolated test env_path (or any
        # deployment where env_path differs from whatever .env this process
        # happened to start with) would report a leaked key that isn't
        # actually in the file being read and written.
        "openrouter_api_key_set": bool(env_file_values.get("OPENROUTER_API_KEY")),
        "elevenlabs_api_key_set": bool(env_file_values.get("ELEVENLABS_API_KEY")),
        "elevenlabs_voice_id": env_file_values.get("ELEVENLABS_VOICE_ID", config.ELEVENLABS_VOICE_ID),
    }

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        queue.start()
        yield
        await queue.stop()

    app = FastAPI(title="R Block Coding Buddy", lifespan=lifespan)
    app.state.client = client
    app.state.queue = queue
    app.state.sessions = sessions
    app.state.log = log
    app.state.admin_auth = admin_auth
    app.state.site_auth = site_auth
    app.state.admin_settings = admin_settings
    app.state.tts_client = tts_client
    app.state.skills_path = skills_path
    app.state.restart_fn = restart_fn
    app.state.env_path = env_path
    # Loaded once at startup and refreshed on every admin CRUD write
    # (in-process cache, not read from disk per request) — a handful of
    # documents, edited rarely, matching admin_settings' own pattern above.
    app.state.skills = skills_store.load_all(skills_path)
    app.state.prompts_path = prompts_path
    # Same in-process-cache-refreshed-on-write pattern as skills above --
    # the /ask handler reads this on EVERY call (app/llm/pipeline.py's
    # `answer()` takes it as `prompts=`), so an admin's save takes effect
    # on the very next request, no restart needed.
    app.state.prompts = prompts_store.load(prompts_path)
    # Same in-process-cache-refreshed-on-write pattern as skills/prompts.
    app.state.levels_path = levels_path
    app.state.levels = levels_store.load_all(levels_path)
    app.state.directory_path = directory_path
    app.state.directory = levels_store.load_directory(directory_path)

    for module in (system, admin, prompts, levels, skills, ask):
        app.include_router(module.router)
    install_site_gate(app)

    # The real frontend (app/static/index.html) — mounted last so it never
    # shadows the /ask, /answer, /health routes above. NoCacheStaticFiles
    # (not the base StaticFiles) so an edited page is never served stale
    # from a device's own cache -- see its own docstring.
    app.mount("/", NoCacheStaticFiles(directory=config.REPO_ROOT / "app" / "static", html=True), name="static")

    return app


app = create_app()
