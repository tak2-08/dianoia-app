"""hermes-local: the app's two browsers - the user's ("브라우저" page) and the agent's (Agent Center, 에이전트 컴퓨터).

Each is a headless Chromium on its own persistent profile (``<HERMES_HOME>/browser-space`` for the user,
``browser-agent`` for the agent): cookies, sign-ins and stored data are never shared by themselves. The user can copy
one site's sign-in over (``agent_logins.share``) or invite the agent into a tab for one task (``invite``). The user's
own Chrome is never touched. A browser starts when first needed, is started again if it dies, and closes after
``IDLE_STOP_S`` without anyone using it (the user's tabs come back at the next start).

``Link`` keeps one DevTools connection per viewed tab. Frames are pushed by the page itself (screencast) and input goes
through the same connection, so watching costs nothing while the page stands still.
"""

from __future__ import annotations

import json
import logging
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Optional

from browser import site_guard
from hermes_constants import get_hermes_home

logger = logging.getLogger(__name__)

KEY = "hermes-space-agent"  # the agent's browser
USER_KEY = "hermes-space"
_PROFILES = {"agent": (KEY, "browser-agent"), "user": (USER_KEY, "browser-space")}
IDLE_STOP_S = 1800
LINK_IDLE_S = 12
STILL_FRAME_S = 1.0
MAX_RESTORED = 8


class BrowserGone(OSError):
    """The browser or the tab went away. ``code`` names it for the UI."""

    def __init__(self, message: str, code: str = "tab_gone"):
        super().__init__(message)
        self.code = code


_use = {"at": time.monotonic(), "watch": False}
_start_lock = threading.Lock()
_started: set[str] = set()  # launcher keys, one per profile and owner


def _key_of(owner: str) -> str:
    """The launcher key. Profiles served by one app process each get their own browser, on their own folder."""
    from hermes_constants import get_default_hermes_root, hermes_home_key

    key, home = _PROFILES[owner][0], get_hermes_home()
    return key if Path(home) == Path(get_default_hermes_root()) else f"{key}@{hermes_home_key()}"


def touch() -> None:
    _use["at"] = time.monotonic()


def enabled() -> bool:
    """On unless ``browser.shared_space`` is false (then the agent browses as stock Hermes would)."""
    try:
        from hermes_cli.config import load_config_readonly

        return (load_config_readonly().get("browser") or {}).get("shared_space") is not False
    except Exception:
        return True


def base(owner: str = "agent") -> Optional[str]:
    """DevTools HTTP address of a running browser; None when it is not running (never starts it)."""
    from browser.launcher import get_browser

    browser = get_browser(_key_of(owner))
    return browser.http_url if browser else None


def is_users(address: str) -> bool:
    """Is this DevTools address the user's browser? (Everything else is the agent's.)"""
    return bool(address) and address == base("user")


def _tabs_file() -> Path:
    return get_hermes_home() / "cache" / "browser_space_tabs.json"


def remember_tabs(urls: list[str]) -> None:
    path = _tabs_file()
    text = json.dumps(urls[-MAX_RESTORED:])
    try:
        if not path.exists() or path.read_text(encoding="utf-8") != text:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
    except OSError:
        pass


def _saved_tabs() -> list[str]:
    try:
        rows = json.loads(_tabs_file().read_text(encoding="utf-8"))
        return [u for u in rows if isinstance(u, str) and u.startswith(("http://", "https://"))][-MAX_RESTORED:]
    except (OSError, ValueError):
        return []


