"""hermes-local agent sandbox bridge: runs INSIDE the agent's Linux VM as root; the agent's programs run as ``agent``.

Hermes reaches it over one loopback port QEMU forwards. HTTP with a token (X-Token), standard library only.
  GET  /ping                      {"ok": true, "uptime"}
  GET  /state?log=40              memory, disk, processes in flight, recent commands, windows
  GET  /files?path=               one folder under the agent's home
  GET  /file?path=                raw bytes of one file
  PUT  /file?path=                write one file
  GET  /shot?max_width=1280       JPEG of the virtual screen + window list (starts the screen on first use)
  POST /exec    {cmd, timeout}    run a shell command (cwd persists between commands); returns its output
  POST /stop    {}                interrupt the commands that are running
  POST /input   {kind,x,y,...}    mouse / keyboard on the virtual screen
  POST /launch  {cmd}             start a GUI program on the virtual screen
  POST /quit    {}                sync and power off
  GET  /rooms                     the chats' separate places; POST /room {id, do: clear|keep}
  POST /pty     {do, id, ...}     the user's own terminal: open, read (waits for output), write, size, close
An ``X-Room`` header ({id, temp, hours, net}) runs exec, launch, file and pty requests in a chat's own place: with
``temp`` everything written under the agent's home goes to a layer of its own that is deleted ``hours`` after last use;
with ``net`` its programs reach the internet under the chat's own website rules.
The machine powers itself off after IDLE_S without agent work, so a forgotten sandbox gives its RAM back.
"""

from __future__ import annotations

import base64
import contextlib
import fcntl
import json
import os
import pwd
import queue
import shutil
import signal
import socket
import struct
import subprocess
import sys
import termios
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

PORT = 47810
DISPLAY = ":1"
SCREEN = (1280, 800)
USER = "agent"
HOME = "/home/agent"
WORK = HOME + "/work"
RUNS = "/tmp/hermes-runs"
LOG = HOME + "/.hermes-exec.jsonl"
CWD_FILE = "/run/hermes-cwd"
OUT_MAX = 20000
ENV = {"DISPLAY": DISPLAY, "HOME": HOME, "USER": USER, "LOGNAME": USER, "SHELL": "/bin/bash", "LANG": "C.UTF-8",
       "TERM": "xterm-256color", "PATH": f"{HOME}/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
       "PIP_BREAK_SYSTEM_PACKAGES": "1", "PAGER": "cat", "GIT_TERMINAL_PROMPT": "0", "DEBIAN_FRONTEND": "noninteractive"}


RELAY_PORT = 47811  # the host's netproxy.py dials in here
PROXY_PORT = 3128  # programs in the machine use this


def _cmdline(name: str, default: str = "") -> str:
    for word in open("/proc/cmdline").read().split():
        if word.startswith(name + "="):
            return word.split("=", 1)[1]
    return default


TOKEN = _cmdline("hermes.token")
IDLE_S = int(_cmdline("hermes.idle", "600"))
INTERNET = _cmdline("hermes.internet", "1") != "0"
if INTERNET:
    for _name in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"):
        ENV[_name] = f"http://127.0.0.1:{PROXY_PORT}"
    ENV["no_proxy"] = ENV["NO_PROXY"] = "localhost,127.0.0.1"
_last_work = time.monotonic()
_running: dict[int, dict] = {}
_history: deque = deque(maxlen=200)
_lock = threading.Lock()
_screen_lock = threading.Lock()


def touch() -> None:
    global _last_work
    _last_work = time.monotonic()


def spawn(args: list[str], **kw) -> subprocess.Popen:
    return subprocess.Popen(args, env=ENV, user=USER, group="wheel", extra_groups=[], start_new_session=True,
                            stdin=subprocess.DEVNULL, **kw)


# ── Rooms: a chat's own place ─────────────────────────────────────────────────────────────────────────────

ROOMS = "/var/lib/hermes-rooms"
_rooms: dict[str, dict] = {}  # id -> {proc, temp, net}; the processes only hold the namespaces open
_room_lock = threading.RLock()


def _meta_path(room: str) -> str:
    return f"{ROOMS}/{room}/meta.json"


def _meta(room: str) -> dict:
    try:
        with open(_meta_path(room)) as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def _save_meta(room: str, meta: dict) -> None:
    with open(_meta_path(room) + ".new", "w") as fh:
        json.dump(meta, fh)
    os.replace(_meta_path(room) + ".new", _meta_path(room))


def _good_id(room) -> str:
    if not (isinstance(room, str) and len(room) == 12 and all(c in "0123456789abcdef" for c in room)):
        raise ValueError("bad room")
    return room


def _in_room(pid: int) -> list[int]:
    """Every process that lives in the same mount namespace as ``pid``."""
    here = os.stat(f"/proc/{pid}/ns/mnt").st_ino
    found = []
    for name in os.listdir("/proc"):
        if name.isdigit():
            with contextlib.suppress(OSError):
                if os.stat(f"/proc/{name}/ns/mnt").st_ino == here:
                    found.append(int(name))
    return found


