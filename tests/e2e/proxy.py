"""Production web proxy fixture shared by backend/browser integration checks."""
import os
import shutil
import socket
import subprocess
import time
import urllib.request
from . import WEB

class WebServeFixture:
    def __init__(self, case):
        if not (WEB / "dist/index.html").is_file():
            case.fail(f"Build wish-web before integration checks: {WEB}/pnpmw build")
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            self.port = listener.getsockname()[1]
        self.url = f"http://127.0.0.1:{self.port}"
        log_path = case.root / "web.log"
        log = log_path.open("wb")
        case.addCleanup(log.close)
        self.process = subprocess.Popen(
            [shutil.which("node") or "node", "serve.ts"], cwd=WEB,
            env={**os.environ, "PORT": str(self.port), "LISTEN_HOST": "127.0.0.1", "ALLOWED_HOSTS": "",
                 "WISH_UPSTREAM": f"http://127.0.0.1:{case.port}", "WISH_HTTP_TOKEN": "test-secret"},
            stdout=log, stderr=log,
        )
        case.addCleanup(self.close)
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline and self.process.poll() is None:
            try:
                with opener.open(self.url, timeout=1) as response:
                    if response.status == 200:
                        return
            except OSError:
                time.sleep(.05)
        case.fail("Web proxy did not start:\n" + log_path.read_text())

    def close(self):
        if self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
