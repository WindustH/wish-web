"""Ordinary web sessions only expose web-supported sidebar destinations."""
import subprocess
from . import ROOT
from wish_test.server import ServerTestCase
from .proxy import WebServeFixture


class SharedBrowserTests(ServerTestCase):
    def test_desktop_and_phone_sidebar(self):
        config = self.api('GET', '/api/config')
        config['config']['defaults'].update(provider='mock', model='test')
        config['config']['providers']['mock']['models'] = {'test': {}}
        self.api('PUT', '/api/config', config)
        sid = self.create()
        web = WebServeFixture(self)
        subprocess.run(['node', str(ROOT/'run.mjs'), 'script', 'e2e/check-shared-browser.mjs',
                        web.url, sid],
                       timeout=60, check=True)
