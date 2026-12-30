import subprocess
from types import SimpleNamespace

import pytest

from hermes_cli import machine_load
from hermes_cli.local_runtime import hardware


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    monkeypatch.setattr(machine_load, "_last", None)
    monkeypatch.setattr(machine_load, "_cpu_before", None)
    monkeypatch.setattr(machine_load, "_card_gone_until", 0.0)
    monkeypatch.setattr(hardware, "_nvidia_smi_path", lambda: "smi")


def test_reads_the_card_in_use_and_the_processor(monkeypatch):
    asked = []
    monkeypatch.setattr(machine_load.subprocess, "run", lambda *a, **k: asked.append(1) or SimpleNamespace(
        stdout="GPU A, 90, 100, 8192, 40, [N/A]\nGPU B, 64, 6900, 8192, 61, 143.5\n"))
    found = machine_load.read()
    assert (found["gpu_name"], found["gpu_percent"], found["gpu_temp_c"], found["gpu_watts"]) == ("GPU B", 64, 61, 143.5)
    assert found["vram_used_bytes"] == 6900 * 2**20
    assert 0 <= found["cpu_percent"] <= 100 and 0 < found["ram_used_bytes"] < found["ram_total_bytes"]
    machine_load.read()
    assert len(asked) == 1  # shared for a moment


def test_a_pc_without_such_a_card(monkeypatch):
    asked = []

    def fails(*_a, **_k):
        asked.append(1)
        raise subprocess.CalledProcessError(9, "smi")

    monkeypatch.setattr(machine_load.subprocess, "run", fails)
    assert "gpu_name" not in machine_load.read()
    monkeypatch.setattr(machine_load, "_TTL_S", 0)
    assert "cpu_percent" in machine_load.read() and len(asked) == 1


def test_the_processor_is_read_the_same_from_every_thread():
    from collections import namedtuple
    from concurrent.futures import ThreadPoolExecutor

    times = namedtuple("times", "user system idle")
    told = iter([times(0, 0, 0), times(5, 5, 10), times(10, 10, 20), times(20, 20, 40)])
    psutil = SimpleNamespace(cpu_times=lambda: next(told))
    found = []
    for _ in range(3):
        with ThreadPoolExecutor(1) as other:
            found.append(other.submit(machine_load._busy, psutil).result())
    assert found == [50.0, 50.0, 50.0]
