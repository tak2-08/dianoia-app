"""``desktop``: fast native-app control through the accessibility tree (vercel-labs/agent-desktop).

hermes-local's first choice for desktop apps (the user's hybrid-desktop-control rule): one structured call
per step instead of a screenshot round trip, about 0.1 s each and no image tokens. ``computer_use`` stays
the fallback for surfaces the tree does not expose (canvas apps, games, pixel checks).

Every call is recorded in ``<home>/cache/desktop_activity.jsonl`` so the Agent Center can show what the
agent is doing on the desktop and the user can pause it (``browser/human_hold.py``'s hold flag covers
desktop actions too).
"""

from __future__ import annotations

import glob
import json
import os
import shutil
import subprocess
import time
from pathlib import Path
from typing import Optional

from hermes_constants import get_hermes_home
from tools.registry import registry, tool_error

_MAX_OUTPUT = 14_000
_TIMEOUT = 45
_ACTIVITY_KEEP = 400
# The app/window the agent last named, so actions on a bare ref can still be shown on the right window.
_LAST_TARGET: dict = {"app": "", "window_id": ""}

# Actions that only look; everything else changes something on screen and is refused while the user holds.
_READ_ONLY = {"snapshot", "find", "get", "is", "list_windows", "list_apps", "screenshot", "list_surfaces"}

_ACTION_COMMAND = {
    "snapshot": "snapshot", "find": "find", "get": "get", "is": "is", "click": "click",
    "double_click": "double-click", "right_click": "right-click", "type": "type", "set_value": "set-value",
    "clear": "clear", "focus": "focus", "select": "select", "toggle": "toggle", "check": "check",
    "uncheck": "uncheck", "expand": "expand", "collapse": "collapse", "scroll": "scroll",
    "scroll_to": "scroll-to", "press": "press", "launch": "launch", "close_app": "close-app",
    "list_windows": "list-windows", "list_apps": "list-apps", "focus_window": "focus-window",
    "screenshot": "screenshot", "list_surfaces": "list-surfaces", "minimize": "minimize",
    "maximize": "maximize", "restore": "restore",
}


def find_agent_desktop() -> Optional[str]:
    """The native binary when present (no Node start-up), else the launcher on PATH."""
    override = os.environ.get("HERMES_AGENT_DESKTOP", "").strip()
    if override and Path(override).is_file():
        return override
    home = Path(get_hermes_home())
    exe = "agent-desktop-win32-x64.exe" if os.name == "nt" else "agent-desktop-*"
    for pattern in (
        str(home / "tools" / "node-*" / "node_modules" / "agent-desktop" / "bin" / exe),
        str(home / "tools" / "node-*" / "lib" / "node_modules" / "agent-desktop" / "bin" / exe),
    ):
        hits = sorted(glob.glob(pattern))
        if hits:
            return hits[-1]
    return shutil.which("agent-desktop")


def _activity_path() -> Path:
    return Path(get_hermes_home()) / "cache" / "desktop_activity.jsonl"


def record_activity(entry: dict) -> None:
    path = _activity_path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
        if path.stat().st_size > 400_000:
            lines = path.read_text(encoding="utf-8").splitlines()[-_ACTIVITY_KEEP:]
            path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    except OSError:
        pass


def _build_args(action: str, args: dict) -> list[str]:
    cmd = [_ACTION_COMMAND[action]]
    ref = (args.get("ref") or "").strip()
    app = (args.get("app") or "").strip()
    window_id = (args.get("window_id") or "").strip()
    text = args.get("text")

    if action in {"snapshot", "find", "list_windows", "list_apps", "list_surfaces"} and app:
        cmd += ["--app", app]
    if action in {"snapshot", "find"} and window_id:
        cmd += ["--window-id", window_id]
    if action == "snapshot":
        if args.get("interactive_only", True):
            cmd.append("-i")
        cmd.append("--compact")
        if args.get("surface"):
            cmd += ["--surface", str(args["surface"])]
        if ref:
            cmd += ["--root", ref]
        if args.get("max_depth"):
            cmd += ["--max-depth", str(int(args["max_depth"]))]
    elif action == "find":
        for key, flag in (("role", "--role"), ("name", "--name"), ("text", "--text")):
            if args.get(key):
                cmd += [flag, str(args[key])]
        cmd += ["--limit", str(int(args.get("limit") or 20))]
    elif action in {"press"}:
        cmd.append(str(args.get("keys") or text or ""))
        if app:
            cmd += ["--app", app]
    elif action in {"launch", "close_app"}:
        cmd.append(app)
    elif action in {"focus_window", "minimize", "maximize", "restore"}:
        if window_id:
            cmd += ["--window-id", window_id]
        elif app:
            cmd += ["--app", app]
    elif action == "screenshot":
        if app:
            cmd += ["--app", app]
        if window_id:
            cmd += ["--window-id", window_id]
        out = Path(get_hermes_home()) / "cache" / "desktop_shots" / f"shot-{int(time.time() * 1000)}.png"
        out.parent.mkdir(parents=True, exist_ok=True)
        cmd.append(str(out))
    elif action == "get":
        cmd += [ref, "--property", str(args.get("property") or "text")]
    elif action == "is":
        cmd += [ref, "--property", str(args.get("property") or "visible")]
    elif action in {"type", "set_value", "select"}:
        cmd += [ref, str(text or "")]
    elif action == "scroll":
        cmd += [ref, "--direction", str(args.get("direction") or "down"), "--amount", str(int(args.get("amount") or 3))]
    elif ref:
        cmd.append(ref)

    if args.get("headed") and action not in _READ_ONLY:
        cmd.append("--headed")
    return cmd