def _close_room(room: str) -> None:
    held = _rooms.pop(room, None)
    if held and held["proc"].poll() is None:
        for pid in _in_room(held["proc"].pid):
            with contextlib.suppress(ProcessLookupError):
                os.kill(pid, signal.SIGKILL)
        held["proc"].wait()


def enter(want: dict | None) -> dict | None:
    """The room of a request, made when needed: {id, pid, temp, net}. ``want`` with only an id means one that exists."""
    if not want:
        return None
    room = _good_id(want.get("id"))
    with _room_lock:
        meta = _meta(room)
        if "temp" not in want:
            if not meta:
                raise FileNotFoundError(room)
            want = {**meta, "id": room}
        temp, net = bool(want["temp"]), bool(want.get("net"))
        held = _rooms.get(room)
        if held and (held["proc"].poll() is not None or (held["temp"], held["net"]) != (temp, net)):
            _close_room(room)
            held = None
        base = f"{ROOMS}/{room}"
        os.makedirs(base, exist_ok=True)
        os.chmod(ROOMS, 0o700)
        _save_meta(room, {"temp": temp, "net": net, "hours": float(want.get("hours") or 24), "last": time.time()})
        if held is None:
            proc = subprocess.Popen(["unshare", "--mount", "--propagation", "private", *(["--net"] if net else []), "sleep", "infinity"],
                                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            held = {"proc": proc, "temp": temp, "net": net}
            try:
                for _ in range(200):
                    if open(f"/proc/{proc.pid}/comm").read().strip() == "sleep":  # unshare has done its part
                        break
                    time.sleep(0.01)
                else:
                    raise RuntimeError("the separate place did not open")
                at = ["nsenter", "-t", str(proc.pid), "--mount", *(["--net"] if net else [])]
                if temp:
                    for part in ("upper", "work"):
                        os.makedirs(f"{base}/{part}", exist_ok=True)
                    owner = os.stat(HOME)
                    os.chown(f"{base}/upper", owner.st_uid, owner.st_gid)
                    os.chmod(f"{base}/upper", owner.st_mode & 0o7777)
                    subprocess.run([*at, "mount", "-t", "overlay", "overlay", "-o",
                                    f"lowerdir={HOME},upperdir={base}/upper,workdir={base}/work", HOME], check=True, capture_output=True, timeout=10)
                if net:
                    subprocess.run([*at, "ip", "link", "set", "lo", "up"], check=True, capture_output=True, timeout=10)
                    if INTERNET:
                        _listen_in(proc.pid, room)
            except BaseException as exc:
                proc.kill()  # never fall back to the ordinary place: the files would stay
                detail = (getattr(exc, "stderr", b"") or b"").decode("utf-8", "replace")[:200]
                raise RuntimeError(f"the chat's separate place could not be made: {detail or exc}") from exc
            _rooms[room] = held
        return {"id": room, "pid": held["proc"].pid, "temp": temp, "net": net}


def _listen_in(pid: int, room: str) -> None:
    """The room's own door to the internet, on the address programs already use. Its connections carry the room's name."""
    ready: queue.Queue = queue.Queue()

    def serve() -> None:
        try:
            fd = os.open(f"/proc/{pid}/ns/net", os.O_RDONLY)
            os.setns(fd, os.CLONE_NEWNET)  # this thread only
            os.close(fd)
            server = socket.create_server(("127.0.0.1", PROXY_PORT), backlog=64)
        except OSError as exc:
            ready.put(exc)
            return
        ready.put(None)
        server.settimeout(5)
        while True:
            try:
                conn, _ = server.accept()
            except TimeoutError:
                if room not in _rooms or _rooms[room]["proc"].pid != pid:
                    server.close()
                    return
                continue
            conn.settimeout(None)
            threading.Thread(target=_use_tunnel, args=(conn, room), daemon=True).start()

    threading.Thread(target=serve, daemon=True).start()
    if error := ready.get(timeout=10):
        raise error


def _wrap(args: list[str], place: dict | None, user: bool = True) -> list[str]:
    """``args`` run in the room, as the agent's user. The switch of user comes after entering, which needs root."""
    if not place:
        return args
    drop = ["setpriv", "--reuid", USER, "--regid", "wheel", "--clear-groups"] if user else []
    return ["nsenter", "-t", str(place["pid"]), "--mount", *(["--net"] if place["net"] else []), "--", *drop, *args]


def spawn_in(place: dict | None, args: list[str], **kw) -> subprocess.Popen:
    if not place:
        return spawn(args, **kw)
    return subprocess.Popen(_wrap(args, place), env=ENV, start_new_session=True, stdin=subprocess.DEVNULL, **kw)


def rooms() -> dict:
    out = []
    for room in sorted(os.listdir(ROOMS)) if os.path.isdir(ROOMS) else []:
        if meta := _meta(room):
            size = 0
            for folder, _dirs, names in os.walk(f"{ROOMS}/{room}/upper"):
                for name in names:
                    with contextlib.suppress(OSError):
                        size += os.lstat(os.path.join(folder, name)).st_size
            out.append({"id": room, **meta, "size": size, "expires": meta["last"] + meta["hours"] * 3600 if meta["temp"] else None})
    return {"rooms": out}


def clear_room(room: str) -> dict:
    with _room_lock:
        _close_room(_good_id(room))
        shutil.rmtree(f"{ROOMS}/{room}", ignore_errors=True)
    return {"ok": True}


def keep_room(room: str) -> dict:
    """What the chat made becomes ordinary files of the machine, then its layer goes. Deletions are not carried over."""
    with _room_lock:
        _close_room(_good_id(room))
        top, count = f"{ROOMS}/{room}/upper", 0
        for folder, dirs, names in os.walk(top):
            target = os.path.join(HOME, os.path.relpath(folder, top))
            if folder != top and not os.path.isdir(target):
                os.makedirs(target, exist_ok=True)
                shutil.copystat(folder, target)
                stat = os.lstat(folder)
                os.chown(target, stat.st_uid, stat.st_gid)
            for name in [*names, *(d for d in dirs if os.path.islink(os.path.join(folder, d)))]:
                source, to = os.path.join(folder, name), os.path.join(target, name)
                info = os.lstat(source)
                if (info.st_mode & 0o170000) not in (0o100000, 0o120000):
                    continue  # a mark that the chat deleted the file underneath
                if os.path.lexists(to) and not (os.path.isdir(to) and not os.path.islink(to)):
                    os.unlink(to)
                shutil.copy2(source, to, follow_symlinks=False)
                os.lchown(to, info.st_uid, info.st_gid)
                count += 1
        shutil.rmtree(f"{ROOMS}/{room}", ignore_errors=True)
    return {"ok": True, "files": count}


def sweep_rooms() -> None:
    """Deletes what has run out. Files of a chat that is running a command now are never pulled away under it."""
    now = time.time()
    for room in os.listdir(ROOMS) if os.path.isdir(ROOMS) else []:
        with _room_lock:
            meta = _meta(room)
            busy = any((e.get("room") or "") == room for e in list(_running.values())) or any(p.room == room and p.alive for p in list(_ptys.values()))
            if busy and meta:
                _save_meta(room, {**meta, "last": now})
            elif not meta or now > meta["last"] + meta["hours"] * 3600:
                clear_room(room)


def sh(args: list[str], timeout: float = 10) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, timeout=timeout, env=ENV, user=USER, group="wheel", extra_groups=[])


