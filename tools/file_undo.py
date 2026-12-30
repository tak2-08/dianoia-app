"""hermes-local: put back the files the agent changed, one finished answer at a time.

Before a file tool (``write_file``, ``patch``) runs, the file's content is kept under its tool call's id, and after it the
hash of what the tool left. So a file can go back to how it was before a turn, and the person's own later edits are
noticed instead of overwritten. No git, no folder scan: only the files the tools name. Files that programs change
(terminal, code) are not covered. The copies stay on this PC; the oldest go first past ``MAX_BYTES`` or ``MAX_AGE_S``.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import logging
import os
import shutil
import threading
import time
import uuid
import zipfile
from pathlib import Path
from typing import Any, Iterator, Optional

from hermes_constants import get_hermes_home

logger = logging.getLogger(__name__)

TOOLS = {"write_file", "patch"}
MAX_FILE = 50 * 1024 * 1024
MAX_BYTES = 500 * 1024 * 1024
MAX_AGE_S = 30 * 86400
_PRUNE_EVERY = 25
AMBIGUOUS = "\0ambiguous"
_lock = threading.RLock()
_kept = {"n": 0}


def _root() -> Path:
    return Path(get_hermes_home()) / "cache" / "file_undo"


def _name(call_id: str) -> str:
    return hashlib.sha256(call_id.split("|", 1)[0].strip().encode()).hexdigest()[:32]


def _key(path: str) -> str:
    """One file, one key: a folder reached through a link (a Windows junction, a symlink) is the same place."""
    return os.path.normcase(os.path.realpath(path))


def _digest(path: Path) -> Optional[str]:
    """Hash of the file's bytes; ``None`` when there is no such file."""
    try:
        with path.open("rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest()
    except (FileNotFoundError, NotADirectoryError):
        return None


def _named(args: dict) -> list[str]:
    """Every path a file tool's arguments name: ``path``, and each header of a multi-file patch (both ends of a
    move), read by the patch tool's own rules."""
    found = [str(args.get("path") or "")]
    if patch := str(args.get("patch") or ""):
        from tools.builtin.files.tool import _collect_v4a_header_paths

        headers = _collect_v4a_header_paths(patch)
        found += headers[0] if isinstance(headers, tuple) else []  # a string is the tool's own refusal
    return list(dict.fromkeys(p for p in found if p.strip()))


def _targets(args: dict, task_id: str) -> list[Path]:
    from agent.file_safety import is_nt_namespace_path
    from terminal_backends.workspace_paths import _resolve_path_for_task, container_backend_for_task

    if args.get("device") == "user" or container_backend_for_task(task_id) is not None:
        return []  # not files of this PC
    return [Path(str(_resolve_path_for_task(p, task_id))) for p in _named(args) if not is_nt_namespace_path(p)]


@contextlib.contextmanager
def around(name: str, args: dict, call_id: Optional[str], task_id: Optional[str],
           turn: str = "") -> Iterator[None]:
    """Around one tool call of the answer ``turn``. Never raises for its own reasons: the tool runs whether or not a copy could be kept."""
    folder: Optional[Path] = None
    if name in TOOLS and call_id:
        try:
            folder = _before(_root() / _name(call_id), _targets(args, task_id or "default"), turn)
        except Exception as exc:
            logger.warning("file undo: no copy kept for %s: %s", name, exc)
    try:
        yield
    finally:
        if folder is not None:
            try:
                _after(folder)
            except Exception as exc:
                logger.warning("file undo: %s not recorded: %s", name, exc)


def _before(folder: Path, targets: list[Path], turn: str) -> Optional[Path]:
    # A call that runs again under the same id keeps its first copies: they are the state before the turn. Some
    # providers name every call alike ("call_0"): an id seen in another answer cannot say whose files it means, so
    # it offers no undo at all rather than another answer's copies.
    known_record = _load(folder)
    if known_record and known_record.get("turn", "") != turn:
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(parents=True, exist_ok=True)
        _save(folder, {"at": time.time(), "turn": AMBIGUOUS, "files": []})
        return None
    rows = (known_record or {}).get("files", [])
    known = {_key(row["path"]) for row in rows}
    for path in targets:
        index = len(rows)
        if path.is_dir() or _key(str(path)) in known:
            continue
        exists = path.exists()
        if exists and path.stat().st_size > MAX_FILE:
            continue
        if exists:
            folder.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, folder / str(index))
        rows.append({"path": str(path), "copy": str(index) if exists else None})
    if not rows:
        return None
    folder.mkdir(parents=True, exist_ok=True)
    _save(folder, {"at": (known_record or {}).get("at") or time.time(), "turn": turn, "files": rows})
    return folder


