"""Which websites the agent may use: chosen by the user in Agent Center > 권한 > 인터넷.

Two places, kept apart because they are different machines:
  browser   per agent profile (``internet.browser`` in that profile's config): the agent's browser and the web tools
  sandbox   one for this PC (``sandbox.net`` in the main config): the sandbox is shared by every profile

``mode``: ``all`` (every site), ``list`` (only the sites in ``domains``) or ``none``. A listed site includes its
subdomains. ``plugins`` adds the addresses that switched-on plugins name in their manifest (``web_domains``) and the
connected MCP servers. ``packages`` (sandbox) adds the places developer tools download from.
"""

from __future__ import annotations

import logging
import re
from typing import Any, Iterable, Optional
from urllib.parse import urlsplit

logger = logging.getLogger(__name__)

MODES = ("all", "list", "none")
MAX_DOMAINS = 200
PACKAGES = ("deb.debian.org", "security.debian.org", "pypi.org", "files.pythonhosted.org", "registry.npmjs.org", "registry.yarnpkg.com",
            "nodejs.org", "crates.io", "static.crates.io", "index.crates.io", "proxy.golang.org", "sum.golang.org", "github.com",
            "githubusercontent.com", "githubassets.com")
_LABEL = re.compile(r"(?!-)[a-z0-9_-]{1,63}(?<!-)")
_ADDRESS = re.compile(r"\d{1,3}(\.\d{1,3}){3}")


def clean_domain(value: Any) -> str:
    """``https://www.Example.com/a`` -> ``example.com``. ValueError when it is not a site."""
    text = str(value or "").strip().lower()
    host = (urlsplit(text if "://" in text else "//" + text).hostname or "").strip(".")
    host = host.removeprefix("*.").removeprefix("www.")
    try:
        host = host.encode("idna").decode("ascii") if not host.isascii() else host
    except UnicodeError as exc:
        raise ValueError(f"Not a website address: {value}") from exc
    good = host == "localhost" or _ADDRESS.fullmatch(host) or "." in host and all(_LABEL.fullmatch(p) for p in host.split("."))
    if not good or len(host) > 253:
        raise ValueError(f"Not a website address: {value}")
    return host


def clean_domains(values: Iterable[Any]) -> list[str]:
    found = dict.fromkeys(clean_domain(v) for v in values if str(v or "").strip())
    if len(found) > MAX_DOMAINS:
        raise ValueError(f"At most {MAX_DOMAINS} sites.")
    return list(found)


def _kept(values: Any) -> list[str]:
    """Domains from a config file: a bad line is dropped, which only ever allows less."""
    out = []
    for value in values if isinstance(values, list) else []:
        try:
            out.append(clean_domain(value))
        except ValueError:
            logger.warning("internet: ignored %r (not a website address)", value)
    return out


def matches(host: str, domains: Iterable[str]) -> bool:
    host = host.strip(".").lower().removeprefix("www.")
    if not host.isascii():
        try:
            host = host.encode("idna").decode("ascii")
        except UnicodeError:
            return False
    return any(host == d or host.endswith("." + d) for d in domains)


def plugin_domains() -> list[dict]:
    """[{name, domains}] named by what the active profile has switched on."""
    rows = []
    try:
        from hermes_cli.config import load_config_readonly

        for name, server in (load_config_readonly().get("mcp_servers") or {}).items():
            if isinstance(server, dict) and server.get("url") and server.get("enabled") is not False:
                rows.append({"name": str(name), "domains": _kept([server["url"]])})
    except Exception:
        logger.debug("internet: MCP servers unreadable", exc_info=True)
    try:
        from pathlib import Path

        import hermes_yaml as yaml
        from hermes_cli.plugins import get_plugin_manager

        for plugin in get_plugin_manager().list_plugins():
            path = plugin.get("path") if isinstance(plugin, dict) else None
            if not path or not plugin.get("enabled"):
                continue
            manifest = Path(path) / "plugin.yaml"
            if manifest.is_file() and (named := _kept((yaml.safe_load(manifest.read_text(encoding="utf-8")) or {}).get("web_domains"))):
                rows.append({"name": str(plugin.get("name") or path), "domains": named})
    except Exception:
        logger.debug("internet: plugin manifests unreadable", exc_info=True)
    return [row for row in rows if row["domains"]]


def read(raw: Any) -> dict:
    """The settings as chosen. Anything unreadable means ``none``, never ``all``; nothing chosen yet means ``all``."""
    if raw is None or raw == {}:
        raw = {"mode": "all"}
    if not isinstance(raw, dict):
        raw = {"mode": "none"}
    mode = raw.get("mode", "all")
    return {"mode": mode if mode in MODES else "none", "domains": _kept(raw.get("domains")), "plugins": bool(raw.get("plugins")),
            "packages": raw.get("packages") is not False, "strict": bool(raw.get("strict"))}


def effective(chosen: dict, packages: bool = False) -> dict:
    """What is enforced: ``{mode, domains}``."""
    domains = list(chosen["domains"]) if chosen["mode"] == "list" else []
    if chosen["mode"] == "list":
        if packages and chosen["packages"]:
            domains += PACKAGES
        if chosen["plugins"]:
            domains += [d for row in plugin_domains() for d in row["domains"]]
    return {"mode": chosen["mode"], "domains": list(dict.fromkeys(domains)), "strict": chosen["strict"]}


def browser_choice() -> dict:
    from hermes_cli.config import load_config_readonly

    return read((load_config_readonly().get("internet") or {}).get("browser"))


def session_refusal(host: str) -> Optional[str]:
    """Why this chat may not open ``host`` although its profile might; None when the chat adds nothing."""
    from agent import session_settings

    chosen = session_settings.current()
    if not chosen.get("net") or chosen["net"] == "list" and matches(host, chosen.get("domains") or []):
        return None
    if chosen["net"] == "none":
        return "The user has turned internet use off for this chat. Work without the web, or ask the user to change it (the session button beside the message box)."
    return (f"{host} is not on the list of websites the user allowed for this chat. Do not look for a way around it: use an "
            f"allowed site, or ask the user to add {host} (the session button beside the message box).")


def refusal(host: str) -> Optional[str]:
    """Why the active profile, or this chat, may not open ``host``; None when it may."""
    return _profile_refusal(host) or session_refusal(host)


def _profile_refusal(host: str) -> Optional[str]:
    try:
        chosen = browser_choice()
    except Exception:
        logger.warning("internet: settings unreadable, refusing", exc_info=True)
        return "Your internet settings could not be read, so no site is opened."
    if chosen["mode"] == "all" or chosen["mode"] == "list" and matches(host, effective(chosen)["domains"]):
        return None
    if chosen["mode"] == "none":
        return "The user has turned internet use off for this agent. Work without the web, or ask the user to change it (에이전트 센터 > 권한 > 인터넷)."
    return (f"{host} is not on the user's list of allowed websites. Do not look for a way around it: use an allowed site, "
            f"or ask the user to add {host} (에이전트 센터 > 권한 > 인터넷).")
