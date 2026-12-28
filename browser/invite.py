"""hermes-local: the user invites the agent into one tab of the user's own browser, for one task.

The agent's browser and the user's are separate (``space_browser``). An invitation is made in the app for a tab, carries
a short code that goes into the chat message, binds to the turn whose message has that code, and ends with that turn or
when the user takes it back. While it holds, that turn's browser commands run in the user's browser, on that tab.
"""

from __future__ import annotations

import contextlib
import json
import secrets
import threading
import time
from contextvars import ContextVar
from pathlib import Path
from typing import Optional

from hermes_constants import get_hermes_home

TTL_S = 1800
_lock = threading.Lock()
_away: ContextVar[bool] = ContextVar("hermes_invite_away", default=False)


@contextlib.contextmanager
def stay_in_own_browser():
    """For helpers that open pages of their own (search): an invitation is for the user's tab, not for these."""
    token = _away.set(True)
    try:
        yield
    finally:
        _away.reset(token)


def _file() -> Path:
    return get_hermes_home() / "cache" / "browser_invite.json"


def current() -> Optional[dict]:
    """{target, code, turn, at}, or None."""
    try:
        row = json.loads(_file().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return row if isinstance(row, dict) and time.time() - float(row.get("at") or 0) < TTL_S else None


def _write(row: Optional[dict]) -> None:
    path = _file()
    if row is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(row), encoding="utf-8")


def create(target_id: str) -> str:
    code = "#" + secrets.token_hex(3)
    with _lock:
        _write({"target": target_id, "code": code, "turn": "", "at": time.time(), "daemon": "hi-" + secrets.token_hex(8)})
    return code


def end() -> None:
    with _lock:
        _write(None)
    for turn_id in list(_daemons):
        _disconnect(turn_id)


def turn_started(turn_id: str, message: str) -> None:
    with _lock:
        row = current()
        if row and not row["turn"] and row["code"] in message:
            _write({**row, "turn": turn_id, "at": time.time()})


_daemons: dict[str, str] = {}  # turn id -> the harness connection to the user's browser


def used(env: dict) -> None:
    from browser import presence
    from tools.browser_harness_dirs import daemon_identity

    _daemons[presence.turn_key()] = daemon_identity(env)


def turn_ended(turn_id: str) -> None:
    with _lock:
        row = current()
        if row and row["turn"] == turn_id:
            _write(None)
    _disconnect(turn_id)


def _disconnect(turn_id: str) -> None:
    if daemon := _daemons.pop(turn_id, None):
        from tools.browser_use_cli import stop_driven_daemons

        with contextlib.suppress(Exception):
            stop_driven_daemons([daemon])


def for_turn(turn_id: str) -> Optional[dict]:
    """The invitation this turn holds; None for every other turn."""
    row = None if _away.get() else current()
    return row if row and turn_id and row["turn"] == turn_id else None
