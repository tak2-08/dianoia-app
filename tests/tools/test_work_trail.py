"""tools/work_trail.py: what a tool call used, found again by the call's id."""

import threading
from pathlib import Path

import pytest

from browser import presence
from tools import work_trail


@pytest.fixture(autouse=True)
def _home(tmp_path, monkeypatch):
    monkeypatch.setattr(work_trail, "get_hermes_home", lambda: str(tmp_path))
    monkeypatch.setattr(work_trail, "enabled", lambda: True)
    monkeypatch.setitem(work_trail._written, "n", 0)


def _settle():
    for thread in threading.enumerate():
        if thread.name == "work-trail":
            thread.join(5)


def test_record_is_found_by_its_call_with_the_picture():
    with work_trail.bound("call_1|fc_9"):
        work_trail.record("browser", step="open the page", picture=lambda: {"image": b"jpg", "url": "https://a.example/", "title": "A"})
    _settle()
    [row] = work_trail.find(["call_1"])["call_1"]
    assert (row["kind"], row["step"], row["url"], row["title"], row["ok"]) == ("browser", "open the page", "https://a.example/", "A", True)
    assert work_trail.shot(row["shot"]) == (b"jpg", "image/jpeg")  # not a real picture: kept as it came
    assert work_trail.forget(["call_1"]) == 2
    assert work_trail.find(["call_1"]) == {}


def test_no_call_no_record_and_a_failed_picture_keeps_the_step():
    work_trail.record("app", step="click")
    assert not work_trail._root().exists()

    def broken():
        raise RuntimeError("page closed")

    with work_trail.bound("c"):
        work_trail.record("sandbox", step="click", picture=broken)
    _settle()
    assert "shot" not in work_trail.find(["c"])["c"][0]


def test_a_real_picture_is_kept_as_a_smaller_webp():
    import io

    from PIL import Image

    big = io.BytesIO()
    Image.effect_noise((1600, 1000), 40).convert("RGB").save(big, "JPEG", quality=90)
    with work_trail.bound("call_w"):
        work_trail.record("browser", step="press", picture=lambda: {"image": big.getvalue()}, pointer={"x": 1, "y": 2})
    _settle()
    [row] = work_trail.find(["call_w"])["call_w"]
    data, mime = work_trail.shot(row["shot"])
    assert mime == "image/webp" and len(data) < len(big.getvalue())
    assert Image.open(io.BytesIO(data)).size == (1100, 688) and row["pointer"] == {"x": 1, "y": 2}


def test_press_pictures_left_by_the_helpers_join_the_record():
    import json

    env = {}
    with work_trail.bound("call_p"), presence.turn("turn-1"):
        with work_trail.presses(env):
            folder = Path(env["HERMES_TRAIL_DIR"])
            (folder / "00.json").write_text(json.dumps({"url": "https://a.example/x?q=1", "name": "닫기", "at": 5.0,
                                                        "pointer": {"x": 3}}), encoding="utf-8")
        _settle()
        [row] = work_trail.live("turn-1", 0)
    assert "HERMES_TRAIL_DIR" not in env and not folder.exists()
    assert (row["step"], row["target"], row["url"]) == ("press", "닫기", "https://a.example/x")  # no picture: no query


def test_commands_and_documents_are_kept_as_words():
    with work_trail.bound("call_t"):
        work_trail.record_tool("terminal", {"command": "ls"}, '{"output": "a.txt", "exit_code": 0}')
        work_trail.record_tool("write_file", {"path": "n.md", "content": "x" * 9000}, "{}")
        work_trail.record_tool("patch", {"path": "n.md", "old_string": "a", "new_string": "b"}, "not json")
        work_trail.record_tool("patch", {"path": "n.md", "old_string": "a", "new_string": "b"}, "{}")
        work_trail.record_tool("web_search", {"query": "q"}, "{}")
    rows = work_trail.find(["call_t"])["call_t"]
    assert [(r["view"], r["target"]) for r in rows] == [("terminal", "ls"), ("document", "n.md"), ("diff", "n.md")]
    assert rows[0]["body"] == "a.txt" and len(rows[1]["body"]) == work_trail.MAX_BODY + 2 and rows[2]["body"] == "- a\n+ b\n"


def test_shot_name_cannot_leave_the_folder():
    assert work_trail.shot("../../config") is None
    assert work_trail.shot("") is None


def test_prune_drops_the_oldest(monkeypatch):
    import os

    root = work_trail._root()
    root.mkdir(parents=True)
    for i in range(4):
        (root / f"f{i}.jpg").write_bytes(b"x" * 10)
        os.utime(root / f"f{i}.jpg", (work_trail.time.time() - 100 + i,) * 2)
    monkeypatch.setattr(work_trail, "MAX_BYTES", 25)
    work_trail.prune()
    assert sorted(p.name for p in root.iterdir()) == ["f2.jpg", "f3.jpg"]


def test_handle_function_call_binds_the_call_id(monkeypatch):
    from tools import calls
    from tools.registry import registry

    seen = []
    monkeypatch.setattr(registry, "dispatch", lambda name, args, **kw: seen.append(work_trail._call.get()) or "{}")
    calls.handle_function_call("read_file", {"path": "x"}, tool_call_id="call_7", skip_pre_tool_call_hook=True)
    assert seen == ["call_7"]


def test_sign_in_page_is_pictured_only_with_its_fields_painted_over(monkeypatch):
    import json

    from browser import space_browser

    calls, painted = [], {"ok": 1}

    class Link:
        def call(self, method, params=None, timeout=5):
            if method == "Page.captureScreenshot":
                calls.append("shot")
                return {"data": "aW1n"}
            code = params["expression"]
            if code.startswith(work_trail._MASK_JS):
                calls.append("on" if code.endswith("(true)") else "off")
                return {"result": {"value": painted["ok"]}}
            return {"result": {"value": json.dumps({"title": "Sign in", "url": "https://a.example/login?token=1", "secret": True})}}

    monkeypatch.setattr(space_browser, "base", lambda *a: "http://x")
    monkeypatch.setattr(space_browser, "tab_link", lambda base, target: Link())
    assert work_trail.browser_picture("T")() == {"image": b"img", "title": "Sign in", "url": "https://a.example/login"}
    assert calls == ["on", "shot", "off"]  # never a picture of the bare form

    calls.clear()
    painted["ok"] = 0
    assert work_trail.browser_picture("T")()["image"] == b""
    assert "shot" not in calls
