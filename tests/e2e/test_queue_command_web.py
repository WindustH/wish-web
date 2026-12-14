"""Queue UX through production Web, enabled non-fault Core, and a loopback-only model."""
import json
import os
from pathlib import Path
from queue import Queue, Empty
import socket
import subprocess
from threading import Event
import time
import unittest

from . import ROOT, WEB
from wish_test.server import ServerTestCase
from wish_test.upstream import Upstream
from .proxy import WebServeFixture


class GatedModel(Upstream):
    def do_POST(self):
        if self.path != '/v1/chat/completions':
            return super().do_POST()
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        gate = Event()
        self.server.gates.append(gate)
        self.server.calls.put((body, gate))
        if not gate.wait(45):
            return
        try:
            self.reply({'choices': [{'index': 0, 'message': {'role': 'assistant', 'content': 'Reviewed.'}, 'finish_reason': 'stop'}],
                        'usage': {'prompt_tokens': 12, 'completion_tokens': 2, 'total_tokens': 14}})
        except (BrokenPipeError, ConnectionResetError):
            pass


class QueueCommandWeb(ServerTestCase):
    upstream_handler = GatedModel

    @classmethod
    def setUpClass(cls):
        binary = os.environ.get('WISH_WEB_QUEUE_BIN')
        if not binary:
            raise unittest.SkipTest('requires the verified queue/legacy Core build')
        if {name for _, name in socket.if_nameindex()} != {'lo'}:
            raise AssertionError('Run the queue fixture in a network namespace with only loopback')
        cls.binary = Path(binary).resolve(strict=True)

    def setUp(self):
        super().setUp()
        self.upstream.gates = []
        self.upstream.calls = Queue()
        self.addCleanup(lambda: [gate.set() for gate in self.upstream.gates])

    def take(self, expected, timeout=6):
        try:
            body, gate = self.upstream.calls.get(timeout=timeout)
        except Empty:
            self.fail(f'No upstream request for {expected}')
        users = [m['content'] for m in body['messages'] if m['role'] == 'user']
        self.assertEqual(users, expected)
        print('upstream:', users, flush=True)
        return gate

    def test_command_durable_cancel_reload_and_server_side_fifo(self):
        web = WebServeFixture(self)
        settings = self.api('GET', '/api/config')
        config = settings['config']
        config['providers']['mock']['models'] = {'test': {}}
        config['defaults'].update(provider='mock', model='test', cwd=str(self.root))
        self.api('PUT', '/api/config', settings)
        self.sid = self.create()
        path = f'/api/sessions/{self.sid}'
        off = os.environ.get('WISH_WEB_QUEUE_DISABLED') == '1'
        if not off:
            self.api('POST', path + '/input', {'text': 'R'}, expected=202)
            initial = self.take(['R'])
        with (self.root / 'browser.log').open('w+') as log:
            process = subprocess.Popen(['node', str(ROOT/'run.mjs'), 'script', 'e2e/check-queue-command.mjs', web.url,
                                        self.sid, str(self.root), 'off' if off else 'on'], cwd=WEB, stdout=log, stderr=log)
            self.addCleanup(lambda: process.poll() is None and process.kill())
            if not off:
                until = time.monotonic() + 36
                while not (self.root / 'reconnected').exists() and process.poll() is None and time.monotonic() < until:
                    time.sleep(.05)
                if not (self.root / 'reconnected').exists():
                    log.seek(0); self.fail(log.read())
                self.assertTrue(self.upstream.calls.empty(), 'no deferred provider call before the initial turn completes')
                initial.set()
                self.take(['R', 'Q1']).set()
                self.take(['R', 'Q1', 'Q2']).set()
                self.wait_finished(self.sid, drain_queue=True)
                self.assertTrue(self.upstream.calls.empty(), 'no retries, duplicates, or cancelled work')
            result = process.wait(timeout=18)
            log.seek(0)
            self.assertEqual(result, 0, log.read())