def ensure(owner: str = "agent"):
    """The running browser of ``owner`` (a ``LaunchedBrowser``), started when needed."""
    from browser.launcher import get_browser, launch_chromium

    touch()
    key, profile = _key_of(owner), _PROFILES[owner][1]
    browser = get_browser(key)
    if browser is not None:
        return browser
    with _start_lock:
        browser = get_browser(key)
        if browser is not None:
            return browser
        close_links()
        error: Optional[str] = None
        guard = site_guard.launch_args() if owner == "agent" else ()
        for _ in range(2):
            browser, error = launch_chromium(
                key, user_data_dir=str(get_hermes_home() / profile), ephemeral=False, headed=False,
                extra_args=(*guard, "--window-size=1280,800", "--renderer-process-limit=6",
                            "--disable-hang-monitor", "--disable-prompt-on-repost"))
            if browser is not None:
                break
            time.sleep(1)
        _started.add(key)
        if browser is None:
            raise BrowserGone(f"The browser did not start: {error or 'unknown reason'}", "browser_down")
        if guard:
            try:
                site_guard.apply(browser.http_url)
            except OSError as exc:
                from browser.launcher import stop_browser

                stop_browser(key)
                raise BrowserGone(str(exc), "browser_down") from exc
    if not _use["watch"]:
        _use["watch"] = True
        threading.Thread(target=_idle_watch, daemon=True, name="space-browser-idle").start()
    if owner == "user":
        for url in _saved_tabs():
            try:
                open_tab(url)
            except OSError:
                break
    return browser


def stop(owner: str = "agent") -> None:
    """Close this profile's browser; it starts again when needed."""
    from browser.launcher import stop_browser

    close_links()
    stop_browser(_key_of(owner))


def _idle_watch() -> None:
    from browser.launcher import get_browser, stop_browser

    while True:
        time.sleep(60)
        try:
            from browser import presence

            if presence.current():
                touch()
            if time.monotonic() - _use["at"] > IDLE_STOP_S:
                for key in list(_started):
                    if get_browser(key):
                        close_links()
                        stop_browser(key)
                    _started.discard(key)
        except Exception:
            logger.debug("space browser idle check failed", exc_info=True)


def http_json(url: str, method: str = "GET", timeout: float = 5) -> Any:
    try:
        with urllib.request.urlopen(urllib.request.Request(url, method=method), timeout=timeout) as response:  # noqa: S310 - loopback
            text = response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        raise BrowserGone("That tab is closed.") from exc
    except OSError as exc:
        raise BrowserGone("The browser is not answering.", "browser_down") from exc
    try:
        return json.loads(text)
    except ValueError:
        return text


def targets(address: str) -> list[dict]:
    """Every page of the browser at ``address``, with its opener when the browser tells."""
    try:
        rows = browser_link(address).call("Target.getTargets").get("targetInfos") or []
        return [{"id": t["targetId"], "title": t.get("title") or "", "url": t.get("url") or "", "opener": t.get("openerId")}
                for t in rows if t.get("type") == "page" and not str(t.get("url")).startswith("devtools://")]
    except BrowserGone:
        return [{"id": t["id"], "title": t.get("title") or "", "url": t.get("url") or "", "opener": None}
                for t in http_json(address + "/json/list", timeout=3)
                if t.get("type") == "page" and not str(t.get("url")).startswith("devtools://")]


def open_tab(url: str) -> str:
    """A tab in the user's browser, in its own window so that it renders while other tabs are in front."""
    ensure("user")
    address = base("user")
    if not address:
        raise BrowserGone("The browser is not running.", "browser_down")
    result = browser_link(address).call("Target.createTarget", {"url": url, "newWindow": True, "width": 1280, "height": 800}, 15)
    return result["targetId"]


# ── One live connection per tab ──────────────────────────────────────────────────────────────────────────

