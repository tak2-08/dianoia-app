"""Agent Center routes: watch / take over the agent's browser, approval rules, background activity, saved plans.

Local-only helpers for the desktop Agent Center page. They act on the profile's own HERMES_HOME and on browsers
Hermes itself launched on this machine (loopback DevTools endpoints only).
"""

from __future__ import annotations

import asyncio
import base64
import contextvars
import http.client
import json
import logging
import os
import re
import shutil
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Optional
from urllib.parse import quote, urlsplit

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from hermes_cli.web_routers._common import _config_profile_scope, client_error, config_scoped_to_thread, scoped_to_thread
from hermes_constants import get_hermes_home

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/local/center", tags=["local-agent-center"])

_LOOPBACK = {"127.0.0.1", "localhost", "::1", "[::1]"}


# ── Running a screen action ──────────────────────────────────────────────────────────────────────────────
# Its own threads and no process-wide lock: a slow page or a starting sandbox never holds up the rest of the app.
# Watching (which waits for the next picture) has separate threads from acting, so input is never queued behind it.

_ACT = ThreadPoolExecutor(12, thread_name_prefix="center-act")
_WATCH = ThreadPoolExecutor(12, thread_name_prefix="center-watch")
_TERMINAL = ThreadPoolExecutor(8, thread_name_prefix="center-terminal")
_STATUS = {
    "tab_gone": 404, "browser_down": 503, "page_busy": 503, "page_refused": 422, "not_installed": 409, "low_memory": 503,
    "not_allowed": 409, "sandbox_down": 503, "sandbox_busy": 503, "sandbox_refused": 422, "take_over": 409, "not_running": 409,
    "bad_place": 422,
}


def _problem(status: int, message: str, code: str) -> JSONResponse:
    return JSONResponse({"detail": client_error(message), "code": code}, status_code=status)


class _Refused(Exception):
    def __init__(self, message: str, code: str):
        super().__init__(message)
        self.code = code


def _scoped(profile: Optional[str], fn: Callable[[], Any]) -> Any:
    with _config_profile_scope(profile):
        return fn()


async def _run_screen(fn: Callable[[], Any], pool: ThreadPoolExecutor = _ACT) -> Any:
    """Run ``fn`` off the event loop. Whatever goes wrong with a page, the browser or the sandbox comes back as an
    answer the app can explain (a sentence and a ``code``), never as a bare 500."""

    def scoped() -> Any:
        with _config_profile_scope(None):
            return fn()

    try:
        return await asyncio.get_running_loop().run_in_executor(pool, contextvars.copy_context().run, scoped)
    except HTTPException:
        raise
    except ValueError as exc:
        return _problem(400, str(exc), "bad_request")
    except Exception as exc:
        code = getattr(exc, "code", None)
        if isinstance(code, str) and code in _STATUS:
            return _problem(_STATUS[code], str(exc), code)
        if isinstance(exc, (OSError, TimeoutError, http.client.HTTPException, subprocess.SubprocessError)):
            logger.info("screen action failed: %s: %s", type(exc).__name__, exc)
            return _problem(503, f"It did not answer ({type(exc).__name__}). Try again.", "unavailable")
        logger.exception("screen action failed")
        return _problem(503, f"Something went wrong: {type(exc).__name__}: {exc}", "unavailable")


def _need_hold(what: str = "Take over first; the agent is still driving.") -> None:
    from browser import human_hold

    if not human_hold.active():
        raise _Refused(what, "take_over")
    human_hold.renew()


_ACTS = {"down": "clicked", "click": "clicked", "key": "typed", "text": "typed", "back": "went back", "forward": "went forward",
         "reload": "reloaded the page", "navigate": "opened another address"}


def _act_beside_agent(kinds: list[str]) -> bool:
    """The user's input on the screen the agent is on. After taking over it is simply theirs. Otherwise it is refused,
    unless the user turned working together on: then clicks and keys make the agent pause and look again. False when
    there is nothing to pass on (a bare mouse move)."""
    from browser import human_hold

    if human_hold.active():
        human_hold.renew()
        return True
    if not human_hold.together_on():
        raise _Refused("Take over first; the agent is still driving.", "take_over")
    human_hold.touch([_ACTS[k] for k in kinds if k in _ACTS])
    return any(k != "move" for k in kinds)


# ── Who is driving ───────────────────────────────────────────────────────────────────────────────────────

def _presence() -> dict:
    from browser import human_hold, presence

    row = presence.current()
    held = human_hold.active()
    if held and row is None:  # the agent left while the user was driving: there is nothing left to hold back
        human_hold.release()
        held = False
    return {"agent": {k: row.get(k) for k in ("surface", "step", "busy", "need", "since", "task")} if row else None, "held": held,
            "together": bool(row) and not held and human_hold.together_on(),
            "together_allowed": human_hold.together_allowed()}


@router.get("/live")
async def live():
    """The control pill and the work panel. ``agent`` is null unless a running turn is on a screen."""

    def _run():
        state = _presence()
        agent = state["agent"]
        tab = None
        if agent and agent["surface"] == "browser":
            with suppress(OSError):
                # The chat that is working comes first; another chat's page may well be the newer or the first one.
                pages = [(s["busy"], t["changed"], t) for s in _spaces() if s["kind"] == "agent" for t in s["tabs"]]
                tab = max(pages, key=lambda p: p[:2], default=(0, 0, None))[2]
        recent = _desktop_activity(1)
        return {**state, "tab": tab, "last": recent[0] if recent else None}

    return await _run_screen(_run)


class Hold(BaseModel):
    hold: bool
    answer: str = ""  # with hold=false, what to tell an agent that asked for help: "done" or "declined"
    note: str = ""  # with hold=false, words for the agent


@router.post("/browser/hold")
async def browser_hold(body: Hold):
    def _run():
        from browser import human_hold, presence

        if body.hold:
            human_hold.renew()
        else:
            human_hold.leave_note(body.note)  # before letting go, so the agent reads it with its next look
            human_hold.release()
            presence.reply("declined" if body.answer == "declined" else "done")
        return {"held": human_hold.active()}

    return await _run_screen(_run)


class Together(BaseModel):
    on: bool


@router.post("/browser/together")
async def browser_together(body: Together):
    """Work on the agent's screen with it, for the running turn."""

    def _run():
        from browser import human_hold

        if body.on and not human_hold.together_allowed():
            raise _Refused("Turn on working together in Agent Center > Permissions first.", "not_allowed")
        return {"together": human_hold.set_together(body.on)}

    return await _run_screen(_run)


