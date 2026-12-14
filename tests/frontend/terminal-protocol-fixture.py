"""Disposable backend for the browser's real PTY/graphics regression."""
import json
import os
from pathlib import Path
import sys
app = Path(os.environ.get('WISH_APP_REPO', Path(__file__).resolve().parents[3] / 'wish-app'))
sys.path.insert(0, str(app / 'tests'))
from wish_test.server import ServerTestCase, build_server

class Fixture(ServerTestCase):
    def start(self, extra_env=None):
        super().start(extra_env={'HOME':str(self.root),'ZDOTDIR':str(self.root),'XDG_CONFIG_HOME':str(self.root/'config'),'XDG_DATA_HOME':str(self.root/'share'),'XDG_STATE_HOME':str(self.root/'state'),'XDG_CACHE_HOME':str(self.root/'cache'),'SHELL':'/bin/sh','TERM':'xterm-256color','KITTY_WINDOW_ID':'42','KITTY_PID':'999','TERM_PROGRAM':'kitty','TERMINFO':'','DISPLAY':'','WAYLAND_DISPLAY':''})

case=Fixture()
case.binary=Path(os.environ['WISH_TEST_BINARY']) if os.environ.get('WISH_TEST_BINARY') else build_server()
try:
    case.setUp()
    sid=case.create(shell=True)
    # A colorful PNG without external image tools or private files.
    import struct,zlib
    def chunk(name,data):return struct.pack('!I',len(data))+name+data+struct.pack('!I',zlib.crc32(name+data))
    w,h=120,90
    pixels=b''.join(b'\0'+b''.join(bytes((255 if x<w//2 else 30,40 if y<h//2 else 220,90)) for x in range(w)) for y in range(h))
    images=case.root/'images';images.mkdir()
    (images/'preview.png').write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!2I5B',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(pixels))+chunk(b'IEND',b''))
    import random
    randomizer=random.Random(37)
    w,h=900,1200
    pixels=b''.join(b'\0'+randomizer.randbytes(w*3) for _ in range(h))
    (images/'z-noise.png').write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!2I5B',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(pixels))+chunk(b'IEND',b''))
    # Larger than the PTY replay ring, with a real Kitty multipart RGB upload.
    (case.root/'burst.py').write_text(r"""
import base64, os
raw = bytes((255,40,90)) * (1600*900)
parts = [raw[i:i+3072] for i in range(0,len(raw),3072)]
out = bytearray(b'\x1b[2J\x1b[1;1H')
for i, part in enumerate(parts):
    header = b'a=t,f=24,s=1600,v=900,i=947,q=2,' if i==0 else b''
    out += b'\x1b_G'+header+b'm='+str(int(i+1<len(parts))).encode()+b';'+base64.b64encode(part)+b'\x1b\\'
out += b'\x1b[1;1H\x1b_Ga=p,i=947,p=4,c=120,r=26,C=1,q=2\x1b\\'
os.write(1,out)
""")
    if os.environ.get('WISH_ENGINE'):
        import shlex
        login = case.root/'graphics-shell'
        login.write_text("#!/bin/sh\n" + shlex.join([sys.executable, str(case.root/'burst.py')]) + "\nexec /bin/sh -i\n")
        login.chmod(0o700)
        current = case.api('GET', '/api/config')
        current['config'].setdefault('terminal', {})['shell'] = str(login)
        case.api('PUT', '/api/config', current)
    (case.root/'nvim.lua').write_text('vim.opt.termguicolors=true\nvim.cmd("highlight Normal guifg=#d8dee9 guibg=#2e3440")\nvim.api.nvim_buf_set_lines(0,0,-1,false,{"Wish truecolor regression", "中文 UTF-8"})\n')
    (case.root/'query.py').write_text("""import os,select,termios,time,tty
before=termios.tcgetattr(0)
try:
 tty.setraw(0)
 os.write(1,b'\\x1b[c\\x1b[6n\\x1b]11;?\\x07')
 end=time.monotonic()+.6
 while time.monotonic()<end:
  if select.select([0],[],[],.05)[0]:os.read(0,4096)
finally:termios.tcsetattr(0,termios.TCSANOW,before)
print('QUERY_DONE',flush=True)
""")
    print(json.dumps({'port':case.port,'session':sid,'root':str(case.root),'png_size':(images/'preview.png').stat().st_size}),flush=True)
    sys.stdin.read()
finally:
    case.doCleanups()
