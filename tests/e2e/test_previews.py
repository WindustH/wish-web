from . import ROOT, WEB
from .proxy import WebServeFixture
import base64
import json
import subprocess
import wave

from wish_test.library import pdf_bytes

from wish_test.library import LibraryTestCase

class WishLibraryTests(LibraryTestCase):

    def test_sidebar_previews_and_mobile_back(self):
        h = self
        repo = ROOT
        web = WEB
        session = h.create(shell=True)
        settings = h.api('GET', '/api/config')
        settings['config']['defaults'].update(provider='mock', model='test')
        settings['config']['providers']['mock']['models'] = {'test': {}}
        h.api('PUT', '/api/config', settings)
        png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQ7DgDAAITAWbtIwavAAAAAElFTkSuQmCC')
        blobs = {'image': self.upload(session, png), 'pdf': self.upload(session, pdf_bytes(8 * 1024 * 1024)),
                 'text': self.upload(session, b'Library text <script>window.unexpected = true</script>')}
        audio = h.root / 'audio.wav'
        with wave.open(str(audio), 'wb') as output:
            output.setnchannels(1); output.setsampwidth(1); output.setframerate(8000); output.writeframes(b'\x80' * 8000)
        blobs['audio'] = self.upload(session, audio.read_bytes())
        # A real MP3 with an ID3v2.3 APIC front cover, built without binary fixtures.
        mp3 = h.root / 'cover.mp3'
        subprocess.run(['ffmpeg', '-v', 'error', '-i', str(audio), '-id3v2_version', '0', str(mp3)], check=True, capture_output=True, timeout=15)
        picture = b'\x00image/png\x00\x03\x00' + png
        frame = b'APIC' + len(picture).to_bytes(4, 'big') + b'\x00\x00' + picture
        size = len(frame)
        tag = b'ID3\x03\x00\x00' + bytes((size >> shift) & 127 for shift in (21, 14, 7, 0)) + frame
        blobs['cover'] = self.upload(session, tag + mp3.read_bytes())
        video = h.root / 'video.mp4'
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:d=1',
                        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(video)], check=True, capture_output=True, timeout=15)
        blobs['video'] = self.upload(session, video.read_bytes())
        h.api('POST', f'/api/sessions/{session}/input', {'text': 'Preview test', 'attachments': [{'id': blobs['image'], 'kind': 'image', 'name': 'preview.png'}]}, expected=202)
        h.wait_finished(session)
        port = WebServeFixture(self).port
        result = subprocess.run(['node', str(repo / 'run.mjs'), 'script', 'e2e/check-library.mjs', f'http://127.0.0.1:{port}',
                                 session, json.dumps(blobs)], cwd=web, text=True, capture_output=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        print(result.stdout)
