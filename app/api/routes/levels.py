"""Student levels and the per-level R Block directory context."""

from __future__ import annotations

from fastapi import HTTPException, Request
from app.levels import store as levels_store
from app.schema import block_directory as block_directory_module
from fastapi import APIRouter
from app.api.deps import (
    require_admin,
)
from app.api.schemas import (
    DirectoryActionOut,
    DirectoryEntryIn,
    LevelAdminIn,
    LevelAdminOut,
    LevelOut,
)


router = APIRouter()


@router.get("/levels", response_model=list[LevelOut])
async def get_levels(request: Request) -> list[LevelOut]:
    """Names only -- the prompts stay admin-side. Behind the site
    gate like everything else student-facing."""
    return [LevelOut(id=lv.id, name=lv.name) for lv in request.app.state.levels]


@router.get("/admin/levels", response_model=list[LevelAdminOut])
async def get_admin_levels(request: Request) -> list[LevelAdminOut]:
    require_admin(request)
    return [LevelAdminOut(**lv.to_dict()) for lv in request.app.state.levels]


@router.put("/admin/levels", response_model=list[LevelAdminOut])
async def put_admin_levels(payload: list[LevelAdminIn], request: Request) -> list[LevelAdminOut]:
    """Full replace of the list: add = a new entry, set = an edited
    entry, remove = an entry left out. Entries without an id get one."""
    require_admin(request)
    state = request.app.state
    known_keys = {e["key"] for e in state.directory}
    levels: list[levels_store.Level] = []
    seen_names: set[str] = set()
    for item in payload:
        name = item.name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="every level needs a name")
        if name.lower() in seen_names:
            raise HTTPException(status_code=400, detail=f"duplicate level name: {name}")
        seen_names.add(name.lower())
        levels.append(
            levels_store.Level(
                id=item.id or levels_store.new_id(name),
                name=name,
                prompt=item.prompt.strip(),
                directory_keys=[k for k in dict.fromkeys(item.directory_keys) if k in known_keys],
            )
        )
    levels_store.save_all(levels, state.levels_path)
    state.levels = levels
    return [LevelAdminOut(**lv.to_dict()) for lv in levels]


@router.get("/admin/directory-context", response_model=list[DirectoryEntryIn])
async def get_directory_context(request: Request) -> list[DirectoryEntryIn]:
    require_admin(request)
    return [DirectoryEntryIn(**e) for e in request.app.state.directory]


@router.put("/admin/directory-context", response_model=list[DirectoryEntryIn])
async def put_directory_context(payload: list[DirectoryEntryIn], request: Request) -> list[DirectoryEntryIn]:
    """Full replace of the key/value entries a level can pick from.
    Levels pointing at a key that no longer exists are pruned."""
    require_admin(request)
    state = request.app.state
    entries: list[dict] = []
    seen: set[str] = set()
    for item in payload:
        key = item.key.strip()
        if not key:
            raise HTTPException(status_code=400, detail="every directory entry needs a key")
        if key in seen:
            raise HTTPException(status_code=400, detail=f"duplicate directory key: {key}")
        seen.add(key)
        entries.append({"key": key, "value": item.value.strip()})
    levels_store.save_directory(entries, state.directory_path)
    state.directory = entries
    for lv in state.levels:
        lv.directory_keys = [k for k in lv.directory_keys if k in seen]
    levels_store.save_all(state.levels, state.levels_path)
    return [DirectoryEntryIn(**e) for e in entries]


def _replace_directory(state, entries: list[dict]) -> None:
    levels_store.save_directory(entries, state.directory_path)
    state.directory = entries
    keys = {e["key"] for e in entries}
    for lv in state.levels:
        lv.directory_keys = [k for k in lv.directory_keys if k in keys]
    levels_store.save_all(state.levels, state.levels_path)


@router.post("/admin/directory-context/set-default", response_model=DirectoryActionOut)
async def set_directory_default(request: Request) -> DirectoryActionOut:
    """Promotes the SAVED entries to be the default copy, i.e. rewrites
    vendor/r-block-directory.md (validated first; the startup checksum
    is updated to match). The page saves its edits before calling this.
    The block-name rules are built at import, so a restart applies it."""
    require_admin(request)
    state = request.app.state
    try:
        block_directory_module.write_default(state.directory)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return DirectoryActionOut(
        entries=[DirectoryEntryIn(**e) for e in state.directory],
        note="Saved as the default copy (r-block-directory.md). Restart the server to apply it to the block-name rules.",
    )


@router.post("/admin/directory-context/recover", response_model=DirectoryActionOut)
async def recover_directory_default(request: Request) -> DirectoryActionOut:
    """Working entries back to whatever the default copy currently is."""
    require_admin(request)
    state = request.app.state
    _replace_directory(state, block_directory_module.read_default_entries())
    return DirectoryActionOut(
        entries=[DirectoryEntryIn(**e) for e in state.directory],
        note="Entries reset to the default copy.",
    )


@router.post("/admin/directory-context/factory-reset", response_model=DirectoryActionOut)
async def factory_reset_directory(request: Request) -> DirectoryActionOut:
    """Default copy AND working entries back to the original shipped
    directory (vendor/r-block-directory.factory.md)."""
    require_admin(request)
    state = request.app.state
    try:
        block_directory_module.restore_factory()
        entries = block_directory_module.read_factory_entries()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    _replace_directory(state, entries)
    return DirectoryActionOut(
        entries=[DirectoryEntryIn(**e) for e in entries],
        note="Reset to factory. Restart the server if you had set a different default before, so the block-name rules match.",
    )
