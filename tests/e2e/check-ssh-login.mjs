// Exercises the shipped localhost frontend, a disposable SSH host and a real browser key.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webRoot, appRoot } from "../source.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { browserSession } from "../frontend/browserFixture.mjs";
import { API_CONTRACT, CONTRACT_HEADER } from "@wish-web/src/core/api/pairing.ts";

const contract = JSON.stringify({ [CONTRACT_HEADER]: String(API_CONTRACT) });

const temp = await mkdtemp(join(tmpdir(), "wish-ssh-login-"));
async function port() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const value = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  return value;
}
const [web, api, ssh] = await Promise.all([port(), port(), port()]);
const origin = "http://127.0.0.1:" + web;
const hostKey = join(temp, "host");
const allow = join(temp, "users.pub");
const binary = process.env.WISH_BIN || join(appRoot, "target/debug/wish");
const running = new Set();
function start(cmd, args, env = {}) {
  const proc = spawn(cmd, args, {
    cwd: temp,
    env: { ...process.env, ...env },
    stdio: ["ignore", "ignore", "pipe"],
  });
  proc.stderr.on("data", (data) => process.stderr.write(data));
  running.add(proc);
  return proc;
}
async function stop(proc) {
  if (proc.exitCode === null && proc.signalCode === null) {
    const exited = once(proc, "exit");
    proc.kill("SIGTERM");
    await exited;
  }
  running.delete(proc);
}
async function online(url) {
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(url).then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
    await sleep(100);
  }
  throw Error("Service did not start: " + url);
}
try {
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", hostKey]);
  // A real, unrelated identity is initially the only trusted user.
  execFileSync("ssh-keygen", [
    "-q",
    "-t",
    "ed25519",
    "-N",
    "",
    "-f",
    join(temp, "user"),
  ]);
  await writeFile(allow, await readFile(join(temp, "user.pub")));
  await writeFile(
    join(temp, "config.json"),
    JSON.stringify({
      listen: "127.0.0.1:" + api,
      data_dir: join(temp, "data"),
      ssh: {
        listen: "127.0.0.1:" + ssh,
        host_key: hostKey,
        authorized_keys: allow,
        rekey_seconds: 2,
      },
      providers: {
        mock: {
          protocol: "openai_chat",
          base_url: "http://127.0.0.1:1",
          path: "/chat",
          auth: "none",
        },
      },
    }),
  );
  const core = () => start(binary, ["--config", join(temp, "config.json")]);
  core();
  const local = () =>
    start(process.execPath, [join(webRoot, "serve.ts")], {
      WISH_SSH_CLIENT: "1",
      PORT: String(web),
      LISTEN_HOST: "127.0.0.1",
      WISH_SSH_API_PORT: String(api),
      WISH_SSH_IDENTITY: join(temp, "user"),
      ALLOWED_HOSTS: "",
    });
  local();
  await online(origin + "/healthz");
  await online("http://127.0.0.1:" + api + "/health");
  assert.equal((await fetch(origin + "/api/version")).status, 401);
  const pin = execFileSync("ssh-keygen", ["-lf", hostKey + ".pub"], {
    encoding: "utf8",
  }).split(/\s+/)[1];
  const localPost = (path, body, cookie = "") =>
    fetch(origin + "/ssh/" + path, {
      method: "POST",
      headers: { origin, "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });
  const address = "127.0.0.1:" + ssh;
  assert.equal(
    (await localPost("login", { address, fingerprint: pin + "x" })).status,
    401,
  );
  const system = await localPost("login", { address, fingerprint: pin });
  assert.equal(system.status, 200);
  const sessionCookie = system.headers.get("set-cookie");
  assert.match(sessionCookie, /^wish_ssh_session=[a-f0-9]{64}; HttpOnly; SameSite=Strict; Path=\/$/);
  const cookie = sessionCookie.split(";")[0];
  assert.equal(
    (await fetch(origin + "/api/version", { headers: { cookie } })).status,
    200,
  );
  const logout = await localPost("logout", {}, cookie);
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie"), /^wish_ssh_session=; .*Max-Age=0$/);
  assert.equal(
    (await fetch(origin + "/api/version", { headers: { cookie } })).status,
    401,
  );

  // Count the negotiation messages reported by an independent client. Its own time-based
  // rekey is disabled, so the second NEWKEYS is initiated by Wish.
  const known = join(temp, "known_hosts");
  await writeFile(
    known,
    "[127.0.0.1]:" + ssh + " " + (await readFile(hostKey + ".pub", "utf8")),
  );
  const client = spawn(
    "ssh",
    [
      "-vv",
      "-N",
      "-F",
      "none",
      "-p",
      String(ssh),
      "-i",
      join(temp, "user"),
      "-o",
      "IdentitiesOnly=yes",
      "-o",
      "BatchMode=yes",
      "-o",
      "StrictHostKeyChecking=yes",
      "-o",
      "UserKnownHostsFile=" + known,
      "-o",
      "RekeyLimit=1G 0",
      "-o",
      "Compression=yes",
      "wish@127.0.0.1",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  running.add(client);
  let trace = "";
  client.stderr.on("data", (b) => {
    trace += b;
  });
  for (
    let i = 0;
    i < 100 && (trace.match(/SSH2_MSG_NEWKEYS received/g) || []).length < 2;
    i++
  )
    await sleep(100);
  assert.ok(
    (trace.match(/SSH2_MSG_NEWKEYS received/g) || []).length >= 2,
    "timed SSH key exchange",
  );
  for (const direction of ["client->server", "server->client"])
    assert.ok(trace.split("\n").some(line => line.includes(direction) && line.includes("compression: zlib@openssh.com")),
      "delayed SSH compression " + direction);
  await stop(client);
  await browserSession(null, async ({ send, js, until, click }) => {
    await send("Page.navigate", { url: origin });
    await until('!!document.querySelector(".add-account")', "account chooser");
    await js("document.querySelector('.add-account').click()");
    await until('!!document.querySelector(".ssh-login")', "SSH login");
    const button = (text) =>
      `[...document.querySelectorAll(".ssh-login button")].find(b => b.textContent.trim() === ${JSON.stringify(text)})`;
    const input = async (selector, text) =>
      js(
        `(()=>{const el=document.querySelector(${JSON.stringify(selector)});el.value=${JSON.stringify(text)};el.dispatchEvent(new Event('input',{bubbles:true}));})()`,
      );
    await input(".ssh-login input[autocomplete=url]", "127.0.0.1:" + ssh);
    await js("document.querySelector('.manage-keys').click()");
    await until("!!document.querySelector('.create-key')", "key manager open");
    await js("document.querySelector('.create-key').click()");
    await until("!!document.querySelector('#ssh-key-name')", "key form open");
    await input("#ssh-key-name", "Phone");
    await js("document.querySelector('.ssh-key-create [type=submit]').click()");
    await until("document.querySelector('#generated-public-key')?.value.startsWith('ssh-ed25519 ')", "copyable public key");
    await js("document.querySelector('.finish-key').click()");
    await until(
      `document.querySelector('.ssh-login .control-select')?.textContent.includes('Phone')`,
      "generated browser key",
    );
    const key = await js(
      `new Promise(resolve=>{const req=indexedDB.open('wish-ssh-keys');req.onsuccess=()=>{const q=req.result.transaction('keys').objectStore('keys').getAll();q.onsuccess=()=>resolve({pub:q.result[0].publicKey,extractable:q.result[0].privateKey.extractable});};})`,
    );
    assert.equal(key.extractable, false);
    const submit = () =>
      js("document.querySelector('.connection-editor .connect-submit').click()");
    await submit();
    await until(
      "!!document.querySelector('.ssh-pin code')",
      "first-use host verification",
    );
    assert.equal(
      await js("document.querySelector('.ssh-pin code').textContent"),
      pin,
    );
    await submit();
    await until(
      "!!document.querySelector('.ssh-login [role=alert]')",
      "untrusted browser key rejected",
    );
    assert.equal((await fetch(origin + "/api/version")).status, 401);
    await writeFile(allow, key.pub + "\n");
    await submit();
    await until("!document.querySelector('.connect-view')", "signed in");
    await until("document.readyState === 'complete'", "application ready");
    assert.equal(
      await js("fetch('/api/version').then(r=>r.json()).then(v=>v.name)"),
      "wish",
    );
    const sid = await js(
      `fetch('/api/sessions',{method:'POST',headers:{...${contract},'content-type':'application/json'},body:JSON.stringify({provider:'mock',cwd:${JSON.stringify(temp)},tools:{shell:true},config:{model:'test',stream:false,tools:[],run:{tools:'Serial'}}})}).then(r=>r.json()).then(v=>v.session.id)`,
    );
    const stream = await js(
      `(async()=>{const response=await fetch('/api/events',{headers:${contract}});window.sse=response.body.getReader();return response.headers.get('content-type')})()`,
    );
    assert.match(stream, /text\/event-stream/);
    assert.match(await js("sse.read().then(({value})=>new TextDecoder().decode(value))"), /snapshot/);
    // The socket stays open over multiple server-initiated key exchanges.
    assert.equal(
      await js(`(async()=>{
      const path='/api/sessions/'+${JSON.stringify(sid)}+'/terminal';
      const post=(url,body)=>fetch(url,{method:'POST',headers:{...${contract},'content-type':'application/json'},body:JSON.stringify(body)}).then(r=>r.json());
      const {terminal}=await post(path,{action:'start',cols:80,rows:24});
      const {ticket}=await post(path+'/connect',{id:terminal.id});
      const socket=new WebSocket('ws://'+location.host+path+'/socket?ticket='+ticket);
      return new Promise((resolve,reject)=>{socket.onerror=()=>reject(Error('terminal upgrade'));socket.onclose=()=>reject(Error('terminal closed'));
        socket.onopen=()=>setTimeout(()=>socket.send(JSON.stringify({type:'ping',time:123})),4600);
        socket.onmessage=e=>{if(JSON.parse(e.data).type==='pong'){resolve(true);socket.close();}};});
    })()`),
      true,
    );
    await js(
      `fetch('/ssh/logout',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})`,
    );
    assert.equal(await js("fetch('/api/version').then(r=>r.status)"), 401);
    await send("Page.reload");
    await until("!!document.querySelector('.account-login')", "saved SSH account");
    assert.equal(await js("document.querySelector('.account-text strong').textContent"), "Phone");
    await js("document.querySelectorAll('.toast-close').forEach(button => button.click())");
    await until("!document.querySelector('.toast-close')", "account chooser is unobstructed");
    await click(".account-more");
    await until("!!document.querySelector('.menu-item:not(.menu-danger)')", "edit account menu");
    await click(".menu-item:not(.menu-danger)");
    await until("!!document.querySelector('.manage-keys')", "SSH editor");
    await js("document.querySelector('.manage-keys').click()");
    await until("!!document.querySelector('.delete-key:disabled')","account key protected");
    assert.match(await js("document.querySelector('.key-info small').textContent"), /Phone/);
    await js("document.querySelector('.ssh-key-manager .modal-head button').click()");
    await until("!document.querySelector('.ssh-key-manager')","return to editor");
    await js("document.querySelector('.connection-editor .connect-submit').previousElementSibling.click()");
    await until("!document.querySelector('.connection-editor')","return to chooser");
    await js("document.querySelector('.account-login').click()");
    await until("!document.querySelector('.connect-view') && document.readyState === 'complete' && !!document.querySelector('#app > *')", "card reconnects");
    assert.equal(await js("fetch('/api/version').then(r=>r.status)"), 200);
  });
  console.log(
    "SSH browser login, whitelist, host pin, API, SSE, terminal, rekey and logout passed",
  );
} finally {
  await Promise.all([...running].map(stop));
  await rm(temp, { recursive: true, force: true });
}
