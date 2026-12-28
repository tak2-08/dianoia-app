"""``browser_handoff``: hand the screen to the user for a step only they can do, and wait until they hand it back.

Logins, one-time codes, CAPTCHAs, payment details, a choice only the user can make: the app shows a card with the
agent's request and the live page, the user does the step there, presses "done", and the agent goes on in the same page.
"""

from __future__ import annotations

import json
import time

from tools.registry import registry, tool_error

WAIT_S = 900
_POLL_S = 0.5


def browser_handoff(reason: str, surface: str = "browser", task_id: str = "") -> str:
    from browser import human_hold, presence
    from tools.context import is_interrupted

    reason = (reason or "").strip()
    if not reason:
        return tool_error("reason is required: one short sentence, in the user's language, saying what they should do.")
    key = presence.ask(reason, surface if surface in {"browser", "sandbox"} else "browser", task_id)
    deadline = time.monotonic() + WAIT_S
    try:
        while time.monotonic() < deadline:
            if is_interrupted():
                return json.dumps({"status": "stopped"})
            answer = presence.answer(key)
            if answer == "declined":
                return json.dumps({"status": "declined", "next": "The user will not do this step. Continue without it or stop and explain."})
            if answer or answer is None:
                return json.dumps({"status": "done", "next": "The user finished and handed the page back. Look at it again before you act."})
            if human_hold.active():  # working on it: give them the time
                deadline = max(deadline, time.monotonic() + 300)
            time.sleep(_POLL_S)
    finally:
        presence.clear_ask(key)
    return json.dumps({"status": "no_answer", "next": "The user did not respond. Tell them what is needed and stop here."})


def _available() -> bool:
    """Only where a screen can be handed over: the desktop app's own browser."""
    from browser import space_browser

    return space_browser.enabled()


registry.register(
    name="browser_handoff",
    toolset="browser",
    schema={
        "name": "browser_handoff",
        "description": (
            "Hand the browser to the user for a step only they can do - sign in, one-time code, CAPTCHA, payment details, a "
            "personal choice on the page - and wait until they hand it back. Open the page first, then call this. Never ask "
            "for passwords or codes in chat, never guess them, never try to get around a CAPTCHA. After 'done', look at the "
            "page again."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "reason": {"type": "string", "description": "What the user should do, one short sentence in their language."},
                "surface": {"type": "string", "enum": ["browser", "sandbox"], "description": "Which screen (default browser)."},
            },
            "required": ["reason"],
        },
    },
    handler=lambda args, **kw: browser_handoff(args.get("reason", ""), args.get("surface") or "browser", kw.get("task_id") or ""),
    check_fn=_available,
    emoji="🙋",
    execution_timeout=WAIT_S + 3600,
)
