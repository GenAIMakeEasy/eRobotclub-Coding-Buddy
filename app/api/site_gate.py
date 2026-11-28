"""Password gate in front of the whole app (see app/site_auth.py)."""

from __future__ import annotations

from fastapi import FastAPI, Request, Response
from app import config
from app.site_auth import COOKIE_NAME


# Requests that must reach their real handler even with no valid site
# cookie yet: /site-login (the only way to ever GET a valid cookie) and
# /health (so external monitoring keeps working regardless of the
# gate). Everything else -- including the admin panel and all its own
# separate auth -- sits behind this gate too once the app is reachable
# over the public internet.
_SITE_GATE_EXEMPT_PATHS = {"/site-login", "/health"}


def install_site_gate(app: FastAPI) -> None:
    # Cached once, not re-read from disk per blocked request -- a static
    # file that never changes at runtime, unlike the actual app pages.
    _site_login_html = (config.REPO_ROOT / "app" / "static" / "site_login.html").read_text(encoding="utf-8")

    @app.middleware("http")
    async def _site_gate(request: Request, call_next):
        if request.url.path in _SITE_GATE_EXEMPT_PATHS:
            return await call_next(request)
        if request.app.state.site_auth.check_cookie(request.cookies.get(COOKIE_NAME)):
            return await call_next(request)
        # Not authenticated -- serve the gate page directly rather than a
        # redirect, so the URL the student was actually trying to reach
        # isn't lost (a redirect to a fixed /login path would need its own
        # "return to where you came from" bookkeeping this avoids).
        return Response(content=_site_login_html, status_code=401, media_type="text/html")
