"""``browser_act``: use the browser the way a person does - look at the screen, move the mouse, press, type.

One small step per call, on the same tab as ``browser_exec``. Every answer says what happened and lists what is on the
screen now (popups in front first), so the next step never works from a stale picture. The step itself is
``hermes_act`` in ``browser/page_helpers.py``: real mouse and keyboard events, not page scripts.
"""

from __future__ import annotations

import json
import logging
import re
import time
from typing import Any

from tools.registry import registry, tool_error

_ACTIONS = ("open", "look", "click", "double_click", "right_click", "hover", "type", "fill_form", "key", "select", "scroll", "drag",
            "wait", "back", "read", "screenshot", "dialog", "close_popup")
logger = logging.getLogger(__name__)
_ARGS = ("ref", "text", "x", "y", "to_ref", "to_x", "to_y", "url", "key", "direction", "amount", "submit", "fields", "seconds", "accept", "find")
_NEED_REF = {"click", "double_click", "right_click", "hover", "drag"}


def _problem(action: str, args: dict) -> str:
    if action not in _ACTIONS:
        return f"Unknown action {action!r}. Use one of: {', '.join(_ACTIONS)}."
    if action == "open" and not str(args.get("url") or "").startswith(("http://", "https://")):
        return "open needs url, starting with https://"
    if action in _NEED_REF and not args.get("ref") and (args.get("x") is None or args.get("y") is None):
        return f"{action} needs ref (such as e12 from the last answer, or the words on it) or x and y."
    if action == "drag" and not args.get("to_ref") and (args.get("to_x") is None or args.get("to_y") is None):
        return "drag needs to_ref, or to_x and to_y."
    if action == "select" and not (args.get("ref") and args.get("text")):
        return "select needs ref and text (the option to choose)."
    if action == "key" and not (args.get("key") or args.get("text")):
        return "key needs key, such as Enter, Tab, Escape or ctrl+a."
    if action == "scroll" and args.get("direction") not in (None, "up", "down", "left", "right", "top", "bottom"):
        return "direction is up, down, left, right, top or bottom."
    if action == "fill_form":
        rows = args.get("fields")
        if not isinstance(rows, list) or not rows or not all(isinstance(r, dict) and r.get("ref") for r in rows):
            return 'fill_form needs fields: [{"ref": "e3", "text": "..."}, ...]; ref is the button to click afterwards.'
    return ""


def _named(step: str) -> str:
    """The element a step names: "Click on the 2026 tab" and "2026 탭 클릭" are both about "2026"."""
    if quoted := re.search(r"[\"'“‘「]([^\"'”’」]{1,60})[\"'”’」]", step):
        return quoted.group(1).strip()
    act = r"(double[- ]?|right[- ]?)?(click(ing)?|press(ing)?|tap(ping)?|hover(ing)?|select(ing)?|choose|open)"
    kind = r"(menu item|tab|link|button|menu|item|option|icon|탭|버튼|링크|메뉴|항목|아이콘)"
    name = re.sub(rf"^\s*{act}\s+(on\s+|over\s+)?(the\s+)?", "", step.strip(), flags=re.I)
    name = re.sub(rf"\s*(을|를|에)?\s*(다시\s*)?((두 번|오른쪽)\s*)?(클릭|누르기|누름|선택|가리키기|열기|{act})(하기|함)?\s*$", "", name, flags=re.I)
    name = re.sub(r"\s+again\s*$", "", name, flags=re.I)
    return re.sub(rf"\s+{kind}\s*$", "", name, flags=re.I).strip() or step.strip()


def _from_step(action: str, args: dict) -> dict:
    """An address or a direction the model wrote only in the step's words."""
    said = str(args.get("step") or "")
    if action == "open" and not args.get("url") and (hit := re.search(r"https?://[^\s\"'<>]+", said)):
        return {**args, "url": hit.group(0)}
    if action == "scroll" and not args.get("direction"):
        for way, words in (("top", r"\btop\b|맨 ?위"), ("bottom", r"\bbottom\b|맨 ?아래|끝까지"), ("up", r"\bup\b|위로")):
            if re.search(words, said, re.I):
                return {**args, "direction": way}
    return args