# ── Shell ────────────────────────────────────────────────────────────────────────────────────────────────

def _tail(path: str, limit: int) -> str:
    try:
        with open(path, "rb") as fh:
            size = fh.seek(0, 2)
            fh.seek(max(0, size - limit))
            text = fh.read().decode("utf-8", "replace")
            return ("…\n" if size > limit else "") + text
    except OSError:
        return ""


def _kill(proc: subprocess.Popen, sig: int) -> None:
    try:
        os.killpg(proc.pid, sig)
    except ProcessLookupError:
        pass


def run(cmd: str, timeout: float, place: dict | None = None) -> dict:
    """Waits for the shell itself, not for its output pipe: `server &` returns at once and keeps running."""
    touch()
    os.makedirs(RUNS, exist_ok=True)
    shutil.chown(RUNS, USER, "wheel")
    started = time.time()
    cwd_file = f"{ROOMS}/{place['id']}/cwd" if place else CWD_FILE
    cwd = (_tail(cwd_file, 4096).strip() or WORK)
    if not place and not os.path.isdir(cwd):
        cwd = WORK
        os.makedirs(WORK, exist_ok=True)
        shutil.chown(WORK, USER, "wheel")
    out_path = f"{RUNS}/{int(started * 1000)}-{threading.get_ident() % 9999}.out"
    cwd_out = out_path + ".cwd"
    script = f"trap 'pwd > {cwd_out}' EXIT\n{cmd}"
    with open(out_path, "wb") as out:
        proc = spawn_in(place, ["bash", "-lc", 'cd "$1" 2>/dev/null || cd "$3"; eval "$2"', "bash", cwd, script, WORK], stdout=out, stderr=subprocess.STDOUT)
    entry = {"ts": started, "cmd": cmd[:2000], "running": True, "path": out_path, "proc": proc, "room": place["id"] if place else ""}
    with _lock:
        _running[proc.pid] = entry
    note = ""
    try:
        code = proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        _kill(proc, signal.SIGTERM)
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            _kill(proc, signal.SIGKILL)
            proc.wait()
        code, note = 124, f"\n[stopped after {timeout:.0f}s; run long jobs in the background: cmd > log 2>&1 &]"
    finally:
        with _lock:
            _running.pop(proc.pid, None)
    if entry.get("stopped"):
        code, note = 130, "\n[stopped by the user]"
    output = _tail(out_path, OUT_MAX) + note
    new_cwd = _tail(cwd_out, 4096).strip()
    if new_cwd:
        with open(cwd_file, "w") as fh:
            fh.write(new_cwd)
    done = {"ts": started, "cmd": cmd[:2000], "code": code, "ms": int((time.time() - started) * 1000), "out": output[-4000:]}
    _history.append(done)
    if place and place["temp"]:  # its output is as temporary as its files: kept in memory only
        os.unlink(out_path)
        touch()
        return {"code": code, "output": output, "ms": done["ms"], "cwd": new_cwd or cwd}
    try:
        with open(LOG, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(done, ensure_ascii=False) + "\n")
    except OSError:
        pass  # a full disk must not lose the result
    threading.Thread(target=os.sync, daemon=True).start()  # a crash right after must not lose the work
    touch()
    return {"code": code, "output": output, "ms": done["ms"], "cwd": new_cwd or cwd}


