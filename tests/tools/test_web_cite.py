import json

import pytest

from tools import web_cite


@pytest.fixture(autouse=True)
def fresh():
    web_cite._numbers.clear()
    web_cite.shown(True)
    yield
    web_cite.shown(False)


def search(*urls):
    return json.dumps({"success": True, "data": {"web": [{"title": "t", "url": url} for url in urls]}})


def cites(raw):
    data = json.loads(raw)
    return [row.get("cite") for row in data.get("results") or data["data"]["web"]]


def test_a_page_keeps_its_number_through_a_chat():
    assert cites(web_cite.numbered(search("https://a.kr/1", "https://b.kr"), "c")) == [1, 2]
    assert cites(web_cite.numbered(search("https://c.kr", "https://b.kr/"), "c")) == [3, 2]
    read = json.dumps({"results": [{"url": "https://a.kr/1#top", "content": "x"}, {"url": "https://bad.kr", "error": "no"}]})
    assert cites(web_cite.numbered(read, "c")) == [1, None]
    assert cites(web_cite.numbered(search("https://b.kr"), "another")) == [1]


def test_says_how_with_a_number_that_exists():
    from agent.tool_dispatch_helpers import make_tool_result_message

    web_cite.numbered(search("https://a.kr"), "c")
    text = make_tool_result_message("web_search", web_cite.numbered(search("https://b.kr"), "c"), "call")["content"]
    block, note = text.split("</untrusted_tool_result>")
    assert '"cite": 2' in block and "[2] b.kr" in note and "27th.[2]" in note and "[Note" not in block
    web_cite.shown(True, "한강 길이 알려 줘")
    read = json.dumps({"results": [{"url": "https://www.c.kr", "title": "t", "content": "{글} " * 60}]}, ensure_ascii=False)
    assert "[3] c.kr입니다" in make_tool_result_message("web_extract", web_cite.numbered(read, "c"), "call")["content"]
    web_cite.shown(False)
    assert "[Note" not in make_tool_result_message("web_search", '"url": "https://a.kr", "cite": 1' + "x" * 200, "call")["content"]


@pytest.mark.parametrize("raw", ['{"success": false, "error": "x"}', "not json", "[]", '{"success": true, "data": {"web": []}}', "null"])
def test_leaves_the_rest_alone(raw):
    assert web_cite.numbered(raw, "c") == raw


def test_only_where_the_marks_are_drawn():
    web_cite.shown(False)
    raw = search("https://a.kr")
    assert web_cite.numbered(raw, "c") == raw


@pytest.mark.parametrize(("message", "noted"), [
    ("참새와 박새는 어떻게 생겼는지 사진으로 보여 줘", True), ("에펠탑 사진 찾아 줘", True), ("Show me some photos of red pandas", True),
    ("What does a platypus look like?", True), ("이 사진 파일들을 폴더별로 정리해 줘", False), ("고양이 이미지 만들어 줘", False),
    ("이미지 압축 방법 검색해 줘", False), ("사진 찍는 법 알려 줘", False), ("오늘 날씨 어때?", False),
])
def test_knows_who_wants_to_be_shown_something(message, noted):
    assert bool(web_cite.pictures_note(message)) is noted
