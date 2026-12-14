"""Displayed Library membership and safe model/user blob operations on isolated services."""

from . import ROOT, WEB
from .proxy import WebServeFixture
import json
import shlex
import subprocess
import struct
import zlib

def png_bytes():
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 160, 120, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress((b'\x00' + b'\xCC\x88\x44' * 160) * 120)) + chunk(b'IEND', b''))

PNG = png_bytes()


from wish_test.server import ServerTestCase

class WishBlobLibraryTests(ServerTestCase):
    def test_library_and_file_mentions_in_real_browser(self):
        from wish_test.library import pdf_bytes
        h = self
        settings = h.api('GET', '/api/config')
        settings['config']['defaults'].update(provider='mock', model='blob-request')
        settings['config']['providers']['mock']['models'] = {'blob-request': {}}
        h.api('PUT', '/api/config', settings)
        picture = h.root / '素材 前倾版.png'; picture.write_bytes(PNG)
        pdf = h.root / '参考 文档.pdf'; pdf.write_bytes(pdf_bytes())
        video = h.root / 'clip.webm'
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:d=3', '-c:v', 'libvpx', '-an', str(video)], check=True, capture_output=True, timeout=15)
        markdown = f'![原图](<{picture}>)\n\n[下载图片](<{picture}>)\n\n[文档第 2 页](<{pdf}#page=2>)\n\n[视频定位](<{video}#t=1.25>)\n\n[网页](https://example.com)'
        sid = h.api('POST', '/api/sessions', {'provider': 'mock', 'cwd': str(h.root), 'tools': {'shell': True, 'blob_delivery': 'tool'},
            'config': {'model': 'blob-request', 'stream': False, 'tools': [], 'run': {'tools': 'Serial'}},
            'initial_messages': [{'Assistant': {'content': [{'Text': {'text': markdown}}]}}]}, 201)['session']['id']
        displayed = self.upload_blob(sid, b'Library file', name='User.txt')['id']
        # Only explicit blob tool results create cards. A shell command instead returns
        # Markdown, which the line-mention test exercises separately.
        result = self.session_tool(sid, {'action': 'mention', 'source': str(video), 'time': 1.25, 'label': 'Video'})
        self.assertEqual(result['status'], 'success', result)
        video_id = self.expand_model_text(sid, result['output']['mention']['id'])
        repo = ROOT; web = WEB
        port = WebServeFixture(self).port
        result = subprocess.run(['node', str(repo / 'run.mjs'), 'script', 'e2e/check-blob-library.mjs', f'http://127.0.0.1:{port}', sid,
            json.dumps({'displayed': displayed, 'video': video_id})], cwd=web, text=True, capture_output=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        print(result.stdout)

    def test_text_line_mentions_in_real_browser(self):
        from http.server import BaseHTTPRequestHandler
        from urllib.parse import quote

        self.api('PUT', '/api/config', self._line_provider_config())
        code_file = self.root / 'source #1 %20.ts'
        code_file.write_bytes(''.join(f'const value{n} = "line-{n:04d} 中文"; // fixture content\r\n'
                                      for n in range(1, 2001)).encode())
        last_line = self.root / 'last.txt'
        last_line.write_bytes(b'First line\nLast line without a trailing newline')
        single = self.root / 'single.txt'
        single.write_bytes(b'Entire one-line file')
        page = self.root / 'preview.html'
        page.write_bytes(b'<!doctype html>\n<h1>Visible rich preview</h1>')
        large = self.root / 'preview-limit.txt'
        large.write_bytes(b'a' * (2 * 1024 * 1024 + 128 * 1024) + b'\r\nBeyond the index budget')
        sid = self.create(model='run-command', shell=True)
        status, output = self.run_command(sid, 'wish blob mention ' + shlex.quote(str(code_file)) + ' --line 1587 --label Generated')
        self.assertEqual(status, 0, output)
        result = json.loads(output)
        mention = result['mention']
        self.assertEqual(mention['line'], 1587)
        self.assertTrue(result['markdown'].endswith('#line=1587>)'), result)
        self.assertNotIn('?line=', result['markdown'])
        blob = self.expand_model_text(sid, mention['id'])
        owner = self.expand_model_text(sid, mention['owner'])
        self.assertEqual(owner, sid)
        local = quote(str(code_file), safe='/')
        last = quote(str(last_line), safe='/')
        limited = quote(str(large), safe='/')
        markdown = '\n\n'.join([
            result['markdown'],
            f'[Absolute encoded]({local}#line=95)',
            f'[Bare alias]({mention["id"]}#line=121)',
            f'[Root alias]($WISH_BLOB_ROOT/{mention["id"]}#line=1043)',
            f'[Last line](file://{last}#line=2)',
            f'[Out of range]({last}#line=3)',
            f'[Single line]({quote(str(single), safe="/")}#line=1)',
            f'[HTML source]({quote(str(page), safe="/")}#line=2)',
            f'[HTML preview]({quote(str(page), safe="/")})',
            f'[Search limit]({limited}#line=2)',
            f'[No line](wish://blob/{sid}/{blob})',
        ])
        class MarkdownReply(BaseHTTPRequestHandler):
            def do_POST(self):
                self.rfile.read(int(self.headers['Content-Length']))
                body = json.dumps({'choices': [{'index': 0, 'finish_reason': 'stop',
                                                'message': {'role': 'assistant', 'content': markdown}}]}).encode()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *_):
                pass

        # Put the exact CLI output and the separately authored links into a real assistant turn.
        self.upstream.RequestHandlerClass = MarkdownReply
        self.stop()
        self.start()
        self.api('POST', f'/api/sessions/{sid}/input', {'text': 'Show the file references'}, 202)
        self.wait_finished(sid, drain_queue=True)
        entries = self.all_items(f'/api/sessions/{sid}/entries')
        self.assertTrue(any(message.get('Assistant', {}).get('content') == [{'Text': {'text': markdown}}]
                            for message in (entry['message'] for entry in entries)), entries[-4:])
        port = WebServeFixture(self).port
        browser = subprocess.run(['node', str(ROOT / 'run.mjs'), 'script', 'e2e/check-blob-lines.mjs',
                                  f'http://127.0.0.1:{port}', sid], cwd=WEB, text=True, capture_output=True, timeout=100)
        self.assertEqual(browser.returncode, 0, browser.stdout + browser.stderr)
        print(browser.stdout)

    def _line_provider_config(self):
        settings = self.api('GET', '/api/config')
        settings['config']['defaults'].update(provider='mock', model='run-command')
        settings['config']['providers']['mock']['models'] = {'run-command': {}}
        return settings