def stop_runs() -> dict:
    with _lock:
        rows = list(_running.values())
    for entry in rows:
        entry["stopped"] = True
        _kill(entry["proc"], signal.SIGTERM)
        threading.Timer(2, _kill, (entry["proc"], signal.SIGKILL)).start()
    return {"stopped": len(rows)}


def log(limit: int) -> list[dict]:
    with _lock:
        live = [{"ts": e["ts"], "cmd": e["cmd"], "running": True, "code": None, "out": _tail(e["path"], 4000),
                 "ms": int((time.time() - e["ts"]) * 1000)} for e in _running.values()]
    return sorted([*live, *list(_history)[-limit:]], key=lambda e: -e["ts"])[:limit]


def _load_history() -> None:
    try:
        with open(LOG, encoding="utf-8") as fh:
            lines = fh.readlines()
    except OSError:
        return
    for line in lines[-100:]:
        try:
            _history.append(json.loads(line))
        except ValueError:
            pass  # a line cut short by a power-off
    if len(lines) > 1000:
        with open(LOG, "w", encoding="utf-8") as fh:
            fh.writelines(lines[-200:])


# ── Files ────────────────────────────────────────────────────────────────────────────────────────────────

def _safe(path: str, anywhere: bool = False) -> str:
    full = os.path.realpath(os.path.join(WORK, path or "."))
    if anywhere:  # the user looking around; the agent's own requests never say this
        return full
    if full != HOME and not full.startswith(HOME + "/"):
        raise PermissionError("Only files under /home/agent.")
    return full


def files(path: str, anywhere: bool = False, hidden: bool = False) -> dict:
    root = _safe(path, anywhere)
    rows = []
    with os.scandir(root) as it:
        for item in it:
            if item.name.startswith(".") and not hidden:
                continue
            try:
                stat = item.stat(follow_symlinks=False)
            except OSError:
                continue
            rows.append({"name": item.name, "dir": item.is_dir(), "size": stat.st_size, "modified": stat.st_mtime})
    rows.sort(key=lambda r: (not r["dir"], r["name"].lower()))
    return {"path": root if anywhere else os.path.relpath(root, WORK), "entries": rows[:500], "more": max(0, len(rows) - 500)}


def read_file(path: str, anywhere: bool = False, limit: int = 0) -> bytes:
    full = _safe(path, anywhere)
    if not os.path.isfile(full):  # a device or a pipe would never end
        raise IsADirectoryError("Not a file.") if os.path.isdir(full) else FileNotFoundError(full) if not os.path.exists(full) else ValueError("Not an ordinary file.")
    with open(full, "rb") as fh:
        return fh.read(limit) if limit else fh.read()


def write_file(path: str, raw: bytes) -> dict:
    target = _safe(path)
    owner = pwd.getpwnam(USER)
    folder = os.path.dirname(target)
    missing = []
    while not os.path.isdir(folder):
        missing.append(folder)
        folder = os.path.dirname(folder)
    for item in reversed(missing):
        os.mkdir(item)
        os.chown(item, owner.pw_uid, owner.pw_gid)
    with open(target, "wb") as fh:
        fh.write(raw)
    os.chown(target, owner.pw_uid, owner.pw_gid)
    return {"ok": True, "path": target, "size": len(raw)}


def file_work(place: dict | None, op: str, path: str, anywhere: bool = False, extra: int = 0, raw: bytes = b"") -> bytes:
    """One file operation, as bytes to send. In a room it runs in a helper process, because a thread cannot enter one."""
    if not place:
        if op == "list":
            return json.dumps(files(path, anywhere, bool(extra)), ensure_ascii=False).encode("utf-8")
        return read_file(path, anywhere, extra) if op == "read" else json.dumps(write_file(path, raw)).encode("utf-8")
    done = subprocess.run(_wrap([sys.executable, os.path.abspath(__file__), "file", op, path, str(int(anywhere)), str(extra)], place, user=False),
                          input=raw, capture_output=True, timeout=110)
    if done.returncode:
        kind, _, text = done.stderr.decode("utf-8", "replace").strip().splitlines()[-1].partition(": ")
        raise {"FileNotFoundError": FileNotFoundError, "PermissionError": PermissionError, "IsADirectoryError": IsADirectoryError}.get(kind, ValueError)(text)
    return done.stdout