@router.get("/together-setting")
async def together_setting():
    def _run():
        from browser import human_hold

        return {"allowed": human_hold.together_allowed()}

    return await _run_screen(_run)


@router.put("/together-setting")
async def together_setting_save(body: Together):
    def _run():
        from browser import human_hold
        from hermes_cli.config import load_config, save_config

        config = load_config()
        config.setdefault("browser", {})["work_together"] = body.on
        save_config(config)
        if not body.on:
            human_hold.set_together(False)
        return {"allowed": body.on}

    return await _run_screen(_run)


class Note(BaseModel):
    text: str


@router.post("/note")
async def note(body: Note):
    """Words for the agent while it works on a screen, without stopping it."""

    def _run():
        from browser import human_hold

        if not human_hold.leave_note(body.text):
            raise _Refused("The agent has already finished. Write to it in the chat.", "not_running")
        return {"ok": True}

    return await _run_screen(_run)


# ── Browser: spaces, tabs, live view, input ──────────────────────────────────────────────────────────────

_CHANGED: dict[str, tuple[str, float]] = {}  # tab id -> (url, when it last changed)
_LAST_TASK = {"id": "agent"}


def _http_base(url: str) -> Optional[str]:
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return None
    if not parts.hostname or parts.hostname not in _LOOPBACK or not port:
        return None
    host = f"[{parts.hostname}]" if ":" in parts.hostname else parts.hostname
    return f"http://{host}:{port}"


def _endpoints() -> list[str]:
    """DevTools addresses of the running browsers this process launched or attached to (loopback only)."""
    found: dict[str, None] = {}
    with suppress(Exception):
        from browser import launcher

        for key, item in list(launcher._browsers.items()):
            address = _http_base(getattr(item, "http_url", "") or getattr(item, "cdp_url", ""))
            if address and launcher.get_browser(key) is not None:
                found[address] = None
    # A browser you started yourself with --remote-debugging-port can be listed too (loopback only).
    for item in os.environ.get("HERMES_WORKBENCH_CDP", "").split(","):
        if address := _http_base(item.strip()):
            found[address] = None
    return list(found)


def _resolve_tab(tab: str) -> tuple[str, str]:
    from browser.space_browser import BrowserGone

    base, _, target_id = tab.partition("|")
    if not re.fullmatch(r"[A-Za-z0-9\-]{8,64}", target_id) or base not in _endpoints():
        raise BrowserGone("That tab is closed.")
    return base, target_id


def _tabs() -> list[dict]:
    from browser import space_browser

    rows, now = [], time.time()
    for base in _endpoints():
        try:
            targets = space_browser.targets(base)
        except OSError:
            continue
        for t in targets:
            tab_id = f"{base}|{t['id']}"
            if (seen := _CHANGED.get(tab_id)) is None or seen[0] != t["url"]:
                _CHANGED[tab_id] = (t["url"], now)
            rows.append({"id": tab_id, "title": t["title"].removeprefix("🐴 "), "url": t["url"], "changed": _CHANGED[tab_id][1]})
    for gone in _CHANGED.keys() - {r["id"] for r in rows}:
        _CHANGED.pop(gone, None)
    return rows


def _owners() -> dict[str, str]:
    """target id -> the task (chat) whose tab it is."""
    with suppress(Exception):
        from browser.session import owner_task_id
        from browser.session_lifecycle import _session_targets

        return {tid: owner_task_id(key) for key, tids in list(_session_targets.items()) for tid in list(tids)}
    return {}


def _driving_task() -> str:
    """Tabs the harness opened by itself are not attributed: they belong to the chat that used the browser last."""
    with suppress(Exception):
        from browser import session

        live = [session.owner_task_id(key) for key in list(session._active_sessions)]
        if live:
            _LAST_TASK["id"] = live[-1]
    return _LAST_TASK["id"]


def _task_title(task_id: str) -> str:
    try:
        from hermes_cli.gateway_session_store import session_store

        row = session_store().get_session(task_id) or {}
        return str(row.get("title") or "").strip()
    except Exception:
        return ""


def _spaces() -> list[dict]:
    from browser import presence, space_browser

    owners, driving, agent = _owners(), _driving_task(), presence.current()
    spaces: dict[str, dict] = {"me": {"id": "me", "kind": "user", "title": "", "tabs": []}}
    for tab in _tabs():
        target_id = tab["id"].partition("|")[2]
        if space_browser.is_users(tab["id"].partition("|")[0]):
            spaces["me"]["tabs"].append(tab)
            continue
        if target_id not in owners and tab["url"] in {"", "about:blank", "chrome://newtab/"}:
            continue  # the empty page every browser starts with
        task = owners.get(target_id) or driving
        if task not in spaces:
            spaces[task] = {"id": task, "kind": "agent", "title": _task_title(task) if task != "agent" else "", "tabs": []}
        spaces[task]["tabs"].append(tab)
    rows = list(spaces.values())
    busy = agent if agent and agent.get("surface") == "browser" else None
    only = sum(r["kind"] == "agent" for r in rows) == 1
    for row in rows:
        row["busy"] = bool(busy) and row["kind"] == "agent" and (only or busy.get("task") == row["id"])
    return rows


class TabRef(BaseModel):
    tab: str


class NewTab(BaseModel):
    url: str = "about:blank"


class Events(TabRef):
    events: list[dict]


@router.get("/browser/spaces")
async def browser_spaces():
    """Your tabs and each agent task's tabs in the one shared browser. Looking never starts the browser."""

    def _run():
        from browser import space_browser

        rows = _spaces()
        running = space_browser.base("user") is not None
        if running:
            space_browser.remember_tabs([t["url"] for t in rows[0]["tabs"] if t["url"].startswith("http")])
        return {"running": running, "saved": 0 if running else len(space_browser._saved_tabs()), "spaces": rows, **_presence()}

    return await _run_screen(_run)


@router.post("/browser/start")
async def browser_start():
    """Start the browser with the tabs that were open last time."""

    def _run():
        from browser import space_browser

        space_browser.ensure("user")
        return {"ok": True}

    return await _run_screen(_run)


