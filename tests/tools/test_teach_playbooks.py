import json

from agent import playbooks
from browser import teach


class _Link:
    url, title = "https://example.com/login?token=" + "a" * 60, "Example"

    def __init__(self, replies):
        self.replies = list(replies)

    def call(self, *_a, **_kw):
        return {"result": {"value": json.dumps(self.replies.pop(0))}}


def test_recording_writes_steps_and_never_secrets():
    teach.start()
    link = _Link([{"name": "아이디", "kind": "input"}, {"name": "아이디", "secret": False, "value": "hong"},
                  {"name": "비밀번호", "kind": "input"}, {"name": "비밀번호", "secret": True, "value": ""}])
    teach.before(link, [{"kind": "down", "x": 1, "y": 1}, {"kind": "text", "text": "hong"}])
    teach.before(link, [{"kind": "down", "x": 1, "y": 2}, {"kind": "text", "text": "pw-secret"}, {"kind": "key", "key": "Enter"}])
    steps = "\n".join(teach.stop())
    assert "'hong'" in steps and "비밀 값" in steps and "Enter 키" in steps
    assert "pw-secret" not in steps and "a" * 60 not in steps


def test_nothing_is_recorded_when_off():
    teach.stop()
    teach.start(); teach.stop()
    teach.before(_Link([]), [{"kind": "down", "x": 1, "y": 1}])
    assert teach.state() == {"on": False, "steps": []}


def test_note_is_offered_for_a_similar_request_only(tmp_path, monkeypatch):
    monkeypatch.setattr(playbooks, "_root", lambda: tmp_path)
    monkeypatch.setattr(playbooks, "enabled", lambda: True)
    (tmp_path / "0123456789ab.json").write_text(json.dumps(
        {"request": "학습사이트에 로그인해서 수학 기출문제 내려받아줘", "title": "학습사이트 기출", "steps": ["로그인", "기출 메뉴"],
         "skip": ["웹 검색"], "at": 1}, ensure_ascii=False), encoding="utf-8")
    assert "기출 메뉴" in playbooks.advice("학습사이트에 로그인해서 영어 기출문제 내려받아줘")
    assert playbooks.advice("오늘 서울 날씨 알려줘") == ""
    playbooks.remove("0123456789ab")
    assert playbooks.all_notes() == []


def test_trace_counts_this_turn_only():
    call = lambda i: {"role": "assistant", "tool_calls": [{"id": i, "function": {"name": "terminal", "arguments": "{}"}}]}
    messages = [{"role": "user", "content": "old"}, call("a"), {"role": "user", "content": "new"}, call("b"),
                {"role": "tool", "tool_call_id": "b", "content": '{"error": "no"}'}]
    lines, calls = playbooks.trace(messages)
    assert calls == 1 and "실패" in lines[0]


def test_note_keeps_one_line_answers_whole(tmp_path, monkeypatch):
    from types import SimpleNamespace

    import agent.auxiliary_client as aux

    monkeypatch.setattr(playbooks, "_root", lambda: tmp_path)
    text = '{"title": "t", "steps": ["a"], "skip": "web_search"}'
    reply = SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=text))])
    monkeypatch.setattr(aux, "call_llm", lambda *a, **k: reply)
    playbooks.write("do the thing", ["terminal {} -> ok"])
    assert playbooks.all_notes()[0]["skip"] == ["web_search"]
    assert playbooks._asked("[System note: a.]\n\nhello") == "hello"
