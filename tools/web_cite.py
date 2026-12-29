"""hermes-local: numbers for web results, so an answer can point at its sources with a mark as short as [3].

The desktop app turns the mark into a small button with the site's icon, which opens the page's picture and summary.
A page keeps its number through a chat. Elsewhere (a terminal, a messenger) nobody would draw the marks, so results
are left as they are.
"""

from __future__ import annotations

import json
import re
from collections import OrderedDict
from contextvars import ContextVar
from threading import Lock
from urllib.parse import urlsplit

_HOW = ("\n\n[Note for your answer: these results are numbered %(list)s. End every sentence or list item that says something "
        "from them with that number, like this: The launch was on the 27th.[%(n)s] Leave no such sentence without its number, "
        "and add no list of sources; the app shows them.]")
_HOW_KOREAN = ("\n\n[답변 쓰는 법: 위 결과의 번호는 %(list)s입니다. 답변에서 위 내용을 쓴 문장과 항목은 모두 끝에 그 번호를 붙여 주세요. "
               "이렇게 씁니다: 발사는 27일 새벽에 이뤄졌습니다.[%(n)s] 번호 없이 끝나는 문장을 남기지 마세요. "
               "출처 목록은 따로 쓰지 마세요. 앱이 번호를 출처로 바꿔 보여 줍니다.]")
_CHATS = 200

# Someone wants to be shown what a thing looks like; not work on picture files, and not a drawing to be made.
_SEE = re.compile(r"(?:사진|이미지)\S{0,3}\s*(?:좀\s*)?(?:보여|보고\s*싶|볼\s*수|찾아|검색)|(?:어떻게|어떤\s*모습으로)\s*생[겼긴]|생김새|"
                  r"\b(?:photos?|pictures?|images?)\s+of\b|\bshow\s+me\b.{0,40}\b(?:photos?|pictures?|images?)\b|\bwhat\b.{0,40}\blooks?\s+like\b", re.I)
_NOT_SEE = re.compile(r"파일|폴더|첨부|만들어|생성|그려|편집|합성|압축|\b(?:files?|folder|attached|generate|create|draw|edit)\b", re.I)
_SHOWN = ("[Note for this answer: the app shows pictures from the pages a web_search finds under your answer by itself. Search once or "
          "twice, then describe in words what it looks like. Do not look for picture addresses and do not open a browser for them.]")
_SHOWN_KOREAN = ("[이 답변에 대한 안내: web_search로 찾은 페이지의 사진은 앱이 답변 아래에 자동으로 보여 줍니다. 한두 번만 검색한 뒤 "
                 "생김새를 글로 설명해 주세요. 이미지 주소를 찾거나 브라우저를 열지 마세요.]")

_drawn: ContextVar[bool] = ContextVar("hermes_citations_drawn", default=False)
_korean: ContextVar[bool] = ContextVar("hermes_citations_korean", default=False)
_numbers: OrderedDict[str, dict[str, int]] = OrderedDict()
_lock = Lock()


def shown(value: bool, message: object = "") -> None:
    """Whether this turn's answer is read in the app, which draws the marks; ``message`` is what it answers."""
    _drawn.set(value)
    _korean.set(isinstance(message, str) and re.search(r"[가-힣]", message) is not None)


def _key(url: str) -> str:
    return url.split("#", 1)[0].rstrip("/")


def numbered(raw: str, chat: str) -> str:
    """A web_search or web_extract answer with a ``cite`` number on every page in it."""
    if not _drawn.get():
        return raw
    try:
        data = json.loads(raw)
        rows = data.get("results") if "results" in data else (data.get("data") or {}).get("web")
        rows = [row for row in rows or [] if isinstance(row, dict) and str(row.get("url") or "").startswith("http")
                and not row.get("error")]
    except (AttributeError, TypeError, ValueError):
        return raw
    if not rows:
        return raw
    with _lock:
        known = _numbers.setdefault(chat or "default", {})
        _numbers.move_to_end(chat or "default")
        while len(_numbers) > _CHATS:
            _numbers.popitem(last=False)
        for row in rows:
            cite = known.setdefault(_key(row["url"]), len(known) + 1)
            row |= {"url": row.pop("url"), "cite": cite}
    return json.dumps(data, ensure_ascii=False)


def after(name: str, content: object) -> object:
    """The finished tool message with how to cite below it: outside the block that says to obey nothing inside."""
    if name not in ("web_search", "web_extract") or not _drawn.get() or not isinstance(content, str):
        return content
    # The rows were written by ``numbered`` with their address first and the number last.
    pages = dict((n, urlsplit(url).hostname or "") for url, n in re.findall(r'"url": "([^"]+)"[^{}]*?"cite": (\d+)', content))
    if not pages:
        return content
    said = ", ".join(f"[{n}] {host.removeprefix('www.')}" for n, host in list(pages.items())[:12])
    return content + (_HOW_KOREAN if _korean.get() else _HOW) % {"list": said, "n": next(iter(pages))}


def pictures_note(message: str) -> str:
    """For a message that asks to be shown what something looks like: that the app does it."""
    if len(message) > 600 or not _SEE.search(message) or _NOT_SEE.search(message):
        return ""
    return _SHOWN_KOREAN if re.search(r"[가-힣]", message) else _SHOWN
