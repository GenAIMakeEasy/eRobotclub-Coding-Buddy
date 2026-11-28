"""OpenRouter is the only AI backend. An old MODEL_BACKEND setting must say so clearly."""

import pytest

from app.api.backends import _client_for_backend
from app.api.schemas import AdminSettingsUpdate
from app.llm.openrouter_client import OpenRouterClient
from app.skills.models import SkillDoc


def test_openrouter_is_the_backend():
    assert isinstance(_client_for_backend("openrouter"), OpenRouterClient)


@pytest.mark.parametrize("old_value", ["local", "gemini"])
def test_an_old_backend_setting_stops_with_instructions(old_value):
    # Someone who chose a local model must not have questions sent to a cloud service unannounced.
    with pytest.raises(RuntimeError, match="MODEL_BACKEND=openrouter"):
        _client_for_backend(old_value)


def test_the_admin_settings_have_no_backend_or_local_model_fields():
    assert not {"backend", "ollama_model"} & set(AdminSettingsUpdate.model_fields)


def test_a_skill_file_saved_with_embeddings_still_loads():
    doc = SkillDoc.from_dict({"id": "line-following", "triggers": ["line"], "embedding": [0.1, 0.2]})
    assert doc.triggers == ["line"]
    assert "embedding" not in doc.to_dict()
