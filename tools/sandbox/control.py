"""The agent's sandbox computer: a small Debian Linux machine run by a portable QEMU inside the app's own folder.

Independent of WSL and of any Windows setup: ``image.py`` builds it once, ``ensure()`` starts it (about two seconds) and
``call()`` talks to the bridge in the guest (``linux/bridge.py``) over one loopback port with a token. The machine has
no access to this PC's files, programs, screen or home network; files cross only through ``put_file``/``get_file``, and
the internet only through ``netproxy.py`` on this PC, which the machine cannot change.
It powers itself off when idle, so nothing here has to outlive the process that started it.
"""

from __future__ import annotations

import contextlib
import http.client
import json
import os
import secrets
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Optional
from urllib.parse import quote

from tools.sandbox import image, place

GUEST_PORT = 47810
ROOT: Optional[Path] = Path(os.environ["HERMES_SANDBOX_DIR"]) if os.environ.get("HERMES_SANDBOX_DIR") else None  # fixed from outside
START_TIMEOUT_S = 90
MIN_FREE_MB = 700
# name: (default, lowest, highest)
SETTINGS = {"memory_mb": (1024, 512, 8192), "cpus": (2, 1, 8), "disk_gb": (10, 10, 64), "internet": (True,), "admin": (True,)}
_LOCK = threading.RLock()
SETUP_STATE: dict[str, Any] = {"running": False, "step": "", "log": [], "error": None, "done": False}


class SandboxError(OSError):
    """A failure with a message fit for the user and the agent. ``code`` names it for the UI."""

    def __init__(self, message: str, code: str = "sandbox_down"):
        super().__init__(message)
        self.code = code


def root() -> Path:
    """The sandbox's folder: the one the user chose (place.py)."""
    return ROOT or place.current()


def _vm() -> Path:
    return root() / image.VM_DIR


def supported() -> bool:
    return os.name == "nt" or bool(image.qemu_binary(root()))


def installed() -> bool:
    return bool(image.qemu_binary(root())) and all((_vm() / n).is_file() for n in image.BASE_FILES)


def _setting(name: str, default: int, low: int, high: int) -> int:
    try:
        from hermes_cli.config import load_config_readonly

        return max(low, min(high, int((load_config_readonly().get("sandbox") or {}).get(name) or default)))
    except Exception:
        return default


def settings() -> dict:
    """What the next start of the machine gets."""
    try:
        from hermes_cli.config import load_config_readonly

        chosen = load_config_readonly().get("sandbox") or {}
    except Exception:
        chosen = {}
    return {name: chosen.get(name) is not False if len(spec) == 1 else _setting(name, *spec) for name, spec in SETTINGS.items()}


def status() -> dict:
    """Settings for the app: what is chosen, what the running machine has, and the disk as it is."""
    chosen, state = settings(), _read_state()
    used = state.get("settings") if state and _pid_is_qemu(state["pid"]) else None
    return {**chosen, "disk_now_gb": image.disk_size_gb(root()), "dir": str(root()), "size_mb": place.size_mb(root()), "dir_fixed": ROOT is not None, "restart_needed": bool(used) and used != chosen,
            "limits": {name: [spec[1], spec[2]] for name, spec in SETTINGS.items() if len(spec) == 3}}


# ── The running machine ──────────────────────────────────────────────────────────────────────────────────

def _state_file() -> Path:
    # One sandbox per PC, shared by every Hermes home (live app, test instance): its address lives beside it.
    return _vm() / "running.json"


def _read_state() -> Optional[dict]:
    try:
        state = json.loads(_state_file().read_text(encoding="utf-8"))
        return state if isinstance(state, dict) and {"pid", "port", "token"} <= state.keys() else None
    except (OSError, ValueError):
        return None


def _pid_is_qemu(pid: int) -> bool:
    try:
        import psutil

        return "qemu" in psutil.Process(int(pid)).name().lower()
    except Exception:
        return False


def _request(state: dict, method: str, path: str, body: Optional[bytes] = None, timeout: float = 60,
             room: Optional[dict] = None) -> tuple[int, bytes]:
    conn = http.client.HTTPConnection("127.0.0.1", int(state["port"]), timeout=timeout)
    try:
        headers = {"X-Token": state["token"], "Content-Type": "application/json"}
        if room:
            headers["X-Room"] = json.dumps(room)
        conn.request(method, path, body=body, headers=headers)
        response = conn.getresponse()
        return response.status, response.read()
    finally:
        conn.close()


