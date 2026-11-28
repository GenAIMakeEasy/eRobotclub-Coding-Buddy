"""The on-screen text (not the blocks) must be asked for as short bullet points."""

import pytest

from app.llm.pipeline.prompts import _system_prompt
from app.prompts.models import PromptOverrides


@pytest.mark.parametrize("mode", ["build", "debug"])
def test_both_modes_ask_for_short_point_form_text(mode):
    prompt = _system_prompt(mode, "English", "line tracing")

    assert "point form" in prompt
    assert 'starting with "- "' in prompt


def test_the_rule_survives_an_admin_replacing_the_system_prompt():
    overrides = PromptOverrides(system_template="My own prompt. {mode_label} {language} {mode_extra} {directory_context}")

    prompt = _system_prompt("build", "English", "line tracing", prompts=overrides)

    assert prompt.startswith("My own prompt.")
    assert "point form" in prompt


@pytest.mark.parametrize("mode", ["build", "debug"])
@pytest.mark.parametrize("language", ["Chinese", "Bahasa Malaysia"])
def test_technical_words_are_asked_to_stay_in_english(mode, language):
    prompt = _system_prompt(mode, language, "line tracing")

    assert "Technical words stay in English" in prompt
    assert "IR sensor" in prompt
    for word in ("motor", "robot", "wire", "cable"):
        assert word in prompt.split("Technical words stay in English")[1].split("In Chinese")[0]
    assert "红外传感器" in prompt  # shown as the wording to avoid


def test_the_spoken_line_is_left_as_a_sentence():
    prompt = _system_prompt("build", "English", "line tracing")

    assert '"voice" stays one plain spoken sentence' in prompt
