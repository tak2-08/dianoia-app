"""A person is driving the agent's screen from the desktop Agent Center: the agent's tools wait (``wait_turn``).

The viewer renews the hold while it is open and taking over; a closed or crashed viewer lets it lapse after
``_TTL_S`` seconds, so the agent is never locked out by a forgotten hold. State is one small file under the
profile's HERMES_HOME, so the dashboard process and the agent process (which may differ) see the same answer.
"""

from __future__ import annotations

import contextlib
import json
import os
import time
import uuid
from pathlib import Path
from typing import Any, Optional

from hermes_constants import get_hermes_home

_TTL_S = 75.0  # a window in the background may renew only once a minute
WAIT_S = 1800
HELD_MESSAGE = (
    "The user took over this screen and has kept it for a long time. Do not retry and do not work around it: stop here, "
    "say what is left to do, and go on when they ask you to."
)
RETURNED_MESSAGE = (
    "The user took over for a moment and has just handed the screen back. This step was NOT run, because the page may have "
    "changed. Look at the screen again, then go on with the task."
)
TOUCHED_MESSAGE = (
    "The user is working on this screen together with you and just did something on it ({acts}). This step was NOT run, "
    "because the page may have changed. Look at the screen again, take what they did as intended (do not undo it), then go on."
)


def _file() -> Path:
    return get_hermes_home() / "browser-human-hold"


def renew() -> None:
    path = _file()
    path.write_text(str(time.time()), encoding="utf-8")


def release() -> None:
    try:
        _file().unlink()
    except FileNotFoundError:
        pass


def active() -> bool:
    try:
        return time.time() - _file().stat().st_mtime < _TTL_S
    except OSError:
        return False


# ── Working together: the user acts on the agent's screen without taking it over ─────────────────────────────

QUIET_S = 2.5  # after the user's last click or key, the agent goes on


def _touch_file() -> Path:
    return get_hermes_home() / "cache" / "browser-human-touch.json"


# Working together is opt-in: a setting allows it, and a button turns it on for the running turn only. Without
# both, the user's clicks on the agent's screen go nowhere (take over, hand back and notes always work).


def together_allowed() -> bool:
    try:
        from hermes_cli.config import load_config_readonly

        return (load_config_readonly().get("browser") or {}).get("work_together") is True
    except Exception:
        return False


def _together_file() -> Path:
    return get_hermes_home() / "cache" / "browser-together"


def together_on() -> bool:
    from browser import presence

    row = presence.current()
    if not row or not together_allowed():
        return False
    try:
        return _together_file().read_text(encoding="utf-8") == row["key"]
    except OSError:
        return False


def set_together(on: bool) -> bool:
    from browser import presence

    row = presence.current()
    if on and row and together_allowed():
        _together_file().parent.mkdir(parents=True, exist_ok=True)
        _together_file().write_text(row["key"], encoding="utf-8")
    else:
        with contextlib.suppress(OSError):
            _together_file().unlink()
    return together_on()


def touch(acts: list[str]) -> None:
    """The user clicked or typed on the screen the agent is on: it pauses for a moment, then looks again."""
    from browser import presence

    row = presence.current()
    if not row or not acts:
        return
    old = _touched(row["key"]) or {"acts": []}
    acts = list(dict.fromkeys([*old["acts"], *acts]))[-8:]
    path = _touch_file()
    with contextlib.suppress(OSError):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"key": row["key"], "surface": row["surface"], "acts": acts, "at": time.time()}), encoding="utf-8")


def _touched(key: str = "") -> Optional[dict]:
    try:
        row = json.loads(_touch_file().read_text(encoding="utf-8"))
        return row if isinstance(row, dict) and (not key or row.get("key") == key) else None
    except (OSError, ValueError):
        return None


def touching() -> bool:
    """The user is acting on the agent's screen right now."""
    row = _touched()
    return bool(row) and time.time() - float(row["at"]) < QUIET_S


def leave_note(text: str) -> bool:
    """Words for the agent that is on a screen now; it reads them after its current step. False when none is."""
    from browser import presence

    row = presence.current()
    text = text.strip()[:4000]
    if not row or not text:
        return False
    folder = get_hermes_home() / "cache" / "agent_notes"
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{time.time_ns()}-{uuid.uuid4().hex[:8]}"
    temp = folder / f"{name}.tmp"
    temp.write_text(json.dumps({"key": row["key"], "text": text}, ensure_ascii=False), encoding="utf-8")
    os.replace(temp, folder / f"{name}.json")
    return True


def deliver_notes(agent: Any) -> None:
    """Hand the notes left for the running turn to the agent, the way words typed in the chat mid-turn reach it."""
    from browser import presence

    folder = get_hermes_home() / "cache" / "agent_notes"
    key = presence.turn_key()
    if not key or not folder.is_dir():
        return
    for path in sorted(folder.glob("*.json")):
        try:
            row = json.loads(path.read_text(encoding="utf-8"))
            if row.get("key") == key:
                path.unlink()
                agent.steer(str(row["text"]))
            elif time.time() - path.stat().st_mtime > 86400:
                path.unlink()
        except (OSError, ValueError, KeyError):
            continue


def wait_turn(surface: str, step: str = "", task: str = "") -> str:
    """Hold the agent here while the user drives or acts on its screen. "" when nobody did; else what to tell the agent
    instead of running its step, which was planned for a page the user may have changed since."""
    from browser import presence

    touched = _touched(presence.turn_key() or f"task:{task or 'default'}")
    if touched and touched.get("surface") != surface:
        touched = None
    if not active() and not touched:
        return ""
    from tools import work_trail
    from tools.context import is_interrupted

    end = time.monotonic() + WAIT_S
    held = False
    while time.monotonic() < end:
        with presence.using(surface, step, task):  # still on the screen: the app keeps offering "hand back"
            for _ in range(60):
                if is_interrupted():
                    return "Stopped by the user."
                if active():
                    held = True
                elif not touching():
                    acts = ", ".join((_touched() or {}).get("acts") or [])
                    with contextlib.suppress(OSError):
                        _touch_file().unlink()
                    work_trail.record("user", step="hold" if held else "touch", target=acts)
                    return RETURNED_MESSAGE if held else TOUCHED_MESSAGE.format(acts=acts or "acted")
                time.sleep(0.5)
    return HELD_MESSAGE
