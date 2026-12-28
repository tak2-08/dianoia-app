"""Builds the sandbox machine once: portable QEMU + a Debian Linux disk, all inside the sandbox folder.

No installer, no administrator rights and no WSL: QEMU is unpacked next to the disk image, Debian's official cloud
image is set up by one boot (``linux/build-init.sh``). Every download is pinned by checksum.
"""

from __future__ import annotations

import hashlib
import http.server
import io
import os
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import urllib.request
from pathlib import Path
from typing import Callable, Optional

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
DEBIAN = "13 (trixie)"
_BUILD = "20261217-2695"
DOWNLOADS = {
    "debian": (f"https://cloud.debian.org/images/cloud/trixie/{_BUILD}/debian-13-genericcloud-amd64-{_BUILD}.qcow2", "sha512",
               "95353a3ba8480eb3560ccbb6cff82738d9d0fb066cc30fff9ce8d6978468f8cb82d5b935b8f150d3f481f33dba62be6b2236e7a79111e33569762269867a2e42"),
    "qemu": ("https://qemu.weilnetz.de/w64/qemu-w64-setup-20261218.exe", "sha512",
             "ce9e978ccf715a9cb987c7097ce7e99eb60567af771672eb215895943e89e3e0fa86dafa21394cd4dcfcb9b3f796515c43daa3dd1bef8983917bcc0466a6d2c8"),
    "7zip": ("https://github.com/ip7z/7zip/releases/download/26.06/7z2606-x64.msi", "sha256",
             "6dc822569e777d9a3ecd5ffcbc22b55600af87e6c5d9810a64e8566cf5a4af9f"),
}
PACKAGES = ("sudo bash coreutils findutils grep sed gawk tar xz-utils unzip zip curl wget git jq ripgrep file nano less tree "
            "procps ca-certificates tzdata python3 python3-pip python3-venv sqlite3 cloud-guest-utils "
            "xvfb x11-xserver-utils openbox xdotool maim xterm fonts-dejavu-core fonts-noto-cjk")
DISK_GB = 10
VM_DIR = "vm-debian"  # its own folder: the earlier Alpine machine is left as it was
BASE_FILES = ("base.qcow2", "vmlinuz", "initrd.img")
# The pieces of the QEMU package an x86-64 Linux guest needs (the full package is ~1 GB).
_QEMU_PARTS = ("qemu-system-x86_64.exe", "qemu-img.exe", "*.dll", "COPYING*", "share/bios-256k.bin", "share/kvmvapic.bin",
               "share/linuxboot_dma.bin", "share/efi-virtio.rom", "share/vgabios-stdvga.bin")
Log = Callable[[str], None]


def fetch(name: str, folder: Path) -> Path:
    url, algorithm, digest = DOWNLOADS[name]
    target = folder / url.rsplit("/", 1)[-1]

    def good() -> bool:
        if not target.is_file():
            return False
        with target.open("rb") as fh:
            return hashlib.file_digest(fh, algorithm).hexdigest() == digest

    if good():
        return target
    folder.mkdir(parents=True, exist_ok=True)
    last: Optional[Exception] = None
    for attempt in range(3):
        part = target.with_suffix(target.suffix + ".part")
        try:
            with urllib.request.urlopen(url, timeout=60) as src, part.open("wb") as out:  # noqa: S310 - pinned https + checksum
                shutil.copyfileobj(src, out, 1 << 20)
            os.replace(part, target)
            if good():
                return target
            last = OSError(f"{target.name}: checksum mismatch")
        except OSError as exc:
            last = exc
        time.sleep(2 * (attempt + 1))
    raise OSError(f"Download failed: {target.name} ({last})")


def qemu_binary(root: Path, name: str = "qemu-system-x86_64") -> Optional[str]:
    """The sandbox's own QEMU, else one installed on the system (macOS, Linux)."""
    own = root / "qemu" / (name + (".exe" if os.name == "nt" else ""))
    return str(own) if own.is_file() else shutil.which(name)


