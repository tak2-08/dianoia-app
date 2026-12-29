"""hermes-local: is the agent on a screen right now, on which one, and who is driving it?

The app shows its control pill only while this says yes. A surface (the shared browser, the sandbox, one of the user's
windows) counts from the moment a tool of a running turn acts on it until that turn ends. Open tabs, a page that
changes by itself or the user browsing on their own never count.

One small file under HERMES_HOME, because the process that runs the agent and the one that answers the app may differ.
"""

from __future__ import annotations

import contextlib
import json
import os
import threading
import time
from contextvars import ContextVar
from pathlib import Path
from typing import Any, Iterator, Optional

from hermes_constants import get_hermes_home

SURFACES = {"browser", "sandbox", "user"}
_IDLE_LIMIT_S = 900  # a turn that ended without telling (killed process) stops counting after this
_lock = threading.Lock()
_turn: ContextVar[str] = ContextVar("hermes_presence_turn", default="")
_browsing: ContextVar[bool] = ContextVar("hermes_turn_wants_browser", default=False)
_quiet: ContextVar[bool] = ContextVar("hermes_presence_quiet", default=False)


def _file() -> Path:
    return get_hermes_home() / "cache" / "agent_presence.json"


def _load() -> dict[str, dict]:
    try:
        data = json.loads(_file().read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(data: dict) -> None:
    path = _file()
    temp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}")
    with contextlib.suppress(OSError):
        path.parent.mkdir(parents=True, exist_ok=True)
        temp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        for _ in range(5):
            try:
                os.replace(temp, path)
                return
            except PermissionError:  # Windows: a reader has it open this instant
                time.sleep(0.01)
        temp.unlink(missing_ok=True)


@contextlib.contextmanager
def turn(turn_id: str, message: Any = "") -> Iterator[None]:
    """Around one agent turn: whatever surface it used is given up when it ends, however it ends."""
    from tools.web_escalation import ASKS_FOR_BROWSING

    token = _turn.set(turn_id)
    with contextlib.suppress(Exception):
        from browser import invite

        invite.turn_started(turn_id, str(message or "")[:20000])
    asked = _browsing.set(bool(ASKS_FOR_BROWSING.search(str(message or "")[:4000])))
    try:
        yield
    finally:
        _turn.reset(token)
        _browsing.reset(asked)
        with contextlib.suppress(Exception):
            _forget(turn_id)
        with contextlib.suppress(Exception):
            from browser import agent_logins

            agent_logins.after_turn(turn_id)
        with contextlib.suppress(Exception):
            from browser import invite

            invite.turn_ended(turn_id)


def wants_browser() -> bool:
    """The user's message for this turn asked for browsing."""
    return _browsing.get()


def turn_key() -> str:
    """The running turn on this thread; "" outside one."""
    return _turn.get()


def _forget(turn_id: str) -> None:
    with _lock:
        data = _load()
        if data.pop(turn_id, None) is not None:
            _save(data)


@contextlib.contextmanager
def quietly() -> Iterator[None]:
    """Around a plain web search done in the agent's browser: the chat says so in a line, no screen opens for it."""
    token = _quiet.set(True)
    try:
        yield
    finally:
        _quiet.reset(token)


@contextlib.contextmanager
def using(surface: str, step: str = "", task: str = "") -> Iterator[None]:
    """Around one tool call that sees or operates ``surface``."""
    if _quiet.get():
        yield
        return
    key = _turn.get() or f"task:{task or 'default'}"
    _update(key, surface=surface, step=step[:160], task=task, busy=True)
    try:
        yield
    finally:
        _update(key, busy=False)


def ask(message: str, surface: str = "browser", task: str = "") -> str:
    """The agent needs the user on this surface. Returns the key to clear it with."""
    key = _turn.get() or f"task:{task or 'default'}"
    _update(key, surface=surface, need=message[:300], reply="", busy=True, task=task)
    return key


def clear_ask(key: str) -> None:
    _update(key, need="", busy=False)


def reply(answer: str) -> None:
    """The user answered (handed the screen back): every waiting request ends with ``answer``."""
    for key in [k for k, v in _load().items() if v.get("need")]:
        _update(key, need="", reply=answer)


def answer(key: str) -> Optional[str]:
    """What the user answered to ``ask``; "" while still waiting, None when the turn is over."""
    row = _load().get(key)
    if row is None:
        return None
    return "" if row.get("need") else str(row.get("reply") or "done")


def _update(key: str, **change: Any) -> None:
    with contextlib.suppress(Exception), _lock:
        data = _load()
        now = time.time()
        for other in [k for k, v in data.items() if now - float(v.get("at") or 0) > _IDLE_LIMIT_S]:
            data.pop(other)
        row = data.get(key)
        if row is None:
            if "surface" not in change:  # the turn already ended
                return
            row = {"since": now, "pid": os.getpid(), "in_turn": not key.startswith("task:")}
        data[key] = {**row, **change, "at": now}
        _save(data)


def current() -> Optional[dict]:
    """The agent's place on a screen: {key, surface, step, busy, need, since, at, task}; None when it is on none."""
    import psutil

    now, best = time.time(), None
    for key, row in _load().items():
        age = now - float(row.get("at") or 0)
        # Outside a turn (a bare tool call) there is no end to wait for: it counts while it runs and just after.
        limit = _IDLE_LIMIT_S if row.get("in_turn") or row.get("busy") else 5
        if row.get("surface") not in SURFACES or age > limit or not psutil.pid_exists(int(row.get("pid") or 0)):
            continue
        if best is None or (bool(row.get("need")), row["at"]) > (bool(best.get("need")), best["at"]):
            best = {**row, "key": key}
    return best
