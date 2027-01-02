"""Local management routes: translation with a disk cache, memory files and skill folders.

Everything here acts on files under the profile's own HERMES_HOME and needs no account.
"""

from __future__ import annotations

import contextvars
import hashlib
import json
import logging
import os
import queue
import re
import shutil
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from agent.project_kit import (
    KIT_BEGIN, KIT_DIR, KIT_END, KNOWLEDGE_DIR, instructions_file, knowledge_files, read_text, strip_block,
)
from hermes_cli.web_routers._common import client_error, config_scoped_to_thread, scoped_to_thread
from hermes_constants import get_hermes_home
from utils import atomic_write_text

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/local", tags=["local-manage"])

# ── Translation ──────────────────────────────────────────────────────────────

LANGUAGES = {
    "ko": "Korean", "en": "English", "ja": "Japanese", "zh": "Simplified Chinese",
    "zh-hant": "Traditional Chinese", "es": "Spanish", "fr": "French", "de": "German",
    "ru": "Russian", "pt": "Portuguese", "vi": "Vietnamese", "ar": "Arabic",
}
_MAX_TEXTS = 40
_MAX_TEXT_CHARS = 24_000
_BATCH_CHARS = 3_000
_BATCH_ITEMS = 8
_CACHE_LOCK = threading.Lock()


class TranslateRequest(BaseModel):
    texts: list[str]
    lang: str
    provider: Optional[str] = None
    model: Optional[str] = None
    cached_only: bool = False
    refresh: bool = False
    job: str = ""  # names this request, so that /translate/stop can end it