# ── The user's own terminal ──────────────────────────────────────────────────────────────────────────────

PTY_KEEP, PTY_MAX = 400_000, 6
_ptys: dict[str, "Pty"] = {}


class Pty:
    """A login shell on a real terminal. Output is kept, so the app can leave and come back."""

    def __init__(self, cols: int, rows: int, place: dict | None):
        self.room = place["id"] if place else ""
        self.master, slave = os.openpty()
        self.size(cols, rows)
        env = {**ENV, "PAGER": "less", "COLORTERM": "truecolor"}
        env.pop("DEBIAN_FRONTEND", None)
        start = ["setsid", "-c", "bash", "-c", f"cd {WORK} 2>/dev/null; exec bash -l"]  # -c: this terminal becomes the shell's own
        who = {} if place else {"user": USER, "group": "wheel", "extra_groups": []}
        os.fchown(slave, pwd.getpwnam(USER).pw_uid, -1)
        self.proc = subprocess.Popen(_wrap(start, place), env=env, stdin=slave, stdout=slave, stderr=slave, **who)
        os.close(slave)
        self.data, self.start, self.alive, self.opened = bytearray(), 0, True, time.time()
        self.news = threading.Condition()
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self) -> None:
        while True:
            try:
                piece = os.read(self.master, 65536)
            except OSError:  # the shell and everything in it is gone
                piece = b""
            with self.news:
                if piece:
                    self.data += piece
                    if len(self.data) > PTY_KEEP:
                        cut = len(self.data) - PTY_KEEP * 3 // 4
                        del self.data[:cut]
                        self.start += cut
                else:
                    self.alive = False
                self.news.notify_all()
            if not piece:
                break
        self.proc.wait()

    def busy(self) -> bool:
        """A program is running in it (an idle prompt does not keep the machine on)."""
        with contextlib.suppress(OSError):
            return self.alive and os.tcgetpgrp(self.master) != os.getpgid(self.proc.pid)
        return False

    def size(self, cols: int, rows: int) -> None:
        fcntl.ioctl(self.master, termios.TIOCSWINSZ, struct.pack("HHHH", max(2, min(rows, 300)), max(10, min(cols, 500)), 0, 0))

    def read(self, at: int, wait: float) -> dict:
        with self.news:
            self.news.wait_for(lambda: self.start + len(self.data) > at or not self.alive, timeout=wait)
            begin = max(at, self.start)
            piece = bytes(self.data[begin - self.start:][:200_000])
            return {"data": base64.b64encode(piece).decode("ascii"), "at": begin + len(piece), "lost": begin > at, "alive": self.alive}

    def close(self) -> None:
        if self.alive:
            with contextlib.suppress(OSError):
                os.killpg(os.getpgid(self.proc.pid), signal.SIGHUP)
            with contextlib.suppress(ProcessLookupError, OSError):
                os.killpg(self.proc.pid, signal.SIGKILL)


def pty(body: dict, want: dict | None) -> dict:
    do = body.get("do")
    if do == "list":
        return {"open": [{"id": k, "alive": p.alive, "room": p.room, "opened": p.opened} for k, p in _ptys.items()]}
    if do == "open":
        touch()
        for key in [k for k, p in _ptys.items() if not p.alive]:
            _drop_pty(key)
        if len(_ptys) >= PTY_MAX:
            raise ValueError(f"At most {PTY_MAX} terminals.")
        key = os.urandom(6).hex()
        _ptys[key] = Pty(int(body.get("cols", 80)), int(body.get("rows", 24)), enter(want))
        return {"id": key}
    term = _ptys.get(str(body.get("id")))
    if term is None:
        raise FileNotFoundError("terminal")
    if do == "read":
        return term.read(int(body.get("at", 0)), min(25.0, float(body.get("wait", 0))))
    if do == "write":
        touch()
        view = memoryview(base64.b64decode(body.get("data", "")))
        while view:
            view = view[os.write(term.master, view[:4096]):]
    elif do == "size":
        term.size(int(body["cols"]), int(body["rows"]))
    elif do == "close":
        _drop_pty(str(body["id"]))
    else:
        raise ValueError("unknown request")
    return {"ok": True}


def _drop_pty(key: str) -> None:
    if term := _ptys.pop(key, None):
        term.close()
        for _ in range(20):
            if not term.alive:
                break
            time.sleep(0.05)
        with contextlib.suppress(OSError):
            os.close(term.master)


# ── Virtual screen (started on first use: most work never needs it) ─────────────────────────────────────

def screen_up() -> bool:
    return os.path.exists("/tmp/.X11-unix/X1")


