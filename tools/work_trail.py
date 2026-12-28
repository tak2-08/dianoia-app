"""hermes-local: what the agent used while it worked, kept so the chat can show it afterwards ("사고 내역").

One small record per tool call that touched a screen: where it was (page, command, app), what the step was, and for the
agent's own screens (shared browser, sandbox) one picture taken right after the step. Records are found by the tool call's
id, which the transcript already carries. They stay on this PC, the model never sees them, and the oldest go first when
``MAX_BYTES`` or ``MAX_AGE_S`` is reached. The user's own apps are never photographed. Off: ``browser.work_trail: false``.
"""

from __future__ import annotations

import base64
import contextlib
import hashlib
import json
import logging
import tempfile
import threading
import time
from contextvars import ContextVar
from pathlib import Path
from typing import Any, Callable, Iterator, Optional

from hermes_constants import get_hermes_home

logger = logging.getLogger(__name__)

MAX_BYTES = 300 * 1024 * 1024
MAX_AGE_S = 60 * 86400
MAX_BODY = 6000
_PRUNE_EVERY = 40
_call: ContextVar[str] = ContextVar("hermes_work_trail_call", default="")
_lock = threading.Lock()
_written = {"n": 0}


@contextlib.contextmanager
def bound(call_id: Optional[str]) -> Iterator[None]:
    """Around one tool call: records made inside belong to it. A call without its own id keeps the outer one's."""
    token = _call.set(call_id or _call.get())
    try:
        yield
    finally:
        _call.reset(token)


def enabled() -> bool:
    try:
        from hermes_cli.config import load_config_readonly

        return (load_config_readonly().get("browser") or {}).get("work_trail") is not False
    except Exception:
        return True


def _root() -> Path:
    return Path(get_hermes_home()) / "cache" / "work_trail"


def _name(call_id: str) -> str:
    return hashlib.sha256(call_id.split("|", 1)[0].strip().encode()).hexdigest()[:32]


def record(kind: str, *, step: str = "", target: str = "", ok: bool = True,
           picture: Optional[Callable[[], dict]] = None, pointer: Optional[dict] = None, at: float = 0,
           body: str = "", view: str = "") -> None:
    """Note one step of the running tool call. ``picture`` runs on its own thread, so the agent never waits for it; it
    returns {image: jpeg bytes, title?, url?, width?, height?}."""
    call_id = _call.get()
    if not call_id or not enabled():
        return
    from agent.redact import redact_sensitive_text

    clean = lambda text, size: redact_sensitive_text(str(text or ""), force=True)[:size]  # noqa: E731
    row: dict[str, Any] = {"kind": kind, "step": clean(step, 200), "target": clean(target, 500), "ok": ok, "at": at or time.time()}
    from browser import presence

    if turn := presence.turn_key():  # the live view reads back the running turn's steps
        row["turn"] = turn
    if pointer:
        row["pointer"] = pointer
    if body and view:  # words instead of a picture: a command's output, typed text, a written document
        text = redact_sensitive_text(str(body), force=True)
        if len(text) > MAX_BODY:  # a log is read from its end, a document from its start
            text = "…\n" + text[-MAX_BODY:] if view == "terminal" else text[:MAX_BODY] + "\n…"
        row["body"], row["view"] = text, view
    root = _root()  # resolved here: the thread has no profile scope

    def work() -> None:
        image = b""
        if picture:
            try:
                seen = picture()
                if _blank(seen.get("image") or b""):  # caught between two pages: look once more
                    time.sleep(1.2)
                    seen = picture()
                    if _blank(seen.get("image") or b""):
                        seen["image"] = b""
                image = seen.pop("image", b"") or b""
                row.update({k: clean(v, 500) if isinstance(v, str) else v for k, v in seen.items() if v})
            except Exception as exc:  # the page closed or moved on: the record stays, without a picture
                logger.debug("work trail: no picture (%s)", exc)
        try:
            _write(root, _name(call_id), row, image)
        except OSError as exc:
            logger.debug("work trail: not written (%s)", exc)

    if picture:
        threading.Thread(target=work, daemon=True, name="work-trail").start()
    else:
        work()


# ── Commands and documents ──────────────────────────────────────────────────


def record_tool(name: str, args: dict, result: Any) -> None:
    """What a command printed or a document got, for the tools that have no screen. Never touches the result."""
    if name not in {"terminal", "execute_code", "write_file", "patch"} or not _call.get():
        return
    try:
        reply = json.loads(result) if isinstance(result, str) else result
        reply = reply if isinstance(reply, dict) else {}
        ok = not reply.get("error") and reply.get("exit_code") in (None, 0)
        if name in {"terminal", "execute_code"}:
            command = str(args.get("command") or args.get("code") or "")
            printed = str(reply.get("output") or reply.get("error") or "")
            record("command", step=name, target=command, ok=ok, body=printed or " ", view="terminal")
            return
        text = str(args.get("content") or args.get("patch") or "")
        if not text and args.get("new_string") is not None:
            text = "".join(f"- {line}\n" for line in str(args.get("old_string") or "").splitlines())
            text += "".join(f"+ {line}\n" for line in str(args.get("new_string") or "").splitlines())
        view = "document" if name == "write_file" else "diff"
        record("file", step=name, target=str(args.get("path") or ""), ok=ok, body=text, view=view)
    except Exception as exc:  # the record is extra: the tool call stands
        logger.debug("work trail: %s not kept (%s)", name, exc)


