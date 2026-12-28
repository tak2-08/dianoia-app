"""hermes-local: "watch what I do" - the user's own actions in their browser, written down as steps for a skill.

Recording is something the user starts and stops. It sees only the user's browser. What is typed into password, card
or one-time-code fields is never read; the step says that something was entered.
"""

from __future__ import annotations

import json
import re
import threading
import time
from typing import Optional
from urllib.parse import unquote

MAX_STEPS = 200

_lock = threading.RLock()
_session: dict = {"on": False, "steps": [], "typing": False, "url": "", "at": 0.0}

_FIELD = r"""const secret = e => !!e && (e.type === 'password' || /^(cc-|one-time-code|new-password|current-password)/.test(e.autocomplete || '')
    || /card|cvc|cvv|passw|otp|주민|비밀번호|인증번호|카드/i.test((e.name || '') + (e.id || '') + (e.getAttribute('aria-label') || '') + (e.placeholder || '')));
  const name = e => (e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.placeholder
    || (e.tagName === 'INPUT' && ['submit', 'button'].includes(e.type) && e.value) || e.innerText || e.title || e.alt
    || e.name || e.tagName.toLowerCase() || '').trim().replace(/\s+/g, ' ').slice(0, 80);"""

_AT_JS = "((x, y) => { " + _FIELD + r"""
  let e = document.elementFromPoint(x, y);
  if (!e) return 'null';
  e = e.closest('a,button,input,textarea,select,label,summary,[role=button],[role=link],[role=tab],[role=menuitem]') || e;
  const kind = e.tagName === 'A' ? 'link' : e.getAttribute('role') || e.tagName.toLowerCase();
  return JSON.stringify({ name: e.matches('input:not([type=submit]):not([type=button]),textarea,select') ? name(e) : name(e), kind });
})(%f, %f)"""

_TYPED_JS = "(() => { " + _FIELD + r"""
  const e = document.activeElement;
  if (!e || e === document.body) return 'null';
  return JSON.stringify({ name: name(e), secret: secret(e), value: secret(e) ? '' : String(e.value ?? e.innerText ?? '').slice(0, 300) });
})()"""


def active() -> bool:
    return _session["on"]


def state() -> dict:
    with _lock:
        return {"on": _session["on"], "steps": list(_session["steps"])}


def start() -> None:
    with _lock:
        _session.update(on=True, steps=[], typing=False, url="", link=None, at=time.time())


def stop() -> list[str]:
    with _lock:
        if _session["on"] and (link := _session.get("link")):  # where the last action led
            _flush(link)
            page(link.url, link.title)
        _session.update(on=False, link=None)
        return list(_session["steps"])


def _add(step: str) -> None:
    steps = _session["steps"]
    if len(steps) < MAX_STEPS and (not steps or steps[-1] != step):
        steps.append(step)


def _plain(url: str) -> str:
    """The address without anything that looks like a session token."""
    return unquote(re.sub(r"([?&#][^=&#]*=)[^&#]{40,}", r"\1…", str(url)))[:300]


def _read(link, expression: str) -> Optional[dict]:
    try:
        result = link.call("Runtime.evaluate", {"expression": expression, "returnByValue": True}, 3)
        return json.loads(result["result"]["value"])
    except Exception:  # a page that is loading has nothing to say yet
        return None


def page(url: str, title: str = "") -> None:
    with _lock:
        if _session["on"] and url.startswith(("http://", "https://")) and url != _session["url"]:
            _session["url"] = url
            _add(f"페이지: {title.strip()[:80]} <{_plain(url)}>" if title.strip() else f"페이지: <{_plain(url)}>")


def _flush(link) -> None:
    if not _session["typing"]:
        return
    _session["typing"] = False
    if field := _read(link, _TYPED_JS):
        what = "(비밀 값이라 기록하지 않음)" if field.get("secret") else f"'{field.get('value', '')}'"
        _add(f"입력: [{field.get('name')}] ← {what}")


def before(link, events: list[dict]) -> None:
    """Called with each of the user's inputs just before it reaches the page (one at a time: typing is read
    from the field, so the earlier keys must be in it)."""
    with _lock:
        if not _session["on"]:
            return
        page(link.url, link.title)
        _session["link"] = link
        for event in events:
            kind = event.get("kind")
            if kind in {"click", "double_click", "down"} and event.get("button", "left") == "left":
                _flush(link)
                seen = _read(link, _AT_JS % (float(event.get("x") or 0), float(event.get("y") or 0)))
                if seen and seen.get("name"):
                    _add(f"누름: '{seen['name']}' ({seen.get('kind')})")
            elif kind in {"text", "compose"} or kind == "key" and (len(str(event.get("key"))) == 1 and not int(event.get("mods") or 0) & 6 or event.get("key") == "Backspace"):
                _session["typing"] = True
            elif kind == "key" and event.get("key") in {"Enter", "Tab"}:
                _flush(link)
                if event.get("key") == "Enter":
                    _add("Enter 키")
            elif kind == "navigate":
                _add(f"주소 입력: <{_plain(event.get('url') or '')}>")
            elif kind in {"back", "forward"}:
                _add("뒤로 가기" if kind == "back" else "앞으로 가기")
