"""hermes-local: which sites the shared browser is signed in to, who signed in, and signing out again.

The agent and the user share one browser, so a sign-in by either is used by both. A sign-in is noted when a button is
pressed while a password field is on show (the agent's presses) or when the user types on such a page. Cookies are the
browser's own list. Signing out deletes a site's cookies and stored data. A site can be set to sign out by itself when
the agent's turn ends. Passwords are never read or kept here.
"""

from __future__ import annotations

import contextlib
import json
import logging
import threading
import time
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlsplit

from hermes_constants import get_hermes_home

logger = logging.getLogger(__name__)
_lock = threading.Lock()
_turn_sites: dict[str, set[str]] = {}
_SECOND_LEVEL = {"co", "go", "or", "ac", "ne", "pe", "re", "com", "net", "org", "gov", "edu", "seoul", "busan", "hs", "ms", "es"}


def site_of(address: str) -> str:
    """The site a host or address belongs to: ``www.example.co.kr`` -> ``example.co.kr``."""
    host = (urlsplit(address).hostname if "//" in address else address.split(":")[0]) or ""
    parts = host.strip(".").lower().split(".")
    if len(parts) < 3 or parts[-1].isdigit():
        return ".".join(parts)
    keep = 3 if len(parts[-1]) == 2 and parts[-2] in _SECOND_LEVEL else 2
    return ".".join(parts[-keep:])


def _file() -> Path:
    return get_hermes_home() / "browser-logins.json"


def _load() -> dict:
    try:
        data = json.loads(_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = {}
    data = data if isinstance(data, dict) else {}
    data.setdefault("sites", {})
    data.setdefault("auto_out_all", False)
    return data


def _save(data: dict) -> None:
    path = _file()
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    temp.replace(path)


def note(url: str, by: str, turn: str = "") -> None:
    """A password was submitted on ``url`` by ``by`` ("agent" or "user")."""
    site = site_of(url)
    if not site:
        return
    with contextlib.suppress(OSError), _lock:
        data = _load()
        row = data["sites"].setdefault(site, {"auto_out": False})
        row.update(by=by, at=time.time())
        _save(data)
        if by == "agent" and turn:
            _turn_sites.setdefault(turn, set()).add(site)


def set_auto_out(site: str, on: bool) -> None:
    with _lock:
        data = _load()
        if site:
            data["sites"].setdefault(site, {})["auto_out"] = on
        else:
            data["auto_out_all"] = on
        _save(data)


def _cookies() -> list[dict]:
    from browser import space_browser

    base = space_browser.base()
    if not base:
        return []
    return space_browser.browser_link(base).call("Storage.getCookies").get("cookies") or []


def overview() -> dict:
    """Every site with a noted sign-in or stored cookies. ``running`` says whether the cookie list could be read."""
    from browser import space_browser

    data = _load()
    counts: dict[str, int] = {}
    with contextlib.suppress(OSError):
        for cookie in _cookies():
            site = site_of(str(cookie.get("domain") or "").lstrip("."))
            counts[site] = counts.get(site, 0) + 1
    sites = [{"site": site, "by": row.get("by") or "", "at": row.get("at") or 0, "auto_out": bool(row.get("auto_out")),
              "cookies": counts.get(site, 0)} for site, row in data["sites"].items() if row.get("by") or row.get("auto_out")]
    noted = {row["site"] for row in sites}
    others = sorted(({"site": s, "cookies": n} for s, n in counts.items() if s and s not in noted), key=lambda r: r["site"])
    return {"running": bool(space_browser.base()), "sites": sorted(sites, key=lambda r: -r["at"]), "others": others,
            "auto_out_all": bool(data["auto_out_all"])}


_COOKIE_FIELDS = ("name", "value", "domain", "path", "secure", "httpOnly", "sameSite", "partitionKey", "priority",
                  "sourceScheme", "sourcePort")


def share(url: str) -> int:
    """Copy the user's sign-in of one site (its cookies, nothing else) to the agent's browser. Only the user's own
    click calls this. Returns how many cookies went over."""
    from browser import space_browser

    site = site_of(url)
    base = space_browser.base("user")
    if not site or not base:
        return 0
    cookies = space_browser.browser_link(base).call("Storage.getCookies").get("cookies") or []
    rows = []
    for cookie in cookies:
        if site_of(str(cookie.get("domain") or "").lstrip(".")) != site:
            continue
        row = {k: cookie[k] for k in _COOKIE_FIELDS if k in cookie}
        if not cookie.get("session") and float(cookie.get("expires") or -1) > 0:
            row["expires"] = cookie["expires"]
        rows.append(row)
    if rows:
        space_browser.ensure()
        space_browser.browser_link(space_browser.base()).call("Storage.setCookies", {"cookies": rows})
        note(url, "shared")
    return len(rows)


def sign_out(sites: Optional[list[str]] = None) -> int:
    """Delete the cookies and stored data of these sites (None = every site). Returns how many cookies went."""
    from browser import space_browser

    space_browser.ensure()
    link = space_browser.browser_link(space_browser.base())
    cookies = link.call("Storage.getCookies").get("cookies") or []
    wanted = None if sites is None else {site_of(s) for s in sites}
    gone = [c for c in cookies if wanted is None or site_of(str(c.get("domain") or "").lstrip(".")) in wanted]
    if gone:
        # An expiry in the past removes exactly these; the browser has no delete-by-site of its own.
        link.call("Storage.setCookies", {"cookies": [
            {**{k: c[k] for k in ("name", "domain", "path", "secure", "httpOnly", "sameSite", "partitionKey") if k in c},
             "value": "", "expires": 1} for c in gone]})
    hosts = {str(c.get("domain") or "").lstrip(".") for c in gone} | (wanted or set())
    for host in hosts:
        with contextlib.suppress(Exception):
            link.call("Storage.clearDataForOrigin", {"origin": f"https://{host}", "storageTypes": "local_storage,indexeddb,service_workers,cache_storage"})
    with _lock:
        data = _load()
        for site in list(data["sites"]):
            if wanted is None or site in wanted:
                row = data["sites"][site]
                if row.get("auto_out"):
                    row.pop("by", None)
                    row.pop("at", None)
                else:
                    data["sites"].pop(site)
        _save(data)
    return len(gone)


def after_turn(turn: str) -> None:
    """Sign out of what the agent signed in to during this turn, where the user asked for that."""
    with _lock:
        used = _turn_sites.pop(turn, set())
        data = _load() if used else {}
    leave = [s for s in used if data.get("auto_out_all") or (data.get("sites", {}).get(s) or {}).get("auto_out")]
    if not leave:
        return

    def work() -> None:
        try:
            sign_out(leave)
        except Exception as exc:
            logger.warning("could not sign out after the task: %s", exc)

    threading.Thread(target=work, daemon=True, name="agent-sign-out").start()


def noted_press(seen: dict[str, Any], turn: str) -> None:
    """From a press picture of the agent's browser helpers."""
    if seen.get("password"):
        note(str(seen.get("url") or ""), "agent", turn)