@router.get("/browser/frame")
async def browser_frame(tab: str, seen: int = 0, wait: float = 10, width: int = 0, height: int = 0, scale: float = 1):
    """The next picture of a tab: answers when the page changes, or after ``wait`` seconds without one."""

    def _run():
        from browser import space_browser

        base, target_id = _resolve_tab(tab)
        link = space_browser.tab_link(base, target_id)
        mine = space_browser.is_users(base)
        if mine and width and height:
            link.resize(width, height, scale)
        seq, frame = link.next_frame(seen, max(0.0, min(wait, 20.0)))
        notice, link.notice = link.notice, ""
        return {"seq": seq, "image": "data:image/jpeg;base64," + frame["data"] if frame else None,
                "width": frame["width"] if frame else 0, "height": frame["height"] if frame else 0,
                "url": link.url, "title": link.title.removeprefix("🐴 "), "loading": link.loading, "notice": notice, "mine": mine}

    return await _run_screen(_run, _WATCH)


@router.post("/browser/events")
async def browser_events(body: Events):
    """The user's mouse and keyboard, in order. Free on the user's own tabs; on an agent's tab they work beside it, or alone after taking over."""

    def _run():
        from browser import space_browser

        base, target_id = _resolve_tab(body.tab)
        if not space_browser.is_users(base) and (_presence()["agent"] or {}).get("surface") == "browser":
            if not _act_beside_agent(["down" if e.get("kind") == "move" and e.get("pressed") else str(e.get("kind")) for e in body.events]):
                return {"ok": True}
        link = space_browser.tab_link(base, target_id)
        from browser import teach

        watched = space_browser.is_users(base)
        out: dict[str, Any] = {"ok": True}
        for event in body.events[:200]:
            if watched:
                teach.before(link, [event])  # only writes while the user is recording for a skill
            out.update(space_browser.send_input(link, event) or {})
        return out

    return await _run_screen(_run)


def _address(text: str) -> str:
    """What was typed in the address bar: an address, or words to search for."""
    text = text.strip() or "about:blank"
    if re.match(r"^(https?://|about:blank$)", text):
        return text
    if " " not in text and re.match(r"^(localhost|\d+\.\d+\.\d+\.\d+)(:\d+)?(/|$)", text):
        return "http://" + text
    if " " not in text and re.match(r"^[^/?#]+\.[^\d\W][\w\-]+(:\d+)?([/?#]|$)", text):
        return "https://" + text
    from hermes_cli.config import load_config_readonly

    engine = str((load_config_readonly().get("browser") or {}).get("search_url") or "https://search.naver.com/search.naver?query={}")
    return engine.replace("{}", quote(text))


@router.post("/browser/new")
async def browser_new(body: NewTab):
    def _run():
        from browser import space_browser

        target_id = space_browser.open_tab(_address(body.url))
        return {"tab": f"{space_browser.base('user')}|{target_id}"}

    return await _run_screen(_run)


@router.post("/browser/go")
async def browser_go(tab: str, body: NewTab):
    """The address bar of an open tab."""

    def _run():
        from browser import space_browser

        base, target_id = _resolve_tab(tab)
        if not space_browser.is_users(base) and (_presence()["agent"] or {}).get("surface") == "browser":
            _act_beside_agent(["navigate"])
        link = space_browser.tab_link(base, target_id)
        event = {"kind": "navigate", "url": _address(body.url)}
        if space_browser.is_users(base):
            from browser import teach

            teach.before(link, [event])
        return {"ok": True, **(space_browser.send_input(link, event) or {})}

    return await _run_screen(_run)


@router.post("/browser/close")
async def browser_close(body: TabRef):
    def _run():
        from browser import space_browser

        base, target_id = _resolve_tab(body.tab)
        if not space_browser.is_users(base) and (_presence()["agent"] or {}).get("surface") == "browser":
            _need_hold("Take over first to close the agent's tab.")
        space_browser.http_json(f"{base}/json/close/{target_id}")
        return {"ok": True}

    return await _run_screen(_run)


@router.post("/browser/keep")
async def browser_keep(body: TabRef):
    """Open the page of an agent's tab in the user's browser. Only the address goes over, no sign-in."""

    def _run():
        from browser import space_browser

        base, target_id = _resolve_tab(body.tab)
        url = next((t["url"] for t in space_browser.targets(base) if t["id"] == target_id), "")
        if not url.startswith(("http://", "https://")):
            raise _Refused("This page cannot be opened there.", "empty")
        space_browser.open_tab(url)
        return {"ok": True}

    return await _run_screen(_run)


# ── Safety: approval rules, the work area, remembered permissions ────────────────────────────────────────

_MODES = {"manual", "smart", "off"}
_UNATTENDED = {"deny", "approve"}
_KEEP_BACKUPS = 5


class Safety(BaseModel):
    """Every field is optional: a call changes only what it names."""

    mode: Optional[str] = None
    cron_mode: Optional[str] = None
    deny: Optional[list[str]] = None
    smart_policy: Optional[str] = None
    workspace_enabled: Optional[bool] = None
    extra_roots: Optional[list[str]] = None
    blocked_roots: Optional[list[str]] = None


def _clean_patterns(values: list[str]) -> list[str]:
    out = []
    for value in values[:100]:
        text = str(value).strip()
        if text and len(text) <= 200 and text not in out:
            out.append(text)
    return out


def _remembered(allowlist: list) -> list[dict]:
    from agent import workspace_guard

    rows = []
    for key in allowlist:
        key = str(key)
        if key.startswith(workspace_guard.APPROVAL_PREFIX):
            rows.append({"key": key, "kind": "folder", "label": key[len(workspace_guard.APPROVAL_PREFIX):]})
        else:
            rows.append({"key": key, "kind": "action", "label": key})
    return rows


def _safety_now() -> dict:
    from agent import workspace_guard
    from browser import downloads
    from hermes_cli.config import cfg_get, load_config_readonly

    config = load_config_readonly()
    enabled, extra = workspace_guard.settings()
    with suppress(OSError):
        workspace_guard.default_work_dir().mkdir(parents=True, exist_ok=True)
    return {
        "mode": str(cfg_get(config, "approvals", "mode", default="smart")),
        "cron_mode": str(cfg_get(config, "approvals", "cron_mode", default="deny")),
        "deny": [str(v) for v in cfg_get(config, "approvals", "deny", default=[]) or []],
        "smart_policy": str(cfg_get(config, "approvals", "smart_policy", default="") or ""),
        "workspace": {
            "enabled": enabled, "home": str(get_hermes_home()), "work_dir": str(workspace_guard.default_work_dir()),
            "extra_roots": extra,
            "blocked_roots": [str(v) for v in cfg_get(config, "workspace_guard", "blocked_roots", default=[]) or []],
        },
        "remembered": _remembered(list(config.get("command_allowlist") or [])),
        "browsing": {"dir": str(downloads.save_dir()), "default": str(downloads.default_dir()), "custom": bool(downloads.configured_dir())},
    }


