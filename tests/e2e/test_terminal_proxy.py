"""Real terminal over the production Web proxy."""
import http.client
import socket
import subprocess
import sys
import unittest

from wish_test.server import ServerTestCase
from .proxy import WebServeFixture


@unittest.skipUnless(sys.platform == 'linux', 'Linux PTY')
class TerminalProxyTests(ServerTestCase):
    def start(self, extra_env=None):
        super().start({'HOME': str(self.root), 'ZDOTDIR': str(self.root), 'SHELL': '/bin/sh',
                       'XDG_CONFIG_HOME': str(self.root / 'config'), **(extra_env or {})})

    def test_production_proxy_websocket_tunnel_and_origin_checks(self):
        proxy = WebServeFixture(self)
        port = proxy.port
        sid = self.create(shell=True)
        state = self.api('POST', f'/api/sessions/{sid}/terminal',
                         {'action': 'start', 'cols': 80, 'rows': 24})['terminal']
        self.assertTrue(state['running'])
        tid = state['id']
        script = r'''
const [base,sid,id]=process.argv.slice(1);
(async()=>{const response=await fetch(base+'/api/sessions/'+sid+'/terminal/connect',{method:'POST',headers:{'Content-Type':'application/json','X-Wish-Api-Contract':'5'},body:JSON.stringify({id})});if(!response.ok)throw Error('ticket '+response.status);const {ticket}=await response.json();
const ws=new WebSocket(base.replace('http','ws')+'/api/sessions/'+sid+'/terminal/socket?ticket='+ticket);const timer=setTimeout(()=>process.exit(4),5000);ws.onopen=()=>ws.send(JSON.stringify({type:'ping',time:123}));ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.type==='pong'&&m.time===123){clearTimeout(timer);ws.close();console.log('tunnel-ok')}};ws.onerror=(e)=>{console.error(e.message);process.exit(5)};})();
'''
        result = subprocess.run(['node','-e',script,f'http://127.0.0.1:{port}',sid,tid],capture_output=True,text=True,timeout=8)
        self.assertEqual(result.returncode,0,result.stderr+(self.root/'web.log').read_text())
        self.assertIn('tunnel-ok',result.stdout)
        with socket.create_connection(('127.0.0.1',port),timeout=2) as malformed:
            malformed.sendall((f'GET http://[invalid/api/terminal/socket HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n').encode())
            self.assertTrue(malformed.recv(1024).startswith(b'HTTP/1.1 400'))
        self.assertIsNone(proxy.process.poll(), 'malformed upgrade must not crash the proxy')
        for headers,status in [({'Origin':'https://evil.example'},403),({'Host':'evil.example'},421)]:
            conn=http.client.HTTPConnection('127.0.0.1',port,timeout=2)
            conn.request('GET',f'/api/sessions/{sid}/terminal/socket?ticket=invalid',headers={'Upgrade':'websocket','Connection':'Upgrade','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':'dGhlIHNhbXBsZSBub25jZQ==',**headers})
            response=conn.getresponse();self.assertEqual(response.status,status);response.read();conn.close()
