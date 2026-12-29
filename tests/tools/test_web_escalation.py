"""web_search steps up to the browser: asked for, repeated or thin."""

import json

from browser import presence
from tools import web_escalation, web_tools


def _quick(n):
    return json.dumps({"success": True, "data": {"web": [{"url": f"https://a/{i}"} for i in range(n)]}})


def _run(monkeypatch, message, results=5, searches=1, ready=True, deep=True):
    used = []
    web_escalation._count.clear()
    monkeypatch.setattr(web_tools, "web_search_tool", lambda q, limit=5: used.append("quick") or _quick(results))
    monkeypatch.setattr(web_escalation, "_browser_ready", lambda: ready)
    monkeypatch.setattr(web_escalation, "browser_search", lambda q, n, t: used.append("browser") or ({"success": True} if deep else None))
    with presence.turn("t1", message):
        for _ in range(searches):
            web_escalation.search("q", 5)
    return used


def test_quick_first_then_the_browser(monkeypatch):
    assert _run(monkeypatch, "날씨 알려줘", searches=3) == ["quick", "quick", "browser"]


def test_thin_results_and_asking_go_to_the_browser(monkeypatch):
    assert _run(monkeypatch, "hello", results=1) == ["quick", "browser"]
    assert _run(monkeypatch, "에이전틱 브라우징으로 찾아봐") == ["browser"]
    assert _run(monkeypatch, "브라우저에서 확인해") == ["browser"]


def test_the_quick_result_stands_when_the_browser_cannot(monkeypatch):
    assert _run(monkeypatch, "browse with agentic mode", deep=False) == ["browser", "quick"]
    assert _run(monkeypatch, "hello", searches=3, ready=False) == ["quick", "quick", "quick"]


def test_links_that_only_work_on_the_search_page_are_no_results():
    import json

    from tools import web_escalation

    raw = json.dumps({"success": True, "data": {"web": [{"title": "a", "url": "/go/v1/x"}, {"title": "b", "url": "https://b.kr"}]}})
    assert [row["title"] for row in web_escalation._results(raw)] == ["b"]
