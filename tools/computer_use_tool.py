"""Discovery shim: tools.registry auto-imports ``tools/*.py``, so this top-level
module registers ``computer_use`` for the ``tools/computer_use/`` package."""

from __future__ import annotations

from tools.computer_use.schema import COMPUTER_USE_SCHEMA
from tools.computer_use.tool import check_computer_use_requirements, handle_computer_use
from tools.registry import registry, tool_error

_LOOK_ONLY = {"capture", "screenshot", "list_apps", "list_windows", "zoom", "get_state", "wait"}


def _handle(args, **kw):
    """hermes-local: while the user has taken over (Agent Center), only looking is allowed. Every call is
    also logged for the Agent Center's activity list, next to the ``desktop`` tool's."""
    import time

    action = str((args or {}).get("action") or "")
    if action not in _LOOK_ONLY:
        from browser.human_hold import wait_turn

        if waited := wait_turn("user", action, str(kw.get("task_id") or "")):
            return tool_error(waited)
    started = time.time()
    from browser import presence

    with presence.using("user", action, str(kw.get("task_id") or "")):
        result = handle_computer_use(args, **kw)
    try:
        from tools import work_trail
        from tools.desktop_control_tool import record_activity
        work_trail.record("app", step=action, target=str((args or {}).get("app") or ""), ok='"error"' not in str(result)[:400])
        record_activity({"ts": time.time(), "tool": "computer_use", "action": action, "workspace": "user",
                         "app": str((args or {}).get("app") or ""), "window_id": str((args or {}).get("window_id") or ""),
                         "target": str((args or {}).get("app") or (args or {}).get("element") or ""),
                         "text": "", "ok": '"error"' not in str(result)[:400], "ms": int((time.time() - started) * 1000)})
    except Exception:
        pass
    return result


registry.register(
    name="computer_use",
    toolset="computer_use",
    schema=COMPUTER_USE_SCHEMA,
    handler=_handle,
    check_fn=check_computer_use_requirements,
    requires_env=[],
    description=(
        "Universal desktop control via cua-driver (macOS, Windows, Linux). Works with any "
        "tool-capable model (Anthropic, OpenAI, OpenRouter, local vLLM, "
        "etc.). Background computer-use: does NOT steal the user's cursor "
        "or keyboard focus."
    ),
)
