import assert from 'node:assert/strict';
import { browserSession } from '../frontend/browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const [base, watched, paused, idle] = process.argv.slice(2);
assert.equal(new URL(base).hostname, '127.0.0.1');
const row = (id) => `[data-session-id="${id}"]`;
const dot = row(watched) + ' [data-glyph=completed]';
const q = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
const prep = async ({ send }, width, route) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width === 390 });
  await send('Emulation.setTouchEmulationEnabled', { enabled: width === 390 });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    const native=window.fetch.bind(window), target=${JSON.stringify(watched)}, mobile=${width === 390};
    window.trace={acks:[],holdList:false,holdHistory:mobile && !location.search.includes('revisit'),hidden:mobile && !location.search.includes('revisit'),globalConnections:0};
    Object.defineProperty(document,'visibilityState',{get:()=>trace.hidden?'hidden':'visible'});
    Object.defineProperty(document,'hidden',{get:()=>trace.hidden});
    window.setVisible=(visible)=>{trace.hidden=!visible;document.dispatchEvent(new Event('visibilitychange'));};
    window.api=async (path, method='GET', data) => {
      const res=await native('/api'+path,{ method,headers:{'content-type':'application/json'},body:JSON.stringify(data) });
      if(!res.ok) throw Error(method+' '+path+' '+res.status+' '+await res.text());
      return res.status===204?null:res.json();
    };
    window.fetch=async (input,params)=>{
      const path=new URL(String(input),location.href).pathname;
      if(trace.holdHistory && path==='/api/sessions/'+target+'/history') {
        trace.historyStarted=true;
        await new Promise(resolve=>trace.releaseHistory=resolve);
      }
      const res=await native(input,params);
      if(path==='/api/events') trace.globalConnections++;
      if(path.endsWith('/completion-seen')) trace.acks.push({body:JSON.parse(params.body),status:res.status});
      if(path==='/api/conversations' && trace.holdList && res.ok){
        const body=await res.clone().json(), marker=body.items.find(row=>row.session?.id===target)?.status?.unseen_completion;
        if(marker && !trace.old){
          trace.old=marker;
          await new Promise(resolve=>trace.releaseList=resolve);
          trace.oldDelivered=true;
        }
      }
      return res;
    };
  })()` });
  await send('Page.navigate', { url: base + '/#' + route });
};
await browserSession(undefined, async (desktop) => {
  await prep(desktop, 1100, '/sessions/all');
  await desktop.until('!!' + q(dot), 'a newly connected desktop honors existing unread');
  assert.equal(await desktop.js(`!!${q(row(paused)+' [data-glyph=stopped] rect')}`), true);
  assert.equal(await desktop.js(`!!${q(row(idle)+' [data-glyph=idle]')}`), true);
  assert.equal(await desktop.js('trace.acks.length'), 0, 'listing does not acknowledge');
  await writeScreenshot(desktop.send, 'production-desktop-unread.png');
  const first = await desktop.js(`api('/sessions/${watched}').then(value=>value.status.unseen_completion)`);
  await desktop.js(`trace.holdList=true; api('/sessions/${watched}', 'PATCH', {name:'Lunar maps (review)'});`);
  await desktop.until('!!trace.old', 'desktop list request captured its old response before the ACK');
  assert.deepEqual(await desktop.js('trace.old'), first);
  await browserSession(undefined, async (phone) => {
    await prep(phone, 390, '/s/' + watched);
    await phone.until('trace.historyStarted===true', 'the background phone enters the right chat but its history is held');
    assert.equal(await phone.js('trace.acks.length'), 0, 'a hidden chat does not acknowledge');
    assert.equal(await desktop.js('!!' + q(dot)), true);
    await phone.js('setVisible(true)');
    await phone.until('trace.acks.length===1', 'phone ACKs the durable marker on entering');
    assert.deepEqual(await phone.js('trace.acks[0]'), { body: first, status: 204 });
    await desktop.until(`!${q(dot)} && !!${q(row(watched)+' [data-glyph=idle]')}`, 'desktop observes global ACK without waiting for the old list');
    assert.equal(await desktop.js('trace.oldDelivered===true'), false);
    await desktop.js('trace.releaseList()');
    await desktop.until('trace.oldDelivered===true', 'the original stale list result is delivered back to Web');
    await desktop.js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    assert.equal(await desktop.js('!!' + q(dot)), false, 'the same token does not revive unread');
    await writeScreenshot(desktop.send, 'production-desktop-seen.png');
    await phone.js('trace.holdHistory=false; trace.releaseHistory?.();');
    await phone.until('!!document.querySelector(".work-readout[data-activity=completed]")', 'phone footer shows stable checked state without a dot');
    await writeScreenshot(phone.send, 'production-phone-seen.png');
    await phone.js(`location.hash='/sessions/all'`);
    await phone.until('!!' + q(row(watched)), 'phone list visible');
    await desktop.js(`api('/sessions/${watched}/input','POST',{text:'Synthetic next completion'})`);
    await desktop.until('!!' + q(dot), 'a later completed run has an independent mark');
    const second = await desktop.js(`api('/sessions/${watched}').then(value=>value.status.unseen_completion)`);
    assert.ok(second.sequence > first.sequence && second.token !== first.token);
    await desktop.js(`api('/sessions/${watched}/completion-seen','POST',${JSON.stringify(first)})`);
    assert.deepEqual(await desktop.js(`api('/sessions/${watched}').then(value=>value.status.unseen_completion)`), second);
    assert.equal(await phone.js('trace.acks.length'), 1);
    await phone.until('!!' + q(dot), 'phone list gets the next unread without acknowledging');
    await writeScreenshot(phone.send, 'production-phone-unread.png');
    const oldConnections = await desktop.js('trace.globalConnections');
    await desktop.js('setVisible(false)');
    await phone.send('Page.navigate', { url: base + '/?revisit=1#/s/' + watched });
    await phone.until(`location.search.includes('revisit') && trace.acks.length===1`, 'new result has its own ACK');
    assert.deepEqual(await phone.js('trace.acks[0].body'), second);
    await desktop.js('setVisible(true)');
    await desktop.until('trace.globalConnections>' + oldConnections, 'desktop reconnects after being hidden');
    await desktop.until(`!${q(dot)} && !!${q(row(watched)+' [data-glyph=idle]')}`, 'the reconnect snapshot honors the second ACK');
    await phone.js(`api('/sessions/${watched}/input','POST',{text:'Synthetic foreground completion'})`);
    await phone.until('trace.acks.length===2', 'an already-viewed conversation automatically acknowledges the next settlement');
    assert.equal(await phone.js(`!!${q('.work-readout .glyph-unread')}`), false);
  });
  console.log('Production loopback Core + Web: 1100px/390px cross-device ACK, stale list race, hidden tab, reconnect, durable tokens and foreground acknowledgement passed');
});