# ── Pictures taken in the middle of a step ──────────────────────────────────
# The browser helpers (browser/page_helpers.py) run in their own process. They leave one picture per press, taken just
# before the button goes down, so a popup that is closed or a menu that is passed through can still be seen.

MAX_PRESSES = 10


@contextlib.contextmanager
def presses(env: dict) -> Iterator[None]:
    """Around one browser call: give the helpers a folder for their pictures, then take them into the record."""
    if not _call.get() or not enabled():
        yield
        return
    with tempfile.TemporaryDirectory(prefix="hermes-trail-") as folder:
        env["HERMES_TRAIL_DIR"], env["HERMES_TRAIL_VIEW"], env["HERMES_TRAIL_MASK"] = folder, _VIEW_JS, _MASK_JS
        try:
            yield
        finally:
            env.pop("HERMES_TRAIL_DIR", None)
            env.pop("HERMES_TRAIL_VIEW", None)
            env.pop("HERMES_TRAIL_MASK", None)
            _take(Path(folder))


def _take(folder: Path) -> None:
    for note in sorted(folder.glob("*.json"))[:MAX_PRESSES]:
        try:
            seen = json.loads(note.read_text(encoding="utf-8"))
            shot_file = note.with_suffix(".jpg")
            image = shot_file.read_bytes() if shot_file.is_file() else b""
            url = str(seen.get("url") or "")
            if seen.get("password"):
                from browser import agent_logins, presence

                agent_logins.noted_press(seen, presence.turn_key())
            picture = {"image": image, "title": str(seen.get("title") or "").removeprefix("🐴 "), "url": url.split("?", 1)[0] if seen.get("masked") or not image else url}
            record("browser", step="press", target=str(seen.get("name") or ""), picture=lambda picture=picture: dict(picture),
                   pointer=seen.get("pointer"), at=float(seen.get("at") or 0))
        except Exception as exc:  # a picture that did not make it is only missing from the record
            logger.debug("work trail: press not kept (%s)", exc)


def live(turn: str, since: float) -> list[dict]:
    """What the running turn has recorded so far, oldest first."""
    rows: list[dict] = []
    for path in _root().glob("*.jsonl"):
        with contextlib.suppress(OSError):
            if path.stat().st_mtime < since - 2:
                continue
            for line in path.read_text(encoding="utf-8").splitlines():
                with contextlib.suppress(ValueError):
                    row = json.loads(line)
                    if row.get("turn") == turn:
                        rows.append(row)
    return sorted(rows, key=lambda r: r.get("at") or 0)


def _blank(image: bytes) -> bool:
    """One flat colour: a page that has not drawn yet."""
    if not image:
        return False
    try:
        import io

        from PIL import Image, ImageStat

        with Image.open(io.BytesIO(image)) as picture:
            return ImageStat.Stat(picture.convert("L").resize((96, 60))).stddev[0] < 1.5
    except Exception:
        return False


def _write(root: Path, name: str, row: dict, image: bytes) -> None:
    with _lock:
        root.mkdir(parents=True, exist_ok=True)
        if image:
            row["shot"] = f"{name}-{int(row['at'] * 1000)}"
            packed, ext = _packed(image)
            (root / f"{row['shot']}.{ext}").write_bytes(packed)
        with (root / f"{name}.jsonl").open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
        _written["n"] += 1
        due = _written["n"] % _PRUNE_EVERY == 1
    if due:
        prune(root)


def prune(root: Optional[Path] = None) -> None:
    files = []
    for path in (root or _root()).glob("*.*"):
        with contextlib.suppress(OSError):
            stat = path.stat()
            files.append((stat.st_mtime, stat.st_size, path))
    total, oldest = 0, time.time() - MAX_AGE_S
    for at, size, path in sorted(files, reverse=True):
        total += size
        if at < oldest or total > MAX_BYTES:
            with contextlib.suppress(OSError):
                path.unlink()


def find(call_ids: list[str]) -> dict[str, list[dict]]:
    """call id -> its records, oldest first."""
    out: dict[str, list[dict]] = {}
    for call_id in call_ids:
        try:
            lines = (_root() / f"{_name(call_id)}.jsonl").read_text(encoding="utf-8").splitlines()
        except OSError:
            continue
        rows = []
        for line in lines:
            with contextlib.suppress(ValueError):
                rows.append(json.loads(line))
        if rows:
            out[call_id] = sorted(rows, key=lambda r: r.get("at") or 0)
    return out


