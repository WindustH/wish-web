"""Production Web against an isolated Core built with mcp-read-test-fixtures.

Run inside a loopback-only namespace with WISH_WEB_TEST_CODING_PLAN_BIN pointing
at the fixed build, after building wish-web. No live subscription key is needed.
"""

import os
from pathlib import Path
import socket
import subprocess
import unittest

from wish_test.coding_plan_mock import SEARCH, FETCH, SEQUENCE, SECRETS, start
from . import ROOT, WEB
from wish_test.server import ServerTestCase
from .proxy import WebServeFixture


@unittest.skipUnless(os.environ.get('WISH_WEB_TEST_CODING_PLAN_BIN'), 'requires the fixed MCP fixture build')
class WishCodingPlanWebTests(ServerTestCase):
    @classmethod
    def setUpClass(cls):
        if {name for _, name in socket.if_nameindex()} != {'lo'}:
            raise AssertionError('Run the Coding Plan check in a network namespace with only loopback')
        cls.binary = Path(os.environ['WISH_WEB_TEST_CODING_PLAN_BIN']).resolve(strict=True)

    def test_select_save_and_check_both_regions(self):
        self.stop()
        cn, glob, sink = [start(region) for region in ('cn', 'global', 'sink')]
        for wire in (cn, glob, sink):
            wire.sink = sink.origin
            self.addCleanup(wire.server_close)
            self.addCleanup(wire.shutdown)
        # Reconstruct the observed CN shape with the shared synthetic fixture; the global venue
        # uses its separate synthetic SSE contract. Neither contacts official endpoints.
        cn.modes.update({(SEARCH, 'cn'): 'cn_profile_missing_required', (FETCH, 'cn'): 'cn_profile_url_format'})
        self.start(extra_env={
            'WISH_TEST_MCP_READ_CN_LOOPBACK': cn.origin,
            'WISH_TEST_MCP_READ_GLOBAL_LOOPBACK': glob.origin,
        })
        config = self.api('GET', '/api/config')
        draft = config['config']
        draft['defaults'].update(provider='mock', model='test')
        draft['providers']['mock']['models'] = {'test': {}}
        draft['accounts'] = {
            'cn-account': {'name': 'CN Synthetic', 'preset': 'zhipu_coding_cn', 'api_key': SECRETS['cn']},
            'global-account': {'name': 'Global Synthetic', 'preset': 'zai_coding_global', 'api_key': SECRETS['global']},
            'rest-account': {'name': 'REST Synthetic', 'preset': 'zai_global', 'api_key': SECRETS['rest']},
        }
        for kind, preset in [('search', 'zai_search'), ('fetch', 'zai_reader')]:
            draft[kind] = {'order': ['old-rest'], 'providers': {'old-rest': {
                'preset': preset, 'enabled': True, 'credential_id': 'rest-account', 'base_url': sink.origin + '/api/paas/v4',
            }}}
        self.api('PUT', '/api/config', config)
        before = self.api('GET', '/api/config')['config']
        port = WebServeFixture(self).port
        def browser(*args):
            result = subprocess.run(['node', str(ROOT / 'run.mjs'), 'script', 'e2e/check-coding-plan-web.mjs',
                                     f'http://127.0.0.1:{port}', *args], cwd=WEB,
                                    text=True, capture_output=True, timeout=160)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            print(result.stdout)

        browser()
        after = self.api('GET', '/api/config')['config']
        for section in ['accounts', 'mcp', 'defaults', 'providers']:
            self.assertEqual(after[section], before[section])
        for kind in ['search', 'fetch']:
            order = after[kind]['order']
            self.assertEqual(order, ['old-rest', f'zhipu_coding_{kind}', f'zai_coding_{kind}'])
            self.assertEqual(after[kind]['providers']['old-rest'], before[kind]['providers']['old-rest'])
            for id, account in zip(order[1:], ['cn-account', 'global-account']):
                service = after[kind]['providers'][id]
                self.assertEqual(service['credential_id'], account)
                self.assertFalse(service.get('api_key') or service.get('api_key_env') or service.get('base_url'))
                self.assertFalse(service.get('headers'))
        for wire in (cn, glob):
            self.assertEqual(wire.calls, [(path, method, wire.region) for path in [SEARCH, FETCH] for method in SEQUENCE])
            print('Observed:', wire.region, wire.calls)
            wire.calls.clear()
        cn.modes[SEARCH, 'cn'] = 'missing_tool'
        glob.modes[FETCH, 'global'] = 'nested_prose'
        browser('diagnostics')
        self.assertEqual(cn.calls, [(SEARCH, method, 'cn') for method in SEQUENCE[:3]])
        self.assertEqual(glob.calls, [(FETCH, method, 'global') for method in SEQUENCE])
        print('Diagnostic calls (no retries):', cn.calls, glob.calls)
        for wire in (cn, glob):
            self.assertTrue(all(wire.valid))
            self.assertFalse(wire.wrong)
        self.assertFalse(sink.calls or sink.wrong, 'no calls to the REST/redirect sink')
        self.assertFalse(self.upstream.requests or self.upstream.searches or self.upstream.request_headers)