def ensure_screen() -> None:
    with _screen_lock:
        if screen_up() and subprocess.run(["pgrep", "-x", "Xvfb"], capture_output=True).returncode == 0:
            return
        for name in ("/tmp/.X1-lock", "/tmp/.X11-unix/X1"):
            if os.path.exists(name):
                os.unlink(name)
        os.makedirs("/tmp/.X11-unix", exist_ok=True)
        os.chmod("/tmp/.X11-unix", 0o1777)
        quiet = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
        spawn(["Xvfb", DISPLAY, "-screen", "0", f"{SCREEN[0]}x{SCREEN[1]}x24", "-nolisten", "tcp", "-dpi", "96"], **quiet)
        for _ in range(50):
            if screen_up():
                break
            time.sleep(0.1)
        else:
            raise RuntimeError("the virtual screen did not start")
        spawn(["xsetroot", "-solid", "#1f2126"], **quiet)
        spawn(["openbox"], **quiet)
        time.sleep(0.3)


def windows() -> list[dict]:
    if not screen_up():
        return []
    rows = []
    for wid in sh(["xdotool", "search", "--onlyvisible", "--name", "..*"], timeout=5).stdout.decode().split():
        name = sh(["xdotool", "getwindowname", wid], timeout=3).stdout.decode("utf-8", "replace").strip()
        geo = dict(line.split("=", 1) for line in
                   sh(["xdotool", "getwindowgeometry", "--shell", wid], timeout=3).stdout.decode().split() if "=" in line)
        width, height = int(geo.get("WIDTH", 0)), int(geo.get("HEIGHT", 0))
        if name and width > 40 and height > 30:
            rows.append({"id": wid, "title": name, "bounds": {"x": int(geo.get("X", 0)), "y": int(geo.get("Y", 0)),
                                                              "width": width, "height": height}})
    return rows


def shot() -> dict:
    ensure_screen()
    proc = sh(["maim", "--hidecursor", "-f", "jpg", "-m", "7"], timeout=15)
    if proc.returncode != 0 or not proc.stdout:
        raise RuntimeError(proc.stderr.decode("utf-8", "replace")[:300] or "screen capture failed")
    return {"image": "data:image/jpeg;base64," + base64.b64encode(proc.stdout).decode("ascii"),
            "width": SCREEN[0], "height": SCREEN[1], "windows": windows()}


_KEYS = {"Enter": "Return", "Backspace": "BackSpace", "ArrowLeft": "Left", "ArrowRight": "Right", "ArrowUp": "Up",
         "ArrowDown": "Down", "PageUp": "Prior", "PageDown": "Next", "Space": "space"}


def _travel(x: int, y: int) -> list[str]:
    """xdotool steps that move the pointer to (x, y) as a hand does: visibly, slower at both ends."""
    at = dict(line.split("=", 1) for line in sh(["xdotool", "getmouselocation", "--shell"], timeout=3).stdout.decode().split() if "=" in line)
    from_x, from_y = int(at.get("X", x)), int(at.get("Y", y))
    count = max(1, min(16, int(max(abs(x - from_x), abs(y - from_y)) / 40)))
    steps = []
    for i in range(1, count + 1):
        t = i / count
        ease = t * t * (3 - 2 * t)
        steps += ["mousemove", str(round(from_x + (x - from_x) * ease)), str(round(from_y + (y - from_y) * ease)), "sleep", "0.012"]
    return steps


def _point(event: dict, x_name: str = "x", y_name: str = "y") -> tuple[int, int]:
    return tuple(max(0, min(limit - 1, int(float(event.get(name) or 0)))) for name, limit in ((x_name, SCREEN[0]), (y_name, SCREEN[1])))


def _after_input() -> dict:
    """What the screen has after an agent's step, so it notices a new window without a picture."""
    time.sleep(0.45)
    active = sh(["xdotool", "getactivewindow", "getwindowname"], timeout=3).stdout.decode("utf-8", "replace").strip()
    return {"active_window": active, "windows": [w["title"] for w in windows()]}


def agent_input(event: dict) -> dict:
    """The agent's virtual mouse and keyboard: travels to the place, presses, types, then says what is on the screen."""
    touch()
    ensure_screen()
    kind = event.get("kind")
    placed = event.get("x") is not None and event.get("y") is not None
    x, y = _point(event)
    go = _travel(x, y) if placed else []
    if kind in {"click", "double_click", "right_click", "move"}:
        press = {"click": ["click", "1"], "double_click": ["click", "--repeat", "2", "--delay", "80", "1"],
                 "right_click": ["click", "3"], "move": []}[kind]
        sh(["xdotool", *go, *press], timeout=20)
    elif kind == "drag":
        to_x, to_y = _point(event, "to_x", "to_y")
        sh(["xdotool", *go, "mousedown", "1", "sleep", "0.1"], timeout=20)
        try:
            sh(["xdotool", *_travel(to_x, to_y), "sleep", "0.1"], timeout=20)
        finally:
            sh(["xdotool", "mouseup", "1"], timeout=5)
    elif kind == "scroll":
        dy = float(event.get("dy") or 0)
        sh(["xdotool", *go, "click", "--repeat", str(max(1, min(20, int(abs(dy) / 60)))), "--delay", "25", "5" if dy > 0 else "4"], timeout=20)
    elif kind == "text":
        if placed:
            sh(["xdotool", *go, "click", "1", "sleep", "0.15"], timeout=20)
        if event.get("replace"):
            sh(["xdotool", "key", "ctrl+a", "sleep", "0.05", "key", "BackSpace"], timeout=5)
        sh(["xdotool", "type", "--delay", "14", "--", str(event.get("text", ""))[:4000]], timeout=90)
        if event.get("submit"):
            sh(["xdotool", "sleep", "0.1", "key", "Return"], timeout=5)
    elif kind == "key":
        key = str(event.get("key", ""))
        done = sh(["xdotool", "key", "--", _KEYS.get(key, key)])
        if b"No such key name" in done.stderr:
            return {"ok": False, "error": f"unknown key {key!r}: use names such as Return, Tab, Escape, ctrl+l, alt+F4"}
    else:
        return {"ok": False, "error": "unknown input"}
    return {"ok": True, **_after_input()}


