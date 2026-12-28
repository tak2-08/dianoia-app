"""The agent's work area: file writes stay inside it, and leaving it needs the user's approval.

Inside (no prompt): the Hermes home folder, its ``workspace`` folder (the default place to make things),
the task's own working folder, every folder of a registered project, the system temp folder, and any
folder the user added. Everything else asks first; "always" is remembered per folder.
Config: ``workspace_guard: {enabled, extra_roots}``. Applies to the file tools (write / patch); terminal
commands are covered by the approval rules, not by this guard.

``blocked_roots`` are folders the agent may not touch at all, whatever else is allowed: the file tools neither read,
list, search nor write there, and a command or script that names one of them is refused. A command can still reach a
folder without naming it (a script it wrote earlier, a link), so this is a strong fence for an agent that follows its
instructions, not a wall against a program built to get around it.
"""

from __future__ import annotations

import os
import re
import tempfile
from contextlib import suppress
from pathlib import Path
from typing import Iterable

from agent.file_safety import _is_under
from hermes_constants import get_hermes_home

APPROVAL_PREFIX = "outside_workspace:"


def default_work_dir() -> Path:
    return get_hermes_home() / "workspace"


def settings() -> tuple[bool, list[str]]:
    try:
        from hermes_cli.config import load_config_readonly

        raw = load_config_readonly().get("workspace_guard") or {}
    except Exception:
        return False, []
    enabled = bool(raw.get("enabled", True))
    extra = [str(item) for item in (raw.get("extra_roots") or []) if str(item).strip()]
    return enabled, extra


def _real(path: str | Path) -> str:
    with suppress(OSError, ValueError):
        return os.path.realpath(os.path.expanduser(str(path)))
    return os.path.normpath(str(path))


def _project_folders() -> list[str]:
    with suppress(Exception):
        from hermes_cli import projects_db

        with projects_db.connect_closing() as conn:
            return [folder.path for project in projects_db.list_projects(conn) for folder in project.folders]
    return []


def allowed_roots(task_cwd: str | None = None) -> list[str]:
    _, extra = settings()
    browsing: str | None = None
    with suppress(Exception):
        from browser import downloads

        browsing = str(downloads.save_dir())
    roots: list[str | Path | None] = [get_hermes_home(), default_work_dir(), task_cwd, tempfile.gettempdir(), browsing,
                                      *extra, *_project_folders()]
    return [_real(root) for root in roots if root]


def outside_dirs(resolved_paths: Iterable[str], task_cwd: str | None = None) -> list[str]:
    """Distinct folders (of the given write targets) that lie outside every allowed root."""
    roots = allowed_roots(task_cwd)
    found: dict[str, None] = {}
    for item in resolved_paths:
        target = _real(item)
        if not any(_is_under(target, root) for root in roots):
            found[os.path.dirname(target) or target] = None
    return list(found)


def blocked_roots() -> list[str]:
    from hermes_cli.config import load_config_readonly

    from agent import session_settings

    raw = load_config_readonly().get("workspace_guard") or {}
    chosen = [*(raw.get("blocked_roots") or []), *(session_settings.current().get("blocked") or [])]
    return list(dict.fromkeys(_real(item) for item in chosen if str(item).strip()))


_BLOCKED = "The user has blocked this folder for this agent: {root}. Do not try another way in; continue without it or ask the user."


def blocked_error(path: str | Path) -> str | None:
    """A refusal when ``path`` (absolute) is in a folder the user blocked for the active profile or for this chat."""
    roots = blocked_roots()
    if not roots:
        return None
    target = _real(path)
    root = next((r for r in roots if _is_under(target, r)), None)
    return _BLOCKED.format(root=root) if root else None


def _spelled(text: str) -> str:
    """One spelling for paths in a command: ``C:\\a``, ``C:\a``, ``C:/a``, ``/c/a``, ``/mnt/c/a``, ``~`` and ``%USERPROFILE%``."""
    home = os.path.expanduser("~").replace("\\", "/")
    text = re.sub(r"(?i)%userprofile%|\$env:userprofile|\$\{?home\}?|(?<![\w/])~(?=[/\\])", lambda _m: home, text)
    text = re.sub(r"[\\/]+", "/", text)
    text = re.sub(r"(?i)(?<![\w/:.])(?:/mnt|/cygdrive)?/([a-z])(?=/)", r"\1:", text)
    return os.path.normcase(text).replace("\\", "/")


def blocked_command(text: str, cwd: str | None = None) -> str | None:
    """A refusal when a command or script names a blocked folder, or would run inside one."""
    roots = blocked_roots()
    if not roots:
        return None
    if cwd and (refused := blocked_error(cwd)):
        return refused
    said = _spelled(text)
    for root in roots:
        if re.search(re.escape(_spelled(root).rstrip("/")) + r"(?![\w.-])", said):
            return _BLOCKED.format(root=root)
    for word in re.findall(r"[^\s'\"`;|&<>()]+", text) if cwd else ():  # relative: cat ../private/x
        if "/" in word or "\\" in word or word == "..":
            with suppress(OSError, ValueError):
                if refused := blocked_error(os.path.join(cwd, word)):
                    return refused
    return None


def approval_key(directory: str) -> str:
    return APPROVAL_PREFIX + os.path.normcase(directory)
