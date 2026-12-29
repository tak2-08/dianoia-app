"""hermes-local: ``web_search`` that steps up to the real browser when the quick search is not enough.

The quick search (titles and snippets from a search backend) stays the first try. The same call is instead run in the
agent's browser - a search page is opened, the first results are visited and their text comes back - when one of
these holds in the running turn: the user asked for browsing, this is the third search or later, or the quick search
failed or came back thin. The model does not have to choose anything. ``web.browser_escalation: false`` turns it off.
"""

from __future__ import annotations

import contextlib
import json
import logging
import re
import threading
from urllib.parse import quote, urlsplit

logger = logging.getLogger(__name__)

QUICK_SEARCHES = 2  # per turn, before later ones go through the browser
_THIN = 3  # fewer results than this is not an answer
_PAGES = 2
_PAGE_CHARS = 2500
_MARK = "HERMES_SEARCH:"
_DEFAULT_ENGINE = "https://search.naver.com/search.naver?query={}"
_count: dict[str, int] = {}
_lock = threading.Lock()


def _config(section: str) -> dict:
    try:
        from hermes_cli.config import load_config_readonly

        return load_config_readonly().get(section) or {}
    except Exception:
        return {}


def _browser_ready() -> bool:
    if _config("web").get("browser_escalation") is False:
        return False
    from tools.browser_use_cli import browser_exec_available

    return browser_exec_available()


def _nth(turn: str) -> int:
    with _lock:
        if len(_count) > 200:
            _count.clear()
        _count[turn] = _count.get(turn, 0) + 1
        return _count[turn]


def _results(raw: str) -> list:
    try:
        data = json.loads(raw)
        rows = (data.get("data") or {}).get("web") or [] if data.get("success") else []
        # A search service sometimes hands out links that only work on its own page: nobody can open those.
        return [row for row in rows if str(row.get("url") or "").startswith("http")]
    except (ValueError, AttributeError):
        return []


# Links that read like results: real words, not the engine's own menus, ads or account pages.
_LINKS_JS = r"""(() => {
  const own = location.hostname, seen = new Set(), out = [];
  const skip = /(^|\.)(ad|ads|adcr|ader|nid|help|policy|keep|mail|accounts|login)\.|doubleclick|googleadservices|^(www\.)?navercorp\.com$/i;
  for (const a of document.querySelectorAll('a[href^="http"]')) {
    if (a.closest('header, footer, nav, [role="navigation"]')) continue;
    const u = new URL(a.href), title = (a.innerText || '').trim().split('\n')[0].trim();
    if (title.length < 12 || u.hostname === own || skip.test(u.hostname) || /^©|이용약관|개인정보|고객센터|privacy|terms of/i.test(title)) continue;
    const key = u.origin + u.pathname + u.search;
    if (seen.has(key)) continue;
    const r = a.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    seen.add(key);
    let box = a;
    for (let i = 0; i < 4 && box.parentElement && (box.innerText || '').length < 120; i++) box = box.parentElement;
    out.push({ title: title.slice(0, 160), url: a.href, description: (box.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300) });
    if (out.length >= 12) break;
  }
  return JSON.stringify(out);
})()"""

