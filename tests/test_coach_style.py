"""The assistant should coach; the app reveals its program one part at a time."""

from app.llm.pipeline.prompts import _system_prompt
from app.prompts.models import PromptOverrides


def test_build_mode_sends_the_whole_program_for_the_app_to_pace():
    prompt = _system_prompt("build", "English", "line tracing")

    assert "You are a coach" in prompt
    assert "one part at a time" in prompt
    assert "give the whole working program in one reply" in prompt


def test_the_program_must_have_no_empty_loops():
    prompt = _system_prompt("build", "English", "line tracing")

    assert "No empty Forever, Repeat or if then" in prompt


def test_coaching_survives_an_admin_replacing_the_system_prompt():
    overrides = PromptOverrides(system_template="Mine. {mode_label} {language} {mode_extra} {directory_context}")

    assert "You are a coach" in _system_prompt("build", "English", "line tracing", prompts=overrides)


def test_debug_mode_coaches_without_making_the_student_guess():
    prompt = _system_prompt("debug", "English", "line tracing")

    assert "You are a coach" in prompt
    assert "Do not make the student guess" in prompt
    assert "give the whole working program" not in prompt