def _node_line(node: dict) -> str:
    parts = [node.get("ref_id") or "-", node.get("role") or "?"]
    if node.get("name"):
        parts.append(json.dumps(str(node["name"])[:120], ensure_ascii=False))
    value = node.get("value")
    if value not in (None, "", node.get("name")):
        parts.append("value=" + json.dumps(str(value)[:120], ensure_ascii=False))
    if node.get("states"):
        parts.append("{" + ",".join(node["states"]) + "}")
    if node.get("bounds"):
        b = node["bounds"]
        parts.append(f"@({int(b.get('x', 0))},{int(b.get('y', 0))} {int(b.get('width', 0))}x{int(b.get('height', 0))})")
    return " ".join(parts)


def _outline(node: dict, depth: int, out: list[str]) -> None:
    """Indented lines for nodes a person or the agent can name or act on; unnamed wrappers are skipped."""
    shown = bool(node.get("ref_id") or node.get("name") or node.get("value"))
    if shown:
        out.append("  " * depth + _node_line(node))
    for child in node.get("children") or []:
        _outline(child, depth + 1 if shown else depth, out)


def compact_output(action: str, output: str) -> str:
    """agent-desktop's JSON is built for machines; the model reads a short outline at a fraction of the tokens."""
    try:
        payload = json.loads(output)
    except ValueError:
        return output
    if not isinstance(payload, dict) or not payload.get("ok"):
        return output
    data = payload.get("data")
    if action == "snapshot" and isinstance(data, dict) and isinstance(data.get("tree"), dict):
        lines = [f"snapshot {data.get('snapshot_id')} app={data.get('app')} refs={data.get('ref_count')}"
                 + ("" if data.get("complete", True) else " (incomplete: narrow with ref/window_id)")]
        _outline(data["tree"], 0, lines)
        return "\n".join(lines)
    if action == "find" and isinstance(data, dict) and isinstance(data.get("matches"), list):
        return "\n".join([f"{len(data['matches'])} match(es)"] + [_node_line(m) for m in data["matches"]])
    if action in {"list_windows", "list_apps"} and isinstance(data, list):
        rows = []
        for w in data:
            if action == "list_windows":
                rows.append(f"{w.get('id')} app={w.get('app_name')} title={json.dumps(w.get('title') or '', ensure_ascii=False)}"
                            + (" focused" if w.get("is_focused") else "") + (" minimized" if w.get("minimized") else ""))
            else:
                rows.append(json.dumps({k: w.get(k) for k in ("name", "app_name", "pid") if w.get(k) is not None}, ensure_ascii=False))
        return "\n".join(rows) or "(none)"
    return json.dumps(data, ensure_ascii=False) if data is not None else "ok"


def _trim(output: str) -> str:
    if len(output) <= _MAX_OUTPUT:
        return output
    return (
        output[:_MAX_OUTPUT]
        + "\n…[truncated: narrow it with find(role/name/text), snapshot(ref=<container ref>) or window_id]"
    )


def _workspace(args: dict) -> str:
    """Always the user's real screen; the agent's own GUI work happens in the sandbox tool."""
    return "user"


def desktop_tool(args: dict, *, by_user: bool = False) -> str:
    if by_user:
        return _desktop_tool(args, by_user=True)
    from browser import presence

    with presence.using("user", f"{args.get('action') or ''} {args.get('app') or args.get('name') or ''}".strip()):
        return _desktop_tool(args)


