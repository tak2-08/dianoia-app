"""Agent Center routes: approval rules persist safely, the browser hold lapses, plans stay inside a project."""

from __future__ import annotations

import os
import time
from pathlib import Path

import pytest

pytest.importorskip("fastapi")


@pytest.fixture
def client(monkeypatch):
    from tests.hermes_cli.native_gateway_client import native_desktop_client

    return native_desktop_client(monkeypatch)


def test_safety_defaults_and_partial_updates(client, tmp_path):
    from hermes_constants import get_hermes_home

    now = client.get("/api/local/center/safety").json()
    assert now["mode"] in {"manual", "smart", "off"} and now["workspace"]["enabled"] is True
    assert now["workspace"]["work_dir"].endswith("workspace") and now["browsing"]["dir"].endswith("hermes_agentic_browsing") and now["browsing"]["custom"] is False

    saved = client.put("/api/local/center/safety", json={"mode": "manual", "deny": ["git push --force*", " ", "git push --force*", "rm -rf *"]}).json()
    assert saved["mode"] == "manual" and saved["deny"] == ["git push --force*", "rm -rf *"]
    assert saved["workspace"]["enabled"] is True  # untouched by a call that did not name it

    folder = tmp_path / "docs"
    folder.mkdir()
    added = client.put("/api/local/center/safety", json={"extra_roots": [str(folder)]}).json()
    assert added["workspace"]["extra_roots"] == [str(folder.resolve())]
    assert client.put("/api/local/center/safety", json={"extra_roots": ["relative/dir"]}).status_code == 400
    assert client.put("/api/local/center/safety", json={"extra_roots": [str(tmp_path / "missing")]}).status_code == 400
    assert client.put("/api/local/center/safety", json={"mode": "yolo"}).status_code == 400
    assert client.put("/api/local/center/safety", json={"cron_mode": "maybe"}).status_code == 400
    assert client.put("/api/local/center/safety", json={"workspace_enabled": False}).json()["workspace"]["enabled"] is False
    assert list(get_hermes_home().glob("config.yaml.bak_safety_*"))


def test_remembered_permissions_can_be_taken_back(client):
    from hermes_cli.config import load_config, save_config

    config = load_config()
    config["command_allowlist"] = ["outside_workspace:c:\\data", "recursive delete"]
    save_config(config)
    rows = {r["key"]: r for r in client.get("/api/local/center/safety").json()["remembered"]}
    assert rows["outside_workspace:c:\\data"]["kind"] == "folder" and rows["recursive delete"]["kind"] == "action"
    left = client.post("/api/local/center/safety/forget", json={"key": "recursive delete"}).json()["remembered"]
    assert [r["key"] for r in left] == ["outside_workspace:c:\\data"]
    assert client.post("/api/local/center/safety/forget", json={"key": "nope"}).status_code == 404


def test_work_area_allows_inside_and_asks_outside(client, tmp_path, monkeypatch):
    from agent import workspace_guard
    from hermes_constants import get_hermes_home
    from tools.builtin.files import guards

    monkeypatch.setattr(guards, "_writes_host_filesystem", lambda task_id: True)
    inside = [str(get_hermes_home() / "workspace" / "a.txt"), str(get_hermes_home() / "x.md")]
    assert guards._check_outside_workspace_write(inside, "t") is None
    # the task's own folder is inside too
    monkeypatch.setattr(guards, "_resolved_or_raw", lambda p, t: str(tmp_path) if p == "." else p)
    assert guards._check_outside_workspace_write([str(tmp_path / "ok.txt")], "t") is None
    far = Path.home() / "hermes-outside-test"  # never created; outside Hermes home, the temp folder and any project
    outside = str(far / "b.txt")
    blocked = guards._check_outside_workspace_write([outside], "t")
    assert blocked and "outside the agent's work area" in blocked
    assert workspace_guard.outside_dirs([outside], str(tmp_path)) == [str(far.resolve())]
    # a folder the user allowed is inside
    monkeypatch.setattr(workspace_guard, "settings", lambda: (True, [str(far)]))
    assert guards._check_outside_workspace_write([outside], "t") is None
    # switched off: nothing asks
    monkeypatch.setattr(workspace_guard, "settings", lambda: (False, []))
    assert guards._check_outside_workspace_write([str(far / "c.txt")], "t") is None


