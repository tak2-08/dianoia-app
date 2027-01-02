"""A chat's mode (gateway/session_mode.py): chosen at creation, frozen with its tools, and changed only for a branch."""
import json

import pytest


from tests.gateway.test_session_create_tier_cwd import _owner

CONFIG = {'model': {'default': 'base-model', 'provider': 'custom', 'base_url': 'http://127.0.0.1:9/v1'}}


def _policy(authority, sid):
    from gateway.session_persistence import authority_persistence
    from gateway.session_policy import restore_policy
    return restore_policy(authority_persistence(authority).bindings.receipt(sid).policy)


@pytest.fixture
def owned(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    store, _runner, authority, owner = _owner(tmp_path / 'owner', monkeypatch, CONFIG)
    yield tmp_path, store, authority, owner
    store.close_all_db_handles()


async def _create(owner, cwd, request_id, **params):
    return await owner.dispatch({'id': request_id, 'method': 'session.create', 'params': {
        'request_id': request_id, 'source': 'gui', 'cwd': str(cwd), **params}})


def test_a_mode_selects_and_freezes_its_toolsets(tmp_path):
    from gateway.session_mode import policy_mode
    from gateway.session_policy import build_policy
    made = {mode: build_policy({'source': 'gui', 'cwd': str(tmp_path), **({'mode': mode} if mode else {})}, {})
            for mode in (None, 'chat', 'work', 'code')}
    assert set(made['chat'].toolsets) == {'web', 'memory', 'clarify'}
    assert {'file', 'terminal', 'todo', 'web', 'browser', 'desktop_ui'} <= set(made['code'].toolsets)
    assert not {'computer_use', 'cronjob', 'image_gen', 'project', 'catalog'} & set(made['code'].toolsets)
    assert made['work'].toolsets == made[None].toolsets
    assert {k: policy_mode(v) for k, v in made.items()} == {None: None, 'chat': 'chat', 'work': 'work', 'code': 'code'}
    assert 'mode' not in json.loads(made[None].request_json)


def test_a_mode_leaves_out_what_the_profile_turned_off(tmp_path):
    from gateway.session_policy import build_policy
    config = {'agent': {'disabled_toolsets': ['web']}}
    assert set(build_policy({'cwd': str(tmp_path), 'mode': 'chat'}, config).toolsets) == {'memory', 'clarify'}


def test_a_config_edit_does_not_widen_a_chat(tmp_path):
    from gateway.session_policy import build_policy
    from gateway.session_policy_refresh import refreshed_policy
    policy = build_policy({'source': 'gui', 'cwd': str(tmp_path), 'mode': 'chat'}, {})
    live = {'platform_toolsets': {'cli': ['terminal', 'file']}, 'mcp_servers': {'notes': {'command': 'x'}}}
    assert refreshed_policy(policy, live, {})[0].toolsets == policy.toolsets


@pytest.mark.asyncio
async def test_create_reports_the_mode_and_refuses_an_unknown_one(owned):
    from gateway.session_mode import stamp_modes
    from tui_gateway.contracts.registry import CANONICAL_METHODS
    tmp_path, store, authority, owner = owned
    try:
        created = (await _create(owner, tmp_path, 'c1', mode='chat'))['result']
        assert created['info']['mode'] == 'chat'
        CANONICAL_METHODS['session.create'].result.model_validate(created)
        plain = (await _create(owner, tmp_path, 'c2'))['result']
        assert plain['info'].get('mode') is None
        again = (await _create(owner, tmp_path, 'c1', mode='chat'))['result']
        assert again['session_id'] == created['session_id']
        assert 'error' in await _create(owner, tmp_path, 'c3', mode='party')
        rows = stamp_modes(authority.persistence, [{'id': created['session_id']}, {'id': plain['session_id']}, {'id': 'x'}])
        assert [row.get('mode') for row in rows] == ['chat', None, None]
    finally:
        await owner.close()


@pytest.mark.asyncio
@pytest.mark.parametrize('before, after', [('chat', 'work'), ('chat', 'code'), ('work', 'chat'), (None, 'code')])
async def test_a_branch_in_another_mode_has_that_modes_tools_and_no_old_prompt(owned, before, after):
    from gateway.session_policy import build_policy
    tmp_path, store, authority, owner = owned
    try:
        parent = (await _create(owner, tmp_path, 'p', **({'mode': before} if before else {})))['result']
        sid, sessions = parent['session_id'], authority.persistence.sessions
        sessions.update_system_prompt(sid, 'the old prompt')
        sessions.update_tool_pin(sid, ['terminal'])
        frame = {'id': 'b', 'method': 'session.mutate', 'params': {
            'session_id': sid, 'request_id': 'b', 'expected_revision': parent['revision'],
            'expected_generation': parent['execution_generation'], 'operation': 'branch', 'payload': {'mode': after}}}
        receipt = (await owner.dispatch(frame))['result']
        child = receipt['branched_session_id']
        policy = _policy(authority, child)
        expected = build_policy({'source': 'gui', 'cwd': str(tmp_path), 'mode': after}, CONFIG)
        assert policy.toolsets == expected.toolsets
        assert _policy(authority, sid).toolsets == build_policy(
            {'source': 'gui', 'cwd': str(tmp_path), **({'mode': before} if before else {})}, CONFIG).toolsets
        row = sessions.get(child)
        assert row.system_prompt is None and row.tool_pin is None
        assert sessions.get(sid).system_prompt == 'the old prompt'
        resumed = (await owner.dispatch({'id': 'r', 'method': 'session.resume', 'params': {'session_id': child}}))['result']
        assert resumed['info']['mode'] == after
        # A retry after a lost reply answers with the same chat and leaves it as it is.
        assert (await owner.dispatch(frame))['result']['branched_session_id'] == child
        assert _policy(authority, child) == policy
    finally:
        await owner.close()


@pytest.mark.asyncio
async def test_a_plain_branch_keeps_the_mode(owned):
    from gateway.session_mode import policy_mode
    tmp_path, store, authority, owner = owned
    try:
        parent = (await _create(owner, tmp_path, 'p', mode='chat'))['result']
        receipt = (await owner.dispatch({'id': 'b', 'method': 'session.mutate', 'params': {
            'session_id': parent['session_id'], 'request_id': 'b', 'expected_revision': parent['revision'],
            'expected_generation': parent['execution_generation'], 'operation': 'branch', 'payload': {}}}))['result']
        child = _policy(authority, receipt['branched_session_id'])
        assert policy_mode(child) == 'chat' and set(child.toolsets) == {'web', 'memory', 'clarify'}
    finally:
        await owner.close()
