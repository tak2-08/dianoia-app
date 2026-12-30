"""hermes-local: how fast the model really writes, for the PRO panel.

The status bar's rate divided the output by the whole call, so a long prompt made a fast model look slow; and the
first-output clock of ``stream_diag`` starts at what a person can see, so hidden thinking counted as waiting although
its tokens are in the output. Here a call is split at the first thing the model writes, whatever it is: thinking, text
or the arguments of a tool. What the server measured itself (llama.cpp's ``timings``) is taken before our own clock.
"""

from __future__ import annotations

import time
from collections import deque
from contextlib import suppress
from typing import Any

_LEAST_WRITE_S = 0.05  # a reply that arrives in one piece says nothing about speed
_WINDOW_S = 2.0  # what "now" means
_TELL_S = 0.5


def _tokens(text: str) -> float:
    """About how many tokens a text is: some four Latin letters make one, one or two Korean, Chinese or Japanese ones."""
    plain = sum(letter < "\x80" for letter in text)
    return plain / 3.8 + (len(text) - plain) / 1.6


def begin(agent: Any) -> None:
    """A request is about to be sent: the model reads until it writes."""
    with suppress(Exception):
        if getattr(agent, "_speed_turn_since", None) is None:
            agent._speed_turn_since = time.monotonic()
        # Asked at every call, so that switching the panel on shows in a turn that is already running.
        live = getattr(agent, "speed_listener", None) is not None and wanted()
        agent._speed_call = {"sent": time.monotonic(), "first": None, "last": None, "tokens": 0.0, "first_tokens": 0.0, "kinds": set(),
                             "recent": deque(), "told": 0.0, "timings": None, "wire": False, "live": live}
        _tell(agent, "reading", force=True)


def wrote(agent: Any, kind: str, text: str | None = None, *, wire: bool = False) -> None:
    """One piece of output arrived (``thinking`` / ``writing`` / ``tool``). ``wire``: read off the provider's stream, hidden
    output included; from then on what the display seams pass on is the same words again and not counted. Without a
    ``text`` the piece is one token, as llama.cpp sends them; else its size is judged by its letters."""
    with suppress(Exception):
        call = agent._speed_call
        if wire or text is None:
            call["wire"] = True
        elif call["wire"]:
            return
        size = 1.0 if text is None else _tokens(text)
        if size <= 0:
            return
        now = time.monotonic()
        if call["first"] is None:
            call["first"], call["first_tokens"] = now, size
        call["last"] = now
        call["tokens"] += size
        call["kinds"].add(kind)
        call["recent"].append((now, size))
        _tell(agent, kind)


def timings(agent: Any, chunk: Any) -> None:
    """The server's own measurement on a stream's last chunk."""
    with suppress(Exception):
        found = getattr(chunk, "timings", None) or (getattr(chunk, "model_extra", None) or {}).get("timings")
        if isinstance(found, dict) and float(found.get("predicted_per_second") or 0) > 0:
            agent._speed_call["timings"] = found


def _tell(agent: Any, phase: str, force: bool = False) -> None:
    listener = getattr(agent, "speed_listener", None)
    call = agent._speed_call
    now = time.monotonic()
    if listener is None or not call["live"] or (not force and now - call["told"] < _TELL_S):
        return
    call["told"] = now
    recent = call["recent"]
    while recent and now - recent[0][0] > _WINDOW_S:
        recent.popleft()
    span = now - (recent[0][0] if recent else now)
    live = {"phase": phase, "tokens": round(call["tokens"]), "elapsed_s": round(now - call["sent"], 1)}
    if span > 0.25 and len(recent) > 2:
        live["tps"] = round((sum(size for _, size in recent) - recent[0][1]) / span, 1)
    listener(live)


def note(agent: Any, duration_s: float, output_tokens: int, prompt_tokens: int = 0, cached_tokens: int = 0, reasoning_tokens: int = 0) -> None:
    """One finished model call. Never raises: a readout must not touch the turn."""
    with suppress(Exception):
        meter = agent.__dict__.setdefault("_speed_meter", {"id": f"{time.time_ns():x}", "calls": 0, "wait_s": 0.0, "write_s": 0.0, "out": 0, "rated_s": 0.0})
        call = agent.__dict__.pop("_speed_call", None) or {}
        duration, output = max(0.0, float(duration_s)), max(0, int(output_tokens or 0))
        measured, first = call.get("timings"), call.get("first")
        rate = wait = None
        rated = output
        if first is not None:
            seen, span = call["tokens"], call["last"] - first
            wait = min(duration, max(0.0, first - call["sent"]))
            if "thinking" not in call["kinds"]:  # billed, but the provider keeps it to itself: its time is in the wait
                rated -= min(rated, max(0, int(reasoning_tokens or 0)))
            if seen * 3 < rated:  # most of it never came over the wire: only what did can be timed
                rated = round(seen)
            if rated > 1 and seen > call["first_tokens"] and span >= _LEAST_WRITE_S:
                rate = rated * (1 - call["first_tokens"] / seen) / span
        if measured and output:
            # A server that did some steps of its own in between reports the last one: its rate holds for all of them.
            rate, rated = float(measured["predicted_per_second"]), output
        write = min(duration, rated / rate) if rate else duration - (wait or 0.0)
        meter["calls"] += 1
        meter["write_s"] += write
        meter["wait_s"] += duration - write if rate or wait is not None else 0.0
        if rate:
            meter["out"] += rated
            meter["rated_s"] += rated / rate
        meter |= {"last_out": output, "last_tps": rate, "last_wait_s": wait,
                  "last_cache_pct": round(100 * min(cached_tokens, prompt_tokens) / prompt_tokens) if prompt_tokens else None}
        agent._speed_meter = meter
        if call.get("live"):
            # The counters follow after the tools have run, which can take minutes: until then this stands for the call.
            agent.speed_listener({"phase": "working", "tokens": output, "elapsed_s": round(duration, 1), **({"tps": round(rate, 1)} if rate else {})})


def turn_over(agent: Any) -> None:
    """The turn ended: its length, tools included, joins the time the agent has worked."""
    with suppress(Exception):
        since, agent._speed_turn_since = agent._speed_turn_since, None
        if since is not None and isinstance(getattr(agent, "_speed_meter", None), dict):
            agent._speed_meter["active_s"] = agent._speed_meter.get("active_s", 0.0) + time.monotonic() - since


def fields(agent: Any) -> dict[str, Any] | None:
    """``usage.speed``: rates in tokens a second, times in seconds; None before the first call. A figure that could not
    be measured is left out."""
    with suppress(Exception):
        meter = getattr(agent, "_speed_meter", None)
        if not isinstance(meter, dict) or not meter.get("calls"):
            return None
        found = {"id": meter["id"], "calls": meter["calls"], "last_out": meter["last_out"], "wait_s": meter["wait_s"],
                 "write_s": meter["write_s"], "last_tps": meter["last_tps"], "ttft_s": meter["last_wait_s"],
                 "last_cache_pct": meter["last_cache_pct"], "active_s": meter.get("active_s"),
                 "out": meter["out"] or None,
                 "avg_tps": meter["out"] / meter["rated_s"] if meter["rated_s"] else None}
        return {key: round(float(value), 2) if isinstance(value, float) else value for key, value in found.items() if value is not None}
    return None


def wanted() -> bool:
    """Whether the panel is on: nobody else needs a frame twice a second."""
    with suppress(Exception):
        from hermes_cli.config import load_config_readonly

        return (load_config_readonly().get("display") or {}).get("pro_mode") is True
    return False