class Link:
    def __init__(self, ws_url: str, page: bool = True):
        from websockets.sync.client import connect

        self.page = page
        self.used = time.monotonic()
        self.alive = True
        self.frame: Optional[dict] = None
        self.seq = 0
        self.url = self.title = ""
        self.loading = False
        self.notice = ""
        self._size: Optional[tuple[int, int, float]] = None
        self._ids = 0
        self._waiting: dict[int, dict] = {}
        self._cond = threading.Condition()
        self._send_lock = threading.Lock()
        self._frame_at = 0.0
        try:
            self._ws = connect(ws_url, open_timeout=5, max_size=64 * 1024 * 1024, ping_interval=None, compression=None)
        except Exception as exc:
            raise BrowserGone("That tab is closed.") from exc
        threading.Thread(target=self._read, daemon=True, name="space-link").start()
        if page:
            try:
                self.call("Page.enable")
                self.call("Page.setLifecycleEventsEnabled", {"enabled": True})
                self._refresh_info()
                self._cast()
            except BrowserGone:
                self.close()
                raise

    def _cast(self) -> None:
        self.call("Page.startScreencast", {"format": "jpeg", "quality": 70, "maxWidth": 1920, "maxHeight": 1600, "everyNthFrame": 1})

    # -- wire --

    def _post(self, method: str, params: Optional[dict] = None, slot: Optional[dict] = None) -> int:
        with self._send_lock:
            self._ids += 1
            number = self._ids
            if slot is not None:
                self._waiting[number] = slot
            try:
                self._ws.send(json.dumps({"id": number, "method": method, "params": params or {}}))
            except Exception as exc:
                self._waiting.pop(number, None)
                self.close()
                raise BrowserGone("That tab is closed.") from exc
        return number

    def call(self, method: str, params: Optional[dict] = None, timeout: float = 8) -> dict:
        self.used = time.monotonic()
        slot: dict[str, Any] = {"done": threading.Event()}
        number = self._post(method, params, slot)
        if not slot["done"].wait(timeout):
            self._waiting.pop(number, None)
            raise BrowserGone("The page is busy and did not answer in time.", "page_busy")
        message = slot.get("message")
        if message is None:
            raise BrowserGone("That tab is closed.")
        if "error" in message:
            raise BrowserGone(str(message["error"].get("message") or "browser error"), "page_refused")
        return message.get("result") or {}

    def _read(self) -> None:
        try:
            while True:
                message = json.loads(self._ws.recv())
                slot = self._waiting.pop(message.get("id"), None) if "id" in message else None
                if slot is not None:
                    slot["message"] = message
                    if slot.get("then"):
                        slot["then"](message.get("result") or {})
                    slot["done"].set()
                elif "method" in message:
                    self._event(message["method"], message.get("params") or {})
        except Exception:
            pass  # closed by either side
        finally:
            self.close()

    def _event(self, method: str, params: dict) -> None:
        if method == "Page.screencastFrame":
            self._post("Page.screencastFrameAck", {"sessionId": params["sessionId"]})
            meta = params.get("metadata") or {}
            self._publish(params["data"], meta.get("deviceWidth"), meta.get("deviceHeight"))
        elif method in {"Page.frameNavigated", "Page.navigatedWithinDocument", "Page.loadEventFired"}:
            self._refresh_info()
        elif method in {"Page.frameStartedLoading", "Page.frameStoppedLoading"}:
            self.loading = method == "Page.frameStartedLoading"
            self._bump()
            if not self.loading:
                self._refresh_info()
        elif method == "Page.javascriptDialogOpening" and self.is_user_tab:
            # Nobody can click a native dialog in a headless page: alerts are shown in the app, "leave page?" is allowed,
            # and a question the user could not read is answered with "cancel".
            self.notice = str(params.get("message") or "")[:300]
            self._post("Page.handleJavaScriptDialog", {"accept": params.get("type") in {"alert", "beforeunload"}})
            self._bump()

    is_user_tab = False

    def _refresh_info(self) -> None:
        def then(result: dict) -> None:
            try:
                url, title = json.loads(result["result"]["value"])
            except (KeyError, ValueError, TypeError):
                return
            if (url, title) != (self.url, self.title):
                self.url, self.title = url, title
                self._bump()

        self._post("Runtime.evaluate", {"expression": "JSON.stringify([location.href, document.title])", "returnByValue": True},
                   {"done": threading.Event(), "then": then})

    def _publish(self, data: str, width: Any, height: Any) -> None:
        with self._cond:
            self.frame = {"data": data, "width": int(width or 1280), "height": int(height or 800)}
            self._frame_at = time.monotonic()
            self.seq += 1
            self._cond.notify_all()

    def _bump(self) -> None:
        with self._cond:
            if self.frame:
                self.seq += 1
            self._cond.notify_all()

    # -- for the viewer --

    def resize(self, width: int, height: int, scale: float) -> None:
        """The user's own tabs take the size of the view, so text is sharp. An agent's tab keeps the agent's size."""
        size = (max(320, min(width, 2560)), max(240, min(height, 1600)), max(1.0, min(scale, 2.0)))
        if size != self._size:
            self._size = size
            self.call("Emulation.setDeviceMetricsOverride",
                      {"width": size[0], "height": size[1], "deviceScaleFactor": size[2], "mobile": False})

    def _still(self) -> None:
        """A tab behind another one pushes no frames: take a picture instead."""
        view = self.call("Page.getLayoutMetrics").get("cssVisualViewport") or {}
        width, height = max(1, int(view.get("clientWidth") or 1280)), max(1, int(view.get("clientHeight") or 800))
        data = self.call("Page.captureScreenshot", {"format": "jpeg", "quality": 65}, 10).get("data")
        if data and not (self.frame and self.frame["data"] == data):
            self._publish(data, width, height)
        else:
            self._frame_at = time.monotonic()

    def next_frame(self, seen: int, wait: float) -> tuple[int, Optional[dict]]:
        """The newest frame after ``seen``; returns the old number when nothing changed within ``wait`` seconds."""
        self.used = time.monotonic()
        deadline = time.monotonic() + wait
        while self.alive:
            with self._cond:
                if self.seq != seen and self.frame:
                    return self.seq, self.frame
                left = deadline - time.monotonic()
                if left > 0:
                    self._cond.wait(min(left, 0.5))
                if self.seq != seen and self.frame:
                    return self.seq, self.frame
            if time.monotonic() - self._frame_at > STILL_FRAME_S:
                self._still()
                if self.seq != seen and self.frame:
                    return self.seq, self.frame
            if time.monotonic() >= deadline:
                return self.seq, None
        raise BrowserGone("That tab is closed.")

    def close(self) -> None:
        if not self.alive:
            return
        self.alive = False
        with self._cond:
            self._cond.notify_all()
        for slot in list(self._waiting.values()):
            slot["done"].set()
        self._waiting.clear()
        threading.Thread(target=self._shut, daemon=True).start()  # never join the reader from itself

    def _shut(self) -> None:
        try:
            self._ws.close()
        except Exception:
            pass


