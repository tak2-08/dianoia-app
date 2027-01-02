"""The prompt of a chat-mode and a code-mode session (gateway/session_mode.py)."""
from unittest.mock import patch

from agent import prompt_builder as pb
from agent.surface_switch import identity_line_value
from agent.system_prompt import build_system_prompt
from tests.agent.test_system_prompt import _make_agent


def _prompt(mode, tools, **overrides):
    agent = _make_agent(platform="desktop", model="m", provider="custom", valid_tool_names=set(tools), session_mode=mode,
                        _task_completion_guidance=True, _tool_use_enforcement=False, _memory_enabled=True,
                        _user_profile_enabled=True, **overrides)
    with (patch("agent.prompt_builder.load_soul_md", return_value="PERSONA"),
          patch("agent.prompt_builder.build_environment_hints", return_value="ENVIRONMENT"),
          patch("agent.prompt_builder.build_context_files_prompt", return_value="PROJECT RULES")):
        return build_system_prompt(agent)


def test_chat_keeps_who_it_is_and_how_to_draw_and_drops_the_work_guidance():
    text = _prompt("chat", ["web_search", "web_extract", "memory", "clarify"], load_soul_identity=True)
    assert text.startswith("PERSONA")
    assert pb.CHAT_MODE_GUIDANCE in text and "web_search" in text and "memory tool" in text
    assert "```chart" in text and "```visual" in text
    for left_out in ("ENVIRONMENT", "PROJECT RULES", "Finishing the job", "MEDIA:", "desktop_preview", "skill"):
        assert left_out not in text
    # A restored prompt is checked against its last lines.
    assert identity_line_value(text, "Model") == "m" and identity_line_value(text, "Platform") == "desktop"


def test_chat_names_only_the_tools_it_has():
    text = _prompt("chat", ["clarify"])
    assert "web_search" not in text and "memory tool" not in text


def test_work_reads_as_without_a_mode_and_code_adds_its_note(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)  # a folder without a repository: no snapshot of one that moves
    tools = ["terminal", "read_file"]
    plain = _prompt(None, tools)
    assert _prompt("work", tools) == plain
    assert pb.CODE_MODE_GUIDANCE not in plain
    assert _prompt("code", tools).replace(pb.CODE_MODE_GUIDANCE + "\n\n", "") == plain
