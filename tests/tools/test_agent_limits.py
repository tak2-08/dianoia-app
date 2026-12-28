"""hermes-local: what the user set for a profile and for one chat - websites, folders, questions, temporary files."""

import json
import os

import pytest

from agent import net_policy, session_settings, workspace_guard
from tools.sandbox import control, place


@pytest.fixture
def home(tmp_path, monkeypatch):
    root = tmp_path / "home"
    (root / "profiles/work").mkdir(parents=True)
    monkeypatch.setenv("HERMES_HOME", str(root))
    monkeypatch.setattr(control, "ROOT", tmp_path / "none")
    monkeypatch.setattr(place, "LEGACY", tmp_path / "none2")
    parents = {"child": "chat", "grand": "child"}
    monkeypatch.setattr(session_settings, "_parent", lambda sid: parents.get(sid))
    now = {"id": ""}
    monkeypatch.setattr(session_settings, "current_id", lambda: now["id"])

    def config(profile="", **values):
        ((root / "profiles" / profile if profile else root) / "config.yaml").write_text(json.dumps(values), encoding="utf-8")

    return type("Home", (), {"root": root, "tmp": tmp_path, "config": staticmethod(config), "now": now})


def test_domains():
    assert net_policy.clean_domains(["https://www.Example.com/a?b", " *.naver.com ", "한글.한국", ""]) == ["example.com", "naver.com", "xn--bj0bj06e.xn--3e0b707e"]
    for bad in ("not a site", "nodots", "a..b", "-x.com", "http://"):
        with pytest.raises(ValueError):
            net_policy.clean_domains([bad])
    assert net_policy.matches("m.naver.com", ["naver.com"]) and not net_policy.matches("evilnaver.com", ["naver.com"])


def test_a_chat_only_narrows(home):
    home.config(internet={"browser": {"mode": "list", "domains": ["a.com", "b.com"]}})
    session_settings.save("chat", {"net": "list", "domains": ["b.com", "c.com"]})
    assert net_policy.refusal("a.com") is None and net_policy.refusal("c.com")
    for sid in ("chat", "child", "grand"):  # shortened, branched or handed to a subagent
        home.now["id"] = sid
        assert "this chat" in net_policy.refusal("a.com") and net_policy.refusal("b.com") is None
        assert "not on the user's list" in net_policy.refusal("c.com")  # allowed for the chat, not for the profile
    session_settings.save("child", {})  # a branch set back does not fall through to its parent
    home.now["id"] = "grand"
    assert net_policy.refusal("a.com") is None
    (home.root / "session_settings.json").write_text("broken", encoding="utf-8")
    assert "turned internet use off" in net_policy.refusal("a.com")  # unreadable: the strictest


def test_blocked_folders(home):
    secret, fine = home.tmp / "secret", home.tmp / "secret2"
    (secret / "in").mkdir(parents=True), fine.mkdir()
    home.config(workspace_guard={"blocked_roots": [str(secret)]}, approvals={"mode": "off"})
    from agent.file_safety import get_read_block_error, get_write_denied_error

    for path in (secret, secret / "in/x.txt", home.tmp / "secret2/../secret/x"):
        assert "blocked this folder" in get_read_block_error(str(path)) and "blocked this folder" in get_write_denied_error(str(path))
    assert get_read_block_error(str(fine / "x.txt")) is None
    text, block = str(secret), workspace_guard.blocked_command
    forms = [text, text.replace("\\", "/"), text.replace("\\", "\\\\")]
    if os.name == "nt":
        forms += [text.upper(), "/" + text[0].lower() + text[2:].replace("\\", "/"), "/mnt/" + text[0].lower() + text[2:].replace("\\", "/")]
    for form in forms:
        assert block(f'type "{form}/x.txt"'), form
    assert not block(f'type "{fine}/x.txt"') and not block("echo secret")
    assert block("cat ../secret/x", str(fine)) and block("dir", str(secret / "in")) and not block("cat ./x", str(fine))
    session_settings.save("chat", {"blocked": [str(fine)]})
    home.now["id"] = "chat"
    assert block(f"type {fine}/x") and block(f"type {secret}/x")