_links: dict[str, Link] = {}
_links_lock = threading.Lock()
_sweeper = {"on": False}


def _sweep() -> None:
    while True:
        time.sleep(5)
        with _links_lock:
            for key, link in list(_links.items()):
                if not link.alive or link.page and time.monotonic() - link.used > LINK_IDLE_S:
                    link.close()
                    _links.pop(key, None)


def _get_link(ws_url: str, page: bool) -> Link:
    with _links_lock:
        link = _links.get(ws_url)
        if link and link.alive:
            return link
        if not _sweeper["on"]:
            _sweeper["on"] = True
            threading.Thread(target=_sweep, daemon=True, name="space-links").start()
    fresh = Link(ws_url, page)
    with _links_lock:
        other = _links.get(ws_url)
        if other and other.alive:
            fresh.close()
            return other
        _links[ws_url] = fresh
    return fresh


def tab_link(address: str, target_id: str) -> Link:
    touch()
    link = _get_link(f"{address.replace('http://', 'ws://', 1)}/devtools/page/{target_id}", True)
    link.is_user_tab = is_users(address)
    return link


_browser_ws: dict[str, str] = {}


def browser_link(address: str) -> Link:
    ws_url = _browser_ws.get(address)
    if ws_url and (link := _links.get(ws_url)) and link.alive:
        return link
    ws_url = _browser_ws[address] = str(http_json(address + "/json/version", timeout=3).get("webSocketDebuggerUrl") or "")
    return _get_link(ws_url, False)


def close_links() -> None:
    with _links_lock:
        for link in _links.values():
            link.close()
        _links.clear()
        _browser_ws.clear()


# ── Input ────────────────────────────────────────────────────────────────────────────────────────────────

_KEYS = {
    "Enter": (13, "\r"), "Backspace": (8, ""), "Tab": (9, ""), "Escape": (27, ""), "Delete": (46, ""), "Insert": (45, ""),
    "ArrowUp": (38, ""), "ArrowDown": (40, ""), "ArrowLeft": (37, ""), "ArrowRight": (39, ""), "Home": (36, ""), "End": (35, ""),
    "PageUp": (33, ""), "PageDown": (34, ""), "F5": (116, ""), " ": (32, " "),
}
_COMMANDS = {"a": "selectAll", "z": "undo", "y": "redo", "b": "bold", "i": "italic", "u": "underline"}
_BUTTONS = {"left": 1, "right": 2, "middle": 4}