def test_browser_files_go_to_one_folder_and_the_user_may_pick_another(client, tmp_path):
    import json
    import os

    from browser import downloads

    udd = tmp_path / "profile"
    (udd / "Default").mkdir(parents=True)
    (udd / "Default" / "Preferences").write_text(json.dumps({"download": {"prompt_for_download": True}, "keep": 1}), encoding="utf-8")
    downloads.apply_download_prefs(str(udd))
    prefs = json.loads((udd / "Default" / "Preferences").read_text(encoding="utf-8"))
    default = downloads.default_dir()
    assert prefs["keep"] == 1 and prefs["download"]["prompt_for_download"] is False
    assert prefs["download"]["default_directory"] == str(default) == prefs["savefile"]["default_directory"]
    assert str(default).endswith(os.sep + "hermes_agentic_browsing")
    (default / "report.pdf").write_bytes(b"x")
    listed = client.get("/api/local/center/browser/downloads").json()
    assert [f["name"] for f in listed["files"]] == ["report.pdf"] and listed["dir"] == str(default) and listed["custom"] is False

    mine = tmp_path / "my files"
    picked = client.put("/api/local/center/browser/save-dir", json={"path": str(mine)}).json()
    assert picked["dir"] == str(mine.resolve()) and picked["custom"] is True and mine.is_dir()
    downloads.apply_download_prefs(str(udd))
    assert json.loads((udd / "Default" / "Preferences").read_text(encoding="utf-8"))["download"]["default_directory"] == str(mine.resolve())
    assert client.put("/api/local/center/browser/save-dir", json={"path": "relative"}).status_code == 400
    back = client.put("/api/local/center/browser/save-dir", json={"path": ""}).json()
    assert back["dir"] == str(default) and back["custom"] is False
    # the chosen folder is inside the agent's work area without being added by hand
    from agent import workspace_guard
    client.put("/api/local/center/browser/save-dir", json={"path": str(mine)})
    assert workspace_guard.outside_dirs([str(mine / "a.txt")], None) == []


TAB = "http://127.0.0.1:1|abcdefgh"


@pytest.fixture
def agent_tab(monkeypatch):
    """A tab of the agent's in a browser that is not really there; records what is sent to it."""
    from browser import space_browser
    from hermes_cli.web_routers import local_center as lc

    sent = []
    monkeypatch.setattr(lc, "_endpoints", lambda: ["http://127.0.0.1:1"])
    monkeypatch.setattr(space_browser, "tab_link", lambda base, target: object())
    monkeypatch.setattr(space_browser, "send_input", lambda link, event: sent.append(event))
    return sent


def _click(client):
    return client.post("/api/local/center/browser/events", json={"tab": TAB, "events": [{"kind": "click", "x": 1, "y": 1}]})


def test_the_user_works_beside_the_agent_or_takes_over(client, agent_tab):
    """Input on the agent's tab goes through; the agent then skips its planned step and is told to look again."""
    from browser import human_hold, presence, space_browser

    human_hold.release()
    with presence.turn("t"), presence.using("browser", "opening a page", "task-1"):
        moved = client.post("/api/local/center/browser/events", json={"tab": TAB, "events": [{"kind": "move", "x": 1, "y": 1}]})
        assert moved.status_code == 409 and not agent_tab and human_hold.wait_turn("browser") == ""
        assert _click(client).status_code == 409 and not agent_tab  # view only unless the user joins
        assert client.post("/api/local/center/browser/together", json={"on": True}).status_code == 409  # not allowed yet
        assert client.put("/api/local/center/together-setting", json={"on": True}).json() == {"allowed": True}
        assert client.post("/api/local/center/browser/together", json={"on": True}).json() == {"together": True}
        assert client.post("/api/local/center/browser/events", json={"tab": TAB, "events": [{"kind": "move", "x": 1, "y": 1}]}).status_code == 200
        assert not agent_tab and _click(client).status_code == 200 and len(agent_tab) == 1
        assert client.get("/api/local/center/live").json()["together"] is True
        assert human_hold.wait_turn("sandbox") == ""  # another screen is not affected
        assert "clicked" in human_hold.wait_turn("browser") and human_hold.wait_turn("browser") == ""
        assert client.post("/api/local/center/browser/close", json={"tab": TAB}).status_code == 409
        agent_tab.clear()
        assert client.post("/api/local/center/browser/hold", json={"hold": True}).json() == {"held": True}
        assert _click(client).status_code == 200 and len(agent_tab) == 1
        path = human_hold._file()
        old = time.time() - human_hold._TTL_S - 5
        os.utime(path, (old, old))
        assert not human_hold.active()  # a forgotten hold lapses
    with pytest.MonkeyPatch.context() as mine:
        mine.setattr(space_browser, "is_users", lambda address: True)
        assert _click(client).status_code == 200  # the user's own browser never needs it


