"""Shared request guards used by the admin routers."""

from __future__ import annotations

from fastapi import HTTPException, Request


def require_admin(request: Request) -> None:
    auth_header = request.headers.get("Authorization", "")
    token = auth_header.removeprefix("Bearer ").strip() if auth_header.startswith("Bearer ") else None
    if not request.app.state.admin_auth.check(token):
        raise HTTPException(status_code=401, detail="admin login required")
