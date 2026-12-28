"""hermes-local sandbox tool: routing to the VM bridge, hold, not-installed, screenshot envelope."""

import json
import os

import pytest

import tools.sandbox_tool as t
from tools.sandbox import control


@pytest.fixture
def vm(tmp_path, monkeypatch):
    calls = []

    def fake_call(method, path, body=None, timeout=60, room=None):
        calls.append((method, path, body))
        if path.startswith("/shot"):
            return {"image": "data:image/jpeg;base64,AAAA", "width": 1280, "height": 800,
                    "windows": [{"title": "Chromium", "bounds": {"x": 0, "y": 0, "width": 1280, "height": 800}}]}
        if path == "/exec":
            return {"code": 0, "output": "hi\\n", "ms": 5}
        return {"ok": True}

    monkeypatch.setattr(control, "installed", lambda: True)
    monkeypatch.setattr(control, "call", fake_call)
    monkeypatch.setattr("browser.human_hold.wait_turn", lambda *a, **k: "")
    monkeypatch.setattr(t, "_record", lambda *a: None)
    monkeypatch.setattr(t, "_press", lambda *a: None)  # the history picture before a click (tests/tools/test_work_trail.py)
    return calls


def test_exec_and_input_go_to_the_bridge(vm):
    assert json.loads(t.sandbox_tool({"action": "exec", "cmd": "echo hi"}))["code"] == 0
    t.sandbox_tool({"action": "click", "x": 10, "y": 20})
    t.sandbox_tool({"action": "key", "keys": "ctrl+l"})
    assert vm[0][1:] == ("/exec", {"cmd": "echo hi", "timeout": 120})
    assert vm[1][2]["kind"] == "click" and vm[1][2]["x"] == 10
    assert vm[2][2] == {"kind": "key", "agent": True, "dy": 120, "key": "ctrl+l"}
    t.sandbox_tool({"action": "type", "x": 5, "y": 6, "text": "hi", "submit": True, "replace": True})
    assert vm[3][2] == {"kind": "text", "agent": True, "x": 5, "y": 6, "dy": 120, "text": "hi", "submit": True, "replace": True}
    assert "to_x" in t.sandbox_tool({"action": "drag", "x": 5, "y": 6}) and "needs x" in t.sandbox_tool({"action": "click"})
    assert len(vm) == 4


def test_screenshot_is_multimodal_for_vision_models(vm, monkeypatch):
    import tools.computer_use.tool as cu

    monkeypatch.setattr(cu, "_should_route_through_aux_vision", lambda: False)
    result = t.sandbox_tool({"action": "screenshot"})
    assert result["_multimodal"] and "Chromium" in result["text_summary"]


def test_held_and_not_installed(vm, monkeypatch):
    monkeypatch.setattr("browser.human_hold.wait_turn", lambda *a, **k: "look again")
    assert "look again" in t.sandbox_tool({"action": "click", "x": 1, "y": 1})
    assert t.sandbox_tool({"action": "windows"})  # looking is still allowed
    monkeypatch.setattr("browser.human_hold.wait_turn", lambda *a, **k: "")
    monkeypatch.setattr(control, "installed", lambda: False)
    assert "not installed" in t.sandbox_tool({"action": "exec", "cmd": "ls"})


def test_files_cross_only_inside_the_work_area(vm, monkeypatch):
    from agent import workspace_guard

    stored = {}
    monkeypatch.setattr(control, "put_file", lambda path, data, room=None: stored.update({path: data}) or {"ok": True})
    monkeypatch.setattr(control, "get_file", lambda path, room=None: stored[path])
    source = workspace_guard.default_work_dir() / "in.txt"
    source.parent.mkdir(parents=True, exist_ok=True)
    source.write_bytes(b"hello")
    assert json.loads(t.sandbox_tool({"action": "put", "path": "in.txt", "local_path": "in.txt"}))["ok"]
    out = json.loads(t.sandbox_tool({"action": "get", "path": "in.txt", "local_path": "out/copy.txt"}))
    assert (workspace_guard.default_work_dir() / "out" / "copy.txt").read_bytes() == b"hello" and out["size"] == 5
    assert "work area" in t.sandbox_tool({"action": "get", "path": "in.txt", "local_path": "C:/Windows/x.txt" if os.name == "nt" else "/etc/x"})


def test_a_failure_is_explained(vm, monkeypatch):
    def down(*_a, **_k):
        raise control.SandboxError("The sandbox stopped while it was working.")

    monkeypatch.setattr(control, "call", down)
    assert "stopped while" in t.sandbox_tool({"action": "exec", "cmd": "ls"})


# ── The agent's side of "take over" and of an empty browser result ───────────

def test_the_agent_waits_while_the_user_drives_and_looks_again_after():
    import threading
    import time

    from browser import human_hold, presence

    assert human_hold.wait_turn("browser") == ""
    human_hold.renew()
    got = []
    thread = threading.Thread(target=lambda: got.append(human_hold.wait_turn("browser", "Buying", "t1")))
    thread.start()
    time.sleep(0.7)
    assert not got and presence.current()["surface"] == "browser"  # still there: "hand back" stays on screen
    human_hold.release()
    thread.join(5)
    assert got == [human_hold.RETURNED_MESSAGE]


@pytest.mark.parametrize("code, printed", [
    ("page_info()", "{'url': 'u'}"),
    ("# 첫 문단\njs(\'\'\'\n(() => 'x')()\n\'\'\')", "문단"),
    ("a = '한글'; a + '!'  # done", "한글!"),
    ("(1 +\n 2)", ""),
    ("new_tab('https://a.b')", ""),
    ("print('once')", "once"),
    ("x = 1", ""),
    ("None", ""),
    ("this is! not python", None),
])
def test_a_closing_value_is_shown_as_in_a_notebook(code, printed, capsys):
    from tools.browser_use_cli import _show_last_value

    shown = _show_last_value(code)
    if printed is None:
        assert shown == code
        return
    exec(shown, {"page_info": lambda: {"url": "u"}, "js": lambda s: "문단", "new_tab": lambda u: "id"})
    assert capsys.readouterr().out.strip() == printed