def _after(folder: Path) -> None:
    record = _load(folder)
    if record is None:
        return
    kept = []
    for row in record["files"]:
        row["before"] = _digest(folder / row["copy"]) if row["copy"] else None
        row["after"] = _digest(Path(row["path"]))
        if row["before"] != row["after"]:
            kept.append(row)
    if not kept:  # refused, failed, or wrote the same words again
        shutil.rmtree(folder, ignore_errors=True)
        return
    record["files"] = kept
    _save(folder, record)
    with _lock:
        _kept["n"] += 1
        if _kept["n"] % _PRUNE_EVERY == 1:
            _prune(folder.parent)


def _save(folder: Path, record: dict) -> None:
    part = folder / "record.part"
    part.write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")
    os.replace(part, folder / "record.json")


def _load(folder: Path) -> Optional[dict[str, Any]]:
    try:
        return json.loads((folder / "record.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _prune(root: Path) -> None:
    """Oldest answers go first, and always whole: with only its later copies left, an answer would go back to its own
    middle. The newest one stays whatever its size."""
    turns: dict[str, dict[str, Any]] = {}
    for folder in root.iterdir():
        if folder.is_dir():
            files = [f.stat() for f in folder.iterdir()]
            turn = (_load(folder) or {}).get("turn") or folder.name
            group = turns.setdefault(folder.name if turn == AMBIGUOUS else turn, {"at": 0.0, "size": 0, "folders": []})
            group["at"] = max(group["at"], *(f.st_mtime for f in files), 0.0)
            group["size"] += sum(f.st_size for f in files)
            group["folders"].append(folder)
    total = 0
    for index, group in enumerate(sorted(turns.values(), key=lambda g: g["at"], reverse=True)):
        total += group["size"]
        if index and (total > MAX_BYTES or time.time() - group["at"] > MAX_AGE_S):
            for folder in group["folders"]:
                shutil.rmtree(folder, ignore_errors=True)


# ── What the chat asks ──────────────────────────────────────────────────────


def _turn(ids: list[str]) -> list[dict[str, Any]]:
    """The turn's files in first-changed order: the oldest copy of each and the newest hash the agent left."""
    root, files = _root(), {}
    found = [(record, folder) for i in dict.fromkeys(ids) if (record := _load(folder := root / _name(i)))]
    for record, folder in sorted(found, key=lambda pair: pair[0]["at"]):
        for row in record["files"]:
            if "after" not in row:
                continue  # its tool never came back
            key = _key(row["path"])
            first = files.setdefault(key, {"path": row["path"], "before": row["before"],
                                           "copy": folder / row["copy"] if row["copy"] else None, "forced": None})
            first["after"], first["home"] = row["after"], folder
            first["forced"] = row.get("forced") or first["forced"]
    return [f for f in files.values() if f["before"] != f["after"]]


def _state(row: dict[str, Any], now: Optional[str]) -> str:
    return "changed" if now == row["after"] else "undone" if now == row["before"] else "edited"


def status(ids: list[str]) -> list[dict[str, Any]]:
    """One row per file: ``change`` (created / changed / deleted) and ``state``: changed (as the agent left it), undone
    (as it was before), edited (someone changed it since)."""
    rows = []
    for row in _turn(ids):
        change = "created" if row["before"] is None else "deleted" if row["after"] is None else "changed"
        rows.append({"path": row["path"], "name": Path(row["path"]).name, "change": change,
                     "state": _state(row, _digest(Path(row["path"])))})
    return rows


def bundle(ids: list[str], folder: Path) -> Path:
    """The turn's files as they are now in one zip in ``folder``, which keeps only the latest few."""
    paths = [p for row in _turn(ids) if (p := Path(row["path"])).is_file()]
    if not paths:
        raise FileNotFoundError("None of these files is there any more")
    try:
        base = Path(os.path.commonpath([p.parent for p in paths]))
    except ValueError:  # different drives
        base = None
    folder.mkdir(parents=True, exist_ok=True)
    for old in sorted(folder.glob("files-*.zip"), key=lambda p: p.stat().st_mtime, reverse=True)[4:]:
        with contextlib.suppress(OSError):
            old.unlink()
    target = folder / f"files-{time.strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:4]}.zip"
    names: set[str] = set()
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, strict_timestamps=False) as out:
        for path in paths:
            name, n = path.relative_to(base).as_posix() if base else path.name, 1
            while name.lower() in names:
                n += 1
                name = f"{path.stem} ({n}){path.suffix}"
            names.add(name.lower())
            out.write(path, name)
    return target


def restore(ids: list[str], *, redo: bool = False, paths: Optional[list[str]] = None,
            force: bool = False) -> dict[str, Any]:
    """Put the turn's files back (``redo``: forward again). A file edited since is left alone unless ``force``. What is
    replaced is kept first, so either way can be taken again."""
    wanted = {_key(p) for p in paths} if paths else None
    done, skipped, failed = [], [], []
    with _lock:
        for row in _turn(ids):
            path = Path(row["path"])
            if wanted is not None and _key(row["path"]) not in wanted:
                continue
            # After "undo anyway", forward means the person's own words that were replaced, not the agent's.
            goal = (row["forced"] or row["after"]) if redo else row["before"]
            now = _digest(path)
            if now == goal:
                continue
            if _state(row, now) == "edited" and not force:
                skipped.append(row["path"])
                continue
            try:
                forced = _state(row, now) == "edited"
                if now is not None:
                    _keep(path, now)
                    if forced:
                        _mark(row, now)
                source = None if goal is None else _kept_copy(goal) if redo else row["copy"]
                if goal is None:
                    path.unlink(missing_ok=True)
                elif source is None or _digest(source) != goal:
                    raise FileNotFoundError("the kept copy is gone")
                else:
                    path.parent.mkdir(parents=True, exist_ok=True)
                    part = path.with_name(path.name + ".undo-part")
                    shutil.copyfile(source, part)
                    os.replace(part, path)
                if redo and row["forced"]:
                    _mark(row, None)
                done.append(row["path"])
            except OSError as exc:
                failed.append({"path": row["path"], "error": str(exc)})
    return {"done": done, "skipped": skipped, "failed": failed, "files": status(ids)}


def _kept_copy(digest: str) -> Path:
    return _root() / f"replaced-{digest[:32]}" / "content"


def _keep(path: Path, digest: str) -> None:
    """The content about to be replaced, so an undo can itself be undone."""
    copy = _kept_copy(digest)
    if _digest(copy) != digest:  # absent, or cut short by a full disk
        copy.parent.mkdir(parents=True, exist_ok=True)
        part = copy.with_name("content.part")
        shutil.copyfile(path, part)
        if _digest(part) != digest:
            raise OSError("the current content could not be kept first")
        os.replace(part, copy)


def _mark(row: dict[str, Any], digest: Optional[str]) -> None:
    """Remember (or forget) which content of the person's an "undo anyway" replaced."""
    record = _load(row["home"]) or {"files": []}
    for kept in record["files"]:
        if _key(kept["path"]) == _key(row["path"]):
            kept["forced"] = digest
    _save(row["home"], record)
