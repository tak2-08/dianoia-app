"""``sandbox``: the agent's own computer, a small Debian Linux machine (``tools/sandbox``).

Shell commands run in its ~/work, GUI programs on its virtual screen; the user watches both live in Agent Center and
can take over. Nothing of the user's PC is reachable from inside: files cross only through ``put`` and ``get``.
"""

from __future__ import annotations

import base64
import json
import time
from pathlib import Path

from hermes_constants import get_hermes_home
from tools.registry import registry, tool_error

_LOOK_ONLY = {"screenshot", "windows"}
_ACTIONS = ("screenshot", "windows", "click", "double_click", "right_click", "move", "drag", "scroll", "type", "key",
            "launch", "exec", "put", "get")


def _record(action: str, target: str, ok: bool, started: float, body: str = "") -> None:
    from tools import work_trail

    on_screen = action not in {"exec", "put", "get", "windows"}
    view = "typing" if action == "type" else "terminal"
    work_trail.record("sandbox", step=action, target="" if action == "type" else target, ok=ok,
                      body=body, view=view if body else "",
                      picture=work_trail.sandbox_picture(1.5 if action == "launch" else 0.4) if on_screen else None)
    try:
        from tools.desktop_control_tool import record_activity

        record_activity({"ts": time.time(), "tool": "sandbox", "workspace": "sandbox", "action": action,
                         "target": target[:120], "text": "", "ok": ok, "ms": int((time.time() - started) * 1000)})
    except Exception:
        pass


_POINTER: dict = {"at": (640.0, 400.0)}


def _press(control, x: float, y: float) -> None:
    """The screen just before a click, for the record the user can replay."""
    from tools import work_trail

    try:
        shot = control.call("GET", "/shot")
        image = base64.b64decode(shot["image"].split(",", 1)[1])
        fx, fy = _POINTER["at"]
        work_trail.record("sandbox", step="press", picture=lambda: {"image": image},
                          pointer={"x": x, "y": y, "fx": fx, "fy": fy, "w": shot["width"], "h": shot["height"]})
        _POINTER["at"] = (x, y)
    except Exception:  # only the record misses a picture
        pass


def _screenshot_result(shot: dict):
    windows = ", ".join(f"{w['title']} @({w['bounds']['x']},{w['bounds']['y']} {w['bounds']['width']}x{w['bounds']['height']})"
                        for w in shot.get("windows", [])) or "no windows"
    summary = (f"Sandbox screen {shot['width']}x{shot['height']} (click coordinates use this size). Windows: {windows}.")
    try:
        from tools.computer_use.tool import _should_route_through_aux_vision
        aux = _should_route_through_aux_vision()
    except Exception:
        aux = False
    if not aux:
        return {"_multimodal": True, "content": [{"type": "text", "text": summary},
                                                 {"type": "image_url", "image_url": {"url": shot["image"]}}],
                "text_summary": summary}
    path = Path(get_hermes_home()) / "cache" / "sandbox_shots" / f"shot-{int(time.time() * 1000)}.jpg"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(base64.b64decode(shot["image"].split(",", 1)[1]))
    return json.dumps({"summary": summary, "image_path": str(path),
                       "hint": "Look at it with vision_analyze(image_url=<image_path>, question=...)."}, ensure_ascii=False)


def sandbox_tool(args: dict, task_id: str = ""):
    from browser import presence

    step = f"{args.get('action') or ''} {args.get('cmd') or args.get('path') or args.get('keys') or ''}".strip()
    with presence.using("sandbox", step, task_id):
        return _sandbox_tool(args, task_id)


