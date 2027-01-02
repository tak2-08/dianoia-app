"""The /api/local routes: memory files and skill folders stay inside the profile and never lose data silently."""

from __future__ import annotations

from pathlib import Path

import pytest

pytest.importorskip("fastapi")


@pytest.fixture
def client(monkeypatch):
    from tests.hermes_cli.native_gateway_client import native_desktop_client

    return native_desktop_client(monkeypatch)


def _skill(home, name="demo-skill"):
    folder = home / "skills" / name
    (folder / "references").mkdir(parents=True)
    (folder / "SKILL.md").write_text(f"---\nname: {name}\ndescription: demo\n---\nBody\n", encoding="utf-8")
    (folder / "references" / "a.md").write_text("A", encoding="utf-8")
    return folder


def test_memory_round_trip_keeps_a_backup(client):
    first = client.put("/api/local/memory", json={"id": "memory", "content": "one"})
    assert first.status_code == 200
    second = client.put("/api/local/memory", json={"id": "memory", "content": "two"})
    assert second.json()["content"] == "two"
    listed = {f["id"]: f for f in client.get("/api/local/memory").json()["files"]}
    assert listed["memory"]["content"] == "two"
    assert (client.get("/api/local/memory").status_code, client.put("/api/local/memory", json={"id": "nope", "content": ""}).status_code) == (200, 404)


def test_memory_switches_change_only_what_is_named(client):
    assert client.get("/api/local/memory/switches").json() == {"memory_enabled": True, "user_profile_enabled": True}
    off = client.put("/api/local/memory/switches", json={"user_profile_enabled": False}).json()
    assert off == {"memory_enabled": True, "user_profile_enabled": False}
    assert client.get("/api/local/memory/switches").json()["user_profile_enabled"] is False


def test_skill_files_cannot_escape_the_skill_folder(client):
    from hermes_constants import get_hermes_home

    _skill(get_hermes_home())
    ok = client.get("/api/local/skill/file", params={"name": "demo-skill", "path": "references/a.md"})
    assert ok.status_code == 200 and ok.json()["content"] == "A"
    for bad in ("../../config.yaml", "..\\..\\config.yaml", "/etc/passwd", "C:/Windows/win.ini"):
        r = client.get("/api/local/skill/file", params={"name": "demo-skill", "path": bad})
        assert r.status_code in (400, 404), bad
    assert client.put("/api/local/skill/file", json={"name": "demo-skill", "path": "../x.md", "content": "x"}).status_code in (400, 404)


def test_deleting_a_skill_file_or_skill_moves_it_aside(client):
    from hermes_constants import get_hermes_home

    home = get_hermes_home()
    folder = _skill(home)
    r = client.request("DELETE", "/api/local/skill/file", json={"name": "demo-skill", "path": "references/a.md"})
    assert r.status_code == 200 and not (folder / "references" / "a.md").exists()
    assert list((home / "skills" / ".trash").rglob("a.md"))
    r = client.request("DELETE", "/api/local/skill", json={"name": "demo-skill"})
    assert r.status_code == 200 and not folder.exists()
    assert list((home / "skills" / ".archive").glob("demo-skill*"))


def test_importing_a_folder_copies_it_and_rejects_a_folder_without_skill_md(client, tmp_path):
    from hermes_constants import get_hermes_home

    src = tmp_path / "outside" / "imported-skill"
    src.mkdir(parents=True)
    (src / "SKILL.md").write_text("---\nname: imported-skill\ndescription: d\n---\nB\n", encoding="utf-8")
    assert client.post("/api/local/skill/import", json={"path": str(src)}).status_code == 200
    assert (get_hermes_home() / "skills" / "imported-skill" / "SKILL.md").is_file()
    empty = tmp_path / "outside" / "empty"
    empty.mkdir()
    assert client.post("/api/local/skill/import", json={"path": str(empty)}).status_code == 400


def _project_folder(tmp_path, name="proj"):
    from hermes_cli import projects_db

    folder = tmp_path / name
    folder.mkdir()
    with projects_db.connect_closing() as conn:
        projects_db.create_project(conn, name=name, primary_path=str(folder))
    return folder


def test_project_kit_instructions_knowledge_memory(client, tmp_path):
    folder = _project_folder(tmp_path)
    kit = client.get("/api/local/project/kit", params={"path": str(folder)}).json()
    assert kit["instructions"]["file"] == ".hermes.md" and kit["knowledge"] == []

    saved = client.put("/api/local/project/instructions", json={"path": str(folder), "content": "Answer briefly."}).json()
    assert saved["instructions"]["content"] == "Answer briefly."
    assert (folder / ".hermes.md").read_text(encoding="utf-8").strip() == "Answer briefly."  # no pointer block while empty

    added = client.put("/api/local/project/knowledge", json={"path": str(folder), "name": "spec.md", "content": "# Spec"}).json()
    assert [f["name"] for f in added["knowledge"]] == ["spec.md"]
    text = (folder / ".hermes.md").read_text(encoding="utf-8")
    assert ".hermes/knowledge/" in text and text.startswith("Answer briefly.")
    assert client.get("/api/local/project/kit", params={"path": str(folder)}).json()["instructions"]["content"] == "Answer briefly."

    client.put("/api/local/project/memory", json={"path": str(folder), "content": "- uses Postgres"})
    assert ".hermes/memory.md" in (folder / ".hermes.md").read_text(encoding="utf-8")

    gone = client.request("DELETE", "/api/local/project/knowledge", json={"path": str(folder), "name": "spec.md"}).json()
    assert gone["knowledge"] == [] and list((folder / ".hermes" / "knowledge" / ".trash").rglob("spec.md"))
    assert ".hermes/knowledge/" not in (folder / ".hermes.md").read_text(encoding="utf-8")