def shot(name: str) -> Optional[tuple[bytes, str]]:
    """The picture and its type; records made before WebP are JPEG."""
    if not name.replace("-", "").isalnum():
        return None
    for ext, mime in (("webp", "image/webp"), ("jpg", "image/jpeg")):
        with contextlib.suppress(OSError):
            return (_root() / f"{name}.{ext}").read_bytes(), mime
    return None


def forget(call_ids: list[str]) -> int:
    """Delete the records and pictures of these calls."""
    gone = 0
    for call_id in call_ids:
        for path in _root().glob(f"{_name(call_id)}*"):
            with contextlib.suppress(OSError):
                path.unlink()
                gone += 1
    return gone


# ── Pictures ─────────────────────────────────────────────────────────────────

_VIEW_JS = ("JSON.stringify({title: document.title, url: location.href, "
            # Only a field that can be seen: many sites keep a hidden sign-in form on every page.
            "password: [...document.querySelectorAll('input[type=password]')].some(e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; }), "
            "secret: [...document.querySelectorAll('input[type=password], input[autocomplete*=password], input[autocomplete^=cc-]')].some(e => {"
            " const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth"
            " && (!e.checkVisibility || e.checkVisibility({visibilityProperty: true})); })})")


# A sign-in or card page is pictured with every field painted over (and every frame, whose insides cannot be checked), so
# the visit can be replayed without what was typed. ``(true)`` paints, ``(false)`` takes the paint off again.
_MASK_JS = r"""((on) => { document.querySelectorAll('hermes-mask').forEach(e => e.remove()); if (!on) return 1;
  const host = document.createElement('hermes-mask'), found = [];
  const walk = root => root.querySelectorAll('*').forEach(e => { if (e.shadowRoot) walk(e.shadowRoot);
    if (e.matches('textarea, iframe, [contenteditable]:not([contenteditable=false]), input:not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]):not([type=image]):not([type=reset]):not([type=hidden])')) found.push(e); });
  walk(document);
  for (const e of found) { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    const d = document.createElement('div'); d.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;background:#9aa0a6;border-radius:4px;' +
      `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`; host.appendChild(d); }
  document.documentElement.appendChild(host); return 1; })"""


# Wide enough to read the words on a page, at about half the size of the JPEG it replaces (≈32 KB a picture).
PICTURE_WIDTH, PICTURE_QUALITY = 1100, 60


def _packed(image: bytes) -> tuple[bytes, str]:
    try:
        import io

        from PIL import Image

        with Image.open(io.BytesIO(image)) as picture:
            small = picture.convert("RGB")
            if small.width > PICTURE_WIDTH:
                size = (PICTURE_WIDTH, round(small.height * PICTURE_WIDTH / small.width))
                small = small.resize(size, Image.Resampling.LANCZOS)
        out = io.BytesIO()
        small.save(out, "WEBP", quality=PICTURE_QUALITY, method=4)
        return out.getvalue(), "webp"
    except Exception:  # an odd picture, or no WebP support: keep it as it came
        return image, "jpg"


def browser_picture(target_id: str) -> Callable[[], dict]:
    def take() -> dict:
        from browser import space_browser

        from browser import invite

        held = invite.current()
        base = space_browser.base("user" if held and held["target"] == target_id else "agent")
        if not base or not target_id:
            return {}
        link = space_browser.tab_link(base, target_id)
        look = lambda: json.loads(link.call("Runtime.evaluate", {"expression": _VIEW_JS, "returnByValue": True})["result"]["value"])  # noqa: E731
        view = look()
        if not str(view["url"]).startswith(("http://", "https://")):
            return {}
        title = str(view["title"]).removeprefix("🐴 ")
        # Without a clip: scaling in the browser would resize the page the user may be watching.
        shoot = lambda: link.call("Page.captureScreenshot", {"format": "jpeg", "quality": 70}, 10).get("data")  # noqa: E731
        secret, data = bool(view["secret"]), ""
        if not secret:
            data = shoot()
            secret = bool(look()["secret"])  # such a form opened while the picture was taken
        if secret:  # a sign-in or card form: the fields are painted over first; no paint, no picture
            paint = lambda on: link.call("Runtime.evaluate", {"expression": _MASK_JS + ("(true)" if on else "(false)"), "returnByValue": True})  # noqa: E731
            try:
                data = shoot() if (paint(True).get("result") or {}).get("value") == 1 else ""
            finally:
                paint(False)
        url = view["url"].split("?", 1)[0] if secret else view["url"]
        return {"image": base64.b64decode(data or ""), "title": title, "url": url}

    return take


def sandbox_picture(delay: float = 0.4) -> Callable[[], dict]:
    def take() -> dict:
        from tools.sandbox import control

        time.sleep(delay)  # the window needs a moment to draw
        seen = control.peek("GET", "/shot") or {}
        image = str(seen.get("image") or "")
        if not image or not seen.get("windows"):
            return {}
        return {"image": base64.b64decode(image.split(",", 1)[-1]),
                "title": ", ".join(str(w.get("title") or "") for w in seen["windows"][:3])}

    return take
