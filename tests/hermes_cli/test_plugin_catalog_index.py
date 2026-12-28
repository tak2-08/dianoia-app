"""The one-file index of the in-tree catalog gives the same entries as the YAML files, and never a stale one."""
import json
import os

import pytest

from hermes_cli import plugin_catalog as pc

ENTRY = """name: {name}
description: {description}
repo: https://github.com/example/{name}
sha: {sha}
tier: community
"""


def _write(root, name, description="first"):
    (root / f"{name}.yaml").write_text(ENTRY.format(name=name, description=description, sha="a" * 40), encoding="utf-8")


@pytest.fixture
def catalog(tmp_path):
    for name in ("alpha", "beta"):
        _write(tmp_path, name)
    assert [e.name for e in pc.load_catalog(tmp_path)] == ["alpha", "beta"]
    return tmp_path


def test_index_gives_the_same_entries_without_opening_yaml(catalog, monkeypatch):
    before = pc.load_catalog(catalog)
    assert pc.write_catalog_index(catalog) == 2
    monkeypatch.setattr(pc, "_read_yaml", lambda path: pytest.fail(f"opened {path}"))
    assert pc.load_catalog(catalog) == before


def test_changed_added_and_deleted_files_win_over_the_index(catalog):
    pc.write_catalog_index(catalog)
    _write(catalog, "alpha", "second, longer")
    _write(catalog, "gamma")
    os.remove(catalog / "beta.yaml")
    assert [(e.name, e.description) for e in pc.load_catalog(catalog)] == [("alpha", "second, longer"), ("gamma", "first")]


@pytest.mark.parametrize("text", ["not json", json.dumps({"version": 999}), "[]"])
def test_a_bad_index_is_ignored(catalog, text):
    (catalog / pc.CATALOG_INDEX).write_text(text, encoding="utf-8")
    assert len(pc.load_catalog(catalog)) == 2