def _transfer(action: str, args: dict) -> dict:
    """``put``: a file from the user's PC into the sandbox. ``get``: a result out of it. Both stay in the work area."""
    from agent import session_settings, workspace_guard
    from tools.sandbox import control

    inside, outside = str(args.get("path") or "").strip(), str(args.get("local_path") or "").strip()
    if not inside or not outside:
        raise ValueError("path (in the sandbox) and local_path (full path on the user's PC) are required.")
    local = Path(outside).expanduser()
    if not local.is_absolute():
        local = workspace_guard.default_work_dir() / local
    if far := workspace_guard.outside_dirs([str(local)], None):
        raise ValueError(f"local_path must be inside your work area ({workspace_guard.default_work_dir()}), not {far[0]}. "
                         "Copy the file with the file tools first if the user asked for another place.")
    if refused := workspace_guard.blocked_error(local):
        raise ValueError(refused)
    room = session_settings.room()
    if action == "put":
        return control.put_file(inside, local.read_bytes(), room=room)
    data = control.get_file(inside, room=room)
    local.parent.mkdir(parents=True, exist_ok=True)
    local.write_bytes(data)
    return {"ok": True, "local_path": str(local), "size": len(data)}


def _sandbox_tool(args: dict, task_id: str = ""):
    from agent import session_settings
    from tools.sandbox import control

    action = str(args.get("action") or "").strip()
    if action not in _ACTIONS:
        return tool_error(f"Unknown action {action!r}. Use one of: {', '.join(_ACTIONS)}.")
    if action not in _LOOK_ONLY:
        from browser.human_hold import wait_turn

        if waited := wait_turn("sandbox", action, task_id):
            return tool_error(waited)
    if not control.installed():
        return tool_error("The sandbox is not installed. Ask the user to install it in Agent Center > 작업 환경 "
                          "(one click, about a minute). Use your other tools meanwhile.")
    started = time.time()
    target = str(args.get("cmd") or args.get("path") or args.get("text") or args.get("keys") or "")
    try:
        if action == "screenshot":
            shot = control.call("GET", "/shot")
            _record(action, "", True, started)
            return _screenshot_result(shot)
        if action == "windows":
            result = control.call("GET", "/windows")
            _record(action, "", True, started)
            return json.dumps(result, ensure_ascii=False)
        if action == "exec":
            cmd = str(args.get("cmd") or "").strip()
            if not cmd:
                return tool_error("cmd is required.")
            timeout = max(5, min(int(args.get("timeout") or 120), 900))
            room = session_settings.room()
            result = control.call("POST", "/exec", {"cmd": cmd, "timeout": timeout}, timeout=timeout + 15, room=room)
            if refused := [r["host"] for r in control.denied(started)][:5]:
                result["blocked_websites"] = refused
                result["note"] = ("The user's internet settings do not allow these websites from the sandbox. Do not look for a way around it: "
                                  "do without them, or ask the user to allow them ("
                                  + ("the settings of this chat, button beside the message box" if room and room["net"] else "에이전트 센터 > 권한 > 인터넷") + ").")
            if room and room["temp"]:
                result["temporary"] = f"Files made here are deleted {room['hours']:g} hours after last use. Copy results the user should keep with action=get."
            _record(action, cmd, result.get("code") == 0, started, str(result.get("output") or " "))
            return json.dumps(result, ensure_ascii=False)
        if action == "launch":
            cmd = str(args.get("cmd") or "").strip()
            if not cmd:
                return tool_error("cmd is required (e.g. 'xterm').")
            result = control.call("POST", "/launch", {"cmd": cmd}, room=session_settings.room())
            _record(action, cmd, bool(result.get("ok")), started)
            if not result.get("ok"):
                return tool_error(f"It did not start: {result.get('error') or 'unknown reason'} (install missing programs with sudo apt-get install).")
            return json.dumps({**result, "next": "Take a screenshot to see it (windows take a moment to appear)."})
        if action in {"put", "get"}:
            result = _transfer(action, args)
            _record(action, target, True, started)
            return json.dumps(result, ensure_ascii=False)
        if action in {"click", "double_click", "right_click", "move", "drag"} and (args.get("x") is None or args.get("y") is None):
            return tool_error(f"{action} needs x and y from the last screenshot.")
        if action == "drag" and (args.get("to_x") is None or args.get("to_y") is None):
            return tool_error("drag needs to_x and to_y.")
        event = {"kind": "text" if action == "type" else action, "agent": True, "dy": args.get("dy", 120),
                 **{name: args[name] for name in ("x", "y", "to_x", "to_y") if args.get(name) is not None}}
        if action == "type":
            event.update(text=str(args.get("text") or ""), submit=bool(args.get("submit")), replace=bool(args.get("replace")))
        if action == "key":
            event["key"] = str(args.get("keys") or args.get("text") or "")
        if action in {"click", "double_click", "right_click", "drag"}:
            _press(control, float(args["x"]), float(args["y"]))
        result = control.call("POST", "/input", event, timeout=120)
        if not result.get("ok"):
            _record(action, "", False, started)
            return tool_error(f"Sandbox: {result.get('error') or 'the input did not arrive'}")
        result["next"] = "Take a screenshot to check the result before the next step."
        _record(action, target or f"{args.get('x')},{args.get('y')}", True, started,
                str(args.get("text") or "") if action == "type" else "")
        return json.dumps(result, ensure_ascii=False)
    except Exception as exc:
        _record(action, target, False, started)
        return tool_error(f"Sandbox: {exc}")


