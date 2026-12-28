"""hermes-local ``desktop`` tool: argument building, compact output, takeover hold, activity log."""

import json

import pytest

import tools.desktop_control_tool as d


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setattr(d, "get_hermes_home", lambda: tmp_path)
    monkeypatch.setattr("browser.human_hold.wait_turn", lambda *a, **k: "")
    d._LAST_TARGET.update(app="", window_id="")
    return tmp_path


def test_build_args_snapshot_and_actions():
    assert d._build_args("snapshot", {"app": "notepad.exe"}) == ["snapshot", "--app", "notepad.exe", "-i", "--compact"]
    assert d._build_args("type", {"ref": "@s1:e2", "text": "hi"}) == ["type", "@s1:e2", "hi"]
    assert d._build_args("press", {"keys": "ctrl+s", "app": "notepad.exe"}) == ["press", "ctrl+s", "--app", "notepad.exe"]
    assert d._build_args("get", {"ref": "@s1:e2"}) == ["get", "@s1:e2", "--property", "text"]
    assert d._build_args("click", {"ref": "@s1:e3", "headed": True}) == ["click", "@s1:e3", "--headed"]


def test_compact_snapshot_skips_unnamed_wrappers():
    tree = {"role": "window", "name": "Doc", "ref_id": "@s:e1", "children": [
        {"role": "group", "children": [{"role": "button", "name": "Save", "ref_id": "@s:e2"}]}]}
    out = d.compact_output("snapshot", json.dumps({"ok": True, "data": {"snapshot_id": "s", "app": "x", "ref_count": 2, "tree": tree}}))
    lines = out.splitlines()
    assert lines[1] == '@s:e1 window "Doc"'
    assert lines[2] == '  @s:e2 button "Save"'


def test_held_holds_actions_but_not_looking(home, monkeypatch):
    monkeypatch.setattr("browser.human_hold.wait_turn", lambda *a, **k: "look again")
    monkeypatch.setattr(d, "find_agent_desktop", lambda: None)
    assert "look again" in d.desktop_tool({"action": "click", "ref": "@s:e1"})
    assert "not installed" in d.desktop_tool({"action": "snapshot"})
    assert "not installed" in d.desktop_tool({"action": "click", "ref": "@s:e1"}, by_user=True)


def test_activity_records_last_named_app(home, monkeypatch):
    class Proc:
        returncode = 0
        stdout = json.dumps({"ok": True, "data": []})
        stderr = ""

    monkeypatch.setattr(d, "find_agent_desktop", lambda: "agent-desktop")
    monkeypatch.setattr(d.subprocess, "run", lambda *a, **k: Proc())
    d.desktop_tool({"action": "snapshot", "app": "notepad.exe"})
    d.desktop_tool({"action": "click", "ref": "@s:e1"})
    rows = [json.loads(line) for line in (home / "cache" / "desktop_activity.jsonl").read_text(encoding="utf-8").splitlines()]
    assert [r["action"] for r in rows] == ["snapshot", "click"]
    assert rows[1]["app"] == "notepad.exe"


def test_desktop_tool_always_targets_the_users_screen():
    assert d._workspace({"workspace": "agent"}) == "user"