def _json_call(state: dict, method: str, path: str, body: Optional[dict], timeout: float, room: Optional[dict] = None) -> Any:
    raw = json.dumps(body or {}).encode("utf-8") if method == "POST" else None
    try:
        status, data = _request(state, method, path, raw, timeout, room)
    except TimeoutError as exc:
        raise SandboxError("The sandbox did not answer in time.", "sandbox_busy") from exc
    except (OSError, http.client.HTTPException) as exc:
        raise SandboxError("The sandbox stopped while it was working.") from exc
    try:
        payload = json.loads(data.decode("utf-8"))
    except ValueError as exc:
        raise SandboxError("The sandbox sent an unreadable answer.") from exc
    if status >= 400:
        raise SandboxError(str(payload.get("error") or f"HTTP {status}"), "sandbox_refused")
    return payload


def _alive(state: Optional[dict], timeout: float = 3) -> bool:
    # The process check comes first: connecting to a closed loopback port takes Windows two seconds to refuse.
    if not state or not _pid_is_qemu(state["pid"]):
        return False
    try:
        return bool(_json_call(state, "GET", "/ping", None, timeout).get("ok"))
    except SandboxError:
        return False


def running() -> bool:
    return _alive(_read_state())


@contextlib.contextmanager
def _start_lock():
    """One starter at a time, across the app's processes too (two QEMUs on one disk would corrupt it)."""
    deadline = time.time() + START_TIMEOUT_S + 30
    while True:
        path = _vm() / "start.lock"  # looked up again each time: the sandbox may have been moved while this waited
        try:
            os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
            break
        except FileExistsError:
            with contextlib.suppress(OSError):
                if time.time() - path.stat().st_mtime > START_TIMEOUT_S + 30:
                    path.unlink()
                    continue
            if time.time() > deadline:
                raise SandboxError("The sandbox is still starting. Try again in a moment.", "sandbox_busy") from None
            time.sleep(0.3)
    try:
        yield path
    finally:
        path.unlink(missing_ok=True)


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _kill(pid: int) -> None:
    if not _pid_is_qemu(pid):
        return
    import psutil

    with contextlib.suppress(psutil.Error):
        proc = psutil.Process(int(pid))
        proc.kill()
        proc.wait(timeout=10)


def _check_memory(wanted: int) -> None:
    with contextlib.suppress(ImportError):
        import psutil

        free = psutil.virtual_memory().available >> 20
        if free < max(MIN_FREE_MB, wanted):
            raise SandboxError(f"Not enough free memory to start the sandbox ({free} MB free). Close a program and try again.",
                               "low_memory")


def _background() -> dict[str, Any]:
    """Popen options for a helper that stays up on its own, quietly and behind the user's programs."""
    if os.name != "nt":
        return {"start_new_session": True}
    return {"creationflags": image.NO_WINDOW | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
            | getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0)}


def net_choice() -> dict:
    """The sites the machine may use. One choice for this PC, in the main config: every profile uses the same machine."""
    from agent import net_policy
    from hermes_cli.config_store import ConfigLayer

    return net_policy.read((place._store().read(ConfigLayer.RAW, readonly=True).get("sandbox") or {}).get("net"))


def write_net() -> None:
    """Hand the current choice to the proxy, which reads it for every new connection."""
    from agent import net_policy

    try:
        rules = net_policy.effective(net_choice(), packages=True)
    except Exception:  # unreadable settings let nothing out
        rules = {"mode": "none", "domains": []}
    target = _vm() / "net.json"
    fresh = target.with_suffix(".new")
    fresh.write_text(json.dumps(rules), encoding="utf-8")
    os.replace(fresh, target)


def write_room_net(room: dict) -> None:
    from agent import session_settings

    target = _vm() / f"net-{room['id']}.json"
    fresh = target.with_suffix(".new")
    fresh.write_text(json.dumps(session_settings.net_rules()), encoding="utf-8")
    os.replace(fresh, target)


def denied(since: float = 0) -> list[dict]:
    """Sites the proxy refused lately, newest first."""
    try:
        rows = json.loads((_vm() / "net-denied.json").read_text(encoding="utf-8"))
        return sorted((r for r in rows if r["ts"] >= since), key=lambda r: -r["ts"])
    except (OSError, ValueError, KeyError, TypeError):
        return []


