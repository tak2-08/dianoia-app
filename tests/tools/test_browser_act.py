"""hermes-local browser_act: one human-like step on the browser_exec tab, never showing typed text."""

import ast
import json

import pytest

import tools.browser_act_tool as act
from browser.page_helpers import PREAMBLE


@pytest.fixture
def ran(monkeypatch):
    calls = []

    def fake_exec(code, timeout_s=0, task_id=None):
        calls.append(code)
        return json.dumps({"success": True, "output": "OK: clicked [e1] Login\n# Page"})

    monkeypatch.setattr("tools.browser_use_cli.browser_exec", fake_exec)
    return calls


def test_helpers_are_valid_python():
    ast.parse(PREAMBLE)


def test_step_becomes_one_call_with_a_label(ran):
    out = json.loads(act.browser_act({"action": "click", "ref": "[e1]", "step": "로그인 누르기"}))
    assert out["ok"] and out["screen"].startswith("OK: clicked")
    assert ran == ["# 로그인 누르기\nhermes_act('click', **{'ref': 'e1'})"]


def test_label_never_holds_typed_text(ran):
    act.browser_act({"action": "fill_form", "fields": [{"ref": "e2", "text": "s3cret"}], "ref": "e3"})
    assert ran[0].startswith("# type\n") and "s3cret" not in ran[0].splitlines()[0]


def test_open_is_labelled_with_its_host(ran):
    from tools.browser_use_cli import _step_label

    act.browser_act({"action": "open", "url": "https://example.com/a"})
    assert _step_label(ran[0]) == "open:example.com"


@pytest.mark.parametrize("args", [{"action": "fly"}, {"action": "open", "url": "file:///c"}, {"action": "click"}, {"action": "drag", "ref": "e1"},
                                  {"action": "select", "ref": "e1"}, {"action": "key"}, {"action": "fill_form", "fields": [{"text": "x"}]}])
def test_bad_calls_are_explained_without_touching_the_page(ran, args):
    assert json.loads(act.browser_act(args))["error"] and not ran


def test_a_missing_ref_is_taken_from_the_step(ran):
    act.browser_act({"action": "click", "step": "강의 목록 탭 클릭"})
    assert "'ref': '강의 목록'" in ran[0]


@pytest.mark.parametrize(("step", "name"), [
    ("Click on 2026학년도 tab", "2026학년도"), ("Click on 기출문제 menu item again", "기출문제"), ("Click the login button", "login"),
    ("로그인 버튼을 클릭", "로그인"), ('Click the "다음" link in the header', "다음"), ("자세히 보기", "자세히 보기"),
])
def test_the_element_a_step_names(step, name):
    assert act._named(step) == name


def test_an_address_or_direction_written_only_in_the_step(ran):
    act.browser_act({"action": "open", "step": "Open https://example.com/a now"})
    act.browser_act({"action": "scroll", "step": "맨 위로 스크롤"})
    assert "https://example.com/a" in ran[0]
    assert "'direction': 'top'" in ran[1]


def test_a_failed_step_is_not_ok(monkeypatch):
    monkeypatch.setattr("tools.browser_use_cli.browser_exec", lambda *a, **k: json.dumps({"success": True, "output": "NOT DONE: ref e9 is gone"}))
    assert json.loads(act.browser_act({"action": "click", "ref": "e9"}))["ok"] is False


def test_typed_text_is_hidden_in_displays():
    from agent.display import _preview_browser_act, redact_tool_args_for_display

    shown = redact_tool_args_for_display("browser_act", {"action": "fill_form", "fields": [{"ref": "e1", "text": "s3cret"}]})
    assert "s3cret" not in json.dumps(shown)
    assert "s3cret" not in json.dumps(redact_tool_args_for_display("browser_act", {"action": "type", "ref": "e1", "text": "s3cret"}))
    assert "s3cret" not in (_preview_browser_act({"action": "type", "ref": "e1", "text": "s3cret"}, 60) or "")


def test_registered_as_a_core_browser_tool():
    from tools.toolsets import _HERMES_CORE_TOOLS

    assert "browser_act" in _HERMES_CORE_TOOLS


def test_a_lost_report_is_never_repeated_only_looked_at(monkeypatch):
    calls = []

    def fake_exec(code, timeout_s=0, task_id=None):
        calls.append(code)
        return json.dumps({"success": True, "output": "OK: looked\n# Page" if "'look'" in code else ""})

    monkeypatch.setattr("tools.browser_use_cli.browser_exec", fake_exec)
    out = json.loads(act.browser_act({"action": "click", "ref": "e1"}))
    assert [c.count("'click'") for c in calls] == [1, 0]
    assert out["ok"] is False
    assert "NOT CONFIRMED" in out["screen"] and "# Page" in out["screen"]