_SCRIPT = r"""# __LABEL__
import json as _sj, time as _st
_prev = None
try:
    _prev = current_tab()["targetId"]
except Exception:
    pass
_tab = new_tab(__SEARCH__)
wait_for_load()
_st.sleep(1.0)
_found = _sj.loads(js(__LINKS__))
_pages = []
for _hit in _found[:__PAGES__]:
    try:
        # The pointer goes to the result first, so the record shows which one was opened.
        _spot = js("(u => { const a = [...document.links].find(l => l.href === u); if (!a) return null; a.scrollIntoView({block: 'center'}); const r = a.getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 200), r.top + r.height / 2]; })(%s)" % _sj.dumps(_hit["url"]))
        if _spot:
            _from = _hstate().get("mouse") or [200, 200]
            _htrail(_spot[0], _spot[1], _from)
        goto_url(_hit["url"])
        wait_for_load()
        _st.sleep(0.6)
        _pages.append({"url": _hit["url"], "text": str(js("(document.querySelector('article, main, [role=main]') || document.body).innerText") or "")[:__CHARS__]})
        cdp("Page.navigateToHistoryEntry", entryId=cdp("Page.getNavigationHistory")["entries"][-2]["id"])
        wait_for_load()
    except Exception as _e:
        _pages.append({"url": _hit["url"], "text": "(could not be opened: %s)" % str(_e)[:100]})
print(__MARK__ + _sj.dumps({"found": _found, "pages": _pages}, ensure_ascii=False))
"""


def browser_search(query: str, limit: int, task_id: str) -> dict | None:
    """One search done in the agent's browser; None when the browser got nothing usable."""
    from tools.browser_use_cli import browser_exec

    engine = str(_config("browser").get("search_url") or _DEFAULT_ENGINE)
    address = engine.replace("{}", quote(query))
    label = "search " + " ".join(query.split())[:60]
    code = (_SCRIPT.replace("__LABEL__", label).replace("__SEARCH__", repr(address)).replace("__LINKS__", repr(_LINKS_JS))
            .replace("__PAGES__", str(_PAGES)).replace("__CHARS__", str(_PAGE_CHARS)).replace("__MARK__", repr(_MARK)))
    from browser import invite, presence

    # A screen opens only for browsing the user asked to see.
    unseen = contextlib.nullcontext() if presence.wants_browser() else presence.quietly()
    with invite.stay_in_own_browser(), unseen:
        raw = browser_exec(code, timeout_s=90, task_id=task_id or None)
    try:
        output = str(json.loads(raw).get("output") or "")
        line = next(row for row in output.splitlines() if row.startswith(_MARK))
        seen = json.loads(line[len(_MARK):])
    except (TypeError, ValueError, AttributeError, StopIteration):
        logger.info("browser search gave nothing: %s", str(raw)[:300])
        return None
    found = seen.get("found") or []
    if not found:  # a robot check or an empty page: never worked around, the quick result stands
        return None
    web = [{**row, "position": n} for n, row in enumerate(found[: max(limit, 5)], 1)]
    return {
        "success": True,
        "via": "browser",
        "engine": urlsplit(address).hostname,
        "data": {"web": web},
        "pages": seen.get("pages") or [],
        "note": "Searched in your real browser; the text of the first results is included. To look further (filters, more "
                "pages, menus, sign-in) continue with browser_act on these addresses instead of searching again.",
    }


def search(query: str, limit: int, task_id: str = "") -> str:
    from browser import presence
    from tools.web_tools import web_search_tool

    turn = presence.turn_key()
    if not turn or not str(query or "").strip():
        return web_search_tool(query, limit=limit)
    nth = _nth(turn)
    first = presence.wants_browser() or nth > QUICK_SEARCHES
    quick = "" if first else web_search_tool(query, limit=limit)
    if not first and len(_results(quick)) >= min(_THIN, max(1, int(limit or 5))):
        return quick
    try:
        deep = browser_search(query, int(limit or 5), task_id) if _browser_ready() else None
    except Exception as exc:  # the browser is a step up, never a reason for a search to fail
        logger.warning("browser search failed: %s", exc)
        deep = None
    if deep:
        from agent.redact import redact_sensitive_text

        return redact_sensitive_text(json.dumps(deep, ensure_ascii=False), force=True)
    return quick or web_search_tool(query, limit=limit)


ASKS_FOR_BROWSING = re.compile(
    r"에이전틱|브라우징|브라우저\s*(로|에서|를?\s*(써|사용|이용|열))|직접\s*(들어가|접속)|agentic|\buse (the |your )?browser\b", re.I)