def _backup_config() -> None:
    from hermes_cli.config import get_config_path

    path = get_config_path()
    if not path.is_file():
        return
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    shutil.copy2(path, path.with_name(f"{path.name}.bak_safety_{stamp}"))
    for old in sorted(path.parent.glob(f"{path.name}.bak_safety_*"))[:-_KEEP_BACKUPS]:
        old.unlink(missing_ok=True)


@router.get("/safety")
async def get_safety(profile: Optional[str] = None):
    return await config_scoped_to_thread(profile, _safety_now)


@router.put("/safety")
async def put_safety(body: Safety, profile: Optional[str] = None):
    def _run():
        from hermes_cli.config import load_config, save_config

        if body.mode is not None and body.mode not in _MODES:
            raise HTTPException(status_code=400, detail="Unknown mode.")
        if body.cron_mode is not None and body.cron_mode not in _UNATTENDED:
            raise HTTPException(status_code=400, detail="Unknown mode.")
        def folders(items: Optional[list[str]], kept: list[str]) -> Optional[list[str]]:
            """Real paths. One that is already in the list may have gone missing meanwhile (an unplugged drive)."""
            if items is None:
                return None
            found: list[str] = []
            for item in items[:50]:
                folder = Path(str(item)).expanduser()
                if str(item) not in kept and (not folder.is_absolute() or not folder.is_dir()):
                    raise HTTPException(status_code=400, detail=f"Not an existing folder: {item}")
                real = str(item) if str(item) in kept else str(folder.resolve())
                if real not in found:
                    found.append(real)
            return found

        now = _safety_now()["workspace"]
        extra, blocked = folders(body.extra_roots, now["extra_roots"]), folders(body.blocked_roots, now["blocked_roots"])
        if blocked:
            from agent.file_safety import _is_under

            homes = [str(get_hermes_home().resolve()), str(Path(now["work_dir"]).resolve())]
            if any(_is_under(home, item) for item in blocked for home in homes):
                raise HTTPException(status_code=400, detail="The agent's own folder cannot be blocked: it could not work any more.")
        _backup_config()
        config = load_config()
        approvals = config.setdefault("approvals", {})
        if body.mode is not None:
            approvals["mode"] = body.mode
        if body.cron_mode is not None:
            approvals["cron_mode"] = body.cron_mode
            approvals["unattended_mode"] = body.cron_mode
        if body.deny is not None:
            approvals["deny"] = _clean_patterns(body.deny)
        if body.smart_policy is not None:
            approvals["smart_policy"] = body.smart_policy.strip()[:4000]
        guard = config.setdefault("workspace_guard", {})
        if body.workspace_enabled is not None:
            guard["enabled"] = body.workspace_enabled
        if extra is not None:
            guard["extra_roots"] = extra
        if blocked is not None:
            guard["blocked_roots"] = blocked
        save_config(config)
        return _safety_now()

    return await scoped_to_thread(profile, _run)


# ── Internet: which websites the agent may use (agent/net_policy.py) ─────────────────────────────────────

class NetChoice(BaseModel):
    mode: str
    domains: list[str] = []
    plugins: bool = False
    packages: bool = True
    strict: bool = False


class Internet(BaseModel):
    browser: Optional[NetChoice] = None  # this profile's browser and web tools
    sandbox: Optional[NetChoice] = None  # the sandbox, one for every profile


def _internet_now() -> dict:
    from agent import net_policy

    control = _sandbox()
    chosen = control.net_choice()
    if control.settings()["internet"] is False:
        chosen["mode"] = "none"
    return {"browser": net_policy.browser_choice(), "sandbox": chosen, "plugins": net_policy.plugin_domains(),
            "packages": list(net_policy.PACKAGES), "denied": control.denied(time.time() - 86400)[:8] if control.installed() else []}


@router.get("/internet")
async def get_internet(profile: Optional[str] = None):
    return await config_scoped_to_thread(profile, _internet_now)


@router.put("/internet")
async def put_internet(body: Internet, profile: Optional[str] = None):
    def _run():
        from agent import net_policy
        from browser import site_guard, space_browser
        from hermes_cli.config import load_config, save_config

        def checked(choice: NetChoice) -> dict:
            if choice.mode not in net_policy.MODES:
                raise HTTPException(status_code=400, detail="Unknown internet setting.")
            try:
                return {**choice.model_dump(), "domains": net_policy.clean_domains(choice.domains)}
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc

        browser, sandbox = body.browser and checked(body.browser), body.sandbox and checked(body.sandbox)
        if browser:
            browser.pop("packages")
            _backup_config()
            config = load_config()
            config.setdefault("internet", {})["browser"] = browser
            save_config(config)
            if address := space_browser.base():
                try:
                    site_guard.apply(address)
                except OSError:  # it must not go on under the old rules: the next step starts it again with the new ones
                    logger.warning("allowed websites not confirmed, closing the agent's browser", exc_info=True)
                    space_browser.stop()
        if sandbox:
            control = _sandbox()
            sandbox.pop("strict")
            store = control.place._store()
            store.set_key("sandbox.net", sandbox)
            if sandbox["mode"] != "none" and control.settings()["internet"] is False:
                store.set_key("sandbox.internet", True)
            if control.installed():
                control.write_net()
        return _internet_now()

    return await scoped_to_thread(profile, _run)


# ── One chat's own settings (agent/session_settings.py) ──────────────────────────────────────────────────

class TempFiles(BaseModel):
    on: bool
    hours: float


class SessionChoice(BaseModel):
    temp: Optional[bool] = None
    temp_hours: Optional[float] = None
    net: Optional[str] = None
    domains: list[str] = []
    blocked: list[str] = []
    ask: bool = False


def _session_now(session: str) -> dict:
    from agent import session_settings

    owner, chosen = session_settings.owner_of(session) if session else ("", {})
    place = session_settings.room(session) if session else None
    known = _sandbox().peek("GET", "/rooms") if session and _sandbox().installed() else None
    room = next((r for r in (known or {}).get("rooms", []) if place and r["id"] == place["id"]), None)
    from agent import net_policy

    return {"own": {k: v for k, v in chosen.items() if k != "ts"}, "net_default": net_policy.browser_choice()["mode"], "default": session_settings.temp_default(), "from_parent": bool(owner) and owner != session,
            "room": {k: room[k] for k in ("id", "size", "expires", "temp")} if room else None}


