"""Seen in the live logs: the model used `No.1 Block` (a jump label, which holds
nothing) as a box around the whole program, so students saw a red, broken program."""

import asyncio
import json

from app.llm.base import ChatResult
from app.llm.pipeline import answer as run_pipeline
from app.llm.pipeline.prompts import _system_prompt


def block(name, slots=(), conditions=(), children=(), else_children=()):
    return {
        "name": name,
        "slots": [{"kind": k, "text": t} for k, t in slots],
        "conditions": list(conditions),
        "children": list(children),
        "else_children": list(else_children),
    }


IR_CHECK = block("If the IR sensor value", [("dropdown", "No.1"), ("dropdown", ">"), ("value", "200")])
MOVE = block("Move robot's", [("dropdown", "Back axis"), ("dropdown", "Forward"), ("value", "30")])


def rotate(**kwargs):
    return block("Rotate", [("dropdown", "clockwise"), ("dropdown", "Left"), ("value", "20")], **kwargs)


GOOD_LOOP = block("Forever", children=[block("if then", conditions=[IR_CHECK], children=[MOVE], else_children=[rotate()])])


class ScriptedClient:
    """Returns each program in turn, repeating the last one."""

    def __init__(self, *programs):
        self.programs = list(programs)
        self.calls = 0

    async def chat(self, system, user, schema, image_base64=None, history=None, temperature=0):
        blocks = self.programs[min(self.calls, len(self.programs) - 1)]
        self.calls += 1
        body = {"kind": "complete", "voice": "Done!", "message": "- Done", "blocks": blocks, "note": None, "image_note": None}
        return ChatResult(text=json.dumps(body), model="fake-model")


def ask(client):
    return asyncio.run(run_pipeline(client, "build", "line tracing program"))


def test_a_label_block_used_as_a_box_is_removed_and_its_blocks_kept():
    client = ScriptedClient([block("No.1 Block", children=[GOOD_LOOP])])

    result = ask(client)

    assert result.errors == []
    assert [b.name.value for b in result.answer.blocks] == ["Forever"]
    assert client.calls == 1


def test_boxes_inside_boxes_are_all_removed_and_order_is_kept():
    inner = block("No.1 Block", children=[MOVE, block("No.1 Block", children=[GOOD_LOOP])])
    client = ScriptedClient([block("No.1 Block", children=[inner])])

    result = ask(client)

    assert result.errors == []
    assert [b.name.value for b in result.answer.blocks] == ["Move robot's", "Forever"]


def test_the_chinese_reply_from_the_log_is_now_retried_instead_of_shown_broken():
    # Rotate also had the following steps put inside it. What the AI meant there
    # cannot be guessed safely, so it is asked again.
    chained = block("Forever", children=[block("if then", conditions=[IR_CHECK], children=[rotate(children=[MOVE])])])
    wrapped = block("No.1 Block", children=[block("No.1 Block", children=[chained])])
    client = ScriptedClient([wrapped], [GOOD_LOOP])

    result = ask(client)

    assert client.calls == 2
    assert result.errors == []


def test_a_properly_filled_in_label_block_is_left_alone():
    label = block("No.1 Block", [("dropdown", "No.1")])

    result = ask(ScriptedClient([label, GOOD_LOOP]))

    assert [b.name.value for b in result.answer.blocks] == ["No.1 Block", "Forever"]


def test_the_prompt_says_how_blocks_follow_one_another():
    prompt = _system_prompt("build", "English", "line tracing")

    assert "Blocks that run one after another go side by side" in prompt
    assert "No.1 Block" in prompt.split("Writing style")[1]