def test_project_kit_keeps_an_existing_agents_file_and_refuses_strangers(client, tmp_path):
    folder = _project_folder(tmp_path, "keeps")
    (folder / "AGENTS.md").write_text("Existing rules", encoding="utf-8")
    kit = client.get("/api/local/project/kit", params={"path": str(folder)}).json()
    assert kit["instructions"]["file"] == "AGENTS.md" and kit["instructions"]["content"] == "Existing rules"
    client.put("/api/local/project/instructions", json={"path": str(folder), "content": "New rules"})
    assert not (folder / ".hermes.md").exists() and (folder / "AGENTS.md.bak").exists()

    other = tmp_path / "not-a-project"
    other.mkdir()
    assert client.get("/api/local/project/kit", params={"path": str(other)}).status_code == 403
    bad = client.put("/api/local/project/knowledge", json={"path": str(folder), "name": "../x.md", "content": "x"})
    assert bad.status_code == 400
    exe = client.put("/api/local/project/knowledge", json={"path": str(folder), "name": "tool.exe", "content": "x"})
    assert exe.status_code == 400


def test_new_project_folder_is_inside_the_work_folder_and_never_reuses_one(client):
    from hermes_constants import get_hermes_home

    home = get_hermes_home() / "workspace" / "projects"
    made = [client.post("/api/local/project/folder", json={"name": "논문 정리"}).json()["path"] for _ in range(2)]
    assert made == [str(home / "논문 정리"), str(home / "논문 정리 2")] and (home / "논문 정리 2").is_dir()
    for bad in ("../../out", "a/b\\c", "nul", " . ", "x" * 300):
        path = client.post("/api/local/project/folder", json={"name": bad}).json()["path"]
        assert Path(path).parent == home and Path(path).is_dir(), bad


def test_a_chat_in_a_new_project_folder_reads_its_instructions(client):
    from agent.prompt_builder import build_context_files_prompt
    from hermes_cli import projects_db

    folder = client.post("/api/local/project/folder", json={"name": "규칙"}).json()["path"]
    with projects_db.connect_closing() as conn:
        projects_db.create_project(conn, name="규칙", primary_path=folder)
    client.put("/api/local/project/instructions", json={"path": folder, "content": "항상 표로 답한다."})
    client.put("/api/local/project/knowledge", json={"path": folder, "name": "a.md", "content": "A"})
    client.put("/api/local/project/memory", json={"path": folder, "content": "- 마감은 금요일"})
    prompt = build_context_files_prompt(cwd=folder, skip_soul=True)
    assert "항상 표로 답한다." in prompt and ".hermes/knowledge/" in prompt and ".hermes/memory.md" in prompt


def test_project_kit_usage_and_analysis_state(client, tmp_path):
    folder = _project_folder(tmp_path, "ana")
    client.put("/api/local/project/knowledge", json={"path": str(folder), "name": "a.md", "content": "hello world " * 200})
    kit = client.get("/api/local/project/kit", params={"path": str(folder)}).json()
    assert kit["knowledge"][0]["tokens"] > 0 and kit["usage"]["tokens"] == kit["knowledge"][0]["tokens"]
    assert kit["usage"]["context_length"] > 0
    assert kit["analysis"] == {"exists": False, "stale": True, "modified": None, "content": ""}

    (folder / ".hermes" / "analysis.md").write_text("## a.md\nsummary", encoding="utf-8")
    kit = client.get("/api/local/project/kit", params={"path": str(folder)}).json()
    assert kit["analysis"]["exists"] and not kit["analysis"]["stale"]
    assert "analysis.md" in (folder / ".hermes.md").read_text(encoding="utf-8")

    client.put("/api/local/project/knowledge", json={"path": str(folder), "name": "b.md", "content": "new"})
    assert client.get("/api/local/project/kit", params={"path": str(folder)}).json()["analysis"]["stale"]


