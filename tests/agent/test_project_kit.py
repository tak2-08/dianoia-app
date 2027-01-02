"""A chat without file tools gets its project's instructions, notes and files in its prompt."""
from __future__ import annotations

import pytest

from agent.project_kit import chat_project_context


@pytest.fixture
def project(tmp_path, monkeypatch):
    from hermes_cli import projects_db

    monkeypatch.setenv("HERMES_HOME", str(tmp_path / "home"))
    root = tmp_path / "thesis"
    (root / ".hermes" / "knowledge").mkdir(parents=True)
    with projects_db.connect_closing() as conn:
        projects_db.create_project(conn, name="논문", primary_path=str(root))
    return root


def test_instructions_notes_and_files_go_in_without_the_pointer_block(project):
    (project / ".hermes.md").write_text(
        "표로 답한다.\n\n<!-- hermes-project-kit -->\nread .hermes/memory.md\n<!-- /hermes-project-kit -->\n", encoding="utf-8")
    (project / ".hermes" / "memory.md").write_text("- 마감은 금요일", encoding="utf-8")
    (project / ".hermes" / "knowledge" / "a.md").write_text("본문 A", encoding="utf-8")
    text = chat_project_context(project, 32768)
    assert all(part in text for part in ('Project "논문"', "표로 답한다.", "마감은 금요일", "## File: a.md", "본문 A"))
    assert "hermes-project-kit" not in text and "too large" not in text


def test_files_over_the_budget_are_named_not_cut(project):
    knowledge = project / ".hermes" / "knowledge"
    (knowledge / "big.md").write_text("word " * 20_000, encoding="utf-8")
    (knowledge / "small.md").write_text("작은 파일", encoding="utf-8")
    (project / ".hermes" / "analysis.md").write_text("## big.md\n요약", encoding="utf-8")
    text = chat_project_context(project, 32768)
    assert "작은 파일" in text and "word word" not in text
    assert "too large to include here: big.md" in text and "요약" in text


def test_nothing_outside_a_project_or_in_an_empty_one(project, tmp_path):
    (tmp_path / ".hermes.md").write_text("other rules", encoding="utf-8")
    assert [chat_project_context(where) for where in (project, tmp_path, None)] == ["", "", ""]
