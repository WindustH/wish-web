"""Cross-device attention through the production Web proxy and durable Core wire."""
import os
from pathlib import Path
import socket
import subprocess
import unittest

from . import ROOT, WEB
from wish_test.server import ServerTestCase
from .proxy import WebServeFixture


@unittest.skipUnless(os.environ.get('WISH_WEB_TEST_RUN_STATUS_BIN'), 'requires the fixed Core release')
class RunStatusWebTests(ServerTestCase):
    @classmethod
    def setUpClass(cls):
        if {name for _, name in socket.if_nameindex()} != {'lo'}:
            raise AssertionError('Run in a network namespace with only loopback')
        cls.binary = Path(os.environ['WISH_WEB_TEST_RUN_STATUS_BIN']).resolve(strict=True)

    def test_desktop_list_and_mobile_acknowledgement(self):
        settings = self.api('GET', '/api/config')
        config = settings['config']
        config['providers']['mock']['models'] = {'test': {}, 'slow': {}}
        config['defaults'].update(provider='mock', model='test', cwd=str(self.root))
        self.api('PUT', '/api/config', settings)
        watched = self.create(stream=True)
        paused = self.create(model='slow', stream=True)
        idle = self.create()
        for id, name in [(watched, 'Lunar maps'), (paused, 'Earlier draft'), (idle, 'Blank conversation')]:
            self.api('PATCH', f'/api/sessions/{id}', {'name': name})
        self.api('POST', f'/api/sessions/{paused}/input', {'text': 'Synthetic stop'}, expected=202)
        self.assertTrue(self.upstream.partial_sent.wait(3))
        self.api('POST', f'/api/sessions/{paused}/interrupt')
        self.wait_finished(paused)
        self.api('POST', f'/api/sessions/{watched}/input', {'text': 'Synthetic completion'}, expected=202)
        self.wait_finished(watched, drain_queue=True)
        web = WebServeFixture(self)
        result = subprocess.run(
            ['node', str(ROOT / 'run.mjs'), 'script', 'e2e/check-run-status.mjs', web.url,
             watched, paused, idle], cwd=WEB, text=True, capture_output=True, timeout=100,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        print(result.stdout.strip())
