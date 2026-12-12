"""The log must say which student level was chosen: the level changes what the AI is told,
so a bad answer cannot be explained without it."""

from app.api.ask_service import _log_entry
from app.api.schemas import AskRequest


def test_every_log_line_records_the_chosen_level():
    payload = AskRequest(device_id="d", mode="build", question="q", language="English", level="spark-1a2b3c")

    assert _log_entry(payload)["level"] == "spark-1a2b3c"
    assert _log_entry(payload, error="boom")["level"] == "spark-1a2b3c"