def _key(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _cache_path(lang: str) -> Path:
    return get_hermes_home() / "cache" / "translations" / f"{lang}.json"


def _load_cache(lang: str) -> dict:
    try:
        data = json.loads(_cache_path(lang).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _save_cache(lang: str, new: dict) -> None:
    with _CACHE_LOCK:
        data = _load_cache(lang)
        data.update(new)
        path = _cache_path(lang)
        path.parent.mkdir(parents=True, exist_ok=True)
        atomic_write_text(path, json.dumps(data, ensure_ascii=False, separators=(",", ":")))


def _local_endpoint(provider: Optional[str]) -> bool:
    """Whether the translating endpoint is a llama.cpp-style server on this machine."""
    from hermes_cli.config import load_config

    cfg = load_config()
    url = ""
    if provider:
        entry = (cfg.get("providers") or {}).get(provider)
        url = (entry or {}).get("base_url", "") if isinstance(entry, dict) else ""
    else:
        aux = (cfg.get("auxiliary") or {}).get("translation") or {}
        if aux.get("provider") and aux.get("provider") != "auto":
            return _local_endpoint(aux["provider"])
        model = cfg.get("model")
        url = model.get("base_url", "") if isinstance(model, dict) else ""
    return urlsplit(url or "").hostname in {"127.0.0.1", "localhost", "::1"}


class _Stopped(Exception):
    """The user pressed Stop."""


class _Jobs:
    """Running translations by name. A stop that overtakes its own start still counts."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._events: dict[str, threading.Event] = {}

    def get(self, job: str) -> threading.Event:
        with self._lock:
            if len(self._events) > 200:
                for key in list(self._events)[:100]:
                    self._events.pop(key)
            return self._events.setdefault(job, threading.Event())

    def drop(self, job: str) -> None:
        with self._lock:
            self._events.pop(job, None)


_JOBS = _Jobs()
_NEVER = threading.Event()
_MODEL_LOCK = threading.Lock()  # one translation at a time: a local model has one slot
_STALL_S = 180
_RETRY_WAITS_S = (2, 5)


def _call_model(system: str, user: str, request: TranslateRequest, max_tokens: int, cancel: threading.Event) -> tuple[str, bool]:
    """(reply, whether it is complete). The reply is streamed on its own thread, so a stop returns at once and closes the
    connection, which is what makes the model server itself stop generating."""
    from agent.auxiliary_client import call_llm

    extra = {"chat_template_kwargs": {"enable_thinking": False}} if _local_endpoint(request.provider) else None
    parts: queue.Queue = queue.Queue()
    ended = threading.Event()
    opened: list = []

    def close(stream) -> None:
        for item in (stream, getattr(stream, "response", None)):
            try:
                item.close()  # type: ignore[union-attr]
                return
            except Exception:
                continue

    def work() -> None:
        try:
            stream = call_llm(
                "translation", provider=request.provider or None, model=request.model or None,
                messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
                temperature=0.1, max_tokens=max_tokens, extra_body=extra, reasoning_config={"enabled": False},
                timeout=_STALL_S, stream=True)
            opened.append(stream)
            if getattr(stream, "choices", None):  # a provider that does not stream
                choice = stream.choices[0]
                parts.put(("text", choice.message.content or ""))
                parts.put(("end", getattr(choice, "finish_reason", None)))
                return
            reason = None
            try:
                for chunk in stream:
                    if ended.is_set():
                        return
                    for choice in getattr(chunk, "choices", None) or []:
                        reason = getattr(choice, "finish_reason", None) or reason
                        parts.put(("text", getattr(choice.delta, "content", None) or ""))
            finally:
                close(stream)
            parts.put(("end", reason))
        except Exception as exc:
            parts.put(("error", exc))

    threading.Thread(target=contextvars.copy_context().run, args=(work,), daemon=True, name="translate").start()
    text, waited = [], time.monotonic()
    try:
        while True:
            if cancel.is_set():
                raise _Stopped
            try:
                kind, value = parts.get(timeout=0.1)
            except queue.Empty:
                if time.monotonic() - waited > _STALL_S:
                    raise TimeoutError("The model did not answer in time.") from None
                continue
            waited = time.monotonic()
            if kind == "error":
                raise value
            if kind == "end":
                reply = re.sub(r"(?s)^\s*<think>.*?</think>", "", "".join(text)).strip()
                return reply, value != "length"
            text.append(value)
    except BaseException:
        ended.set()
        for stream in opened:  # do not wait for its next word: the model may still be reading the text
            threading.Thread(target=close, args=(stream,), daemon=True).start()
        raise
    finally:
        ended.set()


def _passing(exc: Exception) -> bool:
    """Worth another try: the server is loading its model, busy, or dropped the connection."""
    status = getattr(exc, "status_code", None)
    return status in {408, 409, 425, 429, 500, 502, 503, 504} or isinstance(exc, ConnectionError) or bool(
        re.search(r"connection|temporarily|loading model", f"{type(exc).__name__} {exc}", re.I))


def _stream_complete(system: str, user: str, request: TranslateRequest, max_tokens: int, cancel: threading.Event) -> tuple[str, bool]:
    for wait in (*_RETRY_WAITS_S, None):
        try:
            return _call_model(system, user, request, max_tokens, cancel)
        except _Stopped:
            raise
        except Exception as exc:
            if wait is None or not _passing(exc):
                raise
            logger.info("translation: %s, trying again in %ss", type(exc).__name__, wait)
            if cancel.wait(wait):
                raise _Stopped from None
    raise AssertionError("unreachable")


def _complete(system: str, user: str, request: TranslateRequest, max_tokens: int) -> str:
    return _stream_complete(system, user, request, max_tokens, _NEVER)[0]


def _sound(source: str, made: str) -> bool:
    """Not empty and not a runaway: a small model that starts repeating itself must not fill the cache."""
    return bool(made.strip()) and len(made) <= 6 * len(source) + 300


def _translate_one(text: str, language: str, request: TranslateRequest, cancel: threading.Event) -> str:
    system = (
        f"Translate the user's text into {language}. Keep markdown, code blocks, commands, URLs, "
        "file names and product names unchanged. Output only the translation."
    )
    made, whole = _stream_complete(system, text, request, min(8000, 400 + len(text)), cancel)
    if not whole or not _sound(text, made):
        raise ValueError("The model did not finish this translation. Try again or pick another translation model.")
    return made


def _translate_batch(texts: list[str], language: str, request: TranslateRequest, cancel: threading.Event) -> dict[str, str]:
    """source -> translation, for the items that came back whole. The caller redoes the others one by one."""
    system = (
        f"Translate each numbered item into {language}. Keep markdown, code, URLs and product names unchanged. "
        "Reply with every item in the same form and order: <item id=\"1\">translation</item>. Nothing else."
    )
    payload = "\n".join(f'<item id="{n}">{text}</item>' for n, text in enumerate(texts, 1))
    reply, _ = _stream_complete(system, payload, request, min(8000, 600 + len(payload)), cancel)
    found: dict[str, str] = {}
    for number, made in re.findall(r'(?s)<item id="?(\d+)"?>(.*?)</item>', reply):
        index = int(number) - 1
        if 0 <= index < len(texts) and _sound(texts[index], made):
            found[texts[index]] = made.strip()
    return found


def _batches(items: list[str]):
    batch: list[str] = []
    size = 0
    for text in items:
        if batch and (len(batch) >= _BATCH_ITEMS or size + len(text) > _BATCH_CHARS):
            yield batch
            batch, size = [], 0
        batch.append(text)
        size += len(text)
    if batch:
        yield batch


def _translate_all(texts: list[str], language: str, request: TranslateRequest, cancel: threading.Event, keep) -> Optional[str]:
    """Translate ``texts``, handing each finished one to ``keep`` at once. Returns the last error, if any item failed."""
    error = None
    while not _MODEL_LOCK.acquire(timeout=0.2):
        if cancel.is_set():
            raise _Stopped
    try:
        for batch in _batches(texts):
            done: dict[str, str] = {}
            if len(batch) > 1:
                done = _translate_batch(batch, language, request, cancel)
                keep(done)
            for text in batch:
                if text in done:
                    continue
                try:
                    keep({text: _translate_one(text, language, request, cancel)})
                except ValueError as exc:  # this item only
                    error = client_error(exc)
    finally:
        _MODEL_LOCK.release()
    return error


@router.post("/translate")
async def translate(body: TranslateRequest, profile: Optional[str] = None):
    """``translations[i]`` is None when ``texts[i]`` has no cached translation and none was made."""
    language = LANGUAGES.get(body.lang)
    if language is None:
        raise HTTPException(status_code=400, detail="Unsupported language.")
    if len(body.texts) > _MAX_TEXTS or any(len(t) > _MAX_TEXT_CHARS for t in body.texts):
        raise HTTPException(status_code=400, detail="Too much text in one request.")

    def _run():
        cache = _load_cache(body.lang)
        out: list[Optional[str]] = [None if body.refresh else cache.get(_key(t)) for t in body.texts]
        error, stopped, done = None, False, {}

        def keep(made: dict[str, str]) -> None:
            done.update(made)
            if made:
                _save_cache(body.lang, {_key(t): r for t, r in made.items()})

        if not body.cached_only:
            missing = list(dict.fromkeys(t for t, made in zip(body.texts, out) if made is None and t.strip()))
            cancel = _JOBS.get(body.job) if body.job else _NEVER
            try:
                error = _translate_all(missing, language, body, cancel, keep) if missing else None
            except _Stopped:
                stopped = True
            except Exception as exc:  # what is finished stays cached
                error = client_error(exc)
            finally:
                if body.job:
                    _JOBS.drop(body.job)
        return {"translations": [done.get(t, o) for t, o in zip(body.texts, out)], "error": error, "stopped": stopped}

    return await config_scoped_to_thread(profile, _run)


class StopTranslation(BaseModel):
    job: str


@router.post("/translate/stop")
async def stop_translation(body: StopTranslation):
    """End a running translation now; what is finished stays."""
    _JOBS.get(body.job).set()
    return {"ok": True}


# ── Memory files ─────────────────────────────────────────────────────────────

# id -> (path parts under HERMES_HOME, config key of the character budget, default budget)
_MEMORY_FILES = {
    "memory": (("memories", "MEMORY.md"), "memory_char_limit", 2200),
    "user": (("memories", "USER.md"), "user_char_limit", 1375),
    "soul": (("SOUL.md",), None, None),
}
_MAX_FILE_BYTES = 1_048_576


class MemoryWrite(BaseModel):
    id: str
    content: str


def _memory_path(file_id: str) -> Path:
    if file_id not in _MEMORY_FILES:
        raise HTTPException(status_code=404, detail="Unknown memory file.")
    return get_hermes_home().joinpath(*_MEMORY_FILES[file_id][0])


def _memory_info(file_id: str) -> dict:
    from hermes_cli.config import load_config

    path = _memory_path(file_id)
    _, key, default = _MEMORY_FILES[file_id]
    memory = load_config().get("memory") or {}
    try:
        content = path.read_text(encoding="utf-8-sig")
        modified = path.stat().st_mtime
    except OSError:
        content, modified = "", None
    return {
        "id": file_id,
        "name": path.name,
        "path": str(path),
        "content": content,
        "modified": modified,
        "limit": int(memory.get(key, default)) if key else None,
    }


@router.get("/memory")
async def memory_files(profile: Optional[str] = None):
    return await config_scoped_to_thread(profile, lambda: {"files": [_memory_info(i) for i in _MEMORY_FILES]})


@router.put("/memory")
async def write_memory_file(body: MemoryWrite, profile: Optional[str] = None):
    def _run():
        from tools.memory_tool_store import MemoryStore

        path = _memory_path(body.id)
        if len(body.content.encode("utf-8")) > _MAX_FILE_BYTES:
            raise HTTPException(status_code=400, detail="File is too large.")
        path.parent.mkdir(parents=True, exist_ok=True)
        with MemoryStore._file_lock(path):
            if path.exists():
                shutil.copy2(path, path.with_name(path.name + ".bak"))
            atomic_write_text(path, body.content)
        return _memory_info(body.id)

    return await scoped_to_thread(profile, _run)


class MemorySwitches(BaseModel):
    memory_enabled: Optional[bool] = None
    user_profile_enabled: Optional[bool] = None


def _memory_switches() -> dict:
    from hermes_cli.config import load_config_readonly

    memory = load_config_readonly().get("memory") or {}
    return {"memory_enabled": bool(memory.get("memory_enabled", True)),
            "user_profile_enabled": bool(memory.get("user_profile_enabled", True))}


@router.get("/memory/switches")
async def memory_switches(profile: Optional[str] = None):
    return await config_scoped_to_thread(profile, _memory_switches)


@router.put("/memory/switches")
async def set_memory_switches(body: MemorySwitches, profile: Optional[str] = None):
    def _run():
        from hermes_cli.config import load_config, save_config

        config = load_config()
        memory = config.setdefault("memory", {})
        for key in ("memory_enabled", "user_profile_enabled"):
            value = getattr(body, key)
            if value is not None:
                memory[key] = value
        save_config(config)
        return _memory_switches()

    return await scoped_to_thread(profile, _run)


# ── Memory briefing ──────────────────────────────────────────────────────────
# The model groups the memory entries by topic and writes a short overview. It is kept in a cache
# file keyed by a hash of the entries, so a changed memory is shown as "out of date" until redone.

_BRIEFING_GROUPS = 8


class BriefingRequest(BaseModel):
    lang: str = "ko"
    provider: Optional[str] = None
    model: Optional[str] = None


def _memory_entries() -> list[dict]:
    """Every entry of USER.md and MEMORY.md as {file, index, text}."""
    rows: list[dict] = []
    for file_id in ("user", "memory"):
        try:
            content = _memory_path(file_id).read_text(encoding="utf-8-sig")
        except OSError:
            continue
        parts = [part.strip() for part in re.split(r"\r?\n§\r?\n", content)]
        rows.extend({"file": file_id, "index": i, "text": part} for i, part in enumerate(p for p in parts if p))
    return rows


def _entries_hash(rows: list[dict]) -> str:
    return hashlib.sha256(json.dumps([[r["file"], r["text"]] for r in rows], ensure_ascii=False).encode("utf-8")).hexdigest()


def _briefing_path() -> Path:
    return get_hermes_home() / "cache" / "memory_briefing.json"


def _briefing_state() -> dict:
    rows = _memory_entries()
    try:
        saved = json.loads(_briefing_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        saved = None
    if not isinstance(saved, dict) or not saved.get("groups"):
        return {"briefing": None, "stale": False, "count": len(rows)}
    return {"briefing": saved, "stale": saved.get("hash") != _entries_hash(rows), "count": len(rows)}


def _clean_briefing(reply: str, rows: list[dict]) -> dict:
    start, end = reply.find("{"), reply.rfind("}")
    try:
        data = json.loads(reply[start:end + 1])
    except ValueError as exc:
        raise ValueError("The model did not return a usable briefing.") from exc
    by_id = {f"{r['file'][0]}{r['index'] + 1}": r["text"] for r in rows}
    used: set[str] = set()
    groups = []
    for group in (data.get("groups") or [])[:_BRIEFING_GROUPS]:
        if not isinstance(group, dict):
            continue
        ids = [i for i in (group.get("items") or []) if isinstance(i, str) and i in by_id and i not in used]
        if not ids:
            continue
        used.update(ids)
        groups.append({
            "title": str(group.get("title") or "")[:40].strip() or "-",
            "note": str(group.get("note") or "")[:140].strip(),
            "items": [by_id[i] for i in ids],
        })
    rest = [text for key, text in by_id.items() if key not in used]
    if rest:
        groups.append({"title": "", "note": "", "items": rest})
    if not groups:
        raise ValueError("The model did not return a usable briefing.")
    return {"summary": str(data.get("summary") or "")[:500].strip(), "groups": groups}


@router.get("/memory/briefing")
async def memory_briefing(profile: Optional[str] = None):
    return await config_scoped_to_thread(profile, _briefing_state)


@router.post("/memory/briefing")
async def make_memory_briefing(body: BriefingRequest, profile: Optional[str] = None):
    language = LANGUAGES.get(body.lang, "English")

    def _run():
        rows = _memory_entries()
        if not rows:
            return {**_briefing_state(), "error": None}
        listing = "\n".join(
            f"[{r['file'][0]}{r['index'] + 1}] ({'about the user' if r['file'] == 'user' else 'note'}) {r['text']}" for r in rows
        )
        system = (
            f"You organise what an AI assistant remembers about its user. Write in {language}. Group the numbered "
            f"entries into at most {_BRIEFING_GROUPS} topics a non-expert would recognise (for example: the person, "
            "preferences, current projects, tools and setup). Use only what the entries say; never invent facts. "
            "Reply with only JSON: {\"summary\": \"two or three plain sentences about what is remembered\", "
            "\"groups\": [{\"title\": \"short topic name\", \"note\": \"one short line\", \"items\": [\"u1\", \"m2\"]}]}. "
            "Every entry id must appear in exactly one group."
        )
        error = None
        try:
            reply = _complete(system, listing, body, 1400)  # type: ignore[arg-type]
            made = _clean_briefing(reply, rows)
            path = _briefing_path()
            path.parent.mkdir(parents=True, exist_ok=True)
            atomic_write_text(path, json.dumps({**made, "hash": _entries_hash(rows), "made": time.time(), "lang": body.lang}, ensure_ascii=False))
        except Exception as exc:
            error = client_error(exc)
        return {**_briefing_state(), "error": error}

    return await config_scoped_to_thread(profile, _run)


# ── Skill folders ────────────────────────────────────────────────────────────

_SKIP_DIRS = {"__pycache__", ".git", "node_modules", ".venv"}
_MAX_TREE = 1000


class SkillFileWrite(BaseModel):
    name: str
    path: str
    content: str


class SkillRef(BaseModel):
    name: str
    path: Optional[str] = None


def _skill_dir(name: str) -> Path:
    from tools.skill_manager_tool import _find_skill

    found = _find_skill(name)
    if not found:
        raise HTTPException(status_code=404, detail=f"Skill '{name}' not found.")
    return Path(found["path"])


def _inside(root: Path, rel: str) -> Path:
    target = root / rel
    if not rel or Path(rel).is_absolute() or ".." in Path(rel).parts:
        raise HTTPException(status_code=400, detail="Invalid path.")
    try:
        target.resolve().relative_to(root.resolve())
    except (ValueError, OSError):
        raise HTTPException(status_code=400, detail="Path escapes the skill folder.") from None
    return target


def _clear_skill_cache() -> None:
    try:
        from agent.prompt_builder import clear_skills_system_prompt_cache

        clear_skills_system_prompt_cache(clear_snapshot=True)
    except Exception:
        pass


@router.get("/skill/tree")
async def skill_tree(name: str, profile: Optional[str] = None):
    def _run():
        root = _skill_dir(name)
        entries = []
        for path in sorted(root.rglob("*"), key=lambda p: p.as_posix().lower()):
            rel = path.relative_to(root)
            if _SKIP_DIRS.intersection(rel.parts):
                continue
            is_dir = path.is_dir()
            entries.append({"path": rel.as_posix(), "dir": is_dir, "size": 0 if is_dir else path.stat().st_size})
            if len(entries) >= _MAX_TREE:
                break
        return {"root": str(root), "entries": entries}

    return await config_scoped_to_thread(profile, _run)


@router.get("/skill/file")
async def skill_file(name: str, path: str, profile: Optional[str] = None):
    def _run():
        target = _inside(_skill_dir(name), path)
        if not target.is_file():
            raise HTTPException(status_code=404, detail="File not found.")
        size = target.stat().st_size
        content = None
        if size <= _MAX_FILE_BYTES:
            try:
                content = target.read_text(encoding="utf-8-sig")
            except UnicodeDecodeError:
                content = None
        if content is not None and "\x00" in content:
            content = None
        return {"path": path, "size": size, "content": content}

    return await config_scoped_to_thread(profile, _run)


@router.put("/skill/file")
async def write_skill_file(body: SkillFileWrite, profile: Optional[str] = None):
    def _run():
        if len(body.content.encode("utf-8")) > _MAX_FILE_BYTES:
            raise HTTPException(status_code=400, detail="File is too large.")
        if body.path == "SKILL.md":  # keeps the frontmatter checks of the normal editor
            from tools.skill_manager_tool import _edit_skill

            result = _edit_skill(body.name, body.content)
            if not result.get("success"):
                raise HTTPException(status_code=400, detail=result.get("error", "Failed to save SKILL.md."))
        else:
            target = _inside(_skill_dir(body.name), body.path)
            if target.is_dir():
                raise HTTPException(status_code=400, detail="That path is a folder.")
            target.parent.mkdir(parents=True, exist_ok=True)
            atomic_write_text(target, body.content, preserve_mode=True)
        _clear_skill_cache()
        return {"ok": True}

    return await scoped_to_thread(profile, _run)


def _trash(root: Path, target: Path) -> None:
    """Move *target* to the skills trash so a deletion can be undone."""
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S%f")
    dest = get_hermes_home() / "skills" / ".trash" / stamp / root.name / target.relative_to(root)
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(target), str(dest))


@router.delete("/skill/file")
async def delete_skill_file(body: SkillRef, profile: Optional[str] = None):
    def _run():
        root = _skill_dir(body.name)
        target = _inside(root, body.path or "")
        if body.path == "SKILL.md":
            raise HTTPException(status_code=400, detail="Delete the whole skill to remove SKILL.md.")
        if not target.exists():
            raise HTTPException(status_code=404, detail="File not found.")
        _trash(root, target)
        _clear_skill_cache()
        return {"ok": True}

    return await scoped_to_thread(profile, _run)


@router.delete("/skill")
async def delete_skill(body: SkillRef, profile: Optional[str] = None):
    """Archive a local skill (built-ins included, which also stops them being re-seeded)."""

    def _run():
        from tools import skill_usage

        name = body.name
        root = skill_usage._find_skill_dir(name)
        if root is None:
            raise HTTPException(status_code=400, detail="Only skills in this profile's folder can be deleted.")
        if skill_usage.is_protected_builtin(name):
            raise HTTPException(status_code=400, detail="This built-in skill is required by the app.")
        if skill_usage.is_hub_installed(name):
            raise HTTPException(status_code=400, detail="Uninstall hub skills from the market.")
        archive = skill_usage._archive_dir()
        archive.mkdir(parents=True, exist_ok=True)
        dest = archive / name
        if dest.exists():
            dest = archive / f"{root.name}-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}"
        ok, message = skill_usage._relocate(root, dest, name, "archive", complete_package=True, skill=name)
        if not ok:
            raise HTTPException(status_code=400, detail=message)
        _clear_skill_cache()
        return {"ok": True, "archived_to": str(dest)}

    return await scoped_to_thread(profile, _run)


# ── Adding a skill from a folder on this computer ────────────────────────────

# Where other coding agents keep their skills, relative to the user's home folder.
_OTHER_AGENT_SKILLS = (("Claude Code", ".claude/skills"), ("Codex", ".codex/skills"), ("Agents", ".agents/skills"))
_MAX_IMPORT_BYTES = 20 * 1024 * 1024


class SkillImport(BaseModel):
    path: str


def _skill_meta(folder: Path) -> Optional[dict]:
    """``{name, description, path}`` of a skill folder, or None when it holds no readable SKILL.md."""
    try:
        content = (folder / "SKILL.md").read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError):
        return None
    head = content.split("\n---", 1)[0] if content.startswith("---") else ""
    fields = dict(re.findall(r"(?m)^(name|description):[ \t]*(.*?)[ \t]*\r?$", head))
    return {
        "name": fields.get("name", "").strip("\"'") or folder.name,
        "description": fields.get("description", "").strip("\"'").lstrip(">|").strip(),
        "path": str(folder),
    }


@router.get("/skill/sources")
async def skill_sources(profile: Optional[str] = None):
    def _run():
        from tools.skill_manager_tool import _find_skill

        found = []
        for agent, rel in _OTHER_AGENT_SKILLS:
            root = Path.home() / rel
            if not root.is_dir():
                continue
            for folder in sorted(p for p in root.iterdir() if p.is_dir()):
                meta = _skill_meta(folder)
                if meta:
                    found.append({**meta, "agent": agent, "installed": bool(_find_skill(folder.name))})
        return {"skills": found}

    return await config_scoped_to_thread(profile, _run)


@router.post("/skill/import")
async def import_skill(body: SkillImport, profile: Optional[str] = None):
    def _run():
        from tools.skill_manager_tool import _find_skill, _validate_frontmatter, _validate_name

        source = Path(body.path.strip().strip('"')).expanduser()
        if source.name.lower() == "skill.md":
            source = source.parent
        meta = _skill_meta(source) if source.is_absolute() else None
        if not meta:
            raise HTTPException(status_code=400, detail="Choose a folder that contains a SKILL.md file.")
        content = (source / "SKILL.md").read_text(encoding="utf-8-sig")
        name = meta["name"] if not _validate_name(meta["name"]) else source.name.lower().replace(" ", "-")
        error = _validate_name(name) or _validate_frontmatter(content)
        if error:
            raise HTTPException(status_code=400, detail=error)
        if _find_skill(name):
            raise HTTPException(status_code=400, detail=f"A skill named '{name}' is already installed.")
        files = []
        total = 0
        for root, dirs, names in os.walk(source):  # does not follow directory links
            dirs[:] = [d for d in dirs if d not in _SKIP_DIRS and not Path(root, d).is_symlink()]
            for file in names:
                path = Path(root, file)
                if path.is_symlink():
                    continue
                total += path.stat().st_size
                files.append(path)
                if total > _MAX_IMPORT_BYTES or len(files) > _MAX_TREE:
                    raise HTTPException(status_code=400, detail="This folder is too large to be a skill.")
        target = get_hermes_home() / "skills" / name
        if target.exists():
            raise HTTPException(status_code=400, detail=f"{target} already exists.")
        for path in files:
            out = target / path.relative_to(source)
            out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, out)
        _clear_skill_cache()
        return {"name": name, "path": str(target)}

    return await scoped_to_thread(profile, _run)


# ── Project kit: instructions, reference files and notes for a project folder ──
#
# A Hermes project is a named set of folders. Hermes already reads AGENTS.md / .hermes.md from the working
# folder into every chat, so a project's *instructions* are that file (an existing one is edited in place and
# never shadowed), its *reference files* live in <folder>/.hermes/knowledge/ and its *notes* in
# <folder>/.hermes/memory.md. A two-line managed block in the instructions file tells the agent where they are;
# the files themselves are read on demand, so a project costs no prompt tokens until something is used.

_MAX_KNOWLEDGE_FILE = 2 * 1024 * 1024
_MAX_KNOWLEDGE_FILES = 200
_TEXT_SUFFIXES = {
    ".md", ".txt", ".csv", ".tsv", ".json", ".yaml", ".yml", ".toml", ".xml", ".html", ".htm", ".css", ".js", ".ts",
    ".tsx", ".jsx", ".py", ".rs", ".go", ".java", ".c", ".cpp", ".h", ".sh", ".sql", ".log", ".ini", ".cfg", ".rst",
}


class KitRef(BaseModel):
    path: str


class KitWrite(KitRef):
    content: str


class KitFile(KitRef):
    name: str
    content: Optional[str] = None


def _kit_root(path: str) -> Path:
    """The project folder *path*, only when it is a folder of a project registered in this profile."""
    from hermes_cli import projects_db

    try:
        root = Path(path).expanduser().resolve()
    except (OSError, RuntimeError, ValueError):
        raise HTTPException(status_code=400, detail="Not a valid folder.")
    if not root.is_dir():
        raise HTTPException(status_code=404, detail="The folder does not exist.")
    with projects_db.connect_closing() as conn:
        for project in projects_db.list_projects(conn):
            for folder in project.folders:
                try:
                    if Path(folder.path).expanduser().resolve() == root:
                        return root
                except (OSError, RuntimeError, ValueError):
                    continue
    raise HTTPException(status_code=403, detail="This folder does not belong to a project.")


def _knowledge_dir(root: Path) -> Path:
    return root / KIT_DIR / KNOWLEDGE_DIR


def _knowledge_file(root: Path, name: str) -> Path:
    if not name or name != Path(name).name or name.startswith(".") or "\\" in name or "/" in name:
        raise HTTPException(status_code=400, detail="Use a plain file name.")
    return _knowledge_dir(root) / name


_TOKEN_CACHE: dict[tuple[str, float, int], int] = {}


def _file_tokens(path: Path, stat) -> int:
    """Rough token cost of reading a reference file whole (cached by path, mtime and size)."""
    key = (str(path), stat.st_mtime, stat.st_size)
    if key not in _TOKEN_CACHE:
        from agent.model_metadata import estimate_tokens_rough

        _TOKEN_CACHE[key] = estimate_tokens_rough(read_text(path)) if stat.st_size <= _MAX_KNOWLEDGE_FILE else stat.st_size // 3
    return _TOKEN_CACHE[key]


def _context_length() -> int:
    try:
        from hermes_cli.config import load_config_readonly

        value = (load_config_readonly().get("model") or {}).get("context_length")
        if isinstance(value, int) and value > 0:
            return value
    except Exception:
        pass
    return 32768


def _analysis_info(root: Path, knowledge: list[dict]) -> dict:
    """The model-written index of the reference files (.hermes/analysis.md) and whether it still matches them."""
    target = root / KIT_DIR / "analysis.md"
    if not target.is_file():
        return {"exists": False, "stale": bool(knowledge), "modified": None, "content": ""}
    modified = target.stat().st_mtime
    text = read_text(target)
    stale = any(row["modified"] > modified for row in knowledge) or any(row["name"] not in text for row in knowledge)
    return {"exists": True, "stale": stale, "modified": modified, "content": text}


def _knowledge_list(root: Path) -> list[dict]:
    rows = []
    for item in knowledge_files(root):
        stat = item.stat()
        rows.append({"name": item.name, "size": stat.st_size, "modified": stat.st_mtime, "tokens": _file_tokens(item, stat)})
    return rows


def _kit_block(root: Path) -> str:
    lines = []
    if _knowledge_list(root):
        lines.append(f"Reference files for this project are in {KIT_DIR}/{KNOWLEDGE_DIR}/ - list them and read what the task needs.")
        if (root / KIT_DIR / "analysis.md").is_file():
            lines.append(f"{KIT_DIR}/analysis.md is an index of those files (summary, key points, links) - read it before opening a file.")
    memory = root / KIT_DIR / "memory.md"
    if memory.is_file() and read_text(memory).strip():
        lines.append(f"Project notes are in {KIT_DIR}/memory.md - read them first; add durable facts there (short bullets).")
    return f"{KIT_BEGIN}\n" + "\n".join(lines) + f"\n{KIT_END}" if lines else ""


def _sync_kit_block(root: Path) -> None:
    """Keep the pointer block of the instructions file in step with what the project holds."""
    target = instructions_file(root)
    existing = read_text(target) if target.is_file() else ""
    body = strip_block(existing)
    block = _kit_block(root)
    text = (body + ("\n\n" if body and block else "") + block).strip("\n")
    if text == existing.strip("\n"):
        return
    if text:
        atomic_write_text(target, text + "\n")
    elif target.is_file():
        atomic_write_text(target, "")


def _kit_info(root: Path) -> dict:
    target = instructions_file(root)
    memory = root / KIT_DIR / "memory.md"
    knowledge = _knowledge_list(root)
    return {
        "path": str(root),
        "instructions": {"file": target.name, "exists": target.is_file(), "content": strip_block(read_text(target)) if target.is_file() else ""},
        "knowledge": knowledge,
        "memory": {"content": read_text(memory) if memory.is_file() else ""},
        "analysis": _analysis_info(root, knowledge),
        "usage": {"tokens": sum(row["tokens"] for row in knowledge), "context_length": _context_length()},
        "limits": {"file_bytes": _MAX_KNOWLEDGE_FILE, "files": _MAX_KNOWLEDGE_FILES},
    }


class FolderName(BaseModel):
    name: str


_RESERVED_NAMES = {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)), *(f"lpt{i}" for i in range(1, 10))}


def _folder_name(name: str) -> str:
    """*name* as a folder name that Windows, macOS and Linux all accept. Hangul stays."""
    text = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', " ", name)
    text = re.sub(r"\s+", " ", text).strip(" .")[:60].strip(" .")
    return f"{text} project" if text.split(".")[0].strip().lower() in _RESERVED_NAMES else text or "project"


@router.post("/project/folder")
async def create_project_folder(body: FolderName, profile: Optional[str] = None):
    """Make a new, empty folder for a project inside the work folder; a taken name gets a number."""

    def _run():
        from agent.workspace_guard import default_work_dir

        parent = default_work_dir() / "projects"
        name = _folder_name(body.name)
        try:
            parent.mkdir(parents=True, exist_ok=True)
            for number in range(1, 1000):
                folder = parent / (name if number == 1 else f"{name} {number}")
                try:
                    folder.mkdir()
                except FileExistsError:
                    continue
                return {"path": str(folder)}
        except OSError as exc:
            raise HTTPException(status_code=500, detail=f"Could not make the folder: {exc.strerror or exc}")
        raise HTTPException(status_code=409, detail="Too many folders with this name.")

    return await scoped_to_thread(profile, _run)


@router.get("/project/kit")
async def project_kit(path: str, profile: Optional[str] = None):
    def _run():
        root = _kit_root(path)
        if (root / KIT_DIR / "analysis.md").is_file():
            _sync_kit_block(root)  # the model wrote the analysis itself; make the pointer follow
        return _kit_info(root)

    return await scoped_to_thread(profile, _run)


@router.put("/project/instructions")
async def write_project_instructions(body: KitWrite, profile: Optional[str] = None):
    def _run():
        root = _kit_root(body.path)
        if len(body.content.encode("utf-8")) > 200_000:
            raise HTTPException(status_code=400, detail="Instructions are too long.")
        target = instructions_file(root)
        if target.is_file():
            shutil.copy2(target, target.with_name(target.name + ".bak"))
        atomic_write_text(target, body.content.strip("\n") + "\n" if body.content.strip() else "")
        _sync_kit_block(root)
        return _kit_info(root)

    return await scoped_to_thread(profile, _run)


@router.put("/project/memory")
async def write_project_memory(body: KitWrite, profile: Optional[str] = None):
    def _run():
        root = _kit_root(body.path)
        if len(body.content.encode("utf-8")) > 200_000:
            raise HTTPException(status_code=400, detail="Notes are too long.")
        target = root / KIT_DIR / "memory.md"
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.is_file():
            shutil.copy2(target, target.with_name(target.name + ".bak"))
        atomic_write_text(target, body.content)
        _sync_kit_block(root)
        return _kit_info(root)

    return await scoped_to_thread(profile, _run)


@router.get("/project/knowledge")
async def project_knowledge_file(path: str, name: str, profile: Optional[str] = None):
    def _run():
        root = _kit_root(path)
        target = _knowledge_file(root, name)
        if not target.is_file() or target.is_symlink():
            raise HTTPException(status_code=404, detail="File not found.")
        if target.stat().st_size > _MAX_KNOWLEDGE_FILE:
            raise HTTPException(status_code=413, detail="File is too large to show.")
        try:
            return {"name": name, "content": target.read_text(encoding="utf-8")}
        except UnicodeDecodeError:
            return {"name": name, "content": None}

    return await config_scoped_to_thread(profile, _run)


@router.put("/project/knowledge")
async def write_project_knowledge(body: KitFile, profile: Optional[str] = None):
    def _run():
        root = _kit_root(body.path)
        target = _knowledge_file(root, body.name)
        if target.suffix.lower() not in _TEXT_SUFFIXES:
            raise HTTPException(status_code=400, detail="Only text files can be added (md, txt, csv, json, code ...).")
        content = body.content or ""
        if len(content.encode("utf-8")) > _MAX_KNOWLEDGE_FILE:
            raise HTTPException(status_code=413, detail="File is larger than 2 MB.")
        if not target.exists() and len(_knowledge_list(root)) >= _MAX_KNOWLEDGE_FILES:
            raise HTTPException(status_code=400, detail="Too many files in this project.")
        target.parent.mkdir(parents=True, exist_ok=True)
        atomic_write_text(target, content)
        _sync_kit_block(root)
        return _kit_info(root)

    return await scoped_to_thread(profile, _run)


@router.delete("/project/knowledge")
async def delete_project_knowledge(body: KitFile, profile: Optional[str] = None):
    """Move a reference file to .hermes/knowledge/.trash (it can be restored by hand)."""

    def _run():
        root = _kit_root(body.path)
        target = _knowledge_file(root, body.name)
        if not target.is_file():
            raise HTTPException(status_code=404, detail="File not found.")
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
        dest = _knowledge_dir(root) / ".trash" / stamp / target.name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(target), str(dest))
        _sync_kit_block(root)
        return _kit_info(root)

    return await scoped_to_thread(profile, _run)
