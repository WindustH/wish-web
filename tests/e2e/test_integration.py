"""Checks that need both checkouts, not an installed backend or paid provider."""
import subprocess
import unittest
from wish_test.paths import ROOT as APP_TESTS
from . import ROOT, WEB


class IntegrationTests(unittest.TestCase):
    def test_shared_error_contract(self):
        # Web keeps a frozen copy so its unit tests run in a standalone clone.
        name = 'fixtures/error_contract/v1.json'
        self.assertEqual((ROOT / name).read_bytes(), (APP_TESTS / name).read_bytes())

    def test_preview_inspector(self):
        subprocess.run(['node', str(ROOT / 'run.mjs'), 'script', 'e2e/preview-inspector.mjs'],
                       cwd=WEB, timeout=120, check=True)
