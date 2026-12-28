"""The sandbox's only way out: an HTTP proxy that runs on this PC and refuses everything that is not the public internet.

The machine itself is started with QEMU's ``restrict=on``, so nothing in it (root included) can reach this PC, the home
network or the internet directly. This process dials into the guest (``linux/bridge.py`` keeps the matching relay),
waits on each connection for a program there to use it, checks the destination here, and connects. It ends with the VM.
"""

from __future__ import annotations

import ipaddress
import json
import os
import socket
import sys
import threading
import time
from urllib.parse import urlsplit

IDLE_TUNNELS = 6
HEADER_MAX = 64 * 1024


def public_address(host: str, port: int) -> tuple:
    """The address to connect to. Every address the name resolves to must be public, or the name is refused."""
    found = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    for info in found:
        address = ipaddress.ip_address(info[4][0].split("%")[0])
        address = getattr(address, "ipv4_mapped", None) or address
        if not address.is_global or address.is_multicast:
            raise PermissionError(f"{host} is on this PC or the home network")
    if not found:
        raise OSError(f"{host}: no address")
    return found[0]


class NotAllowed(PermissionError):
    """The site is not on the user's list."""


RULES = sys.argv[2] if len(sys.argv) > 2 else ""  # written by control.write_net(); read for every connection, so a change counts at once
_denied_lock = threading.Lock()


def check_allowed(host: str, rules_file: str = RULES) -> None:
    """Without readable rules nothing is let out."""
    try:
        with open(rules_file, encoding="utf-8") as fh:
            rules = json.load(fh)
        name = host.strip(".").lower().removeprefix("www.")
        if rules["mode"] == "all" or rules["mode"] == "list" and any(name == d or name.endswith("." + d) for d in rules["domains"]):
            return
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        name = host.lower()
    _note_denied(name)
    raise NotAllowed(f"{name} is not allowed by the internet settings")


def _note_denied(name: str) -> None:
    """The last refused sites, so the app can offer to allow them."""
    path = os.path.join(os.path.dirname(RULES), "net-denied.json") if RULES else ""
    if not path:
        return
    with _denied_lock:
        try:
            with open(path, encoding="utf-8") as fh:
                rows = [r for r in json.load(fh) if r["host"] != name]
        except (OSError, ValueError, KeyError, TypeError):
            rows = []
        try:
            with open(path + ".new", "w", encoding="utf-8") as fh:
                json.dump([*rows, {"host": name[:253], "ts": time.time()}][-20:], fh)
            os.replace(path + ".new", path)
        except OSError:
            pass


def connect(host: str, port: int) -> socket.socket:
    check_allowed(host)
    family, kind, proto, _, address = public_address(host, port)
    sock = socket.socket(family, kind, proto)
    sock.settimeout(20)
    sock.connect(address)  # the checked address itself, so a second name lookup cannot swap it
    sock.settimeout(None)
    return sock


def parse(head: bytes) -> tuple[str, int, bytes]:
    """(host, port, what to send on first). CONNECT sends nothing on; a plain request is rewritten for the server."""
    lines = head.split(b"\r\n")
    method, target, version = lines[0].decode("latin-1").split(" ", 2)
    if method == "CONNECT":
        host, _, port = target.rpartition(":")
        return host.strip("[]"), int(port), b""
    url = urlsplit(target)
    if url.scheme != "http" or not url.hostname:
        raise ValueError("only http:// and CONNECT")
    path = (url.path or "/") + (f"?{url.query}" if url.query else "")
    kept = [line for line in lines[1:] if line and not line.lower().startswith((b"proxy-", b"connection:"))]
    first = f"{method} {path} {version}".encode("latin-1")
    return url.hostname, url.port or 80, b"\r\n".join([first, *kept, b"Connection: close", b"", b""])


def pipe(source: socket.socket, sink: socket.socket) -> None:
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


def room_rules(room: str) -> str:
    return os.path.join(os.path.dirname(RULES), f"net-{room}.json")


def serve(guest: socket.socket, room: str = "") -> None:
    """One request from the guest on an already woken tunnel."""
    upstream = None
    try:
        data = b""
        guest.settimeout(30)
        while b"\r\n\r\n" not in data:
            chunk = guest.recv(4096)
            if not chunk or len(data) > HEADER_MAX:
                return
            data += chunk
        head, rest = data.split(b"\r\n\r\n", 1)
        guest.settimeout(None)
        try:
            host, port, first = parse(head)
            if room:
                check_allowed(host, room_rules(room))
            upstream = connect(host, port)
        except PermissionError as exc:
            guest.sendall(f"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nX-Hermes: {exc}\r\nConnection: close\r\n\r\n".encode("latin-1", "replace"))
            return
        except (OSError, ValueError, UnicodeError):
            guest.sendall(b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            return
        if not first:
            guest.sendall(b"HTTP/1.1 200 Connection established\r\n\r\n")
        upstream.sendall(first + rest)
        back = threading.Thread(target=pipe, args=(upstream, guest), daemon=True)
        back.start()
        pipe(guest, upstream)
        back.join()
    except OSError:
        pass
    finally:
        guest.close()
        if upstream:
            upstream.close()


GONE_AFTER_S = 30
_reached = time.monotonic()


def tunnel(port: int, token: str, slots: threading.Semaphore) -> None:
    """Opens one waiting connection into the guest; hands it over once it is used, freeing the slot for the next."""
    global _reached
    handed = False
    sock = None
    try:
        sock = socket.create_connection(("127.0.0.1", port), timeout=5)
        _reached = time.monotonic()
        sock.sendall(token.encode() + b"\n")
        sock.settimeout(None)
        kind, room = sock.recv(1), ""
        if kind == b"\x02":  # from a chat with website rules of its own: twelve hex digits name it
            while len(room) < 12 and (more := sock.recv(12 - len(room))):
                room += more.decode("ascii", "replace")
            if len(room) != 12 or not all(c in "0123456789abcdef" for c in room):
                return
        elif kind != b"\x01":
            time.sleep(1)  # the guest is not listening yet
            return
        handed = True
        _reached = time.monotonic()
        slots.release()
        serve(sock, room)
    except OSError:
        time.sleep(1)
    finally:
        if not handed:
            slots.release()
            if sock:
                sock.close()


def main() -> None:
    port, token = int(sys.argv[1]), os.environ["HERMES_RELAY_TOKEN"]
    slots = threading.Semaphore(IDLE_TUNNELS)
    idle = 0
    while True:
        if slots.acquire(timeout=3):
            threading.Thread(target=tunnel, args=(port, token, slots), daemon=True).start()
            idle = 0
        else:
            idle += 1
        # QEMU's port closes with the machine. All six waiting tunnels staying open means it is still there.
        if idle == 0 and time.monotonic() - _reached > GONE_AFTER_S:
            return


if __name__ == "__main__":
    main()
