"""Reply links and quoted PDF regions survive a completed conversation run."""
import subprocess

from wish_test.library import pdf_bytes
from wish_test.server import ServerTestCase
from . import ROOT, WEB
from .proxy import WebServeFixture


class ReplyReferencesTests(ServerTestCase):
    def test_browser_reply_and_pdf_region(self):
        sid = self.create()
        settings = self.api('GET', '/api/config')
        settings['config']['defaults'].update(provider='mock', model='test')
        settings['config']['providers']['mock']['models'] = {'test': {}}
        self.api('PUT', '/api/config', settings)
        blob = self.upload_blob(sid, pdf_bytes(), 'reply.pdf')['id']
        self.api('POST', f'/api/sessions/{sid}/input', {'text': 'Give me a short answer.'}, expected=202)
        self.wait_finished(sid, drain_queue=True)
        proxy = WebServeFixture(self)
        result = subprocess.run(
            ['node', str(ROOT / 'run.mjs'), 'script', 'e2e/check-replies.mjs', proxy.url, sid, blob],
            cwd=WEB, text=True, capture_output=True, timeout=100,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