def _desktop_tool(args: dict, *, by_user: bool = False) -> str:
    """``by_user``: the person driving from the Agent Center (not refused by their own hold, not logged)."""
    action = (args.get("action") or "").strip()
    if action not in _ACTION_COMMAND:
        return tool_error(f"Unknown action {action!r}. Use one of: {', '.join(sorted(_ACTION_COMMAND))}.")
    if action not in _READ_ONLY and not by_user:
        from browser.human_hold import wait_turn

        if waited := wait_turn("user", action):
            return tool_error(waited)
    binary = find_agent_desktop()
    if not binary:
        return tool_error(
            "agent-desktop is not installed. Fall back to computer_use, or install it with "
            "`npm install -g agent-desktop` using Hermes' bundled Node."
        )
    workspace = _workspace(args)
    built = _build_args(action, args)
    started = time.time()
    note = ""
    if True:
        try:
            proc = subprocess.run(
                [binary, *built], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=_TIMEOUT,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            output = (proc.stdout or "").strip() or (proc.stderr or "").strip()
            ok = proc.returncode == 0 and '"ok":false' not in output.replace(" ", "")
        except subprocess.TimeoutExpired:
            output, ok = json.dumps({"ok": False, "error": f"agent-desktop timed out after {_TIMEOUT}s"}), False
        except OSError as exc:
            output, ok = json.dumps({"ok": False, "error": str(exc)}), False

    if by_user:
        return _trim(compact_output(action, output) if ok else output)
    if args.get("app") or args.get("window_id"):
        _LAST_TARGET.update(app=str(args.get("app") or ""), window_id=str(args.get("window_id") or ""))
    from tools import work_trail

    work_trail.record("app", step=action, target=_LAST_TARGET["app"], ok=ok)  # the user's own apps: no picture
    record_activity({
        "ts": time.time(), "tool": "desktop", "action": action, "workspace": workspace,
        "app": _LAST_TARGET["app"], "window_id": _LAST_TARGET["window_id"],
        "target": args.get("ref") or args.get("app") or args.get("window_id") or args.get("name") or "",
        "text": (str(args.get("text") or args.get("keys") or ""))[:80] if action not in {"type", "set_value"} else "",
        "ok": ok, "ms": int((time.time() - started) * 1000),
    })
    if ok:
        output = compact_output(action, output)
    if note:
        output += "\n" + note
    if not ok and action not in _READ_ONLY:
        output += (
            "\n(hint: refs expire when the window changes - snapshot again. If the element is not in the "
            "tree at all, switch this surface to computer_use and stay there.)"
        )
    return _trim(output)


DESKTOP_SCHEMA = {
    "name": "desktop",
    "description": (
        "Operate the USER's own Windows apps through their accessibility tree (~0.1 s per step, no screenshots). "
        "Use ONLY when the user asked you to work in their Windows apps; your own hands-on work belongs in the "
        "sandbox tool, and web pages in the browser tools. Loop: list_windows -> snapshot(app or window_id) -> "
        "act on an @ref (click/type/set_value/select/toggle/press/scroll) -> snapshot to verify; find(role/name/"
        "text) in big windows. computer_use is the pixel fallback for the user's screen."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": sorted(_ACTION_COMMAND)},
            "app": {"type": "string", "description": "launch: program name or full path (classic programs open on the agent computer). Others: application name as list_windows reports it (e.g. 'charmap.exe')."},
            "window_id": {"type": "string", "description": "Window id from list_windows (e.g. 'w-123')."},
            "ref": {"type": "string", "description": "Element ref from the latest snapshot/find (e.g. '@s1:e12')."},
            "text": {"type": "string", "description": "Text for type/set_value/select, or the text to search for with find."},
            "keys": {"type": "string", "description": "press: key combo such as 'return', 'ctrl+s', 'alt+f4'."},
            "role": {"type": "string", "description": "find: role filter (button, textfield, checkbox, menuitem, ...)."},
            "name": {"type": "string", "description": "find: accessible name filter."},
            "property": {"type": "string", "description": "get: text|value|title|bounds|role|states; is: visible|enabled|checked|focused|expanded|selected."},
            "direction": {"type": "string", "enum": ["up", "down", "left", "right"]},
            "amount": {"type": "integer"},
            "surface": {"type": "string", "description": "snapshot: window (default), menu, popover, sheet, start-menu, taskbar, system-tray, notification-center, ..."},
            "interactive_only": {"type": "boolean", "description": "snapshot: only actionable elements (default true)."},
            "max_depth": {"type": "integer"},
            "limit": {"type": "integer"},
            "headed": {"type": "boolean", "description": "Use real mouse/keyboard (moves the cursor, takes focus). Only when the semantic action did nothing."},
        },
        "required": ["action"],
    },
}


def _available() -> bool:
    return find_agent_desktop() is not None


registry.register(
    name="desktop",
    toolset="computer_use",
    schema=DESKTOP_SCHEMA,
    handler=lambda args, **kw: desktop_tool(args),
    check_fn=_available,
    requires_env=[],
    emoji="🖱️",
    execution_timeout=2400,  # the user may be driving meanwhile
)