def send_input(event: dict) -> dict:
    """The user's own hands on the sandbox view: straight to the point, no travel."""
    if event.get("agent"):
        return agent_input(event)
    touch()
    ensure_screen()
    kind = event.get("kind")
    x, y = (str(value) for value in _point(event))
    if kind in {"click", "double_click", "right_click", "move"}:
        clicks = {"click": ["click", "1"], "double_click": ["click", "--repeat", "2", "--delay", "80", "1"],
                  "right_click": ["click", "3"], "move": []}[kind]
        sh(["xdotool", "mousemove", x, y, *clicks])
    elif kind == "scroll":
        dy = float(event.get("dy") or 0)
        sh(["xdotool", "mousemove", x, y, "click", "--repeat", str(max(1, min(10, int(abs(dy) / 60)))), "5" if dy > 0 else "4"])
    elif kind == "text":
        sh(["xdotool", "type", "--delay", "6", "--", str(event.get("text", ""))[:4000]], timeout=60)
    elif kind == "key":
        key = str(event.get("key", ""))
        sh(["xdotool", "key", "--", _KEYS.get(key, key)])
    else:
        return {"ok": False, "error": "unknown input"}
    return {"ok": True}


def launch(cmd: str, place: dict | None = None) -> dict:
    touch()
    ensure_screen()
    log_path = "/tmp/hermes-launch.log"
    with open(log_path, "wb") as out:
        proc = spawn_in(place, ["bash", "-lc", 'cd "$1"; exec bash -c "$2"', "bash", WORK, cmd], stdout=out, stderr=subprocess.STDOUT)
    try:
        code = proc.wait(timeout=1.2)  # a program that is missing or refuses to start says so right away
    except subprocess.TimeoutExpired:
        return {"ok": True, "pid": proc.pid}
    return {"ok": code == 0, "pid": proc.pid, "error": _tail(log_path, 600) if code else ""}


# ── State ────────────────────────────────────────────────────────────────────────────────────────────────

def state(limit: int) -> dict:
    info = {}
    with open("/proc/meminfo") as fh:
        for line in fh:
            key, value = line.split(":", 1)
            info[key] = int(value.split()[0]) // 1024
    disk = shutil.disk_usage("/")
    return {"memory": {"total_mb": info["MemTotal"], "used_mb": info["MemTotal"] - info["MemAvailable"],
                       "swap_total_mb": info["SwapTotal"], "swap_used_mb": info["SwapTotal"] - info["SwapFree"]},
            "disk": {"total_mb": disk.total >> 20, "used_mb": disk.used >> 20},
            "screen": screen_up(), "windows": windows(), "log": log(limit), "cwd": _tail(CWD_FILE, 4096).strip() or WORK,
            "idle_s": int(time.monotonic() - _last_work), "idle_limit_s": IDLE_S}


def power_off() -> None:
    os.sync()
    subprocess.run(["poweroff"])


def idle_watch() -> None:
    while True:
        time.sleep(15)
        if _running or any(p.busy() for p in list(_ptys.values())):
            touch()
        with contextlib.suppress(Exception):  # tidying up must never end the watch
            sweep_rooms()
        if IDLE_S and time.monotonic() - _last_work > IDLE_S:
            power_off()
            return


# ── The way out: host connections wait here until a program in the machine needs one ────────────────────

_tunnels: queue.Queue = queue.Queue()


def _pipe(source: socket.socket, sink: socket.socket) -> None:
    try:
        while data := source.recv(65536):
            sink.sendall(data)
    except OSError:
        pass
    finally:
        for sock, how in ((sink, socket.SHUT_WR), (source, socket.SHUT_RD)):
            try:
                sock.shutdown(how)
            except OSError:
                pass


