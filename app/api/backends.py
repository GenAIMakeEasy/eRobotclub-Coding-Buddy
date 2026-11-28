"""Creates the AI client. OpenRouter is the only backend."""

from __future__ import annotations

from app.llm.base import ChatClient
from app.llm.openrouter_client import OpenRouterClient


def _client_for_backend(backend: str) -> ChatClient:
    if backend != "openrouter":
        # An old .env that chose another backend must not start sending
        # questions to a cloud service without anyone noticing.
        raise RuntimeError(
            f"MODEL_BACKEND={backend} is no longer supported. In .env, set MODEL_BACKEND=openrouter "
            "(with OPENROUTER_API_KEY), or delete the MODEL_BACKEND line."
        )
    return OpenRouterClient()