def test_notes_reach_the_turn_that_is_on_the_screen(client):
    from browser import human_hold, presence

    class Agent:
        got: list = []

        def steer(self, text):
            self.got.append(text)

    human_hold.release()
    assert client.post("/api/local/center/note", json={"text": "hi"}).status_code == 409  # nobody is working
    agent = Agent()
    with presence.turn("t1"), presence.using("browser", "x", "task-1"):
        assert client.post("/api/local/center/note", json={"text": "use the second link"}).json() == {"ok": True}
        client.post("/api/local/center/browser/hold", json={"hold": True})
        client.post("/api/local/center/browser/hold", json={"hold": False, "answer": "done", "note": "I signed in"})
        with presence.turn("t2"):
            human_hold.deliver_notes(agent)
            assert agent.got == []  # another chat's turn
        human_hold.deliver_notes(agent)
        human_hold.deliver_notes(agent)
    assert agent.got == ["use the second link", "I signed in"]


def test_the_pill_shows_only_while_an_agent_is_on_a_screen(client):
    from browser import human_hold, presence

    def live():
        body = client.get("/api/local/center/live").json()
        return (body["agent"] or {}).get("surface"), body["held"]

    human_hold.release()
    assert live() == (None, False)
    human_hold.renew()
    assert live() == (None, False) and not human_hold.active()  # nothing to hold back: no pill, no leftover hold
    with presence.turn("turn-1"):
        assert live()[0] is None  # a running turn that touches no screen
        with presence.using("browser", "click", "task-1"):
            assert live() == ("browser", False)
        assert live() == ("browser", False)  # between two steps of the same turn it is still driving
        human_hold.renew()
        assert live() == ("browser", True)
    assert live() == (None, False)  # the turn ended: gone at once, hold included


def test_failures_are_answers_not_500(client, monkeypatch):
    from browser import space_browser
    from tools.sandbox import control

    for error, status, code in ((space_browser.BrowserGone("x", "browser_down"), 503, "browser_down"),
                                (ConnectionResetError("reset"), 503, "unavailable"), (KeyError("odd"), 503, "unavailable"),
                                (ValueError("bad"), 400, "bad_request")):
        def fail(*_a, _error=error, **_k):
            raise _error

        monkeypatch.setattr(space_browser, "open_tab", fail)
        got = client.post("/api/local/center/browser/new", json={"url": "example.com"})
        assert (got.status_code, got.json()["code"]) == (status, code) and got.json()["detail"]

    def off(*_a, **_k):
        raise control.SandboxError("no memory", "low_memory")

    monkeypatch.setattr(control, "ensure", off)
    got = client.post("/api/local/center/sandbox/power", json={"on": True})
    assert (got.status_code, got.json()["code"]) == (503, "low_memory")


def test_address_bar():
    from hermes_cli.web_routers.local_center import _address

    assert _address("example.com/a?b=1") == "https://example.com/a?b=1"
    assert _address("한글.한국") == "https://한글.한국"
    assert _address("localhost:3000") == "http://localhost:3000"
    assert _address("") == "about:blank"
    assert _address("서울 날씨").endswith("%EC%84%9C%EC%9A%B8%20%EB%82%A0%EC%94%A8")
    assert "query=3.5" in _address("3.5")
    assert "file%3A" in _address("file:///C:/x")


def test_unknown_tab_is_refused(client):
    for tab in ("http://10.0.0.5:9222|abcdefgh", "http://127.0.0.1:9|../../x"):
        r = client.post("/api/local/center/browser/events", json={"tab": tab, "events": []})
        assert r.status_code == 404 and r.json()["code"] == "tab_gone"
        assert client.get("/api/local/center/browser/frame", params={"tab": tab}).status_code == 404
    assert client.get("/api/local/center/browser/spaces").json()["spaces"][0]["tabs"] == []


def test_agent_browser_tools_wait_while_a_person_holds(client):
    import threading

    from browser import human_hold
    from tools.browser_cdp_tool import browser_cdp

    human_hold.renew()
    timer = threading.Timer(0.8, human_hold.release)
    timer.start()
    assert "handed the screen back" in browser_cdp("Target.getTargets")
    assert not timer.is_alive()  # it answered only after the hand-back


def test_plans_and_activity(client, tmp_path):
    from hermes_cli import projects_db

    folder = tmp_path / "plans"
    (folder / ".hermes" / "plans").mkdir(parents=True)
    (folder / ".hermes" / "plans" / "2026-12-21_100000-a.md").write_text("# Add login\n\n- step", encoding="utf-8")
    with projects_db.connect_closing() as conn:
        projects_db.create_project(conn, name="plans", primary_path=str(folder))
    plans = client.get("/api/local/center/plans", params={"path": str(folder)}).json()["plans"]
    assert plans[0]["title"] == "Add login"
    stranger = tmp_path / "other"
    stranger.mkdir()
    assert client.get("/api/local/center/plans", params={"path": str(stranger)}).status_code == 403
    assert "jobs" in client.get("/api/local/center/activity").json()