def _take_tunnel(conn: socket.socket) -> None:
    conn.settimeout(5)
    line = b""
    try:
        while not line.endswith(b"\n") and len(line) < 200:
            chunk = conn.recv(1)
            if not chunk:
                break
            line += chunk
        if line.strip().decode("ascii", "replace") == TOKEN:
            conn.settimeout(None)
            _tunnels.put(conn)
            return
    except OSError:
        pass
    conn.close()


def _use_tunnel(local: socket.socket, room: str = "") -> None:
    deadline = time.monotonic() + 20
    with local:
        while time.monotonic() < deadline:
            try:
                out = _tunnels.get(timeout=1)
            except queue.Empty:
                continue
            with out:
                try:
                    out.sendall(b"\x02" + room.encode("ascii") if room else b"\x01")
                except OSError:
                    continue  # the host gave that one up
                back = threading.Thread(target=_pipe, args=(out, local), daemon=True)
                back.start()
                _pipe(local, out)
                back.join()
            return
        with contextlib.suppress(OSError):
            local.sendall(b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")


def _listen(address: str, port: int, handle) -> None:
    server = socket.create_server((address, port), backlog=64)

    def accept() -> None:
        while True:
            conn, _ = server.accept()
            threading.Thread(target=handle, args=(conn,), daemon=True).start()

    threading.Thread(target=accept, daemon=True).start()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 60

    def log_message(self, *args):
        pass

    def _send(self, code: int, body: bytes, kind: str) -> None:
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = True

    def _reply(self, payload, code: int = 200) -> None:
        self._send(code, json.dumps(payload, ensure_ascii=False).encode("utf-8"), "application/json")

    def _handle(self) -> None:
        url = urlsplit(self.path)
        query = {k: v[0] for k, v in parse_qs(url.query).items()}
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        if self.headers.get("X-Token") != TOKEN:
            return self._reply({"error": "forbidden"}, 403)
        route = (self.command, url.path)
        try:
            want = json.loads(self.headers["X-Room"]) if self.headers.get("X-Room") else None
            anywhere, path = query.get("any") == "1", query.get("path", "")
            if route == ("GET", "/file"):
                return self._send(200, file_work(enter(want), "read", path, anywhere, int(query.get("limit", 0))), "application/octet-stream")
            if route == ("GET", "/files"):
                return self._send(200, file_work(enter(want), "list", path, anywhere, int(query.get("hidden", 0))), "application/json")
            if route == ("PUT", "/file"):
                touch()
                return self._send(200, file_work(enter(want), "write", path, raw=raw), "application/json")
            body = json.loads(raw or b"{}") if self.command == "POST" else {}
            actions = {
                ("GET", "/ping"): lambda: {"ok": True, "uptime": float(open("/proc/uptime").read().split()[0])},
                ("GET", "/state"): lambda: state(int(query.get("log", 40))),
                ("GET", "/shot"): shot,
                ("GET", "/windows"): lambda: {"windows": windows()},
                ("POST", "/exec"): lambda: run(str(body.get("cmd", "")), float(body.get("timeout", 120)), enter(want)),
                ("POST", "/stop"): stop_runs,
                ("POST", "/input"): lambda: send_input(body),
                ("POST", "/launch"): lambda: launch(str(body.get("cmd", "")), enter(want)),
                ("POST", "/pty"): lambda: pty(body, want),
                ("GET", "/rooms"): rooms,
                ("POST", "/room"): lambda: {"clear": clear_room, "keep": keep_room}[body.get("do")](body.get("id")),
            }
            if route == ("POST", "/quit"):
                self._reply({"ok": True})
                threading.Thread(target=power_off).start()
                return None
            action = actions.get(route)
            return self._reply(action()) if action else self._reply({"error": "not found"}, 404)
        except FileNotFoundError:
            return self._reply({"error": "No such file or folder in the sandbox."}, 404)
        except (PermissionError, IsADirectoryError, NotADirectoryError, ValueError) as exc:
            return self._reply({"error": str(exc)}, 400)
        except (BrokenPipeError, ConnectionResetError):
            return None
        except Exception as exc:
            return self._reply({"error": f"{type(exc).__name__}: {exc}"}, 500)

    do_GET = do_POST = do_PUT = _handle


if __name__ == "__main__" and sys.argv[1:2] == ["file"]:  # one file operation inside a room (file_work)
    try:
        _op, _path, _any, _extra = sys.argv[2:6]
        sys.stdout.buffer.write(file_work(None, _op, _path, _any == "1", int(_extra), sys.stdin.buffer.read() if _op == "write" else b""))
        sys.exit(0)
    except Exception as _exc:
        sys.exit(f"{type(_exc).__name__}: {_exc}")

if __name__ == "__main__":
    os.makedirs(WORK, exist_ok=True)
    _load_history()
    with contextlib.suppress(Exception):
        sweep_rooms()  # what ran out while the machine was off
    threading.Thread(target=idle_watch, daemon=True).start()
    if INTERNET:
        _listen("0.0.0.0", RELAY_PORT, _take_tunnel)
        _listen("127.0.0.1", PROXY_PORT, _use_tunnel)
    ThreadingHTTPServer.daemon_threads = True
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