def send_input(link: Link, event: dict) -> Optional[dict]:
    """One mouse, keyboard or navigation event. Returns extra data for the events that have some (copy)."""
    kind = str(event.get("kind") or "")
    x, y, mods = float(event.get("x") or 0), float(event.get("y") or 0), int(event.get("mods") or 0)
    button = event.get("button") if event.get("button") in _BUTTONS else "left"

    def mouse(what: str, **more: Any) -> None:
        link.call("Input.dispatchMouseEvent", {"type": what, "x": x, "y": y, "modifiers": mods, **more})

    if kind in {"click", "double_click", "right_click"}:
        button = "right" if kind == "right_click" else "left"
        mouse("mouseMoved")
        for count in range(1, 3 if kind == "double_click" else 2):
            mouse("mousePressed", button=button, buttons=_BUTTONS[button], clickCount=count)
            mouse("mouseReleased", button=button, clickCount=count)
    elif kind == "down":
        mouse("mousePressed", button=button, buttons=_BUTTONS[button], clickCount=max(1, min(3, int(event.get("count") or 1))))
    elif kind == "up":
        mouse("mouseReleased", button=button, clickCount=max(1, min(3, int(event.get("count") or 1))))
    elif kind == "move":
        pressed = bool(event.get("pressed"))
        mouse("mouseMoved", button=button if pressed else "none", buttons=_BUTTONS[button] if pressed else 0)
    elif kind == "scroll":
        mouse("mouseWheel", deltaX=float(event.get("dx") or 0), deltaY=float(event.get("dy") or 0))
    elif kind == "text":
        link.call("Input.insertText", {"text": str(event.get("text") or "")[:20000]})
    elif kind == "compose":  # Korean/Japanese/Chinese input while a syllable is still being built
        text = str(event.get("text") or "")[:200]
        link.call("Input.imeSetComposition", {"text": text, "selectionStart": len(text), "selectionEnd": len(text)})
    elif kind == "key":
        _key(link, str(event.get("key") or ""), mods)
    elif kind == "copy":
        script = "(() => { const a = document.activeElement; if (a && typeof a.selectionStart === 'number' && 'value' in a) " \
                 "return a.value.slice(a.selectionStart, a.selectionEnd); return String(getSelection() || ''); })()"
        result = link.call("Runtime.evaluate", {"expression": script, "returnByValue": True})
        text = str((result.get("result") or {}).get("value") or "")
        if event.get("cut") and text:
            _key(link, "Delete", 0)
        return {"text": text}
    elif kind == "navigate":
        url = str(event.get("url") or "")
        if not url.startswith(("http://", "https://", "about:blank")):
            raise ValueError("Only http and https addresses.")
        result = link.call("Page.navigate", {"url": url}, 20)
        if result.get("errorText") and result["errorText"] != "net::ERR_ABORTED":
            return {"error": str(result["errorText"])}
    elif kind in {"back", "forward"}:
        history = link.call("Page.getNavigationHistory")
        index = int(history.get("currentIndex") or 0) + (-1 if kind == "back" else 1)
        entries = history.get("entries") or []
        if 0 <= index < len(entries):
            link.call("Page.navigateToHistoryEntry", {"entryId": entries[index]["id"]})
    elif kind == "reload":
        link.call("Page.reload")
    elif kind == "stop":
        link.call("Page.stopLoading")
    else:
        raise ValueError("Unknown action.")
    return None


def _key(link: Link, key: str, mods: int) -> None:
    if key in _KEYS:
        code, text = _KEYS[key]
        name = "Space" if key == " " else key
    elif len(key) == 1:
        code, text, name = ord(key.upper()), "" if mods & 6 else key, f"Key{key.upper()}" if key.isalpha() else ""
    else:
        raise ValueError("Unsupported key.")
    common = {"key": key, "code": name, "windowsVirtualKeyCode": code, "nativeVirtualKeyCode": code, "modifiers": mods}
    down: dict[str, Any] = {**common, "type": "keyDown" if text else "rawKeyDown"}
    if text:
        down["text"] = text
    if mods & 6 and key.lower() in _COMMANDS:
        down["commands"] = [_COMMANDS[key.lower()]]
    link.call("Input.dispatchKeyEvent", down)
    link.call("Input.dispatchKeyEvent", {**common, "type": "keyUp"})
