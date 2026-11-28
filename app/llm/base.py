"""What the app expects from an AI model client.

The pipeline depends on this shape, not on a particular provider: OpenRouterClient
is the real implementation, and tests substitute a fake with the same shape.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Protocol


class ModelUnavailable(Exception):
    """The service could not be reached or returned an error. The queue's
    per-job failure handling turns this into a red-box-style failure for one
    student, not a crash for the whole server."""


@dataclass
class ChatResult:
    text: str
    model: str
    # Set by OpenRouterClient when the configured primary model failed and a
    # second call to OPENROUTER_FALLBACK_MODEL succeeded in its place.
    used_fallback: bool = False
    fallback_reason: Optional[str] = None


class ChatClient(Protocol):
    """`history` is prior turns of an in-progress Build conversation (the
    vendored skill's ask -> confirm -> phase-by-phase protocol) — a list of
    {"role": "user"|"assistant", "content": str}, oldest first, NOT
    including the system prompt or the new `user` message. Empty/None for a
    fresh question, or for Debug (which never continues a thread)."""

    async def chat(
        self,
        system: str,
        user: str,
        schema: dict,
        image_base64: Optional[str] = None,
        history: Optional[list[dict]] = None,
        temperature: float = 0,
    ) -> ChatResult: ...