@router.get("/session")
async def get_session_settings(session: str = "", profile: Optional[str] = None):
    return await config_scoped_to_thread(profile, lambda: _session_now(session))


@router.put("/session")
async def put_session_settings(body: SessionChoice, session: str, profile: Optional[str] = None):
    def _run():
        from agent import session_settings

        try:
            session_settings.save(session, body.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return _session_now(session)

    return await config_scoped_to_thread(profile, _run)


class RoomAction(BaseModel):
    do: str
    session: str = ""
    room: str = ""


@router.post("/session/files")
async def session_files_action(body: RoomAction, profile: Optional[str] = None):
    """Delete a chat's temporary files now, or keep them as ordinary files of the sandbox."""

    def _run():
        from agent import session_settings

        if body.do not in {"clear", "keep"}:
            raise ValueError("Unknown request.")
        room = body.room or (session_settings.room(body.session) or {}).get("id")
        if not room:
            raise ValueError("This chat has no temporary files.")
        return _sandbox().call("POST", "/room", {"do": body.do, "id": room}, timeout=120)

    return await _run_screen(lambda: _scoped(profile, _run))


@router.get("/sandbox/temp")
async def get_temp_files():
    """The default for every chat, and the chats that have temporary files now."""

    def _run():
        from agent import session_settings
        from hermes_state import SessionDB

        found = _sandbox().peek("GET", "/rooms") if _sandbox().installed() else None
        rows = [r for r in (found or {}).get("rooms", []) if r["temp"]]
        names: dict[str, str] = {}
        if rows:
            db = SessionDB(read_only=True)
            try:
                for item in db.list_sessions_rich(limit=300):
                    names[session_settings.room_id(str(item["id"]))] = str(item.get("title") or item.get("preview") or "")[:80]
            finally:
                db.close()
        return {**session_settings.temp_default(), "rooms": [{**r, "title": names.get(r["id"], "")} for r in rows], "known": found is not None}

    return await _run_screen(_run)


@router.put("/sandbox/temp")
async def put_temp_files(body: TempFiles):
    def _run():
        from agent import session_settings

        low, high = session_settings.HOURS
        if not low <= body.hours <= high:
            raise ValueError("Temporary files can be kept from 10 minutes to 30 days.")
        _sandbox().place._store().set_key("sandbox.temp", {"on": body.on, "hours": body.hours})
        return session_settings.temp_default()

    await _run_screen(_run)
    return await get_temp_files()


class Forget(BaseModel):
    key: str


@router.post("/safety/forget")
async def forget_permission(body: Forget, profile: Optional[str] = None):
    """Take back a remembered 'always allow' (a folder or an action type)."""

    def _run():
        from hermes_cli.config import load_config, save_config

        config = load_config()
        before = list(config.get("command_allowlist") or [])
        if body.key not in before:
            raise HTTPException(status_code=404, detail="That permission is not stored.")
        _backup_config()
        config["command_allowlist"] = [item for item in before if item != body.key]
        save_config(config)
        return _safety_now()

    return await scoped_to_thread(profile, _run)


@router.get("/browser/downloads")
async def browser_downloads():
    from browser import downloads

    def _run():
        folder = downloads.save_dir()
        rows = []
        for item in sorted(folder.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)[:100]:
            if item.is_file() and not item.name.startswith("."):
                stat = item.stat()
                rows.append({"name": item.name, "size": stat.st_size, "modified": stat.st_mtime})
        return {"dir": str(folder), "default": str(downloads.default_dir()), "custom": bool(downloads.configured_dir()),
                "files": rows}

    return await scoped_to_thread(None, _run)


class SaveDir(BaseModel):
    path: str = ""  # empty = back to the default folder


@router.put("/browser/save-dir")
async def set_browser_save_dir(body: SaveDir, profile: Optional[str] = None):
    """Choose where the agentic browser saves files (optional; the default is <home>/hermes_agentic_browsing)."""

    def _run():
        from browser import downloads
        from hermes_cli.config import load_config, save_config

        chosen = ""
        if body.path.strip():
            folder = Path(body.path.strip()).expanduser()
            if not folder.is_absolute():
                raise HTTPException(status_code=400, detail="Give a full folder path.")
            try:
                folder.mkdir(parents=True, exist_ok=True)
            except OSError as exc:
                raise HTTPException(status_code=400, detail=f"Cannot use that folder: {exc}") from exc
            chosen = str(folder.resolve())
        _backup_config()
        config = load_config()
        config.setdefault("agentic_browsing", {})["save_dir"] = chosen
        save_config(config)
        return {"dir": str(downloads.save_dir()), "default": str(downloads.default_dir()), "custom": bool(chosen)}

    return await scoped_to_thread(profile, _run)


# ── Background activity (scheduled / monitor jobs) ───────────────────────────────────────────────────────

@router.get("/activity")
async def activity(profile: Optional[str] = None):
    def _run():
        from cron.jobs import list_jobs
        from browser import human_hold

        rows = []
        for job in list_jobs(include_disabled=True):
            rows.append({
                "id": job.get("id"), "name": job.get("name") or job.get("id"), "enabled": bool(job.get("enabled", True)),
                "state": job.get("state"), "schedule": (job.get("schedule_display") or job.get("schedule") or ""),
                "next_run": job.get("next_run_at"), "last_run": job.get("last_run_at"),
                "last_status": job.get("last_status"), "last_error": job.get("last_error"),
            })
        return {"jobs": rows, "browser_held": human_hold.active()}

    return await config_scoped_to_thread(profile, _run)


class JobAction(BaseModel):
    id: str
    action: str


@router.post("/activity/job")
async def activity_job(body: JobAction, profile: Optional[str] = None):
    def _run():
        from cron.jobs import pause_job, resume_job

        if body.action == "pause":
            pause_job(body.id, "Paused from Agent Center")
        elif body.action == "resume":
            resume_job(body.id)
        else:
            raise HTTPException(status_code=400, detail="Unknown action.")
        return {"ok": True}

    return await scoped_to_thread(profile, _run)


# ── Saved plans (/plan writes them to <workspace>/.hermes/plans) ─────────────────────────────────────────

@router.get("/plans")
async def plans(path: str, profile: Optional[str] = None):
    from hermes_cli.web_routers.local_manage import _kit_root

    def _run():
        root = _kit_root(path)
        folder = root / ".hermes" / "plans"
        rows = []
        if folder.is_dir():
            for item in sorted(folder.glob("*.md"), key=lambda p: p.stat().st_mtime, reverse=True)[:50]:
                try:
                    text = item.read_text(encoding="utf-8-sig")
                except OSError:
                    continue
                title = next((line.lstrip("# ").strip() for line in text.splitlines() if line.strip()), item.stem)
                rows.append({"name": item.name, "title": title[:120], "modified": item.stat().st_mtime, "content": text[:60000]})
        return {"plans": rows}

    return await config_scoped_to_thread(profile, _run)


# ── Desktop: what the agent sees and does on this computer (agent-desktop + screen capture) ─────────────

def _desktop_windows() -> list[dict]:
    from tools.desktop_control_tool import find_agent_desktop

    binary = find_agent_desktop()
    if not binary:
        return []
    try:
        proc = subprocess.run([binary, "list-windows"], capture_output=True, text=True, encoding="utf-8",
                              errors="replace", timeout=8, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        rows = json.loads(proc.stdout or "{}").get("data") or []
    except Exception:
        return []
    out = []
    for w in rows:
        if not w.get("visible", True):
            continue
        out.append({
            "id": w.get("id"), "app": w.get("app_name") or "", "title": w.get("title") or "",
            "focused": bool(w.get("is_focused")), "minimized": bool(w.get("minimized")), "bounds": w.get("bounds") or {},
        })
    return out


def _desktop_activity(limit: int = 60) -> list[dict]:
    path = get_hermes_home() / "cache" / "desktop_activity.jsonl"
    try:
        lines = path.read_text(encoding="utf-8").splitlines()[-limit:]
    except OSError:
        return []
    rows = []
    for line in lines:
        with suppress(ValueError):
            rows.append(json.loads(line))
    return rows[::-1]


def _jpeg(image, max_width: int) -> tuple[str, int, int]:
    import io

    width, height = image.size
    if width > max_width:
        image = image.resize((max_width, max(1, int(height * max_width / width))))
    buffer = io.BytesIO()
    image.convert("RGB").save(buffer, format="JPEG", quality=60)
    return "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode("ascii"), width, height


def _user_target(windows: list[dict]) -> Optional[dict]:
    """The window on the USER's screen the agent last worked in (workspace=user), if any and recent."""
    for row in _desktop_activity(80):
        if row.get("workspace", "user") != "user" or time.time() - float(row.get("ts", 0)) > 600:
            continue
        wid, app = str(row.get("window_id") or ""), str(row.get("app") or "").lower()
        for w in windows:
            if wid and w["id"] == wid:
                return w
        if app:
            hits = [w for w in windows if not w["minimized"] and app in (w["app"].lower(), w["app"].lower().removesuffix(".exe"))]
            if hits:
                return hits[0]
        if row.get("tool") == "computer_use":
            return None
    return None


def _is_hermes(window: dict) -> bool:
    return window.get("app", "").lower().startswith("hermes agent")


def _window_image(window_id: str):
    import tempfile

    from PIL import Image

    from tools.desktop_control_tool import find_agent_desktop

    binary = find_agent_desktop()
    if not binary:
        raise HTTPException(status_code=503, detail="agent-desktop is not installed.")
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "w.png"
        proc = subprocess.run([binary, "screenshot", "--window-id", window_id, str(out)], capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=15,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if not out.is_file():
            raise HTTPException(status_code=502, detail=(proc.stdout or proc.stderr or "window capture failed")[:300])
        with Image.open(out) as image:
            image.load()
            return image.copy()


@router.get("/desktop/shot")
async def desktop_shot(max_width: int = 1600, hold: bool = False):
    """Only the window on the USER's screen the agent was asked to work in (never the whole screen, never Hermes)."""
    from browser import human_hold

    def _run():
        if hold:
            human_hold.renew()
        target = _user_target(_desktop_windows())
        if not target or _is_hermes(target):
            return {"image": None, "window": None, "held": human_hold.active()}
        data, _, _ = _jpeg(_window_image(target["id"]), max(320, min(max_width, 2400)))
        b = target.get("bounds") or {}
        return {"image": data, "window": target, "held": human_hold.active(), "left": int(b.get("x") or 0),
                "top": int(b.get("y") or 0), "width": int(b.get("width") or 1), "height": int(b.get("height") or 1)}

    return await _run_screen(_run)


class DesktopInput(BaseModel):
    kind: str
    x: float = 0
    y: float = 0
    dy: float = 0
    text: str = ""
    key: str = ""
    window_id: str = ""


_VK = {"Enter": 0x0D, "Backspace": 0x08, "Tab": 0x09, "Escape": 0x1B, "Delete": 0x2E, "ArrowLeft": 0x25,
       "ArrowUp": 0x26, "ArrowRight": 0x27, "ArrowDown": 0x28, "Home": 0x24, "End": 0x23, "PageUp": 0x21,
       "PageDown": 0x22, "Space": 0x20}


def _send_input_windows(event: DesktopInput) -> None:
    import ctypes
    from ctypes import wintypes

    user32 = ctypes.windll.user32

    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                    ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

    class MOUSEINPUT(ctypes.Structure):
        _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                    ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]

    class _U(ctypes.Union):
        _fields_ = [("ki", KEYBDINPUT), ("mi", MOUSEINPUT), ("pad", ctypes.c_byte * 32)]

    class INPUT(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("u", _U)]

    def send(*items):
        array = (INPUT * len(items))(*items)
        user32.SendInput(len(items), array, ctypes.sizeof(INPUT))

    def key(vk=0, scan=0, flags=0):
        item = INPUT(type=1)
        item.u.ki = KEYBDINPUT(vk, scan, flags, 0, 0)
        return item

    def mouse(flags, data=0):
        item = INPUT(type=0)
        item.u.mi = MOUSEINPUT(0, 0, data & 0xFFFFFFFF, flags, 0, 0)
        return item

    if event.kind in {"click", "double_click", "right_click", "scroll"}:
        user32.SetCursorPos(int(event.x), int(event.y))
        if event.kind == "scroll":
            send(mouse(0x0800, int(-event.dy) if abs(event.dy) >= 1 else 0))
        elif event.kind == "right_click":
            send(mouse(0x0008), mouse(0x0010))
        else:
            for _ in range(2 if event.kind == "double_click" else 1):
                send(mouse(0x0002), mouse(0x0004))
    elif event.kind == "text":
        items = []
        for char in event.text[:2000]:
            code = ord(char)
            if code > 0xFFFF:
                continue
            items += [key(0, code, 0x0004), key(0, code, 0x0004 | 0x0002)]
        if items:
            send(*items)
    elif event.kind == "key":
        vk = _VK.get(event.key)
        if vk is None:
            raise HTTPException(status_code=400, detail="Unknown key.")
        send(key(vk), key(vk, 0, 0x0002))
    else:
        raise HTTPException(status_code=400, detail="Unknown input.")


@router.post("/desktop/input")
async def desktop_input(event: DesktopInput):
    """The user's own mouse and keyboard, only while they have taken over (e.g. from a phone). On the agent
    computer it goes in as window messages (nothing moves on the user's screen)."""
    def _run():
        _need_hold()
        if os.name != "nt":
            raise HTTPException(status_code=501, detail="Remote input is available on Windows only.")
        if event.window_id:
            from tools.desktop_control_tool import desktop_tool

            desktop_tool({"action": "focus_window", "window_id": event.window_id, "workspace": "user"}, by_user=True)
        if event.kind != "focus_window":
            _send_input_windows(event)
        return {"ok": True}

    return await _run_screen(_run)


# ── Sandbox: the agent's own small Linux computer (tools/sandbox) ────────────────────────────────────────

def _sandbox():
    from tools.sandbox import control

    return control


@router.get("/sandbox/state")
async def sandbox_state():
    """Looking never starts the machine."""

    def _run():
        control = _sandbox()
        state = control.peek("GET", "/state?log=40", timeout=6) if control.installed() else None
        return {
            "supported": control.supported(), "installed": control.installed(), "running": state is not None,
            "memory": (state or {}).get("memory"), "disk": (state or {}).get("disk"), "windows": (state or {}).get("windows") or [],
            "log": (state or {}).get("log") or [], "cwd": (state or {}).get("cwd") or "", "screen": bool((state or {}).get("screen")),
            "setup": {k: control.SETUP_STATE[k] for k in ("running", "step", "log", "error", "done")},
            "place": {"dir": str(control.root()), "fixed": control.ROOT is not None, **control.place.MOVE},
            **_presence(),
        }

    return await _run_screen(_run)


class Place(BaseModel):
    folder: str = ""


@router.post("/sandbox/place")
async def sandbox_place(body: Place):
    """Whether the sandbox could go to this folder, before the user says yes. Changes nothing."""

    def _run():
        control = _sandbox()
        return control.place.check(body.folder, control.root() if control.installed() else None)

    return await _run_screen(_run)


@router.post("/sandbox/move")
async def sandbox_move(body: Place):
    """Move the installed sandbox; the app asks the user before calling this and shows the progress."""

    def _run():
        control = _sandbox()
        if control.ROOT is not None:
            raise _Refused("The folder is set by HERMES_SANDBOX_DIR.", "not_allowed")
        return control.place.start_move(body.folder)

    return await _run_screen(_run)


@router.post("/sandbox/setup")
async def sandbox_setup(body: Place = Place()):
    def _run():
        control = _sandbox()
        if not control.supported():
            raise _Refused("Install QEMU with your package manager first, then try again.", "not_installed")
        return dict(control.start_setup(body.folder))

    return await _run_screen(_run)


class Power(BaseModel):
    on: bool


@router.post("/sandbox/power")
async def sandbox_power(body: Power):
    def _run():
        control = _sandbox()
        control.ensure() if body.on else control.stop()
        return {"running": control.running()}

    return await _run_screen(_run)


@router.get("/sandbox/settings")
async def sandbox_settings():
    return await _run_screen(lambda: _sandbox().status())


class SandboxSettings(BaseModel):
    memory_mb: int
    cpus: int
    disk_gb: int
    internet: bool
    admin: bool


@router.put("/sandbox/settings")
async def sandbox_settings_save(body: SandboxSettings):
    """Kept in the config; the machine takes them at its next start."""

    def _run():
        from hermes_cli.config import load_config, save_config

        control = _sandbox()
        chosen = body.model_dump()
        for name, spec in control.SETTINGS.items():
            if len(spec) == 3 and not spec[1] <= chosen[name] <= spec[2]:
                raise ValueError(f"{name} must be between {spec[1]} and {spec[2]}.")
        config = load_config()
        config.setdefault("sandbox", {}).update(chosen)
        save_config(config)
        return control.status()

    return await _run_screen(_run)


@router.post("/sandbox/restart")
async def sandbox_restart():
    def _run():
        control = _sandbox()
        control.stop()
        control.ensure()
        return control.status()

    return await _run_screen(_run)


@router.post("/sandbox/reset")
async def sandbox_reset():
    """Back to the clean system; the app asks the user before calling this."""

    def _run():
        _sandbox().reset()
        return {"ok": True}

    return await _run_screen(_run)


class Command(BaseModel):
    cmd: str


@router.post("/sandbox/launch")
async def sandbox_launch(body: Command):
    return await _run_screen(lambda: _sandbox().call("POST", "/launch", {"cmd": body.cmd}))


@router.post("/sandbox/exec")
async def sandbox_exec(body: Command):
    """A command the user typed. It runs until it ends or is stopped (an hour at most)."""

    def _run():
        if not body.cmd.strip():
            raise ValueError("Type a command.")
        return _sandbox().call("POST", "/exec", {"cmd": body.cmd, "timeout": 3600}, timeout=3630)

    return await _run_screen(_run, _WATCH)


@router.post("/sandbox/stop")
async def sandbox_stop():
    """Stop every running command (Ctrl+C)."""
    return await _run_screen(lambda: _sandbox().peek("POST", "/stop") or {"stopped": 0})


@router.get("/sandbox/files")
async def sandbox_files(path: str = ".", anywhere: bool = False, hidden: bool = False, room: str = ""):
    """``anywhere``: the whole machine, full paths; ``room``: a chat's temporary files on top of the ordinary ones."""

    def _run():
        found = _sandbox().peek("GET", f"/files?path={quote(path)}&any={int(anywhere)}&hidden={int(hidden)}", room={"id": room} if room else None)
        if found is None:
            raise _Refused("The sandbox is off.", "not_running")
        return found

    return await _run_screen(_run)


_PICTURES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp"}
_PREVIEW_MAX, _PICTURE_MAX = 512 * 1024, 12 * 1024 * 1024


@router.get("/sandbox/preview")
async def sandbox_preview(path: str, room: str = ""):
    """The start of a file to look at: text, or a picture. Nothing is run or rendered."""

    def _run():
        control = _sandbox()
        if not control.running():
            raise _Refused("The sandbox is off.", "not_running")
        picture = _PICTURES.get(Path(path).suffix.lower())
        limit = _PICTURE_MAX if picture else _PREVIEW_MAX
        data = control.get_file(path, anywhere=True, limit=limit + 1, room={"id": room} if room else None)
        if picture and len(data) <= limit:
            return {"kind": "picture", "image": f"data:{picture};base64,{base64.b64encode(data).decode('ascii')}", "more": False}
        if picture or b"\0" in data[:8192]:
            return {"kind": "other", "more": False}
        return {"kind": "text", "text": data[:limit].decode("utf-8", "replace"), "more": len(data) > limit}

    return await _run_screen(_run)


class Terminal(BaseModel):
    do: str
    id: str = ""
    cols: int = 80
    rows: int = 24
    at: int = 0
    wait: float = 0
    data: str = ""
    room: str = ""


@router.post("/sandbox/pty")
async def sandbox_pty(body: Terminal):
    """The user's own terminal in the sandbox. Reading waits for output, on threads of its own."""

    def _run():
        control = _sandbox()
        send = control.call if body.do == "open" else control.peek
        found = send("POST", "/pty", body.model_dump(exclude={"room"}), timeout=40, room={"id": body.room} if body.room else None)
        if found is None:
            raise _Refused("The sandbox is off.", "not_running")
        return found

    return await _run_screen(_run, _TERMINAL if body.do == "read" else _ACT)


class SandboxPath(BaseModel):
    path: str
    anywhere: bool = False
    room: str = ""


@router.post("/sandbox/save")
async def sandbox_save(body: SandboxPath):
    """Copy a file out of the sandbox into the folder where browser downloads go."""

    def _run():
        from browser import downloads

        name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", body.path.replace("\\", "/").rstrip("/").rsplit("/", 1)[-1]).strip(". ") or "file"
        data = _sandbox().get_file(body.path, anywhere=body.anywhere, room={"id": body.room} if body.room else None)
        folder = downloads.save_dir()
        folder.mkdir(parents=True, exist_ok=True)
        target, number = folder / name, 1
        while target.exists():
            number += 1
            target = folder / f"{Path(name).stem} ({number}){Path(name).suffix}"
        target.write_bytes(data)
        return {"path": str(target)}

    return await _run_screen(_run)


class Upload(BaseModel):
    folder: str = "."
    files: list[str]  # full paths on this PC, picked by the user in the file dialog


@router.post("/sandbox/upload")
async def sandbox_upload(body: Upload):
    def _run():
        control, sent = _sandbox(), []
        for item in body.files[:50]:
            source = Path(item)
            if not source.is_absolute() or not source.is_file():
                raise ValueError(f"Not a file: {source.name}")
            if source.stat().st_size > control.MAX_FILE:
                raise ValueError(f"{source.name} is larger than 200 MB.")
            control.put_file(f"{body.folder.rstrip('/') or '.'}/{source.name}", source.read_bytes())
            sent.append(source.name)
        return {"sent": sent}

    return await _run_screen(_run)


@router.get("/sandbox/shot")
async def sandbox_shot():
    def _run():
        shot = _sandbox().peek("GET", "/shot")
        return shot or {"image": None, "width": 0, "height": 0, "windows": []}

    return await _run_screen(_run, _WATCH)


@router.post("/sandbox/input")
async def sandbox_input(body: dict):
    """The user's mouse and keyboard on the sandbox screen. While an agent is working there, beside it or after taking over."""

    def _run():
        agent = _presence()["agent"]
        if agent and agent["surface"] == "sandbox":
            _act_beside_agent([str(body.get("kind"))])
        result = _sandbox().peek("POST", "/input", body)
        if result is None:
            raise _Refused("The sandbox is off.", "not_running")
        return result

    return await _run_screen(_run)


# ── What the agent used (work trail) ─────────────────────────────────────────────────────────────────────

class CallIds(BaseModel):
    ids: list[str]


@router.get("/trail/live")
async def trail_live():
    """The steps of the turn that is on a screen now, so the live view can be wound back while the agent goes on."""

    def _run():
        from browser import presence
        from tools import work_trail

        row = presence.current()
        if not row:
            return {"turn": "", "steps": []}
        return {"turn": row["key"], "steps": work_trail.live(row["key"], float(row.get("since") or 0))}

    return await _run_screen(_run)


@router.post("/trail")
async def trail(body: CallIds):
    """The records of these tool calls: {call id: [{kind, step, target, title, url, shot, ok, at}]}."""

    def _run():
        from tools import work_trail

        return {"calls": work_trail.find(body.ids[:400])}

    return await _run_screen(_run, _WATCH)


@router.get("/trail/shot")
async def trail_shot(name: str):
    def _run():
        from tools import work_trail

        image = work_trail.shot(name)
        if image is None:
            raise _Refused("That picture is no longer kept.", "gone")
        data, mime = image
        return {"image": f"data:{mime};base64," + base64.b64encode(data).decode()}

    return await _run_screen(_run, _WATCH)


@router.post("/trail/forget")
async def trail_forget(body: CallIds):
    def _run():
        from tools import work_trail

        return {"removed": work_trail.forget(body.ids[:400])}

    return await _run_screen(_run)


# ── Undo: the files a finished answer changed ───────────────────────────────────────────────────────────

class UndoBody(CallIds):
    redo: bool = False
    paths: list[str] | None = None
    force: bool = False


@router.post("/undo/status")
async def undo_status(body: CallIds):
    """The files these tool calls changed and whether each is still as the agent left it."""

    def _run():
        from tools import file_undo

        return {"files": file_undo.status(body.ids[:400])}

    return await _run_screen(_run, _WATCH)


@router.post("/undo/zip")
async def undo_zip(body: CallIds):
    """These tool calls' files as one zip on this machine; the ordinary file download then hands it over."""

    def _run():
        from tools import file_undo

        try:
            return {"path": str(file_undo.bundle(body.ids[:400], get_hermes_home() / "cache" / "downloads"))}
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    return await _run_screen(_run)


@router.post("/undo")
async def undo_files(body: UndoBody):
    def _run():
        from tools import file_undo

        return file_undo.restore(body.ids[:400], redo=body.redo, paths=body.paths, force=body.force)

    return await _run_screen(_run)