def test_blocked_folder_stops_the_terminal(home, monkeypatch):
    import tools.terminal_tool as terminal

    secret = home.tmp / "secret"
    secret.mkdir()
    home.config(workspace_guard={"blocked_roots": [str(secret)]})
    monkeypatch.setattr(terminal, "gateway_lifecycle_block", lambda **_k: None)
    with pytest.raises(terminal._Rejected) as caught:
        terminal._pre_exec_block(f"dir {secret}", env=None, env_type="local", cwd=str(home.tmp), workdir=None, session_key="")
    assert "blocked this folder" in str(caught.value.args)


def test_chat_can_ask_for_more_questions(home):
    from approval.context import _get_approval_mode

    home.config(approvals={"mode": "off"})
    assert _get_approval_mode() == "off"
    session_settings.save("chat", {"ask": True})
    home.now["id"] = "child"
    assert _get_approval_mode() == "manual"


def test_temporary_files(home):
    room = session_settings.room
    assert room("chat") is None and room("") is None
    place._store().set_key("sandbox.temp", {"on": True, "hours": 3})
    assert room("chat") == room("grand") == {"id": session_settings.room_id("chat"), "temp": True, "hours": 3.0, "net": False}
    session_settings.save("chat", {"temp": False})
    assert room("chat") is None and room("grand") is None and room("other")["temp"]
    session_settings.save("chat", {"temp": True, "temp_hours": 0.5, "net": "none"})
    assert room("child") == {"id": session_settings.room_id("chat"), "temp": True, "hours": 0.5, "net": True}
    for bad in ({"temp_hours": 0.01}, {"temp_hours": 9999}, {"net": "all"}, {"domains": ["nodots"]}):
        with pytest.raises(ValueError):
            session_settings.save("chat", bad)


def test_each_profile_has_its_own(home, monkeypatch):
    fastapi = pytest.importorskip("fastapi")
    from fastapi.testclient import TestClient

    from hermes_cli.web_routers.local_center import router

    app = fastapi.FastAPI()
    app.include_router(router)
    client = TestClient(app)
    home.config()
    home.config("work", model="x")
    folder = home.tmp / "private"
    folder.mkdir()
    url = "/api/local/center"
    got = client.put(f"{url}/safety?profile=work", json={"blocked_roots": [str(folder)], "mode": "manual"})
    assert got.status_code == 200 and got.json()["workspace"]["blocked_roots"] == [str(folder.resolve())]
    assert client.get(f"{url}/safety").json()["workspace"]["blocked_roots"] == [] and client.get(f"{url}/safety").json()["mode"] != "manual"
    assert client.put(f"{url}/safety", json={"blocked_roots": [str(home.root)]}).status_code == 400  # it could not work any more
    folder.rmdir()  # a drive that is away keeps its rule, and other changes still save
    assert client.put(f"{url}/safety?profile=work", json={"blocked_roots": [str(folder.resolve())], "mode": "smart"}).status_code == 200
    choice = {"mode": "list", "domains": ["https://naver.com/x"]}
    assert client.put(f"{url}/internet?profile=work", json={"browser": choice}).json()["browser"]["domains"] == ["naver.com"]
    assert client.get(f"{url}/internet").json()["browser"]["mode"] == "all"
    assert client.put(f"{url}/internet?profile=work", json={"sandbox": choice}).json()["sandbox"]["mode"] == "list"
    assert client.get(f"{url}/internet").json()["sandbox"]["domains"] == ["naver.com"]  # one machine for every profile
    assert client.put(f"{url}/internet", json={"browser": {"mode": "list", "domains": ["nodots"]}}).status_code == 400
    assert client.put(f"{url}/session?session=chat", json={"temp": True, "temp_hours": 2}).json()["own"] == {"temp": True, "temp_hours": 2.0}
    assert client.get(f"{url}/session?session=grand").json()["from_parent"] is True
    assert client.get(f"{url}/sandbox/temp").json() == {"on": False, "hours": 24, "rooms": [], "known": False}