def test_browser_spaces_group_user_and_agent_tabs(client, monkeypatch):
    from browser import presence, session_lifecycle, space_browser
    from hermes_cli.web_routers import local_center as lc

    def row(target, title, opener=None, url="https://a.example"):
        return {"id": target, "title": title, "url": url, "opener": opener}

    monkeypatch.setattr(lc, "_endpoints", lambda: ["http://127.0.0.1:9998", "http://127.0.0.1:9999"])
    monkeypatch.setattr(space_browser, "base", lambda owner="agent": "http://127.0.0.1:" + ("9998" if owner == "user" else "9999"))
    opened = []
    monkeypatch.setattr(space_browser, "open_tab", lambda url: opened.append(url) or "AAAA3333")
    mine = [row("AAAA1111", "Mine"), row("AAAA2222", "Link I opened", "AAAA1111")]
    theirs = [row("BBBB2222", "Agent"), row("CCCC3333", "Loose"), row("DDDD4444", "", url="about:blank")]
    monkeypatch.setattr(space_browser, "targets", lambda base: mine if base.endswith("9998") else theirs)
    monkeypatch.setattr(lc, "_task_title", lambda task: "Find flights")
    monkeypatch.setattr(session_lifecycle, "_session_targets", {"task-42": {"BBBB2222"}})
    monkeypatch.setitem(lc._LAST_TASK, "id", "agent")

    def spaces():
        return {s["id"]: s for s in client.get("/api/local/center/browser/spaces").json()["spaces"]}

    now = spaces()
    assert [t["title"] for t in now["me"]["tabs"]] == ["Mine", "Link I opened"]
    assert now["task-42"]["title"] == "Find flights" and now["task-42"]["kind"] == "agent"
    assert [t["title"] for t in now["agent"]["tabs"]] == ["Loose"]  # and the browser's empty start page is not listed
    assert not any(s["busy"] for s in now.values())
    with presence.turn("t"), presence.using("browser", "", "task-42"):
        now = spaces()
        assert now["task-42"]["busy"] and not now["me"]["busy"] and not now["agent"]["busy"]
    assert client.post("/api/local/center/browser/keep", json={"tab": "http://127.0.0.1:9999|BBBB2222"}).status_code == 200
    assert opened == [theirs[0]["url"]]  # the address goes over to the user's browser, nothing else


def test_handoff_waits_for_the_user(client):
    import json
    import threading

    from browser import presence
    from tools.browser_handoff_tool import browser_handoff

    for answer, status in (("done", "done"), ("declined", "declined")):
        got = {}

        def agent(_got=got):
            with presence.turn("turn-h"):
                _got.update(json.loads(browser_handoff("로그인해 주세요")))

        thread = threading.Thread(target=agent)
        thread.start()
        for _ in range(100):
            agent_now = client.get("/api/local/center/live").json()["agent"]
            if agent_now and agent_now["need"]:
                break
            time.sleep(0.02)
        assert agent_now["need"] == "로그인해 주세요"
        client.post("/api/local/center/browser/hold", json={"hold": True})
        assert thread.is_alive()
        client.post("/api/local/center/browser/hold", json={"hold": False, "answer": answer})
        thread.join(5)
        assert got["status"] == status and client.get("/api/local/center/live").json() == {**client.get("/api/local/center/live").json(), "agent": None, "held": False}


@pytest.fixture(autouse=True)
def _no_real_sandbox(monkeypatch, tmp_path):
    """The sandbox of this PC stays out of these tests."""
    from tools.sandbox import control

    monkeypatch.setattr(control, "ROOT", tmp_path / "no-sandbox")


def test_the_work_screen_shows_the_working_chat_s_page(client, monkeypatch):
    from hermes_cli.web_routers import local_center as center

    def space(name, busy, *changed):
        return {"id": name, "kind": "agent", "busy": busy, "tabs": [{"id": f"{name}{c}", "changed": c} for c in changed]}

    agent = {"surface": "browser", "task": "now"}
    monkeypatch.setattr(center, "_presence", lambda: {"agent": agent, "held": False})
    monkeypatch.setattr(center, "_desktop_activity", lambda _n: [])

    def shown(*spaces):
        monkeypatch.setattr(center, "_spaces", lambda: [{"id": "me", "kind": "user", "busy": False, "tabs": [{"id": "mine", "changed": 99}]}, *spaces])
        return (client.get("/api/local/center/live").json()["tab"] or {}).get("id")

    assert shown(space("old", False, 5, 9), space("now", True, 3, 4)) == "now4"
    assert shown(space("old", False, 5), space("other", False, 7)) == "other7"
    assert shown() is None
