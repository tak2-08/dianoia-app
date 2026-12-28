"""hermes-local: chats share one browser, but a chat's code sees and drives only its own tabs."""

import pytest

from browser import session_lifecycle as sl
from tools.browser_use_shot import make_own_tabs_cdp


def _page(tid, opener=None):
    return {"targetId": tid, "type": "page", "url": f"https://{tid}.example/", **({"openerId": opener} if opener else {})}


def test_a_chat_sees_its_own_tabs_and_their_popups_only(tmp_path):
    infos = [_page("mine"), _page("popup", "mine"), _page("theirs"), _page("their-popup", "theirs"),
             {"targetId": "f1", "type": "iframe", "parentFrameId": "theirs"}, {"targetId": "f2", "type": "iframe", "parentFrameId": "mine"}]
    ran = []

    def cdp(method, **params):
        ran.append((method, params.get("targetId")))
        if method == "Target.createTarget":
            infos.append(_page("new"))
            return {"targetId": "new"}
        return {"targetInfos": infos} if method == "Target.getTargets" else {}

    own = make_own_tabs_cdp(cdp, lambda: {"targetId": "mine"}, str(tmp_path / "tabs.json"))
    own("Target.createTarget", url="about:blank")
    assert [t["targetId"] for t in own("Target.getTargets")["targetInfos"]] == ["mine", "popup", "f2", "new"]
    for method in ("Target.attachToTarget", "Target.closeTarget", "Target.activateTarget"):
        with pytest.raises(RuntimeError, match="another chat"):
            own(method, targetId="theirs")
        own(method, targetId="popup")
    assert ("Target.closeTarget", "theirs") not in ran and ("Target.closeTarget", "popup") in ran


def test_each_chat_has_its_own_connection_name():
    assert sl.chat_connection_name("a") == sl.chat_connection_name("a@home") != sl.chat_connection_name("b")
    assert sl._named_daemon_name("a") == sl.chat_connection_name("a")
