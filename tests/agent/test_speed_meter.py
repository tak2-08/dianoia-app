from types import SimpleNamespace

import pytest

from agent import speed_meter


@pytest.fixture
def clock(monkeypatch):
    now = SimpleNamespace(t=100.0)
    monkeypatch.setattr(speed_meter.time, "monotonic", lambda: now.t)
    return now


def call(agent, clock, wait, pieces, gap, server=None):
    """One call: ``wait`` seconds of reading, then a piece every ``gap`` seconds; returns how long it took."""
    speed_meter.begin(agent)
    start = clock.t
    clock.t += wait
    for index, kind in enumerate(pieces):
        clock.t += gap if index else 0
        speed_meter.wrote(agent, kind)
    if server:
        speed_meter.timings(agent, SimpleNamespace(model_extra={"timings": server}))
    return clock.t - start


def test_thinking_and_tool_writing_count_and_waiting_does_not(clock):
    one = SimpleNamespace()
    took = call(one, clock, 8.0, ["thinking"] * 61 + ["writing"] * 20 + ["tool"] * 20, 0.02)
    speed_meter.note(one, took, 101, prompt_tokens=1000, cached_tokens=900)
    found = speed_meter.fields(one)
    assert found["last_tps"] == found["avg_tps"] == pytest.approx(50, abs=0.1)
    assert found["ttft_s"] == 8.0 and found["wait_s"] == pytest.approx(8, abs=0.1) and found["last_cache_pct"] == 90


def test_what_the_server_measured_wins(clock):
    one = SimpleNamespace()
    # It searched on its own in the middle: 20 s for 200 tokens that it wrote at 40 a second.
    took = call(one, clock, 1.0, ["writing"] * 100, 0.19, server={"predicted_per_second": 40.0, "predicted_n": 100})
    speed_meter.note(one, took, 200)
    found = speed_meter.fields(one)
    assert found["last_tps"] == 40.0 and found["write_s"] == 5.0 and found["wait_s"] == pytest.approx(took - 5, abs=0.02)


def test_the_average_weighs_calls_by_their_length(clock):
    one = SimpleNamespace()
    speed_meter.note(one, call(one, clock, 1, ["writing"] * 101, 0.01), 101)  # 100 a second for 1 s
    speed_meter.note(one, call(one, clock, 1, ["writing"] * 91, 0.1), 91)  # 10 a second for 9 s
    found = speed_meter.fields(one)
    assert found["last_tps"] == pytest.approx(10, abs=0.1) and found["avg_tps"] == pytest.approx(19, abs=0.2)


def test_an_answer_in_one_piece_gives_no_rate(clock):
    one = SimpleNamespace()
    speed_meter.note(one, call(one, clock, 5, ["writing"], 0), 100)
    speed_meter.note(one, 5.0, 100)  # a wire that tells nothing while it writes
    found = speed_meter.fields(one)
    assert "last_tps" not in found and "avg_tps" not in found and found["calls"] == 2


def test_tells_twice_a_second_what_is_going_on(clock, monkeypatch):
    monkeypatch.setattr(speed_meter, "wanted", lambda: True)
    heard = []
    one = SimpleNamespace(speed_listener=heard.append)
    call(one, clock, 2, ["thinking"] * 100, 0.02)
    assert heard[0] == {"phase": "reading", "tokens": 0, "elapsed_s": 0.0}
    assert 4 <= len(heard) <= 6 and heard[-1]["phase"] == "thinking" and heard[-1]["tps"] == pytest.approx(50, abs=1)


def test_never_an_error():
    assert speed_meter.fields(None) is None and speed_meter.fields(SimpleNamespace()) is None
    for broken in (None, SimpleNamespace(_speed_call=3)):
        speed_meter.wrote(broken, "writing")
        speed_meter.timings(broken, None)
        speed_meter.note(broken, "x", None)


def test_reaches_both_views_of_the_usage(clock):
    from gateway import session_usage

    one = SimpleNamespace()
    speed_meter.note(one, call(one, clock, 1, ["writing"] * 81, 0.025), 81)
    stats = session_usage.usage_stats(one)
    view = session_usage.tui_usage({**stats, "cache_read_tokens": 7})
    assert view["speed"]["last_tps"] == 40.0 and view["cache_read"] == 7


def test_wires_without_chunks_of_their_own_are_counted_by_what_is_shown(clock):
    one = SimpleNamespace()
    speed_meter.begin(one)
    clock.t += 1
    for _ in range(11):
        speed_meter.wrote(one, "writing", "x" * 35)
        clock.t += 0.2
    speed_meter.note(one, 3.2, 111)
    assert speed_meter.fields(one)["last_tps"] == pytest.approx(50.5, abs=0.1)
    speed_meter.begin(one)
    speed_meter.wrote(one, "thinking")
    speed_meter.wrote(one, "thinking", "the same words again, as they are shown")
    assert one._speed_call["tokens"] == 1


def test_a_turn_lasts_until_it_is_over_tools_included(clock):
    one = SimpleNamespace()
    for _ in range(2):
        speed_meter.note(one, call(one, clock, 1, ["writing"] * 11, 0.1), 11)
        clock.t += 5  # a tool runs
    speed_meter.turn_over(one)
    speed_meter.turn_over(one)
    clock.t += 100
    assert speed_meter.fields(one)["active_s"] == 14.0


def timed(clock, pieces, gap, output, reasoning=0, wire=True):
    one = SimpleNamespace()
    speed_meter.begin(one)
    start = clock.t
    clock.t += 1
    for index, (kind, text) in enumerate(pieces):
        clock.t += gap if index else 0
        speed_meter.wrote(one, kind, text, wire=wire)
    speed_meter.note(one, clock.t - start, output, reasoning_tokens=reasoning)
    return speed_meter.fields(one)


def test_big_pieces_are_judged_by_their_letters(clock):
    # 6 pieces of 40 tokens, 5 of them within the second that was timed.
    assert timed(clock, [("writing", "x" * 152)] * 6, 0.2, 240)["last_tps"] == pytest.approx(200, abs=0.5)


def test_korean_takes_more_tokens_than_letters_say_in_english():
    assert speed_meter._tokens("가" * 16) == pytest.approx(10) and speed_meter._tokens("x" * 38) == pytest.approx(10)


def test_thinking_the_provider_keeps_to_itself_is_not_writing(clock):
    words = [("writing", "x" * 38)] * 11  # 110 tokens, 100 of them in the second that was timed
    assert timed(clock, words, 0.1, 2110, reasoning=2000)["last_tps"] == pytest.approx(100, abs=0.5)
    assert timed(clock, words, 0.1, 2110)["last_tps"] == pytest.approx(100, abs=0.5)  # not told how much it was
    assert timed(clock, [("thinking", "x" * 38)] + words[1:], 0.1, 110, reasoning=10)["last_tps"] == pytest.approx(100, abs=0.5)


def test_the_counters_of_a_call_stand_while_its_tools_run(clock, monkeypatch):
    heard = []
    monkeypatch.setattr(speed_meter, "wanted", lambda: True)
    one = SimpleNamespace(speed_listener=heard.append)
    speed_meter.note(one, call(one, clock, 1, ["tool"] * 51, 0.02), 51)
    assert heard[-1] == {"phase": "working", "tokens": 51, "elapsed_s": 2.0, "tps": 50.0}
    monkeypatch.setattr(speed_meter, "wanted", lambda: False)
    before = len(heard)
    speed_meter.note(one, call(one, clock, 1, ["tool"] * 51, 0.02), 51)
    assert len(heard) == before
