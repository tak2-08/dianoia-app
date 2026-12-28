"""Settings of one chat, chosen with the session button beside the message box (Agent Center plugin).

They only ever narrow what the agent's profile allows: fewer websites, more blocked folders, more questions, and files
in the sandbox that disappear by themselves. A chat that was shortened, branched or handed to a subagent keeps them:
the settings are looked up along ``parent_session_id``.
Kept in ``<main home>/session_settings.json``: {session id: {temp, temp_hours, net, domains, blocked, ask, ts}}.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import threading
import time
from pathlib import Path
from typing import Any, Optional

logger = logging.getLogger(__name__)

NET = ("list", "none")
HOURS = (1 / 6, 24 * 30)  # ten minutes to thirty days
DEFAULT_HOURS = 24
KEEP = 500
_lock = threading.Lock()
_parents: dict[str, Optional[str]] = {}
_CLOSED = {"net": "none", "domains": [], "blocked": [], "ask": True, "temp": None, "temp_hours": None}


def _path() -> Path:
    from hermes_constants import get_default_hermes_root

    return Path(get_default_hermes_root()) / "session_settings.json"


def _load() -> dict[str, dict]:
    path = _path()
    if not path.exists():
        return {}
    rows = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(rows, dict):
        raise ValueError("session settings are not a mapping")
    return rows


def clean(raw: dict) -> dict:
    """The fields as stored. ValueError names what is wrong with them."""
    from agent.net_policy import clean_domains

    out: dict[str, Any] = {}
    if raw.get("temp") is not None:
        out["temp"] = bool(raw["temp"])
    if raw.get("temp_hours") is not None:
        hours = float(raw["temp_hours"])
        if not HOURS[0] <= hours <= HOURS[1]:
            raise ValueError("Temporary files can be kept from 10 minutes to 30 days.")
        out["temp_hours"] = hours
    if raw.get("net") is not None:
        if raw["net"] not in NET:
            raise ValueError("Unknown internet setting.")
        out["net"] = raw["net"]
    if raw.get("domains"):
        out["domains"] = clean_domains(raw["domains"])
    if raw.get("blocked"):
        folders = [os.path.realpath(os.path.expanduser(str(p))) for p in raw["blocked"][:50] if os.path.isabs(os.path.expanduser(str(p)))]
        out["blocked"] = list(dict.fromkeys(folders))
    if raw.get("ask"):
        out["ask"] = True
    return out


def save(session_id: str, raw: dict) -> dict:
    if not session_id or len(session_id) > 200:
        raise ValueError("Which chat?")
    chosen = clean(raw)
    with _lock:
        rows = _load()
        rows.pop(session_id, None)
        # Kept even when empty: a branch that was set back to "as the profile" must not fall through to its parent.
        rows[session_id] = {**chosen, "ts": time.time()}
        rows = dict(sorted(rows.items(), key=lambda kv: kv[1].get("ts", 0))[-KEEP:])
        path = _path()
        fresh = path.with_suffix(".new")
        fresh.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
        os.replace(fresh, path)
    return chosen


def _parent(session_id: str) -> Optional[str]:
    if session_id not in _parents:
        from hermes_state import SessionDB

        db = SessionDB(read_only=True)
        try:
            row = db.get_session(session_id)
        finally:
            db.close()
        if row is None:
            return None  # not written yet: asked again next time
        if len(_parents) > 2000:
            _parents.clear()
        _parents[session_id] = row.get("parent_session_id") or None
    return _parents[session_id]


def owner_of(session_id: str) -> tuple[str, dict]:
    """(the chat whose settings count here, those settings); ("", {}) when none were chosen."""
    rows = _load()
    if not rows:
        return "", {}
    seen, now = set(), session_id
    while now and now not in seen and len(seen) < 30:
        if now in rows:
            return now, rows[now]
        seen.add(now)
        try:
            now = _parent(now) or ""
        except Exception:
            logger.debug("session settings: lineage of %s unreadable", now, exc_info=True)
            break
    return "", {}


def current_id() -> str:
    try:
        from gateway.session_context import get_session_env

        return get_session_env("HERMES_SESSION_ID", "") or ""
    except Exception:
        return ""


def current() -> dict:
    """The settings of the chat this tool call belongs to. Unreadable settings count as the strictest ones."""
    session_id = current_id()
    if not session_id:
        return {}
    try:
        return owner_of(session_id)[1]
    except (OSError, ValueError):
        logger.warning("session settings unreadable: the strictest are used", exc_info=True)
        return dict(_CLOSED)


# ── What the sandbox needs to know ───────────────────────────────────────────────────────────────────────

def temp_default() -> dict:
    """``sandbox.temp`` in the main config: whether every chat uses temporary files, and for how long."""
    from hermes_cli.config_store import ConfigLayer
    from tools.sandbox import place

    raw = (place._store().read(ConfigLayer.RAW, readonly=True).get("sandbox") or {}).get("temp") or {}
    try:
        hours = min(HOURS[1], max(HOURS[0], float(raw.get("hours") or DEFAULT_HOURS)))
    except (TypeError, ValueError):
        hours = DEFAULT_HOURS
    return {"on": bool(raw.get("on")), "hours": hours}


def room_id(session_id: str) -> str:
    return hashlib.sha256(session_id.encode("utf-8")).hexdigest()[:12]


def room(session_id: Optional[str] = None) -> Optional[dict]:
    """The separate place in the sandbox this chat works in (linux/bridge.py), or None for the ordinary one."""
    session_id = session_id if session_id is not None else current_id()
    if not session_id:
        return None
    try:
        owner, chosen = owner_of(session_id)
    except (OSError, ValueError):
        owner, chosen = "", dict(_CLOSED)
    default = temp_default()
    temp = default["on"] if chosen.get("temp") is None else chosen["temp"]
    net = bool(chosen.get("net"))
    if not temp and not net:
        return None
    # Without settings of its own a chat is known by its root, so shortening it does not start an empty place.
    return {"id": room_id(owner or root_of(session_id)), "temp": temp, "hours": chosen.get("temp_hours") or default["hours"], "net": net}


def root_of(session_id: str) -> str:
    now, seen = session_id, {session_id}
    while len(seen) < 30:
        try:
            up = _parent(now)
        except Exception:
            break
        if not up or up in seen:
            break
        seen.add(up)
        now = up
    return now


def net_rules() -> dict:
    """The chat's own website rules for the sandbox proxy, on top of the machine's."""
    from agent import net_policy

    chosen = current()
    return net_policy.effective(net_policy.read({"mode": chosen.get("net") or "all", "domains": chosen.get("domains") or []}), packages=True)