def _start_proxy(state: dict) -> None:
    """The machine's only way to the internet (see netproxy.py); it ends when the machine does."""
    write_net()
    with (_vm() / "netproxy.log").open("wb") as log:
        proc = subprocess.Popen([sys.executable, "-I", str(Path(__file__).with_name("netproxy.py")), str(state["relay"]), str(_vm() / "net.json")],
                            env={**os.environ, "HERMES_RELAY_TOKEN": state["token"]}, stdin=subprocess.DEVNULL,
                            stdout=log, stderr=log, **_background())
    state["proxy_pid"] = proc.pid


def _ensure_proxy(state: dict) -> None:
    if not (state.get("settings") or {}).get("internet"):
        return
    with contextlib.suppress(Exception):
        import psutil

        if "netproxy.py" in " ".join(psutil.Process(int(state.get("proxy_pid") or 0)).cmdline()):
            return
    _start_proxy(state)
    _state_file().write_text(json.dumps(state), encoding="utf-8")


def _start() -> dict:
    vm, chosen = _vm(), settings()
    _check_memory(chosen["memory_mb"])
    if not (vm / "work.qcow2").is_file():
        image.fresh_overlay(root(), chosen["disk_gb"])
    image.grow_overlay(root(), chosen["disk_gb"])
    files = vm / "guest-files.tar"
    image.guest_disk(files)
    state = {"port": _free_port(), "relay": _free_port(), "token": secrets.token_hex(24), "started": time.time(), "settings": chosen}
    idle = _setting("idle_seconds", 600, 60, 86400)
    # restrict=on: nothing in the machine reaches this PC or any network; only these two ports lead in.
    net = f"user,id=n0,restrict=on,hostfwd=tcp:127.0.0.1:{state['port']}-:{GUEST_PORT}"
    if chosen["internet"]:
        net += f",hostfwd=tcp:127.0.0.1:{state['relay']}-:{GUEST_PORT + 1}"
    argv = [str(image.qemu_binary(root())), *image.base_args(root(), chosen["memory_mb"], chosen["cpus"]),
            "-kernel", str(vm / "vmlinuz"), "-initrd", str(vm / "initrd.img"),
            "-append", "root=/dev/vda1 rw quiet console=ttyS0 panic=5 "
                       f"hermes.token={state['token']} hermes.idle={idle} hermes.internet={int(chosen['internet'])} "
                       f"hermes.admin={int(chosen['admin'])}",
            "-drive", f"file={vm / 'work.qcow2'},if=virtio,format=qcow2,cache=writeback,discard=unmap,detect-zeroes=unmap",
            "-drive", f"file={files},if=virtio,format=raw,readonly=on",
            "-netdev", net, "-device", "virtio-net-pci,netdev=n0", "-serial", f"file:{vm / 'console.log'}", "-no-reboot"]
    log_path = vm / "qemu.log"
    with log_path.open("wb") as log:
        proc = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=log, stderr=log, cwd=str(vm), **_background())
    state["pid"] = proc.pid
    deadline = time.time() + START_TIMEOUT_S
    while time.time() < deadline:
        if proc.poll() is not None:
            detail = log_path.read_text(encoding="utf-8", errors="replace").strip()[-300:]
            raise SandboxError(f"The sandbox could not start: {detail or 'QEMU exited'}")
        if _alive(state, timeout=1.5):
            if chosen["internet"]:
                _start_proxy(state)
            _state_file().write_text(json.dumps(state), encoding="utf-8")
            return state
        time.sleep(0.15)
    proc.kill()
    raise SandboxError("The sandbox did not start in time.")


def ensure() -> dict:
    """The running machine, started when needed. A machine that hangs is replaced, once."""
    state = _read_state()
    if _alive(state):
        _ensure_proxy(state)  # type: ignore[arg-type]
        return state  # type: ignore[return-value]
    if place.MOVE["moving"]:
        raise SandboxError("The sandbox is being moved to another folder. Try again when that is done.", "sandbox_busy")
    if not installed():
        raise SandboxError("The agent sandbox is not installed yet (Agent Center > 작업 환경 > 설치하기).", "not_installed")
    with _LOCK, _start_lock():
        state = _read_state()
        if _alive(state, timeout=8):  # another thread started it, or it is merely slow
            return state  # type: ignore[return-value]
        if state:
            _kill(state["pid"])
            _state_file().unlink(missing_ok=True)
        try:
            return _start()
        except SandboxError as exc:
            if exc.code == "low_memory":
                raise
            time.sleep(1)
            return _start()


