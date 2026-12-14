// Production web proxy integration against an isolated backend fixture.
import assert from 'node:assert/strict';
import { browserSession } from '../frontend/browserFixture.mjs';
const [base, upstream, workspace] = process.argv.slice(2);
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base));
assert(workspace, 'The integration fixture must supply a disposable workspace');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
await browserSession(null, async ({ send, js, exceptions: errors }) => {
const results = [];

async function until(fn, label) {
  for (let i = 0; i < 200; i++) { const result = await fn(); if (result) return result; await delay(50); }
  throw new Error('Timed out: ' + label);
}
async function api(path, method = 'GET', body) {
  const r = await fetch(base + '/api' + path, { method, headers: { 'content-type': 'application/json', 'x-wish-api-contract': '5' }, body: body && JSON.stringify(body) });
  assert(r.ok, `${method} ${path}: ${r.status} ${r.ok ? '' : await r.text()}`);
  return r.status === 204 ? null : r.json();
}
async function navigate(hash) {
  await send('Page.navigate', {url:'about:blank'});await delay(100);
  await send('Page.navigate', {url:base+'/#'+hash});await delay(500);
}
  const settings = await api('/config');
  settings.config.defaults.provider = 'mock'; settings.config.defaults.model = 'test';
  settings.config.providers.mock.models = { test: {} };
  await api('/config', 'PUT', settings);
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  const created = await api('/sessions', 'POST', { provider: 'mock', cwd: workspace, tools: {shell:true}, config: { model: 'test', stream: true, tools: [], run: { tools: 'Serial' } } });
  const sid = created.session.id;
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await navigate('/s/' + sid);
  await api('/sessions/' + sid + '/input', 'POST', { text: 'Render the typography fixture.' });
  await until(() => js(`document.querySelector('.live-text .markdown')?.textContent.includes('END OF STREAM')`), 'complete text while stream remains open');
  const measure = selector => js(`(async()=>{
    await document.fonts.ready;
    const root=document.querySelector(${JSON.stringify(selector)}), top=root.getBoundingClientRect().top;
    return [...root.querySelectorAll('h2,h3,p,li,ol,blockquote,pre,code,table,strong,math')].map(e=>{
      const s=getComputedStyle(e),r=e.getBoundingClientRect();
      return {tag:e.tagName,text:e.textContent,font:s.fontFamily,size:s.fontSize,weight:s.fontWeight,leading:s.lineHeight,marginTop:s.marginTop,marginBottom:s.marginBottom,top:r.top-top,height:r.height,width:r.width};
    });
  })()`);
  const live = [];
  for (const width of [1440,430]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height:1100,deviceScaleFactor:1,mobile:width===430 });
    await delay(300);
    live.push(await measure('.live-text .markdown'));
    assert.equal(await js(`document.querySelectorAll('.live-text .markdown').length`),1,'one streaming document');
    assert.equal(await js(`document.querySelector('.live-text .markdown').textContent.includes('**trailing space **')`),true,'invalid Markdown delimiters remain literal');
    assert.equal(await js(`Number(getComputedStyle(document.querySelector('.live-text strong')).fontWeight)>=600`),true,'bold is styled during streaming');
  }
  await fetch(upstream + '/release');
  await until(() => js(`!document.querySelector('.live-text') && document.querySelector('.entry.assistant .markdown')?.textContent.includes('END OF STREAM')`), 'durable handoff');
  for (const [index,width] of [1440,430].entries()) {
    await send('Emulation.setDeviceMetricsOverride', {width,height:1100,deviceScaleFactor:1,mobile:width===430});
    await delay(300);
    const settled=await measure('.entry.assistant .markdown');
    assert.equal(settled.length,live[index].length,'same parsed blocks');
    for(let n=0;n<settled.length;n++) {
      for(const key of ['tag','text','font','size','weight','leading','marginTop','marginBottom']) assert.equal(settled[n][key],live[index][n][key],`${width}px block ${n} ${key}`);
      for(const key of ['top','height','width']) assert(Math.abs(settled[n][key]-live[index][n][key])<1,`${width}px block ${n} ${key}: live ${live[index][n][key]}, saved ${settled[n][key]}`);
    }
  }
  results.push('Streaming/saved typography and block geometry match on desktop and mobile, including bold, loose lists, references, code and math');
  assert.deepEqual(errors, []);
  console.log(results.join('\n'));
});
