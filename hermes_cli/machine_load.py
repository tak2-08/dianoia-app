"""hermes-local: how busy this PC is right now, for the PRO panel: graphics card, processor and memory."""

from __future__ import annotations

import csv
import subprocess
import threading
import time
from contextlib import suppress
from typing import Any

_TTL_S = 1.2  # several windows share one reading
_FIELDS = "name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw"
_lock = threading.Lock()
_last: tuple[float, dict[str, Any]] | None = None
_card_gone_until = 0.0
_cpu_before: tuple[float, float] | None = None


def _busy(psutil: Any) -> float:
    """The processor's load since the reading before. ``psutil.cpu_percent`` remembers per thread, and the web server
    answers from whichever is free."""
    global _cpu_before

    def spent() -> tuple[float, float]:
        times = psutil.cpu_times()
        return sum(times) - getattr(times, "guest", 0.0) - getattr(times, "guest_nice", 0.0), times.idle + getattr(times, "iowait", 0.0)

    if _cpu_before is None:
        _cpu_before = spent()
        time.sleep(0.15)
    now, before = spent(), _cpu_before
    _cpu_before = now
    whole = now[0] - before[0]
    return round(min(100.0, max(0.0, 100 * (1 - (now[1] - before[1]) / whole))), 1) if whole > 0 else 0.0


def _number(text: str) -> float | None:
    with suppress(ValueError):
        return float(text)
    return None  # "[N/A]" on cards without that sensor


def _graphics() -> dict[str, Any]:
    """The NVIDIA card with the most in its memory, which is where a local model lives; {} where there is none."""
    global _card_gone_until
    if time.monotonic() < _card_gone_until:
        return {}
    from hermes_cli._subprocess_compat import windows_hide_flags
    from hermes_cli.local_runtime.hardware import _nvidia_smi_path

    with suppress(OSError, ValueError, subprocess.SubprocessError):
        if exe := _nvidia_smi_path():
            out = subprocess.run([exe, f"--query-gpu={_FIELDS}", "--format=csv,noheader,nounits"], capture_output=True, text=True,
                                 encoding="utf-8", errors="replace", timeout=5, creationflags=windows_hide_flags(), check=True)
            cards = [row for row in csv.reader(out.stdout.strip().splitlines(), skipinitialspace=True) if len(row) == 6]
            if cards:
                name, load, used, total, heat, power = max(cards, key=lambda row: _number(row[2]) or 0)
                return {"gpu_name": name.strip(), "gpu_percent": _number(load), "gpu_temp_c": _number(heat), "gpu_watts": _number(power),
                        "vram_used_bytes": int((_number(used) or 0) * 2**20), "vram_total_bytes": int((_number(total) or 0) * 2**20)}
    _card_gone_until = time.monotonic() + 60  # not asked again at every reading
    return {}


def read() -> dict[str, Any]:
    global _last
    import psutil

    with _lock:
        if _last is None or time.monotonic() - _last[0] >= _TTL_S:
            memory = psutil.virtual_memory()
            _last = (time.monotonic(), {"cpu_percent": _busy(psutil), "cpu_threads": psutil.cpu_count(), "ram_used_bytes": memory.total - memory.available,
                                        "ram_total_bytes": memory.total, **_graphics()})
        return dict(_last[1])
