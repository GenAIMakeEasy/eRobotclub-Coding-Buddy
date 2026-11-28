"""Static file serving for the web pages."""

from __future__ import annotations

from fastapi.staticfiles import StaticFiles


class NoCacheStaticFiles(StaticFiles):
    """Every static asset (index.html, admin.html, admin_skills.html, ...)
    served with `Cache-Control: no-cache` instead of Starlette's default of
    no explicit header at all -- caught live, repeatedly, this session: a
    browser's own HEURISTIC freshness lifetime (RFC 7234, ~10% of the
    file's age since it was last modified) meant an edited admin.html kept
    getting served from cache with no visible way to tell it was stale,
    needing a manual hard-refresh every single time, on both admin AND
    student devices. `no-cache` (not `no-store`) still lets the browser
    keep a local copy -- it just forces a fast conditional revalidation
    (If-None-Match/If-Modified-Since, a cheap 304 if unchanged) before
    ever using it, so a real edit is picked up on the very next load with
    no stale "stacked" version ever served, at the cost of one small round
    trip per load instead of a silent, possibly-very-long, cache hit."""

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response
