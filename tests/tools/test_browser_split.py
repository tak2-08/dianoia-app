"""hermes-local: the user's browser and the agent's stay apart unless the user shares or invites."""

import pytest

from browser import agent_logins, invite, presence, space_browser


@pytest.fixture
def two_browsers(monkeypatch, tmp_path):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setattr(space_browser, "enabled", lambda: True)
    monkeypatch.setattr(space_browser, "base", lambda owner="agent": f"http://127.0.0.1:{9998 if owner == 'user' else 9999}")
    calls = []

    class Fake:
        def __init__(self, base):
            self.base = base

        def call(self, method, params=None):
            calls.append((self.base[-4:], method, params))
            return {"cookies": [
                {"name": "a", "value": "1", "domain": ".example.com", "path": "/", "expires": -1, "session": True},
                {"name": "b", "value": "2", "domain": "shop.example.com", "path": "/", "expires": 4e9, "size": 2},
                {"name": "c", "value": "3", "domain": ".other.org", "path": "/", "expires": 4e9}]}

    monkeypatch.setattr(space_browser, "browser_link", Fake)
    monkeypatch.setattr(space_browser, "ensure", lambda owner="agent": type("B", (), {"http_url": space_browser.base(owner)})())
    return calls


def test_share_copies_only_that_sites_cookies_to_the_agent(two_browsers):
    assert agent_logins.share("https://shop.example.com/cart") == 2
    port, method, params = two_browsers[-1]
    assert (port, method) == ("9999", "Storage.setCookies")
    assert [c["name"] for c in params["cookies"]] == ["a", "b"]
    assert "expires" not in params["cookies"][0] and params["cookies"][1]["expires"] == 4e9
    assert agent_logins.share("about:blank") == 0


def test_only_the_invited_turn_reaches_the_users_browser(two_browsers):
    from tools import browser_use_cli as cli

    code = invite.create("TARGET123")

    def route():
        env = {}
        assert cli._route_backend(env, "", "task", False) is None
        return env

    with presence.turn("other", "no code here"):
        assert not invite.for_turn(presence.turn_key())
    with presence.turn("t1", f"do it {code}"):
        env = route()
        assert env["BU_CDP_URL"].endswith("9998") and env[cli._INVITED_SENTINEL] == "TARGET123"
        assert env["BU_NAME"] not in code
        with invite.stay_in_own_browser():
            assert not invite.for_turn(presence.turn_key())
    assert invite.current() is None  # ends with the turn