def test_memory_briefing_groups_entries_and_goes_stale_when_memory_changes(client, monkeypatch):
    from hermes_cli.web_routers import local_manage

    client.put("/api/local/memory", json={"id": "user", "content": "Likes short answers\n§\nLives in Busan"})
    client.put("/api/local/memory", json={"id": "memory", "content": "Project lives in G:/work"})
    assert client.get("/api/local/memory/briefing").json() == {"briefing": None, "stale": False, "count": 3}

    reply = (
        '{"summary": "Overview.", "groups": ['
        '{"title": "Person", "note": "who", "items": ["u1", "u2", "u9"]},'
        '{"title": "Dup", "note": "", "items": ["u1"]}]}'
    )
    monkeypatch.setattr(local_manage, "_complete", lambda *a, **k: reply)
    made = client.post("/api/local/memory/briefing", json={"lang": "en"}).json()
    assert made["error"] is None and made["stale"] is False
    groups = made["briefing"]["groups"]
    assert groups[0]["items"] == ["Likes short answers", "Lives in Busan"]  # unknown id u9 dropped, u1 not repeated
    assert groups[1] == {"title": "", "note": "", "items": ["Project lives in G:/work"]}  # unassigned entries are kept

    client.put("/api/local/memory", json={"id": "memory", "content": "Changed"})
    assert client.get("/api/local/memory/briefing").json()["stale"] is True


def test_memory_briefing_failure_keeps_the_old_one(client, monkeypatch):
    from hermes_cli.web_routers import local_manage

    client.put("/api/local/memory", json={"id": "user", "content": "A fact"})
    monkeypatch.setattr(local_manage, "_complete", lambda *a, **k: "not json at all")
    r = client.post("/api/local/memory/briefing", json={"lang": "ko"}).json()
    assert r["error"] and r["briefing"] is None


# ── Translation by the model ─────────────────────────────────────────────────

class _Stream:
    """What a streaming client returns: chunks, and a close() that ends generation on the server."""

    def __init__(self, text, reason="stop", delay=0.0):
        self.text, self.reason, self.delay, self.closed = text, reason, delay, False

    def __iter__(self):
        import time
        from types import SimpleNamespace as N

        for char in self.text:
            time.sleep(self.delay)
            yield N(choices=[N(delta=N(content=char), finish_reason=None)])
        yield N(choices=[N(delta=N(content=None), finish_reason=self.reason)])

    def close(self):
        self.closed = True


@pytest.fixture
def model(monkeypatch):
    """Answers each model call with the next of ``replies`` (a stream, an exception, or a function of the user text)."""
    import agent.auxiliary_client as aux
    from hermes_cli.web_routers import local_manage

    calls, replies = [], []

    def call_llm(task, *, messages, **kw):
        calls.append(messages[-1]["content"])
        reply = replies.pop(0) if len(replies) > 1 else replies[0]
        reply = reply(messages[-1]["content"]) if callable(reply) else reply
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(aux, "call_llm", call_llm)
    monkeypatch.setattr(local_manage, "_RETRY_WAITS_S", (0, 0))
    return calls, replies


def _ask(client, texts, **more):
    return client.post("/api/local/translate", json={"texts": texts, "lang": "ko", **more}).json()


def test_translation_keeps_whole_items_and_redoes_the_rest(client, model):
    calls, replies = model
    replies += [_Stream('<item id="1">하나</item>\n<item id="3">셋</item>\n<item id="2">두'), _Stream("둘")]
    got = _ask(client, ["one", "two", "three"])
    assert got == {"translations": ["하나", "둘", "셋"], "error": None, "stopped": False} and len(calls) == 2
    assert _ask(client, ["one", "two", "three"], cached_only=True)["translations"] == ["하나", "둘", "셋"]


def test_a_cut_off_or_runaway_translation_is_not_cached(client, model):
    _, replies = model
    replies += [_Stream("반쪽", reason="length")]
    assert _ask(client, ["half of it"])["error"]
    replies[:] = [_Stream("아" * 5000)]
    assert _ask(client, ["short"])["error"]
    assert _ask(client, ["half of it", "short"], cached_only=True)["translations"] == [None, None]


def test_translation_waits_for_a_model_that_is_still_loading(client, model):
    _, replies = model
    busy = RuntimeError("Loading model")
    replies += [busy, busy, _Stream("안녕")]
    assert _ask(client, ["hello"])["translations"] == ["안녕"]
    replies[:] = [ValueError("no such model")]
    assert "no such model" in _ask(client, ["bye"])["error"]


def test_stop_ends_the_model_call_at_once_and_keeps_what_is_done(client, model):
    import threading
    import time

    _, replies = model
    slow = _Stream("느" * 400, delay=0.02)
    replies += [_Stream("".join(f'<item id="{n}">완{n}</item>' for n in range(1, 9))), slow]
    texts = [f"text {n}" for n in range(1, 10)]
    got = {}
    thread = threading.Thread(target=lambda: got.update(_ask(client, texts, job="j1")))
    thread.start()
    time.sleep(0.8)
    started = time.monotonic()
    assert client.post("/api/local/translate/stop", json={"job": "j1"}).json() == {"ok": True}
    thread.join(5)
    assert time.monotonic() - started < 1.5 and got["stopped"] and got["error"] is None
    assert got["translations"] == [f"완{n}" for n in range(1, 9)] + [None]
    time.sleep(0.1)
    assert slow.closed  # the connection is closed, so the server stops generating too
    client.post("/api/local/translate/stop", json={"job": "early"})
    assert _ask(client, ["never started"], job="early")["stopped"]