def call(method: str, path: str, body: Optional[dict] = None, timeout: float = 60, room: Optional[dict] = None) -> Any:
    """Agent work: starts the machine when needed. A request that never reached it is sent again after a restart;
    one that may have run is not (a command must not run twice)."""
    state = ensure()
    if room and room.get("net"):
        write_room_net(room)
    try:
        return _json_call(state, method, path, body, timeout, room)
    except SandboxError as exc:
        if exc.code != "sandbox_down" or method == "POST" and path == "/exec" or _alive(state):
            raise
        return _json_call(ensure(), method, path, body, timeout, room)


def peek(method: str, path: str, body: Optional[dict] = None, timeout: float = 15, room: Optional[dict] = None) -> Any:
    """Like ``call`` but never starts the machine (looking must not boot it). None when it is off."""
    state = _read_state()
    if not state or not _pid_is_qemu(state["pid"]):
        return None
    try:
        return _json_call(state, method, path, body, timeout, room)
    except SandboxError as exc:
        if exc.code == "sandbox_down":  # it powered off between the check and the request
            return None
        raise


def stop() -> None:
    with _LOCK:
        state = _read_state()
        if state and _pid_is_qemu(state["pid"]):
            with contextlib.suppress(SandboxError):
                _json_call(state, "POST", "/quit", None, 5)
            deadline = time.time() + 8
            while time.time() < deadline and _pid_is_qemu(state["pid"]):
                time.sleep(0.2)
            _kill(state["pid"])
        _state_file().unlink(missing_ok=True)


def reset() -> None:
    """Back to the clean system: everything the agent installed or saved in the sandbox is gone."""
    if place.MOVE["moving"]:
        raise SandboxError("The sandbox is being moved to another folder.", "sandbox_busy")
    with _LOCK, _start_lock():
        stop()
        image.fresh_overlay(root(), settings()["disk_gb"])


# ── Files ────────────────────────────────────────────────────────────────────────────────────────────────

MAX_FILE = 200 << 20


def get_file(path: str, anywhere: bool = False, limit: int = 0, room: Optional[dict] = None) -> bytes:
    """``anywhere``: outside the agent's home too; for the user looking around, not for the agent's tool."""
    status, data = _request(ensure(), "GET", f"/file?path={quote(path)}&any={int(anywhere)}&limit={limit}", timeout=120, room=room)
    if status != 200:
        raise SandboxError(_file_error(data), "sandbox_refused")
    return data


def put_file(path: str, data: bytes, room: Optional[dict] = None) -> dict:
    if len(data) > MAX_FILE:
        raise SandboxError("The file is too large (200 MB at most).", "sandbox_refused")
    status, reply = _request(ensure(), "PUT", f"/file?path={quote(path)}", data, timeout=120, room=room)
    if status != 200:
        raise SandboxError(_file_error(reply), "sandbox_refused")
    return json.loads(reply)


def _file_error(data: bytes) -> str:
    try:
        return str(json.loads(data).get("error"))
    except ValueError:
        return "The sandbox refused the file."


# ── One-time setup ───────────────────────────────────────────────────────────────────────────────────────

def _log(line: str) -> None:
    SETUP_STATE["log"] = [*SETUP_STATE["log"], line][-40:]


def _setup() -> None:
    _vm().mkdir(parents=True, exist_ok=True)
    SETUP_STATE["step"] = "engine"
    image.install_qemu(root(), _log)
    SETUP_STATE["step"] = "linux"
    if not installed():
        image.build(root(), _log)
    SETUP_STATE["step"] = "start"
    started = time.time()
    ensure()
    _log(f"샌드박스 시작됨 ({time.time() - started:.1f}초)")


def start_setup(folder: str = "") -> dict:
    """Run the one-time setup in the background, in ``folder`` when one was chosen; progress in ``SETUP_STATE``."""
    with _LOCK:
        if SETUP_STATE["running"]:
            return SETUP_STATE
        if folder and not installed():
            place.remember(place.require(folder)[0])
        SETUP_STATE.update(running=True, error=None, done=False, log=[], step="")

    def worker():
        try:
            _setup()
            SETUP_STATE["done"] = True
        except Exception as exc:  # shown in the Agent Center
            SETUP_STATE["error"] = str(exc)
        finally:
            SETUP_STATE.update(running=False, step="")

    threading.Thread(target=worker, daemon=True, name="sandbox-setup").start()
    return SETUP_STATE