def _step(action: str, args: dict) -> str:
    """The step in the user's words, or the bare action (the app words it in the user's language). Never typed text."""
    said = " ".join(str(args.get("step") or "").split())[:80]
    if said:
        return said
    if action == "open":
        return ""  # browser_exec labels it open:<host>
    return {"screenshot": "look", "wait": "look", "fill_form": "type", "close_popup": "click"}.get(action, action)


def _dialogs(task_id: str, since: float) -> tuple[list[str], bool]:
    """Message boxes the page showed during this step, and whether one still waits for an answer."""
    from browser.supervisor import SUPERVISOR_REGISTRY

    supervisor = SUPERVISOR_REGISTRY.get(task_id or "default")
    if supervisor is None:
        return [], False
    seen = supervisor.snapshot()
    said = [d.message for d in seen.recent_dialogs if d.opened_at >= since and d.message]
    return said + [d.message for d in seen.pending_dialogs], bool(seen.pending_dialogs)


def browser_act(args: dict, task_id: str = "") -> Any:
    from tools.browser_use_cli import browser_exec

    action = str(args.get("action") or "").strip()
    if action in _NEED_REF - {"drag"} and not args.get("ref") and args.get("x") is None and args.get("step"):
        # Which element was left out, but the step names it: "강의 목록 탭 클릭" is found by those words (or refused if unclear).
        args = {**args, "ref": _named(str(args["step"]))}
    args = _from_step(action, args)
    if problem := _problem(action, args):
        return tool_error(problem)
    if action == "dialog":
        from browser.supervisor import SUPERVISOR_REGISTRY

        supervisor = SUPERVISOR_REGISTRY.get(task_id or "default")
        if supervisor is not None and supervisor.snapshot().pending_dialogs:
            supervisor.respond_to_dialog(action="accept" if args.get("accept", True) else "dismiss", prompt_text=args.get("text") or None, dialog_id=None)
            action = "answered"
    given = {k: args[k] for k in _ARGS if args.get(k) is not None}
    if isinstance(given.get("ref"), str):
        given["ref"] = given["ref"].strip().strip("[]@")
    label = _step(action, args)
    code = (f"# {label}\n" if label else "")
    if action == "open":
        code += f"# hermes: goto_url({given['url']!r})\n"
    code += f"hermes_act({action!r}, **{given!r})"
    started = time.time()
    result = browser_exec(code, timeout_s=90, task_id=task_id or None)
    said, waiting = _dialogs(task_id, started)
    if not isinstance(result, str):
        return result  # a screenshot, with the picture attached
    try:
        data = json.loads(result)
    except ValueError:
        return result
    if data.get("error") and "output" not in data:
        return result
    page, unsure = str(data.get("output") or "").strip(), False
    if not page and not waiting and not str(data.get("stderr") or "").strip():
        # The step went out but its report got lost. Never do it twice (it may have been a purchase): look at the page instead.
        logger.warning("browser_act %s came back empty (exit %s, %.1fs)", action, data.get("exit_code"), time.time() - started)
        try:
            page = str(json.loads(browser_exec("# look\nhermes_act('look')", timeout_s=60, task_id=task_id or None)).get("output") or "").strip()
        except (TypeError, ValueError, AttributeError):
            page = ""
        if page:
            unsure = True
            page = "NOT CONFIRMED: the step was sent but its result did not come back. Check on the page below whether it worked before you repeat it.\n" + page
    for text in said:
        page = f'The page showed a message: "{text[:300]}"\n' + page
    if waiting:
        page += "\nIt waits for an answer: use action=dialog with accept true or false."
    if page and data.get("success") is False and "\n# " not in page and not waiting:
        page += "\nThe page could not be listed: " + (str(data.get("stderr") or "").strip().splitlines() or ["no reason given"])[-1][:300] + ". Use action=look."
    if not page:
        page = "NOT DONE: " + (str(data.get("stderr") or "").strip().splitlines() or ["the browser gave no answer"])[-1][:400]
    out = {"ok": (page.find("NOT DONE:") < 0 and not unsure) or waiting, "screen": page}
    if data.get("screenshot_path"):
        out["screenshot_path"] = data["screenshot_path"]
    return json.dumps(out, ensure_ascii=False)


