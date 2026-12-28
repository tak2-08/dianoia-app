"""Keeps the agent's browser on the websites the user allowed (``agent/net_policy.py``).

A tiny extension of ours, loaded with the browser, holds the rules in Chromium's own request filter, so they apply to
every tab, popup, redirect and click, whoever caused it. The rules survive a restart of the browser. They change
without one: ``apply()`` writes ``policy.json`` and opens the extension's page, which reads it and reports back.
If the rules cannot be confirmed, the browser is not handed out.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import time
from pathlib import Path

from hermes_constants import get_hermes_home

logger = logging.getLogger(__name__)

# A public key only gives the extension a fixed id; nothing is signed with it.
_KEY = base64.b64encode(b"hermes-local site guard: a fixed identity, not a secret.").decode("ascii")
EXTENSION_ID = "".join(chr(ord("a") + int(c, 16)) for c in hashlib.sha256(base64.b64decode(_KEY)).hexdigest()[:32])
_APPLY_JS = """\
const PAGES = ['main_frame', 'sub_frame']
const PARTS = ['stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other']
export async function apply() {
  const policy = await (await fetch('policy.json', { cache: 'no-store' })).json()
  const old = await chrome.declarativeNetRequest.getDynamicRules()
  const rules = []
  if (policy.mode !== 'all') {
    const condition = { regexFilter: '^(https?|wss?|ftp)://', resourceTypes: policy.strict || policy.mode === 'none' ? [...PAGES, ...PARTS] : PAGES }
    if (policy.mode === 'list' && policy.domains.length) condition.excludedRequestDomains = policy.domains
    rules.push({ id: 1, priority: 1, action: { type: 'block' }, condition })
  }
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old.map(r => r.id), addRules: rules })
  return policy.stamp
}
"""
_FILES = {
    "manifest.json": json.dumps({"manifest_version": 3, "name": "Hermes: allowed websites", "version": "1.0", "key": _KEY,
                                 "permissions": ["declarativeNetRequest"], "host_permissions": ["<all_urls>"],
                                 "background": {"service_worker": "start.js", "type": "module"}}, indent=1),
    "apply.js": _APPLY_JS,
    "start.js": "import { apply } from './apply.js'\nchrome.runtime.onStartup.addListener(apply)\nchrome.runtime.onInstalled.addListener(apply)\n",
    "page.js": "import { apply } from './apply.js'\napply().then(s => { document.title = 'ok ' + s }, e => { document.title = 'failed ' + e })\n",
    "page.html": "<!doctype html><meta charset=utf-8><title>working</title><script type=module src=page.js></script>\n",
}


def _folder() -> Path:
    return get_hermes_home() / "cache" / "browser" / "site-guard"


def _write_policy() -> str:
    from agent import net_policy

    folder = _folder()
    folder.mkdir(parents=True, exist_ok=True)
    for name, text in _FILES.items():
        path = folder / name
        if not path.is_file() or path.read_text(encoding="utf-8") != text:
            path.write_text(text, encoding="utf-8")
    try:
        policy = net_policy.effective(net_policy.browser_choice())
    except Exception:
        logger.warning("internet: settings unreadable, the browser opens nothing", exc_info=True)
        policy = {"mode": "none", "domains": [], "strict": True}
    stamp = str(time.time_ns())
    (folder / "policy.json").write_text(json.dumps({**policy, "stamp": stamp}), encoding="utf-8")
    return stamp


def launch_args() -> tuple[str, ...]:
    _write_policy()
    return (f"--load-extension={_folder()}", f"--disable-extensions-except={_folder()}")


def apply(address: str) -> None:
    """Put the current settings into the running browser at ``address`` (its DevTools address). OSError when unconfirmed."""
    from browser import space_browser

    stamp = _write_policy()
    link = space_browser.browser_link(address)
    deadline = time.monotonic() + 8
    last = ""
    while time.monotonic() < deadline:  # right after a launch the extension may still be loading
        target = link.call("Target.createTarget", {"url": f"chrome-extension://{EXTENSION_ID}/page.html", "background": True})["targetId"]
        try:
            for _ in range(20):
                time.sleep(0.05)
                rows = link.call("Target.getTargets").get("targetInfos") or []
                last = next((str(row.get("title")) for row in rows if row.get("targetId") == target), "gone")
                if last == f"ok {stamp}":
                    return
                if last.startswith("failed"):
                    break
        finally:
            try:
                link.call("Target.closeTarget", {"targetId": target})
            except OSError:
                pass
        time.sleep(0.2)
    raise OSError(f"The allowed websites could not be set in the browser ({last}).")


def step_refused(target_id: str) -> str:
    """After a browser step of a chat with website rules of its own: why the page it is on now is not allowed, or "".

    The rules in the browser are the profile's, for all its chats. A chat's narrower list is checked on the addresses in
    its code before a step and here on where the step ended; a page outside it is left at once and not shown to the agent.
    """
    from urllib.parse import urlsplit

    from agent import net_policy, session_settings
    from browser import space_browser

    if not session_settings.current().get("net") or not (address := space_browser.base()):
        return ""
    for row in space_browser.targets(address):
        url = str(row.get("url") or "")
        if row.get("id") == target_id and url.startswith(("http://", "https://")) and (why := net_policy.session_refusal(urlsplit(url).hostname or "")):
            space_browser.tab_link(address, target_id).call("Page.navigate", {"url": "about:blank"})
            return why
    return ""
