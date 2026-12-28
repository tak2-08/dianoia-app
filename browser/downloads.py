"""Where the agent's browser saves files: ``<HERMES_HOME>/hermes_agentic_browsing`` unless the user picked another folder.

One folder for everything the agentic browser downloads or saves, so a file is never lost in a random
profile folder. Chromium reads the location from its profile preferences, set before the browser starts.
Config: ``agentic_browsing.save_dir`` (empty = the default folder).
"""

from __future__ import annotations

import json
import os
from contextlib import suppress
from pathlib import Path

from hermes_constants import get_hermes_home

FOLDER_NAME = "hermes_agentic_browsing"


def default_dir() -> Path:
    return get_hermes_home() / FOLDER_NAME


def configured_dir() -> str:
    """The folder the user chose, or '' for the default."""
    with suppress(Exception):
        from hermes_cli.config import load_config_readonly

        return str((load_config_readonly().get("agentic_browsing") or {}).get("save_dir") or "").strip()
    return ""


def save_dir() -> Path:
    """The save folder, created. A chosen folder that no longer exists falls back to the default."""
    chosen = configured_dir()
    if chosen:
        path = Path(chosen).expanduser()
        with suppress(OSError):
            path.mkdir(parents=True, exist_ok=True)
        if path.is_dir():
            return path
    path = default_dir()
    path.mkdir(parents=True, exist_ok=True)
    return path


def apply_download_prefs(user_data_dir: str) -> None:
    """Point a not-yet-started Chromium profile at :func:`save_dir` and stop it asking where to save."""
    target = str(save_dir())
    prefs_path = Path(user_data_dir) / "Default" / "Preferences"
    try:
        prefs = json.loads(prefs_path.read_text(encoding="utf-8")) if prefs_path.is_file() else {}
    except (OSError, ValueError):
        prefs = {}
    if not isinstance(prefs, dict):
        prefs = {}
    download = prefs.setdefault("download", {})
    download.update(default_directory=target, prompt_for_download=False, directory_upgrade=True)
    prefs.setdefault("savefile", {})["default_directory"] = target
    prefs_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = prefs_path.with_name("Preferences.hermes-tmp")
    tmp.write_text(json.dumps(prefs), encoding="utf-8")
    os.replace(tmp, prefs_path)
