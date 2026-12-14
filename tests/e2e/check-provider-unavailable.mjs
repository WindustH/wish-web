import assert from "node:assert/strict";
import { browserSession } from "../frontend/browserFixture.mjs";
import { writeScreenshot } from "../artifacts.mjs";

const [base, viewport, refused, held] = process.argv.slice(2);
assert.equal(new URL(base).hostname, "127.0.0.1");
const width = Number(viewport);
const code = "session.provider_unavailable";
const notice = ".toast:not(.toast-leave-active)";
const providerCopy = /当前提供商不可用|The current provider is unavailable/;
const runCopy = /无需重新发送|no need to resend/;
await browserSession(undefined, async ({ send, js, click, until }) => {
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 844,
    deviceScaleFactor: 1,
    mobile: width < 900,
  });
  await send("Emulation.setTouchEmulationEnabled", { enabled: width < 900 });
  let surface,
    visit = 0;
  const navigate = async (path) => {
    surface = path === "/new" ? ".start-chat" : ".chat-pane";
    await send("Page.navigate", {
      url: `${base}/?fixture-visit=${++visit}#${path}`,
    });
    await until(
      `(() => {const e=document.querySelector('${surface} .composer-input'); return e?.isContentEditable && e.getBoundingClientRect().width > 0;})()`,
      "production composer opens",
    );
  };
  const installTrace = () =>
    js(`(async () => {
    if (window.trace) return;
    const native = window.fetch.bind(window);
    const version = await native('/api/version').then(res => res.json());
    const headers = { 'X-Wish-Api-Contract': String(version.api_contract) };
    window.trace = { posts:[], global:[], local:[], dialogs:0, runNotices:0 };
    new MutationObserver(records=>{
      for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1){
        if(node.matches('.error-dialog') || node.querySelector('.error-dialog'))trace.dialogs++;
        const toasts = node.matches('.toast') ? [node] : node.querySelectorAll('.toast');
        for (const toast of toasts) if (${providerCopy}.test(toast.textContent) && ${runCopy}.test(toast.textContent)) trace.runNotices++;
      }
    }).observe(document.body,{childList:true,subtree:true});
    window.api = async (path, method='GET', body) => {
      const response=await native('/api'+path,{method,headers:{...headers,'content-type':'application/json'},body:body==null?undefined:JSON.stringify(body)});
      if(!response.ok)throw Error(method+' '+path+' '+response.status+' '+await response.text());
      return response.json();
    };
    window.change = async (id, drop=false) => {
      const settings=await api('/config');
      if(drop) delete settings.config.providers[id]; else settings.config.providers[id].enabled=false;
      return api('/config','PUT',settings);
    };
    window.fetch=async (input,params)=>{
      const path=new URL(String(input),location.href).pathname;
      const post=params?.method==='POST' && /^\\/api\\/sessions(\\/[^/]+\\/(input|run))?$/.test(path);
      if(post && path==='/api/sessions' && trace.blockCreate){trace.blockCreate=false; await change('selected');}
      const res=await native(input,params);
      if(post){trace.posts.push({path,status:res.status,result:await res.clone().json(),body:params.body?JSON.parse(params.body):null});}
      if((path==='/api/events'||path.endsWith('/events')) && res.ok && res.headers.get('content-type')?.includes('text/event-stream')) {
        // Observe the actual two SSE payloads without replacing or delaying the browser's stream.
        void (async()=>{
          const reader=res.clone().body.getReader(), decode=new TextDecoder();let tail='';
          for(;;){const {value,done}=await reader.read();if(done)break;tail+=decode.decode(value,{stream:true});
          const frames=tail.split('\\n\\n');tail=frames.pop();
          for(const frame of frames){const row=frame.split('\\n').find(line=>line.startsWith('data:'));if(!row)continue;
            const event=JSON.parse(row.slice(5));if(path==='/api/events'&&event.type==='session_failed')trace.global.push(event);
            else if(event.type==='operation_failed') trace.local.push(event);
          }}}
        )().catch(()=>{});
      }
      return res;
    };
    window.openFixtureStream = path => fetch(path, { headers });
  })()`);
  const readDraft = () =>
    js(`({
    text: document.querySelector('${surface} .composer-input')?.textContent,
    attachments: Array.from(document.querySelectorAll('${surface} .inline-attachment-token'), el => el.textContent),
  })`);
  const typeAndSend = async (text, attachment = false) => {
    await click(`${surface} .composer-input`);
    await send("Input.insertText", { text });
    if (attachment) {
      await js(`(() => {const data=new DataTransfer();data.items.add(new File(['fixture attachment'],'keep.txt',{type:'text/plain'}));
        document.querySelector('${surface} .composer-input').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));})()`);
      await until(
        `document.querySelector('${surface} .composer')?.textContent.includes('keep.txt')`,
        "attachment staged",
      );
    }
    await until(
      `document.querySelector('${surface} .send-btn:not(:disabled)')?.getBoundingClientRect().width > 0`,
      "send enabled",
    );
    const draft = await readDraft();
    assert.ok(draft.text.includes(text));
    assert.deepEqual(draft.attachments, attachment ? ["keep.txt"] : []);
    await click(`${surface} .send-btn`);
    return draft;
  };
  const dismiss = async () => {
    await click(`${notice} .toast-close`);
    await until(`!document.querySelector('${notice}')`, "notification closes");
  };
  const report = async (phase) => {
    await until(
      `Array.from(document.querySelectorAll('${notice}')).some(el => ${providerCopy}.test(el.textContent) && ${runCopy}.test(el.textContent) === ${phase === "queued"})`,
      "provider failure notification",
    );
    assert.equal(await js(`document.querySelectorAll('${notice}').length`), 1);
    assert.equal(await js("trace.dialogs"), 0, "provider failure is not modal");
    assert.equal(
      await js(`!!document.querySelector('${notice} .toast-actions')`),
      false,
    );
    await writeScreenshot(send, `${phase}-${width}.png`);
  };
  const verifyRefusal = async (draft) => {
    await until(
      `document.querySelector('${surface} .send-btn:not(:disabled)')?.getBoundingClientRect().width > 0`,
      "the original draft is still editable and ready to send",
    );
    assert.equal(
      await js(
        '!!document.querySelector(".pending-message[data-state=failed]")',
      ),
      false,
    );
    assert.deepEqual(await readDraft(), draft);
    await dismiss();
    assert.deepEqual(
      await readDraft(),
      draft,
      "closing the notice does not change the draft",
    );
    assert.equal(
      await js("trace.posts.length"),
      1,
      "closing the notice does not repost",
    );
  };

  await navigate("/new");
  await installTrace();
  await js("trace.blockCreate=true");
  const firstDraft = await typeAndSend(`First submission (${width})`, true);
  await report("create");
  assert.deepEqual(
    await js("trace.posts.map(p=>[p.path,p.status,p.result.error.code])"),
    [["/api/sessions", 404, code]],
  );
  assert.equal(
    await js("trace.posts[0].body.first_input.attachments[0].name"),
    "keep.txt",
  );
  await verifyRefusal(firstDraft);

  await navigate(`/s/${refused}`);
  await installTrace();
  const existingDraft = await typeAndSend(`Refused input (${width})`, true);
  await report("input");
  const rejection = await js(
    `trace.posts.find(p=>p.path==='/api/sessions/${refused}/input')`,
  );
  assert.equal(rejection.status, 409);
  assert.equal(rejection.result.error.code, code);
  assert.equal(rejection.body.attachments[0].name, "keep.txt");
  await verifyRefusal(existingDraft);
  assert.deepEqual((await js(`api('/sessions/${refused}/queue')`)).items, []);

  await navigate(`/s/${held}`);
  await installTrace();
  // Subscribe a passive observer to the actual global and session streams even if the app opened its own before injection.
  await js(`void (async()=>{
    const traceSse=async path=>{const res=await openFixtureStream(path);const reader=res.body.getReader();try {await reader.read();} finally {void reader.cancel();}};
    await Promise.all([traceSse('/api/events'),traceSse('/api/sessions/${held}/events')]);window.auxStreamsReady=true;
  })()`);
  await until("window.auxStreamsReady", "real SSE snapshots arrived");
  await until(
    `api('/sessions/${held}').then(x=>x.status.running)`,
    "synthetic slow turn is held",
  );
  const queuedEntries = () =>
    js(
      `(async()=>{const {status}=await api('/sessions/${held}');return (await api('/sessions/${held}/queue?start='+status.queue_head)).items;})()`,
    );
  const prior = await js("trace.runNotices");
  await typeAndSend(`Queue this message exactly once (${width})`);
  await until(
    `trace.posts.some(p=>p.path==='/api/sessions/${held}/input'&&p.status===202)`,
    "queued receipt accepted",
  );
  const accepted = await js(
    `trace.posts.find(p=>p.path==='/api/sessions/${held}/input').result.entry`,
  );
  assert.deepEqual(await queuedEntries(), [accepted]);
  await js(
    `(async()=>{await change('blocking',true); await api('/sessions/${held}/interrupt','POST',{});})()`,
  );
  await report("queued");
  await until(
    `trace.global.some(x=>x.id==='${held}') && trace.local.some(x=>x.error_code==='${code}')`,
    "both actual failures captured",
  );
  assert.deepEqual(
    await js(`trace.global.find(x=>x.id==='${held}').ending`),
    await js("trace.local[0]"),
  );
  assert.equal(
    await js('!!document.querySelector(".pending-message[data-state=failed]")'),
    false,
  );
  await dismiss();
  assert.equal(await js("trace.runNotices"), prior + 1);
  assert.deepEqual(await queuedEntries(), [accepted]);
  await js(`(async()=>{const current=await api('/sessions/${held}');
    await api('/sessions/${held}','PATCH',{provider:'mock',config:{...current.status.config,model:'test',stream:false}});
  })()`);
  await until(
    '!!document.querySelector(".composer-queue")',
    "accepted message is in queue UI",
  );
  await until(
    `Array.from(document.querySelectorAll('.work-readout')).some(x=>/打开队列即可继续|Open the queue to continue/.test(x.textContent))`,
    "stopped conversation points to the existing queue, not a new message",
  );
  await click(".composer-queue");
  await until(
    '!!document.querySelector(".queue-continue")',
    "explicit queue recovery is available",
  );
  await writeScreenshot(send, `continue-${width}.png`);
  await click(".queue-continue");
  await until(
    `trace.posts.filter(p=>p.path==='/api/sessions/${held}/run'&&p.status===202).length===1`,
    "resume original run once",
  );
  await until(
    `api('/sessions/${held}').then(x=>!x.status.running && x.status.queue_count===0)`,
    "queue drained",
  );
  assert.equal(
    await js(
      `trace.posts.filter(p=>p.path==='/api/sessions/${held}/input').length`,
    ),
    1,
  );
  assert.equal(await js("trace.runNotices"), prior + 1);
  console.log(
    `Production Web ${width}px: typed 404 create, typed 409 input, draft + attachment retention after toast close, 202 durable queue, both SSE payloads and one notice; one /run and no repeated /input.`,
  );
});