def install_qemu(root: Path, log: Log) -> None:
    if qemu_binary(root) and qemu_binary(root, "qemu-img"):
        return
    if os.name != "nt":
        raise OSError("Install QEMU first (macOS: brew install qemu, Linux: your package manager), then try again.")
    downloads = root / "dl"
    log("QEMU 내려받는 중 (190 MB)")
    package, seven = fetch("qemu", downloads), fetch("7zip", downloads)
    tool_dir = downloads / "7zip"
    tool = tool_dir / "Files" / "7-Zip" / "7z.exe"
    if not tool.is_file():  # an administrative *extract*: unpacks files, installs nothing, needs no admin rights
        subprocess.run(f'msiexec.exe /a "{seven}" /qn TARGETDIR="{tool_dir}"', timeout=120, creationflags=NO_WINDOW, check=False)
    if not tool.is_file():
        raise OSError("Could not unpack 7-Zip.")
    fresh = root / "qemu.new"
    shutil.rmtree(fresh, ignore_errors=True)
    done = subprocess.run([str(tool), "x", "-y", f"-o{fresh}", str(package), *_QEMU_PARTS], capture_output=True, timeout=300,
                          creationflags=NO_WINDOW)
    if done.returncode != 0 or not (fresh / "qemu-system-x86_64.exe").is_file():
        raise OSError(f"Could not unpack QEMU: {done.stdout[-300:].decode('utf-8', 'replace')}")
    os.replace(fresh, root / "qemu")
    log("QEMU 준비 완료")


def accel_args() -> list[str]:
    """Hardware virtualization where the system offers it; plain emulation (slow, always works) as the last choice."""
    fast = {"win32": "whpx", "darwin": "hvf"}.get(sys.platform, "kvm")
    return ["-accel", fast, "-accel", "tcg,thread=multi"]


def guest_files() -> dict[str, bytes]:
    here = Path(__file__).with_name("linux")
    return {name: (here / name).read_bytes().replace(b"\r\n", b"\n") for name in ("bridge.py", "boot.sh")}


def _create_disk(root: Path, path: Path, *args: str) -> None:
    binary = qemu_binary(root, "qemu-img")
    done = subprocess.run([str(binary), "create", "-q", *args], capture_output=True, timeout=60, creationflags=NO_WINDOW)
    if done.returncode != 0 or not path.exists():
        raise OSError(f"Could not create {path.name}: {done.stderr.decode('utf-8', 'replace')[-300:]}")


def fresh_overlay(root: Path, disk_gb: int = DISK_GB) -> None:
    """The working disk: only changes are stored, the clean system stays in base.qcow2 (that is what a reset returns to)."""
    vm = root / VM_DIR
    target = vm / "work.qcow2"
    target.unlink(missing_ok=True)
    _create_disk(root, target, "-f", "qcow2", "-F", "qcow2", "-b", "base.qcow2", str(target), f"{max(DISK_GB, disk_gb)}G")


def disk_size_gb(root: Path) -> int:
    """The working disk's size as the machine sees it (0 when there is none)."""
    target = root / VM_DIR / "work.qcow2"
    try:
        with target.open("rb") as fh:
            header = fh.read(32)
        return int.from_bytes(header[24:32], "big") >> 30 if header[:4] == b"QFI\xfb" else 0
    except OSError:
        return 0


def grow_overlay(root: Path, disk_gb: int) -> None:
    """A bigger disk chosen later keeps what is on it; a smaller one needs a reset."""
    if not 0 < disk_size_gb(root) < disk_gb:
        return
    done = subprocess.run([str(qemu_binary(root, "qemu-img")), "resize", "-q", str(root / VM_DIR / "work.qcow2"), f"{disk_gb}G"],
                          capture_output=True, timeout=60, creationflags=NO_WINDOW)
    if done.returncode != 0:
        raise OSError(f"Could not grow the sandbox disk: {done.stderr.decode('utf-8', 'replace')[-300:]}")


class _Seed(http.server.BaseHTTPRequestHandler):
    """cloud-init's NoCloud source, on loopback only for the length of the build."""

    files: dict[str, bytes] = {}

    def do_GET(self):  # noqa: N802 - http.server's name
        body = self.files.get(self.path.strip("/"))
        self.send_response(200 if body is not None else 404)
        self.send_header("Content-Length", str(len(body or b"")))
        self.end_headers()
        self.wfile.write(body or b"")

    def log_message(self, *args):
        pass


