"""Where the sandbox computer lives on this PC: choosing the folder before the setup, and moving a finished one.

The folder is kept in the config (``sandbox.dir``). A move turns the machine off, copies, compares every byte, opens the
disk at the new place, and only then switches the config and removes the old copy. Anything that goes wrong before that
leaves the sandbox where it was.
"""

from __future__ import annotations

import contextlib
import hashlib
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Callable, Optional

from tools.sandbox import image

NAME = "hermes-sandbox"
LEGACY = Path(r"E:\hermes-sandbox")  # where this app put it before the folder could be chosen
# What belongs to the sandbox. Anything else in the folder is the user's: it is neither copied nor deleted.
PARTS = ("qemu", image.VM_DIR, "vm", "dl", "qemu.new", "bridge.json")
VOLATILE = ("start.lock", "running.json")
INSTALL_MB, SPARE_MB = 4096, 1024
MOVE: dict[str, Any] = {"moving": False, "done_mb": 0, "total_mb": 0, "error": None, "left": None}


class PlaceError(OSError):
    """``code`` is ``bad_place``; ``reason`` names the cause for the app's own wording."""

    code = "bad_place"

    def __init__(self, reason: str, message: str):
        super().__init__(message)
        self.reason = reason


def has_machine(root: Path) -> bool:
    return all((root / image.VM_DIR / n).is_file() for n in image.BASE_FILES)


def _home() -> Path:
    """The main Hermes folder, not a profile's: every profile uses the same machine."""
    from hermes_constants import get_default_hermes_root

    return Path(get_default_hermes_root())


def _store():
    from hermes_cli.config_store import ConfigStore

    return ConfigStore.for_home(_home())


def current() -> Path:
    try:
        from hermes_cli.config_store import ConfigLayer

        if chosen := str((_store().read(ConfigLayer.RAW, readonly=True).get("sandbox") or {}).get("dir") or "").strip():
            return Path(chosen)
    except Exception:  # an unreadable config must not hide a sandbox that is at its usual place
        pass
    if os.name == "nt" and has_machine(LEGACY):
        return LEGACY
    return _home() / NAME


def remember(root: Path) -> None:
    _store().set_key("sandbox.dir", str(root))


def _files(root: Path) -> list[Path]:
    found = []
    for part in PARTS:
        top = root / part
        found += [top] if top.is_file() else [p for p in top.rglob("*") if p.is_file()] if top.is_dir() else []
    return [p for p in found if p.name not in VOLATILE and not (p.name.startswith("net") and p.suffix == ".json")]


def size_mb(root: Path) -> int:
    return sum(p.stat().st_size for p in _files(root)) >> 20


def _existing(path: Path) -> Path:
    while not path.exists() and path.parent != path:
        path = path.parent
    return path


def _is_local(path: Path) -> bool:
    if str(path).startswith(("\\\\", "//")):
        return False
    if os.name != "nt":
        return True
    import ctypes

    return ctypes.windll.kernel32.GetDriveTypeW(path.anchor) in (2, 3, 6)  # removable, fixed, RAM disk


def _small_files_only(path: Path) -> bool:
    """FAT32 cannot hold a file over 4 GB, and the disk of the machine grows."""
    if os.name != "nt":
        return False
    import ctypes

    kind = ctypes.create_unicode_buffer(32)
    ok = ctypes.windll.kernel32.GetVolumeInformationW(path.anchor, None, 0, None, None, None, kind, 32)
    return bool(ok) and kind.value.upper() in ("FAT", "FAT32")


def resolve(folder: str) -> Path:
    """The sandbox gets a folder of its own inside the one the user picked."""
    path = Path(folder.strip().strip('"'))
    if not folder.strip() or not path.is_absolute():
        raise PlaceError("not_absolute", "Choose a full folder path.")
    return path if path.name.lower() == NAME else path / NAME


def check(folder: str, old: Optional[Path] = None) -> dict:
    """What would happen with this folder. ``old`` = the installed sandbox to move; None = choosing before the setup."""
    target = resolve(folder)
    answer = {"dir": str(target), "need_mb": (size_mb(old) if old else INSTALL_MB) + SPARE_MB, "free_mb": 0, "found": False, "reason": None}

    def no(reason: str) -> dict:
        return {**answer, "reason": reason}

    if "," in str(target):  # QEMU reads a comma as the end of the file name
        return no("comma")
    if not _is_local(target):
        return no("not_local")
    base = _existing(target)
    if not base.is_dir():
        return no("no_drive")
    if old:
        a, b = os.path.normcase(os.path.abspath(old)), os.path.normcase(os.path.abspath(target))
        if a == b:
            return no("same")
        if b.startswith(a + os.sep) or a.startswith(b + os.sep):
            return no("inside")
    answer["free_mb"] = shutil.disk_usage(base).free >> 20
    if target.exists() and (not target.is_dir() or any(target.iterdir())):
        answer["found"] = target.is_dir() and has_machine(target)
        if old or not answer["found"]:
            return no("not_empty")
        return answer  # a sandbox from before: it is used as it is
    if _small_files_only(target):
        return no("fat32")
    if not os.access(base, os.W_OK):
        return no("no_access")
    # The old copy stays until the new one has proved good, so the space is needed on the same drive too.
    return answer if answer["free_mb"] >= answer["need_mb"] else no("no_space")


