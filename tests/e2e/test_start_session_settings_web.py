"""One-off session settings through production Web, released Core, and loopback model."""
import json
import os
from pathlib import Path
import socket
import subprocess
import time
import urllib.request
import unittest

from . import ROOT, WEB
from wish_test.server import ServerTestCase
from .proxy import WebServeFixture


DEFAULT = 'GLOBAL-SESSION-DEFAULT'
OVERRIDE = 'SESSION-A: 保留内容\nsecond line'
EDITED = 'SESSION-B: later only'


class StartSessionSettingsWeb(ServerTestCase):
    @classmethod
    def setUpClass(cls):
        binary = os.environ.get('WISH_WEB_INSTRUCTIONS_BIN')
        if not binary:
            raise unittest.SkipTest('requires the verified Core instructions build')
        assert {name for _, name in socket.if_nameindex()} == {'lo'}
        cls.binary = Path(binary).resolve(strict=True)

    def api(self, method, path, body=None, expected=200, auth=True):
        headers = {'Content-Type': 'application/json', 'X-Wish-Api-Contract': '5'}
        if auth:
            headers['Authorization'] = 'Bearer test-secret'
        req = urllib.request.Request(f'http://127.0.0.1:{self.port}{path}',
            data=None if body is None else json.dumps(body).encode(), method=method, headers=headers)
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=5) as response:
            self.assertEqual(response.status, expected)
            data = response.read()
        return json.loads(data) if data else None

    def run_browser(self, width, swap_to=None):
        version = self.api('GET', '/api/version')
        self.assertEqual(version['api_contract'], 5)
        settings = self.api('GET', '/api/config')
        config = settings['config']
        config['providers']['mock']['models'] = {'test': {}}
        config['defaults'].update(provider='mock', model='test', cwd=str(self.root), instructions=DEFAULT)
        config['defaults']['tools']['ask_user'] = False
        self.api('PUT', '/api/config', settings)
        web = WebServeFixture(self)
        command = ['node', str(ROOT/'run.mjs'), 'script', 'e2e/check-start-session-settings.mjs',
                   web.url, str(width), str(self.root)] + (['swap'] if swap_to else [])
        with (self.root/'browser.log').open('w+') as log:
            with subprocess.Popen(command, cwd=WEB, stdout=log, stderr=log) as process:
                self.addCleanup(lambda: process.poll() is None and process.kill())
                try:
                    if swap_to:
                        deadline = time.monotonic() + 45
                        armed = self.root/'armed'
                        while not armed.exists() and process.poll() is None and time.monotonic() < deadline:
                            time.sleep(.025)
                        log.seek(0)
                        self.assertTrue(armed.exists(), log.read())
                        requests_before = len(self.upstream.requests)
                        self.stop()
                        self.binary = swap_to
                        self.start()
                        (self.root/'switched').write_text('ok')
                    process.wait(timeout=45)
                finally:
                    if process.poll() is None:
                        process.kill()
                log.seek(0)
                output = log.read()
            self.assertEqual(process.returncode, 0, output)
            print(output, end='')
        if swap_to:
            self.assertEqual(len(self.upstream.requests), requests_before)
        wire = json.loads((self.root/'wire.json').read_text())
        return wire

    def run_for(self, marker):
        found = [body for body in self.upstream.requests if any(
            message['role'] == 'user' and marker in json.dumps(message.get('content'), ensure_ascii=False)
            for message in body.get('messages', []))]
        # The marker is the last chat user input of its own call, not a later turn's history.
        found = [body for body in found if not any("Generate a concise, descriptive title" in str(m.get("content")) for m in body["messages"])]
        found = [body for body in found if marker in json.dumps(
            [m['content'] for m in body['messages'] if m['role']=='user'][-1], ensure_ascii=False)]
        self.assertEqual(len(found), 1, (marker, len(found)))
        return found[0]

    def check_instructions(self, request, want):
        content = '\n'.join(str(m.get('content')) for m in request['messages'] if m['role'] in ('system','developer'))
        for text in [DEFAULT, OVERRIDE, EDITED, 'DO NOT APPLY', 'CONCURRENT-EDIT']:
            self.assertEqual(content.count(text), int(text == want), (text, content))

    def test_desktop_override_retry_with_attachment_and_edit_existing(self):
        wire = self.run_browser(1100)
        create = [item['body'] for item in wire if item['method']=='POST' and item['path']=='/api/sessions']
        self.assertEqual(len(create), 3)  # initial response lost, exact retry, another draft
        self.assertEqual(create[0], create[1])
        body = create[0]
        self.assertEqual(body['custom_instructions'], OVERRIDE)
        self.assertNotIn('initial_messages', body)
        self.assertNotIn('metadata', body)
        self.assertEqual(body['config']['tools'], [])
        self.assertEqual(body['config']['run']['tools'], 'Serial')
        self.assertTrue(body['tools']['ask_user'])
        self.assertEqual(len(body['first_input']['attachments']), 1)
        self.assertEqual(body['first_input']['attachments'][0]['name'], 'review.txt')
        first = self.run_for('DESKTOP-FIRST')
        self.check_instructions(first, OVERRIDE)
        self.assertIn('ask_user', [tool.get('function', {}).get('name') for tool in first.get('tools', [])])
        self.check_instructions(self.run_for('DESKTOP-EDITED'), EDITED)
        self.check_instructions(self.run_for('DESKTOP-CLEARED'), '')
        self.check_instructions(self.run_for('DESKTOP-NEXT'), DEFAULT)
        self.assertEqual(create[2]['custom_instructions'], DEFAULT)
        self.assertFalse(create[2]['tools']['ask_user'])
        self.assertEqual(self.api('GET', '/api/defaults')['defaults']['instructions'], DEFAULT)
        print('desktop upstream: exact A → B → cleared; separate next draft inherits global; attachment and tools present')

    def test_mobile_first_message_then_cached_connection_rejects_old_core(self):
        old = os.environ.get('WISH_WEB_MISMATCH_BIN')
        if not old:
            raise unittest.SkipTest('requires an incompatible released Core')
        wire = self.run_browser(390, Path(old).resolve(strict=True))
        create = [item['body'] for item in wire if item['method']=='POST' and item['path']=='/api/sessions']
        self.assertEqual(len(create), 1)
        self.assertEqual(create[0]['custom_instructions'], '')
        self.assertNotIn('initial_messages', create[0])
        self.check_instructions(self.run_for('MOBILE-FIRST'), '')
        print('mobile + menu: first request explicitly suppressed the global prompt; old Core received no writes')
