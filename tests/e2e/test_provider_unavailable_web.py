"""Production Web and a pinned ordinary Core, with model calls confined to loopback."""
import os
from pathlib import Path
import socket
import subprocess
import unittest

from . import ROOT, WEB
from wish_test.server import ServerTestCase
from .proxy import WebServeFixture


@unittest.skipUnless(os.environ.get('WISH_WEB_TEST_PROVIDER_BIN'), 'requires the fixed Core release')
class ProviderUnavailableWebTests(ServerTestCase):
    @classmethod
    def setUpClass(cls):
        if {name for _, name in socket.if_nameindex()} != {'lo'}:
            raise AssertionError('Run in a network namespace with only loopback')
        cls.binary = Path(os.environ['WISH_WEB_TEST_PROVIDER_BIN']).resolve(strict=True)

    def browser_contract(self, width):
        settings = self.api('GET', '/api/config')
        config = settings['config']
        config['providers']['mock']['models'] = {'test': {}}
        config['providers']['selected'] = {**config['providers']['mock'], 'enabled': True}
        config['providers']['blocking'] = {**config['providers']['mock'], 'models': {'slow': {}}}
        config['defaults'].update(provider='selected', model='test', cwd=str(self.root))
        self.api('PUT', '/api/config', settings)
        refusal = self.create(provider='selected')
        held = self.create(provider='blocking', model='slow', stream=True)
        self.api('POST', f'/api/sessions/{held}/input', {'text': 'Synthetic first turn until interrupt'}, expected=202)
        self.assertTrue(self.upstream.partial_sent.wait(3))
        self.assertEqual(len(self.upstream.requests), 1)
        web = WebServeFixture(self)
        result = subprocess.run(
            ['node', str(ROOT / 'run.mjs'), 'script', 'e2e/check-provider-unavailable.mjs', web.url,
             str(width), refusal, held], cwd=WEB, text=True, capture_output=True, timeout=100,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        print(result.stdout.strip())
        self.assertEqual(self.api('GET', f'/api/sessions/{refusal}/queue')['items'], [])
        self.wait_finished(held, drain_queue=True)
        self.assertEqual([r['model'] for r in self.upstream.requests], ['slow', 'test'])
        messages = self.upstream.requests[-1]['messages']
        self.assertEqual(sum(m.get('content') == f'Queue this message exactly once ({width})'
                             for m in messages if m['role'] == 'user'), 1)
        print(f'{width}px request trace: one synthetic hold and one original queued turn; no rejected input reached a model.')

    def test_desktop(self):
        self.browser_contract(1100)

    def test_phone(self):
        self.browser_contract(390)
