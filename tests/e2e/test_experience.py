"""Browser regression: live and saved stream typography on an isolated Wish server."""

from . import ROOT
from .proxy import WebServeFixture
import json
import shutil
import subprocess
import time
from http.server import BaseHTTPRequestHandler

MARKDOWN = '''## Typography 标题

Paragraph with **bold text** and 中文 **直觉理解**.

### Another heading

1. First item

   Continuation in the same item.

2. Second item

> Quote paragraph.
>
> Another quote paragraph.

[Forward reference][ref]

| a | b |
| --- | --- |
| 1 | 2 |

```python
print("hello")
```

$$
a^2 + b^2 = c^2
$$

[ref]: https://example.com

Literal invalid delimiter: **trailing space **.

END OF STREAM
'''

class MarkdownUpstream(BaseHTTPRequestHandler):
    def log_message(self, *_): pass

    def do_GET(self):
        if self.path != '/release':
            self.send_error(404)
            return
        self.server.release.set()
        self.send_response(200)
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"ok")

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        try:
            for offset in range(0, len(MARKDOWN), 35):
                self.wfile.write(("data: " + json.dumps({"choices": [{"index": 0, "delta": {"content": MARKDOWN[offset:offset+35]}}]}) + "\n\n").encode())
                self.wfile.flush()
                time.sleep(.03)
            self.server.release.wait(30)
            self.wfile.write(b'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError): pass


from wish_test.server import ServerTestCase

class WishWebExperienceTests(ServerTestCase):
    def test_live_and_saved_typography(self):
        root = ROOT

        harness = self
        harness.upstream.RequestHandlerClass = MarkdownUpstream
        port = WebServeFixture(self).port
        result = subprocess.run([shutil.which("node"), str(root / "run.mjs"), "script", "e2e/check-experience.mjs",
            f"http://127.0.0.1:{port}", f"http://127.0.0.1:{harness.upstream.server_port}", str(self.root)], text=True, capture_output=True, timeout=180)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr + (harness.root / "web.log").read_text())
        print(result.stdout)
