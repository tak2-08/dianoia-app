"""Choosing and moving the sandbox's folder: nothing is lost whatever goes wrong, and the user's own files stay."""

import os
import time
from pathlib import Path

import pytest

from tools.sandbox import control, image, place


@pytest.fixture
def pc(tmp_path, monkeypatch):
    chosen = {}
    old = tmp_path / "old" / "hermes-sandbox"
    for name, data in {"vm-debian/base.qcow2": b"b" * 5_000_000, "vm-debian/work.qcow2": b"w" * 9_000_000, "vm-debian/vmlinuz": b"k", "vm-debian/initrd.img": b"i",
                       "vm-debian/running.json": b"{}", "qemu/qemu-system-x86_64.exe": b"q", "qemu/share/bios.bin": b"s", "dl/x.iso": b"d", "my notes.txt": b"mine"}.items():
        (old / name).parent.mkdir(parents=True, exist_ok=True)
        (old / name).write_bytes(data)
    monkeypatch.setattr(control, "ROOT", None)
    monkeypatch.setattr(place, "current", lambda: chosen.get("dir", old))
    monkeypatch.setattr(place, "remember", lambda root: chosen.update(dir=Path(root)))
    monkeypatch.setattr(place, "_opens", lambda root: None)
    monkeypatch.setattr(image, "qemu_binary", lambda root, name="": "qemu")
    monkeypatch.setattr(control, "_pid_is_qemu", lambda pid: False)
    place.MOVE.update(moving=False, error=None, left=None)
    real = os.replace
    return old, tmp_path / "new", chosen, real


def _wait():
    for _ in range(200):
        if not place.MOVE["moving"]:
            return place.MOVE
        time.sleep(0.05)
    raise AssertionError("still moving")


def test_move_takes_everything_and_leaves_the_users_file(pc):
    old, new, chosen, _ = pc
    place.start_move(str(new))
    assert _wait()["error"] is None and place.MOVE["left"] is None
    target = new / "hermes-sandbox"
    assert chosen["dir"] == target == control.root() and control.installed()
    assert (target / "vm-debian/work.qcow2").read_bytes() == b"w" * 9_000_000 and (target / "qemu/share/bios.bin").exists() and (target / "dl/x.iso").exists()
    assert not (target / "vm-debian/running.json").exists() and not (target / "vm-debian/start.lock").exists()
    assert [p.name for p in old.iterdir()] == ["my notes.txt"]  # not part of the sandbox: never touched
    assert place.MOVE["done_mb"] >= place.MOVE["total_mb"] - 1


@pytest.mark.parametrize("fault", ["copy", "disk", "config"])
def test_a_failed_move_changes_nothing(pc, monkeypatch, fault):
    old, new, chosen, _ = pc
    before = {p: p.read_bytes() for p in place._files(old)}

    def broken(*_a, **_k):
        raise OSError("broken")

    if fault == "copy":
        monkeypatch.setattr(place, "_digest", lambda path, tick: b"other")
    else:
        monkeypatch.setattr(place, "_opens" if fault == "disk" else "remember", broken)
    place.start_move(str(new))
    assert _wait()["error"] and not chosen and control.root() == old
    assert {p: p.read_bytes() for p in place._files(old)} == before
    assert not new.exists() or not any(new.iterdir())


def test_refused_places(pc, monkeypatch, tmp_path):
    old, new, _, _ = pc
    why = lambda folder: place.check(str(folder), old)["reason"]
    assert why(old) == "same" and why(old / "qemu") == "inside" and why(r"\\server\share") == "not_local" and why(tmp_path / "a,b") == "comma"
    (new / "hermes-sandbox").mkdir(parents=True)
    assert why(new) is None  # empty: fine
    (new / "hermes-sandbox/file").write_text("x")
    assert why(new) == "not_empty"
    with pytest.raises(place.PlaceError):
        place.start_move(str(new))
    with pytest.raises(place.PlaceError):
        place.check("folder", old)
    monkeypatch.setattr(place, "_small_files_only", lambda p: True)
    assert why(tmp_path / "usb") == "fat32"
    monkeypatch.setattr(place, "_small_files_only", lambda p: False)
    monkeypatch.setattr(place.shutil, "disk_usage", lambda p: type("U", (), {"free": 100 << 20})())
    assert place.check(str(tmp_path / "full"))["reason"] == "no_space" == why(tmp_path / "full")


def test_setup_uses_a_sandbox_that_is_already_there(pc, monkeypatch, tmp_path):
    old, _, chosen, _ = pc
    chosen["dir"] = tmp_path / "nothing"
    found = place.check(str(old))
    assert found["found"] and found["reason"] is None
    monkeypatch.setattr(control, "_setup", lambda: None)
    control.SETUP_STATE["running"] = False
    control.start_setup(str(old))
    assert chosen["dir"] == old


def test_machine_does_not_start_while_moving(pc):
    place.MOVE["moving"] = True
    try:
        with pytest.raises(control.SandboxError) as caught:
            control.ensure()
        assert caught.value.code == "sandbox_busy"
    finally:
        place.MOVE["moving"] = False


def test_one_place_for_every_profile(monkeypatch, tmp_path):
    monkeypatch.setattr(place, "LEGACY", tmp_path / "none")
    root, profile = tmp_path / "home", tmp_path / "home/profiles/work"
    profile.mkdir(parents=True)
    (root / "config.yaml").write_text("# my note\nmodel: x\n", encoding="utf-8")
    for home in (root, profile):
        monkeypatch.setenv("HERMES_HOME", str(home))
        assert place.current() == root / "hermes-sandbox"
    place.remember(tmp_path / "폴더" / "hermes-sandbox")  # from inside a profile
    monkeypatch.setenv("HERMES_HOME", str(root))
    assert place.current() == tmp_path / "폴더" / "hermes-sandbox"
    assert "# my note" in (root / "config.yaml").read_text(encoding="utf-8") and not (profile / "config.yaml").exists()
