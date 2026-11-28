"""retrieve() picks the skill whose trigger words appear most in the question."""

from app.skills.models import SkillDoc
from app.skills.retrieve import retrieve


def skill(id, triggers=None) -> SkillDoc:
    return SkillDoc(id=id, name=id, triggers=triggers or [])


def test_no_skills_returns_none():
    assert retrieve("anything", []) is None


def test_a_trigger_word_in_the_question_matches():
    skills = [skill("line-following", triggers=["line", "junction"])]
    assert retrieve("how do I follow the line", skills).id == "line-following"


def test_no_trigger_hit_returns_none():
    assert retrieve("make it beep three times", [skill("line-following", triggers=["line"])]) is None


def test_the_skill_with_the_most_hits_wins():
    skills = [skill("beeper", triggers=["line"]), skill("line-following", triggers=["line", "junction"])]
    assert retrieve("count each junction on the line", skills).id == "line-following"


def test_matching_ignores_case_and_punctuation():
    assert retrieve("Follow the LINE!", [skill("line-following", triggers=["Line"])]).id == "line-following"


def test_a_skill_without_trigger_words_never_matches():
    assert retrieve("line following please", [skill("line-following")]) is None