def _available() -> bool:
    from tools.browser_use_cli import browser_exec_available

    return browser_exec_available()


BROWSER_ACT_SCHEMA = {
    "name": "browser_act",
    "description": (
        "Use a web page like a person: a real mouse and keyboard, one step per call. USE THIS (not browser_exec scripts) to sign "
        "in, search, fill in forms, press buttons, use menus and filters, close popups and move through a site. Every answer says "
        "what happened and lists the screen by section (popups, sign-in form, page content, then menus and banners folded into one "
        "line), as '[e12] button \"Search\"'. A ref belongs to one element for as long as it exists; take it from the latest answer.\n"
        "Stay on the target: pages are full of menus, banners and look-alikes. Say in find what you need next, in the page's own "
        "words ('로그인 버튼', '한서윤 수강신청'); the whole page is searched and the closest elements come first with their place, "
        "also those further down or inside a closed menu. Before clicking, check the section and the row it belongs to.\n"
        "Before you answer which is the most, least, newest or first: use the site's own sorting and filters, and look at the other "
        "pages of the list. Answer only with what the page showed.\n"
        "Steps: open; close_popup when popups are in front; click what a person would click (not a guessed address); fill_form "
        "writes several fields and then clicks ref. Menus that open on pointing: hover, then click the entry. Then read what the "
        "answer says (NEW HERE lists what the step opened, usually your next target): NOT DONE or NOTHING CHANGED means do something else, not the same again and not page scripts.\n"
        "Signing in: with an ID and password the user gave you in this conversation, type exactly those. If the site says "
        "they are wrong, stop and tell the user what the site said and which ID you typed; do not try other spellings. For "
        "one-time codes, CAPTCHAs, payment or a missing password call browser_handoff.\n"
        "browser_exec stays best for collecting data from many pages. Both work in the same tab."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "action": {"type": "string", "enum": list(_ACTIONS), "description": (
                "open a url; look = list the screen; type into ref (replaces its text); fill_form; key = press a key; select = "
                "choose in a dropdown list; scroll; close_popup = close the notices in front; read = the page's text (with find: only the parts about it); screenshot = a picture; dialog = answer a message box.")},
            "ref": {"type": "string", "description": "Element from the last answer, such as e12 or f1e3 (or the words on it). fill_form: the button to click after writing."},
            "text": {"type": "string", "description": "type: the text. select: the option. wait: text to wait for."},
            "find": {"type": "string", "description": "What you look for on the page after this step, in the page's words; the closest elements are listed first."},
            "fields": {"type": "array", "description": "fill_form: the fields to write.", "items": {
                "type": "object", "properties": {"ref": {"type": "string"}, "text": {"type": "string"}}, "required": ["ref", "text"]}},
            "submit": {"type": "boolean", "description": "type, fill_form: press Enter afterwards."},
            "url": {"type": "string"},
            "key": {"type": "string", "description": "Enter, Tab, Escape, ArrowDown, PageDown, ctrl+a ..."},
            "direction": {"type": "string", "enum": ["up", "down", "left", "right", "top", "bottom"]},
            "amount": {"type": "integer", "description": "scroll: how many screens (default 1). key: how many times."},
            "x": {"type": "number", "description": "Point on the screen, only when the thing has no ref."},
            "y": {"type": "number"},
            "to_ref": {"type": "string", "description": "drag: where to drop (or to_x, to_y)."},
            "to_x": {"type": "number"},
            "to_y": {"type": "number"},
            "seconds": {"type": "number", "description": "wait: at most this long (default 8)."},
            "accept": {"type": "boolean", "description": "dialog: OK (true) or Cancel (false)."},
            "step": {"type": "string", "description": "What this step does, a few words in the user's language; shown to the user. Never put passwords here."},
        },
        "required": ["action"],
    },
}

registry.register(
    name="browser_act",
    toolset="browser",
    schema=BROWSER_ACT_SCHEMA,
    handler=lambda args, **kw: browser_act(args, kw.get("task_id") or ""),
    check_fn=_available,
    emoji="🖱️",
    execution_timeout=1980,  # the step bounds itself at 90 s; the rest is time the user may be driving
)
