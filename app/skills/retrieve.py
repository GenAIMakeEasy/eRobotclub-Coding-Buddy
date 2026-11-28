"""Picks at most one skill-doc to inject into a request's context, given the
student's question (+ conversation history). A teacher writes and edits the
patterns in the admin panel (app/api/routes/skills.py, app/skills/store.py),
and this module finds the one that applies to what the student asked, instead
of asking the model to invent a strategy from nothing.

Matching is by each skill-doc's own `triggers`: the skill whose trigger words
appear most often in the question wins. A skill with no trigger words is never
picked. Only single words made of the letters a-z can match, so a Chinese
question matches only if it also contains such a word.

Top-1 only, deliberately: injecting two or three skill-docs at once inflates
the answer enough to risk hitting the output length limit, for a marginal
recall gain.
"""

from __future__ import annotations

import re
from typing import Optional

from app.skills.models import SkillDoc


def _tokenize(text: str) -> set[str]:
    return set(re.findall(r"[a-zA-Z]+", text.lower()))


def retrieve(question_text: str, skills: list[SkillDoc]) -> Optional[SkillDoc]:
    """`question_text` is the routing text the caller already builds
    (history + latest question), so a continuation reply like "Yes, build it"
    still resolves against the original request's topic."""
    words = _tokenize(question_text)
    best, best_hits = None, 0
    for skill in skills:
        hits = sum(1 for t in skill.triggers if t.lower() in words)
        if hits > best_hits:
            best, best_hits = skill, hits
    return best