def build(root: Path, log: Log) -> None:
    downloads, vm = root / "dl", root / VM_DIR
    vm.mkdir(parents=True, exist_ok=True)
    log("리눅스 내려받는 중 (Debian 13, 340 MB)")
    cloud = fetch("debian", downloads)
    script = Path(__file__).with_name("linux").joinpath("build-init.sh").read_text(encoding="utf-8").replace("\r\n", "\n")
    _Seed.files = {"meta-data": b"instance-id: hermes-build\nlocal-hostname: hermes-sandbox\n", "vendor-data": b"",
                   "user-data": script.replace("@PACKAGES@", PACKAGES).encode("utf-8")}
    disk, export = vm / "base.new.qcow2", vm / "export.raw"
    shutil.copyfile(cloud, disk)
    done = subprocess.run([str(qemu_binary(root, "qemu-img")), "resize", "-q", str(disk), f"{DISK_GB}G"], capture_output=True,
                          timeout=60, creationflags=NO_WINDOW)
    if done.returncode != 0:
        raise OSError(f"Could not size the disk: {done.stderr.decode('utf-8', 'replace')[-300:]}")
    with export.open("wb") as fh:
        fh.truncate(128 << 20)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Seed)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    argv = [str(qemu_binary(root)), *base_args(root, 1536),
            "-smbios", f"type=1,serial=ds=nocloud;s=http://10.0.2.2:{server.server_address[1]}/",
            "-drive", f"file={disk},if=virtio,format=qcow2,cache=unsafe", "-drive", f"file={export},if=virtio,format=raw",
            "-netdev", "user,id=n0", "-device", "virtio-net-pci,netdev=n0", "-serial", "stdio", "-no-reboot"]
    log("리눅스 설정 중 (3~8분)")
    proc = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=NO_WINDOW)
    watchdog = threading.Timer(1800, proc.kill)
    watchdog.start()
    finished, packages, tail = False, 0, []
    try:
        assert proc.stdout is not None
        for raw in proc.stdout:
            line = raw.decode("utf-8", "replace").strip()
            tail = [*tail[-12:], line]
            word = line.partition("HERMES:")[2]
            if word.startswith("error"):
                raise OSError("Linux setup failed: " + word[6:])
            if word.startswith("pkg"):
                packages += 1
                if packages % 40 == 0:
                    log(f"패키지 {packages}개 설치됨")
            finished = finished or word.startswith("done")
        proc.wait(timeout=60)
    finally:
        watchdog.cancel()
        server.shutdown()
        server.server_close()
        if proc.poll() is None:
            proc.kill()
            proc.wait()
    if not finished:
        raise OSError("Linux setup stopped early: " + " | ".join(tail)[-500:])
    with tarfile.open(export) as tar:
        for name in ("vmlinuz", "initrd.img"):
            member = tar.extractfile(name)
            assert member is not None
            (vm / name).write_bytes(member.read())
    (vm / "work.qcow2").unlink(missing_ok=True)
    os.replace(disk, vm / "base.qcow2")
    export.unlink(missing_ok=True)
    fresh_overlay(root)
    log(f"리눅스 준비 완료 (패키지 {packages}개, {(vm / 'base.qcow2').stat().st_size >> 20} MB)")


def base_args(root: Path, memory_mb: int, cpus: int = 2) -> list[str]:
    args = [*accel_args(), "-M", "q35,vmport=off", "-cpu", "max", "-m", str(memory_mb), "-smp", str(cpus), "-nodefaults",
            "-no-user-config", "-display", "none", "-device", "virtio-rng-pci"]
    share = root / "qemu" / "share"
    return [*args, "-L", str(share)] if share.is_dir() else args


def guest_disk(path: Path) -> None:
    """The current bridge files as a small read-only disk, so a Hermes update reaches an existing sandbox at next start."""
    with tarfile.open(path, "w", format=tarfile.USTAR_FORMAT) as tar:
        for name, data in guest_files().items():
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(data), 0o755
            tar.addfile(info, io.BytesIO(data))
    with path.open("ab") as fh:
        fh.truncate((path.stat().st_size + 1023) // 512 * 512)
