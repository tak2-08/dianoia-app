import asyncio
import json

from tools import web_read

PAGE = """<html><head><meta charset="euc-kr"><title>한강 - 백과</title><style>x{}</style></head><body>
<nav><a>홈</a><a>메뉴</a></nav><div class="sidebar">옆 글</div>
<article><h1>한강</h1><p>한강은 <b>서울</b>을 지나는 강이다.&nbsp;길이는 494km이다.</p><ul><li>발원지: 검룡소</li><li>하구: 서해</li></ul>
<table><tr><th>항목</th><th>값</th></tr><tr><td>길이</td><td>494km</td></tr></table>""" + "<p>긴 본문 문장입니다. 충분히 길어야 본문으로 고릅니다.</p>" * 12 + """</article>
<script>alert(1)</script><footer>저작권</footer></body></html>"""


def test_reads_the_article_and_leaves_the_rest():
    title, text = web_read.page_text(PAGE.encode("cp949"))
    assert title == "한강 - 백과"
    assert text.startswith("# 한강\n한강은 서울을 지나는 강이다. 길이는 494km이다.\n- 발원지: 검룡소\n- 하구: 서해\n항목 | 값\n길이 | 494km\n")
    assert not any(word in text for word in ("메뉴", "옆 글", "alert", "저작권"))


def test_a_page_without_marks_or_text():
    assert web_read.page_text("<div>그냥 글<br>둘째 줄</div>".encode())[1] == "그냥 글\n둘째 줄"
    assert web_read.page_text(b"") == ("", "")
    assert web_read._text_of(b'{"a":1}', "application/json", None) == ("", '{"a":1}')


def test_private_addresses_are_refused():
    row = asyncio.run(web_read._read("http://127.0.0.1:9/"))
    assert row["error"] and not row["content"]


def test_steps_in_only_for_the_app_tool(monkeypatch):
    from tools import web_tools, web_tools_extract

    monkeypatch.setattr(web_tools, "_get_extract_backend", lambda: "ddgs")

    class SearchOnly:
        name = display_name = "ddgs"

        def supports_extract(self):
            return False

    monkeypatch.setattr("agent.web_search_registry.get_provider", lambda _name: SearchOnly(), raising=False)
    provider, error = web_tools_extract._resolve_extract_provider("ddgs")
    assert provider is None and "search-only" in json.loads(error)["error"]
    token = web_read.wanted.set(True)
    try:
        assert isinstance(web_tools_extract._resolve_extract_provider("ddgs")[0], web_read.OwnReader)
    finally:
        web_read.wanted.reset(token)