SANDBOX_SCHEMA = {
    "name": "sandbox",
    "description": (
        "YOUR OWN computer for hands-on work (a small Linux VM the user watches live in Agent Center): run shell "
        "commands (exec), open GUI programs on its screen (launch), look (screenshot) and operate them "
        "with a virtual mouse and keyboard at screen coordinates, like a person: screenshot, one step, check, next step "
        "(click, double_click, right_click, move = hover, drag, scroll, type, key). type with x and y clicks that field first; "
        "replace clears it, submit presses Enter. Debian 13 with bash, python3, pip and git; add anything else with "
        "'sudo apt-get update && sudo apt-get install -y <package>' (when the user has left administrator rights on). Commands start in ~/work and remember 'cd'; run servers and long jobs in the background "
        "(cmd > log 2>&1 &). It cannot reach the user's PC, files or home network: bring files in with put and hand results over "
        "with get. The internet (unless the user turned it off) goes through an HTTP proxy that is already set, so web "
        "downloads, apt, pip and https git work; ping, ssh and raw connections do not. Web pages: use the browser tools, not this. Use the desktop tool only when the user "
        "asks you to operate THEIR apps."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": list(_ACTIONS)},
            "cmd": {"type": "string", "description": "exec: shell command (bash). launch: program to start on the screen."},
            "timeout": {"type": "integer", "description": "exec: seconds (default 120, max 900)."},
            "x": {"type": "number"},
            "y": {"type": "number"},
            "to_x": {"type": "number", "description": "drag: where to let go."},
            "to_y": {"type": "number"},
            "dy": {"type": "number", "description": "scroll: positive = down."},
            "submit": {"type": "boolean", "description": "type: press Enter afterwards."},
            "replace": {"type": "boolean", "description": "type: clear the field first."},
            "text": {"type": "string", "description": "type: text to type."},
            "keys": {"type": "string", "description": "key: xdotool key name or combo, e.g. 'Return', 'ctrl+l', 'alt+F4'."},
            "path": {"type": "string", "description": "put/get: file in the sandbox, relative to ~/work."},
            "local_path": {"type": "string", "description": "put/get: file on the user's PC, relative to your workspace folder or a full path."},
        },
        "required": ["action"],
    },
}


def _available() -> bool:
    try:
        from tools.sandbox import control
        return control.supported()
    except Exception:
        return False


registry.register(
    name="sandbox",
    toolset="computer_use",
    schema=SANDBOX_SCHEMA,
    handler=lambda args, **kw: sandbox_tool(args, kw.get("task_id") or ""),
    execution_timeout=960 + 1860,  # the user may be driving meanwhile
    check_fn=_available,
    requires_env=[],
    emoji="🖥️",
)
