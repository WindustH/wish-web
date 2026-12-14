"""A device-local SSH login, including a browser-managed key and a system identity."""
import os
import subprocess
import unittest

from . import ROOT
from wish_test.server import build_server


class SshLoginTest(unittest.TestCase):
    def test_device_local_ssh(self):
        subprocess.run(
            ["node", "run.mjs", "script", "e2e/check-ssh-login.mjs"],
            cwd=ROOT,
            env={**os.environ, "WISH_BIN": str(build_server())},
            check=True,
            timeout=90,
        )
