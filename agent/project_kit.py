"""What a project folder gives its chats: instructions, reference files and notes, kept as plain files in the folder.

Work and code chats read the instructions file as the folder's context file and open the rest with their file tools. A
chat-mode session has no file tools, so ``chat_project_context`` puts the same material into its prompt, within a budget.
"""
from __future__ import annotations

import logging
from pathlib import Path

logger = logging.getLogger(__name__)

KIT_BEGIN = "<!-- hermes-project-kit -->"
KIT_END = "<!-- /hermes-project-kit -->"
KIT_DIR = ".hermes"
KNOWLEDGE_DIR = "knowledge"
INSTRUCTION_FILES = (".hermes.md", "AGENTS.md", "CLAUDE.md")
_MAX_FILE_BYTES = 2 * 1024 * 1024


def instructions_file(root: Path) -> Path:
    for name in INSTRUCTION_FILES:
        candidate = root / name
        if candidate.is_file():
            return candidate
    return root / INSTRUCTION_FILES[0]


def read_text(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError):
        return ""


def strip_block(text: str) -> str:
    """*text* without the managed block that points at the files and notes."""
    start = text.find(KIT_BEGIN)
    end = text.find(KIT_END)
    if start == -1 or end == -1 or end < start:
        return text.strip("\n")
    return (text[:start].rstrip("\n") + "\n" + text[end + len(KIT_END):].lstrip("\n")).strip("\n")


def knowledge_files(root: Path) -> list[Path]:
    folder = root / KIT_DIR / KNOWLEDGE_DIR
    if not folder.is_dir():
        return []
    return sorted((item for item in folder.iterdir()
                   if item.is_file() and not item.name.startswith(".") and not item.is_symlink()),
                  key=lambda item: item.name.lower())


def _project_at(cwd: str | Path | None):
    """(name, folder) of the registered project whose own folder *cwd* is, or None."""
    from hermes_cli import projects_db

    if not cwd:
        return None
    here = Path(cwd).expanduser().resolve()
    with projects_db.connect_closing() as conn:
        for project in projects_db.list_projects(conn):
            for folder in project.folders:
                try:
                    if Path(folder.path).expanduser().resolve() == here:
                        return project.name, here
                except (OSError, RuntimeError, ValueError):
                    continue
    return None


def chat_project_context(cwd: str | Path | None, context_length: int | None = None) -> str:
    """The project's instructions, notes and files as prompt text, or "" outside a project folder. Files go in whole, in
    name order, while they fit in a quarter of the model's window; the others are named, with the file index if there is
    one."""
    try:
        found = _project_at(cwd)
        return _render(*found, context_length) if found else ""
    except Exception:
        logger.warning("project context was skipped", exc_info=True)
        return ""


def _render(name: str, root: Path, context_length: int | None) -> str:
    from agent.model_metadata import estimate_tokens_rough
    from agent.prompt_builder import _scan_context_content, _truncate_content

    def part(title: str, path: Path, text: str) -> str:
        body = _truncate_content(_scan_context_content(text, path.name), path.name, context_length=context_length)
        return f"## {title}\n\n{body}"

    rules = instructions_file(root)
    notes = root / KIT_DIR / "memory.md"
    parts = [part(title, path, text) for title, path, text in (
        ("Instructions", rules, strip_block(read_text(rules))), ("Notes", notes, read_text(notes).strip())) if text]

    left = (context_length or 32768) // 4
    skipped: list[str] = []
    for path in knowledge_files(root):
        text = read_text(path).strip() if path.stat().st_size <= _MAX_FILE_BYTES else ""
        cost = estimate_tokens_rough(text)
        if text and cost <= left:
            left -= cost
            parts.append(f"## File: {path.name}\n\n{_scan_context_content(text, path.name)}")
        else:
            skipped.append(path.name)
    if skipped:
        index = root / KIT_DIR / "analysis.md"
        text = read_text(index).strip()
        if text:
            parts.append(part("Index of the files", index, text))
        parts.append("Files that are too large to include here: " + ", ".join(skipped) + ". When an answer needs one of "
                     "them, say that you cannot see it in this chat and suggest continuing in Work.")
    if not parts:
        return ""
    return (f'# Project "{name}"\n\nThis chat belongs to the project. Follow its instructions; use its notes and files as '
            "reference material.\n\n" + "\n\n".join(parts))