def require(folder: str, old: Optional[Path] = None) -> tuple[Path, dict]:
    found = check(folder, old)
    if found["reason"]:
        raise PlaceError(found["reason"], f"The sandbox cannot go to {found['dir']} ({found['reason']}).")
    return Path(found["dir"]), found


def _digest(path: Path, tick: Callable[[], None]) -> bytes:
    digest = hashlib.blake2b()
    with path.open("rb") as fh:
        while block := fh.read(4 << 20):
            digest.update(block)
            tick()
    return digest.digest()


def _copy(old: Path, fresh: Path, tick: Callable[[int], None]) -> None:
    for source in _files(old):
        target = fresh / source.relative_to(old)
        target.parent.mkdir(parents=True, exist_ok=True)
        digest = hashlib.blake2b()
        with source.open("rb") as src, target.open("wb") as out:
            while block := src.read(4 << 20):
                digest.update(block)
                out.write(block)
                tick(len(block))
            out.flush()
            os.fsync(out.fileno())
        shutil.copystat(source, target)
        if _digest(target, lambda: tick(0)) != digest.digest():
            raise OSError(f"{source.name} did not arrive intact.")


def _opens(root: Path) -> None:
    """The disk and the clean system under it must be readable at the new place."""
    disk = root / image.VM_DIR / "work.qcow2"
    disk = disk if disk.is_file() else disk.with_name("base.qcow2")
    done = subprocess.run([str(image.qemu_binary(root, "qemu-img")), "info", "--backing-chain", str(disk)], capture_output=True, timeout=60,
                          creationflags=image.NO_WINDOW)
    if done.returncode != 0:
        raise OSError(f"The disk does not open at the new place: {done.stderr.decode('utf-8', 'replace').strip()[-200:]}")


def _remove(root: Path) -> bool:
    """The sandbox's own parts go; a folder that still holds something else stays."""
    for part in PARTS:
        top = root / part
        with contextlib.suppress(OSError):
            shutil.rmtree(top) if top.is_dir() else top.unlink(missing_ok=True)
    with contextlib.suppress(OSError):
        root.rmdir()
    return not any((root / part).exists() for part in PARTS)


def relocate(old: Path, target: Path, keep_alive: Callable[[], None] = lambda: None) -> None:
    """Move a machine that is off. The config changes only after the new copy has proved good."""
    MOVE.update(done_mb=0, total_mb=size_mb(old), left=None)
    done = 0

    def tick(count: int) -> None:
        nonlocal done
        done += count
        MOVE["done_mb"] = done >> 20
        keep_alive()

    fresh = target.with_name(target.name + ".moving")
    if fresh.exists():
        shutil.rmtree(fresh)  # what an interrupted move left
    created = not target.parent.exists()
    try:
        fresh.mkdir(parents=True)
        _copy(old, fresh, tick)
        _opens(fresh)
        if target.exists():
            target.rmdir()  # check() found it empty
        os.replace(fresh, target)
    except BaseException:
        shutil.rmtree(fresh, ignore_errors=True)
        if created:
            with contextlib.suppress(OSError):
                target.parent.rmdir()
        raise
    try:
        _opens(target)
        remember(target)
    except BaseException:
        shutil.rmtree(target, ignore_errors=True)
        raise
    if not _remove(old):
        MOVE["left"] = str(old)


def start_move(folder: str) -> dict:
    """Move the installed sandbox in the background; progress in ``MOVE``."""
    from tools.sandbox import control

    old = control.root()
    if not control.installed():
        raise control.SandboxError("The agent sandbox is not installed yet.", "not_installed")
    with control._LOCK:
        if MOVE["moving"] or control.SETUP_STATE["running"]:
            raise control.SandboxError("The sandbox is busy with another setup or move.", "sandbox_busy")
        target, _ = require(folder, old)
        MOVE.update(moving=True, error=None, left=None, done_mb=0, total_mb=0)

    def worker() -> None:
        try:
            with control._start_lock() as lock:
                control.stop()
                beat = [time.time()]

                def keep_alive() -> None:  # other processes take a lock that has gone quiet for an abandoned one
                    if time.time() - beat[0] > 5:
                        beat[0] = time.time()
                        with contextlib.suppress(OSError):
                            os.utime(lock)

                relocate(old, target, keep_alive)
        except Exception as exc:  # shown in the Agent Center
            MOVE["error"] = str(exc)
        finally:
            MOVE["moving"] = False

    threading.Thread(target=worker, daemon=True, name="sandbox-move").start()
    return dict(MOVE)
