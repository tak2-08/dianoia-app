"""What a chat is for: ``chat`` (questions and writing), ``work`` (everything the agent can do) or ``code``
(coding tools in one folder).

The client names it once, in ``session.create``. It is frozen in the creation request with the toolsets it selects,
so a resume, a restart or an edited profile keeps both. A chat without a mode runs as it did before modes existed.
"""
from __future__ import annotations

import asyncio
import json
import time
from dataclasses import asdict, replace

from persistence.core.errors import AuthorityRefusal

MODES = ('chat', 'work', 'code')
_CHAT_TOOLSETS = ('web', 'memory', 'clarify')
_CODE_TOOLSETS = ('file', 'terminal', 'code_execution', 'web', 'skills', 'todo', 'delegation', 'clarify', 'memory',
                  'vision', 'browser', 'session_search')


def valid_mode(value, field='mode'):
    if not isinstance(value, str) or value not in MODES:
        raise AuthorityRefusal('invalid_params', field=field, detail=f"must be one of: {', '.join(MODES)}")
    return value


def mode_toolsets(mode, source, config):
    """The toolsets *mode* selects, without the ones the profile turned off; None for ``work``: the profile's own."""
    if mode not in ('chat', 'code'):
        return None
    from agent.skill_utils import parse_config_string_list
    from tools.toolsets import resolve_toolset
    names = _CHAT_TOOLSETS if mode == 'chat' else _CODE_TOOLSETS
    if mode == 'code' and source == 'gui':
        names = (*names, 'desktop_ui')  # the preview beside the chat
    disabled = set(parse_config_string_list((config.get('agent') or {}).get('disabled_toolsets')))
    off = {tool for name in disabled for tool in resolve_toolset(name)}
    return [name for name in names if name not in disabled and not off & set(resolve_toolset(name))]


def with_mode_toolsets(params, source, config):
    """*params* with its mode checked and the mode's toolsets as its explicit pick, which is what freezes them (an
    older client's own ``toolsets`` pick stands)."""
    if 'mode' not in params:
        return params
    picked = mode_toolsets(valid_mode(params['mode']), source, config)
    return params if picked is None or 'toolsets' in params else {**params, 'toolsets': picked}


def request_mode(request):
    mode = request.get('mode') if isinstance(request, dict) else None
    return mode if mode in MODES else None


def policy_mode(policy):
    """The mode *policy* was created with, or None."""
    return None if policy is None else request_mode(json.loads(policy.request_json))


def active_mode():
    """The mode of the chat whose turn runs in this context, or None."""
    from gateway.session_policy import active_policy
    return policy_mode(active_policy())


# ── A branch in another mode ("continue as work") ───────────────────────────

def remoded_policy(policy, mode, live):
    """*policy* (a branch's copy of its parent's) as a chat of *mode* on the profile's current config *live*."""
    from gateway.session_policy import _resolve_toolsets, present_sections
    from gateway.session_policy_refresh import _follow
    request, config, live = json.loads(policy.request_json), json.loads(policy.config_json), present_sections(live)
    request.pop('toolsets', None)
    # The old mode's pick replaced the profile's own selection in the frozen config: take the profile's again.
    for target, source, key in ((config, live, 'platform_toolsets'),
                                (config.setdefault('agent', {}), live.get('agent') or {}, 'disabled_toolsets')):
        _follow(target, source, key)
    request = with_mode_toolsets({**request, 'mode': mode}, policy.source, config)
    enabled = _resolve_toolsets(request, config, policy.source, policy.safe_mode)
    return replace(policy, toolsets=tuple(sorted(enabled)), request_json=json.dumps(request, sort_keys=True),
                   config_json=json.dumps(config), coding_posture=False)


async def switch_branch_mode(authority, ref, mode):
    """Give the just-made branch *ref* its own mode, before anyone can send to it: the frozen policy, and a system
    prompt and tool list built anew (a branch starts with copies of its parent's). Repeating it changes nothing."""
    from gateway.session_local import load_profile_config
    from gateway.session_persistence import authority_persistence
    from gateway.session_policy import restore_policy
    from gateway.session_policy_refresh import _publish, _rebind
    from gateway.session_runtime_workers import tracked_write
    store = authority_persistence(authority)

    def prepare():
        stored = store.bindings.receipt(ref.session_id).policy
        old = restore_policy(stored)
        if old.editor_mcp_json is not None:
            raise AuthorityRefusal('invalid_params', field='payload.mode', detail='an editor session has no mode')
        if policy_mode(old) == mode:
            return None
        # A session that never read the profile stays on its own frozen settings.
        live = json.loads(old.config_json) if old.ignore_user_config else load_profile_config(store.scope.profile_dir)
        return stored, old, remoded_policy(old, mode, live), store.sessions.get(ref.session_id).runtime_generation

    prepared = await asyncio.to_thread(prepare)
    if prepared is None:
        return
    stored, old, policy, generation = prepared
    policy = _rebind(authority, ref.session_id, old, policy, {}, ())

    def commit():
        store.sessions.update_system_prompt(ref.session_id, None)
        store.sessions.update_tool_pin(ref.session_id, None)
        return store.runtime.commit_refreshed_policy(authority.epoch, session_id=ref.session_id, old=stored,
                                                     new=asdict(policy), generation=generation)
    await tracked_write(authority, commit, then=lambda _generation: _publish(authority, ref))


# ── Session lists ───────────────────────────────────────────────────────────

# (store file, creation id) -> mode. A chat's mode never changes once it has settled, and a receipt holds a whole
# config, so each one is read once per process.
_KNOWN: dict[tuple[str, str], str | None] = {}
_KNOWN_MAX = 20_000
_SETTLED_SECONDS = 60.0  # a branch gets its own mode right after it is made


def _stored_mode(store, session_id):
    for sid in (session_id, None):
        try:
            sid = sid or store.bindings.lineage_owner(session_id)
            return request_mode(json.loads(store.bindings.receipt(sid).policy['request_json']))
        except (AuthorityRefusal, KeyError, TypeError, ValueError):
            continue
    return None


def stamp_modes(store, rows):
    """Put ``mode`` on the list rows of chats created with one; any other row stays as it is."""
    from persistence_assembly import store_location
    if not hasattr(store, 'bindings'):  # a store that holds no creation receipts
        return rows
    where = str(store_location(store.scope))
    for row in rows:
        sid = str(row.get('_lineage_root_id') or row.get('id') or '')
        if not sid or row.get('source') == 'cron':
            continue
        key = (where, sid)
        if key in _KNOWN:
            mode = _KNOWN[key]
        else:
            mode = _stored_mode(store, sid)
            if time.time() - (row.get('started_at') or 0) > _SETTLED_SECONDS:
                if len(_KNOWN) >= _KNOWN_MAX:
                    _KNOWN.clear()
                _KNOWN[key] = mode
        if mode:
            row['mode'] = mode
    return rows
