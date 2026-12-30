"""The agent's file changes can be put back per finished answer, without touching what the person edited since."""

from __future__ import annotations

import json

import pytest

from tools import file_undo


@pytest.fixture
def work(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path / "home"))
    monkeypatch.setattr(file_undo, "get_hermes_home", lambda: tmp_path / "home")
    monkeypatch.setattr("terminal_backends.workspace_paths._resolve_path_for_task", lambda p, _task: p)
    folder = tmp_path / "작업"
    folder.mkdir()
    return folder


def write(path, text, call, name="write_file", args=None):
    with file_undo.around(name, args or {"path": str(path)}, call, "default"):
        if text is None:
            path.unlink()
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(text.encode())


def states(*ids):
    return {row["name"]: (row["change"], row["state"]) for row in file_undo.status(list(ids))}


def test_a_turn_goes_back_and_forward(work):
    old, new, gone = work / "old.txt", work / "sub" / "새 파일.md", work / "gone.txt"
    old.write_bytes(b"one\r\n"), gone.write_bytes(b"bye")
    write(old, "two", "c1"), write(old, "three", "c2"), write(new, "hello", "c3"), write(gone, None, "c4", "patch",
          {"patch": f"*** Begin Patch\n*** Delete File: {gone}\n*** End Patch"})
    ids = ["c1", "c2", "c3", "c4"]
    assert states(*ids) == {"old.txt": ("changed", "changed"), "새 파일.md": ("created", "changed"), "gone.txt": ("deleted", "changed")}

    assert len(file_undo.restore(ids)["done"]) == 3
    assert (old.read_bytes(), new.exists(), gone.read_bytes()) == (b"one\r\n", False, b"bye")
    assert {state for _, state in states(*ids).values()} == {"undone"}

    assert len(file_undo.restore(ids, redo=True)["done"]) == 3
    assert (old.read_text(), new.read_text(), gone.exists()) == ("three", "hello", False)


def test_later_edits_by_the_person_are_left_alone(work):
    path = work / "a.txt"
    path.write_text("mine")
    write(path, "agent", "c1")
    path.write_text("mine again")
    result = file_undo.restore(["c1"])
    assert result["skipped"] == [str(path)] and path.read_text() == "mine again"
    assert file_undo.restore(["c1"], force=True)["done"] == [str(path)] and path.read_text() == "mine"


def test_only_the_chosen_file(work):
    a, b = work / "a.txt", work / "b.txt"
    write(a, "a", "c1"), write(b, "b", "c2")
    file_undo.restore(["c1", "c2"], paths=[str(a)])
    assert not a.exists() and b.read_text() == "b"


def test_a_call_that_changes_nothing_leaves_no_record(work):
    path = work / "same.txt"
    path.write_text("same")
    write(path, "same", "c1")
    with pytest.raises(RuntimeError), file_undo.around("write_file", {"path": str(work / "x.txt")}, "c2", "default"):
        raise RuntimeError("refused")
    assert file_undo.status(["c1", "c2"]) == []


def test_the_same_call_twice_keeps_the_first_copy(work):
    path = work / "a.txt"
    path.write_text("one")
    write(path, "two", "c1"), write(path, "three", "c1")
    file_undo.restore(["c1"])
    assert path.read_text() == "one"


def test_other_tools_and_broken_records_are_harmless(work):
    write(work / "t.txt", "x", "c1", "terminal", {"command": "echo"})
    assert file_undo.status(["c1", "unknown"]) == []
    write(work / "a.txt", "x", "c2")
    folder = file_undo._root() / file_undo._name("c2")
    (folder / "record.json").write_text("{broken")
    assert file_undo.status(["c2"]) == []


def test_old_copies_go_first(work, monkeypatch):
    monkeypatch.setattr(file_undo, "MAX_BYTES", 2500)
    monkeypatch.setattr(file_undo, "_PRUNE_EVERY", 1)
    monkeypatch.setitem(file_undo._kept, "n", 0)
    path = work / "a.txt"
    path.write_text("x" * 1000)
    for i in range(5):
        write(path, str(i) * 1000, f"c{i}")
    file_undo._prune(file_undo._root())
    left = [f"c{i}" for i in range(5) if file_undo._load(file_undo._root() / file_undo._name(f"c{i}"))]
    assert left and "c0" not in left
    assert json.dumps(file_undo.status(left))


def test_both_ends_of_a_move(work):
    old, new = work / "a.txt", work / "b.txt"
    old.write_text("x")
    with file_undo.around("patch", {"patch": f"*** Begin Patch\n*** Move File: {old} -> {new}\n*** End Patch"}, "c1", "default"):
        old.rename(new)
    assert states("c1") == {"a.txt": ("deleted", "changed"), "b.txt": ("created", "changed")}
    file_undo.restore(["c1"])
    assert old.read_text() == "x" and not new.exists()


def test_an_id_used_by_two_answers_offers_no_undo(work):
    path = work / "a.txt"
    path.write_text("v0")
    for turn, text in (("chat-a/1", "v1"), ("chat-b/1", "v2")):
        with file_undo.around("write_file", {"path": str(path)}, "call_0", "default", turn):
            path.write_text(text)
    assert file_undo.status(["call_0"]) == []
    file_undo.restore(["call_0"], force=True)
    assert path.read_text() == "v2"


def test_undo_anyway_can_be_taken_back_to_the_persons_words(work):
    path = work / "a.txt"
    path.write_text("before")
    write(path, "agent", "c1")
    path.write_text("an hour of my edits")
    file_undo.restore(["c1"], force=True)
    assert path.read_text() == "before"
    file_undo.restore(["c1"], redo=True)
    assert path.read_text() == "an hour of my edits"


def test_a_cut_short_copy_is_made_again(work):
    path = work / "a.txt"
    write(path, "agent", "c1")
    half = file_undo._kept_copy(file_undo._digest(path))
    half.parent.mkdir(parents=True)
    half.write_text("age")
    file_undo.restore(["c1"]), file_undo.restore(["c1"], redo=True)
    assert path.read_text() == "agent"


def test_an_answer_is_pruned_whole_and_the_newest_stays(work, monkeypatch):
    monkeypatch.setattr(file_undo, "MAX_BYTES", 2500)
    path = work / "a.txt"
    path.write_text("x" * 1000)
    for i in range(6):
        with file_undo.around("write_file", {"path": str(path)}, f"c{i}", "default", f"turn-{i // 3}"):
            path.write_text(str(i) * 1000)
    file_undo._prune(file_undo._root())
    kept = [i for i in range(6) if file_undo._load(file_undo._root() / file_undo._name(f"c{i}"))]
    assert kept == [3, 4, 5]


def test_the_turn_s_files_go_into_one_zip(work, tmp_path):
    import zipfile

    write(work / "a" / "표.csv", "1", "z1"), write(work / "b.md", "글", "z2"), write(work / "gone.txt", "x", "z3")
    (work / "gone.txt").unlink()
    out = tmp_path / "out"
    made = [file_undo.bundle(["z1", "z2", "z3"], out) for _ in range(7)]
    with zipfile.ZipFile(made[-1]) as z:
        assert sorted(z.namelist()) == ["a/표.csv", "b.md"]
        assert z.read("b.md").decode() == "글"
    assert len(list(out.glob("*.zip"))) == 5 and made[-1].exists()
    with pytest.raises(FileNotFoundError):
        file_undo.bundle(["none"], out)


def test_a_file_reached_through_a_linked_folder_is_one_file(work):
    linked = work.parent / "linked"
    if file_undo.os.name == "nt":
        import _winapi
        _winapi.CreateJunction(str(work), str(linked))
    else:
        linked.symlink_to(work, target_is_directory=True)
    write(linked / "a.txt", "first", "c1"), write(work / "a.txt", "second", "c2")
    assert [(row["change"], row["state"]) for row in file_undo.status(["c1", "c2"])] == [("created", "changed")]
    assert len(file_undo.restore(["c1", "c2"])["done"]) == 1 and not (work / "a.txt").exists()
    assert len(file_undo.restore(["c1", "c2"], redo=True)["done"]) == 1 and (work / "a.txt").read_text() == "second"
