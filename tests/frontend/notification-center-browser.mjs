import assert from 'node:assert/strict';
import { writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,withDirectives} from 'vue';
import {createMemoryHistory,createRouter} from 'vue-router';
import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {applyTokens} from '/src/ui/applyTokens.ts';
import {i18n} from '/src/core/i18n/index.ts';
import {saveApiFile,savePackage} from '/src/ui/download.ts';
import {setBaseUrl,absUrl} from '/src/core/api/client.ts';
import {vNotificationPull} from '/src/ui/notificationPull.ts';
import ToastHost from '/src/ui/components/ToastHost.vue';
import HelpDialog from '/src/features/shell/HelpDialog.vue';
import {helpOpen} from '/src/features/shell/help.ts';
import AppMenu from '/src/features/shell/AppMenu.vue';
import {toast,recordNotice,recent,ongoing,unread,notificationsOpen} from '/src/ui/toast.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
applyTokens();registerBrowserPlatform({namespace:'notifications',version:1});i18n.setLocale('zh');
const router=createRouter({history:createMemoryHistory(),routes:[{name:'chat',path:'/s/:id',component:{render:()=>null}}]});
await router.push('/s/home');
createApp({render:()=>h(TooltipProvider,{},()=>[
  helpOpen.value?h(HelpDialog,{onClose:()=>helpOpen.value=false}):null,
  withDirectives(h('header',{style:'display:flex;align-items:center;justify-content:space-between;padding:6px 12px;height:56px'},['Wish',h(AppMenu,{placement:'header'})]),[[vNotificationPull]]),h(ToastHost)])}).use(router).mount('#app');
let controller;
const saved=[];
HTMLAnchorElement.prototype.click=function(){saved.push(this.download)};
function start(encoded=false) {
  window.fetch=async()=>new Response(new ReadableStream({start(c){controller=c}}),{headers:{'content-type':'video/mp4','content-length':'33554432',...(encoded?{'content-encoding':'gzip'}:{})}});
  return saveApiFile(absUrl('/file'), '雪山与湖泊 · 旅行短片.mp4');
}
window.fixture={start,saved,toast,recordNotice,unread,recent,ongoing,notificationsOpen,router,setBaseUrl,
  chunk:n=>controller.enqueue(new Uint8Array(n)), end:()=>controller.close(), fail:()=>controller.error(new Error('interrupted')),
  native(){window.__TAURI_INTERNALS__={};window.wishPackageDownload={postMessage:s=>window.post=JSON.parse(s)};return savePackage('http://127.0.0.1:8888/grant','导出.zip')},
  report(msg){window.wishPackageDownload.onmessage({data:JSON.stringify({id:post.id,...msg})})}};
</script></body></html>`;

await browserFixture(html, async ({ js, until, send, click }) => {
  const size = (width) =>
    send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: width < 900 });
  const slide = async (x, y, dx, dy) => {
    const touch = (type, n) =>
      send('Input.dispatchTouchEvent', {
        type,
        touchPoints: n == null ? [] : [{ x: x + n * dx, y: y + n * dy, id: 1 }],
      });
    await touch('touchStart', 0);
    for (let i = 1; i <= 5; i++) {
      await new Promise((r) => setTimeout(r, 25));
      await touch('touchMove', i / 5);
    }
    await touch('touchEnd');
  };
  const settle = () => js(`new Promise(resolve=>setTimeout(resolve,300))`);
  const visible = `document.querySelector('.notice-shade[data-state=open]')`;
  const percent = `document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')`;
  await size(390);
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  await js(`window.saving=fixture.start();fixture.chunk(12*1024*1024);void 0`);
  await until(`${percent}==='37'`, 'live progress');
  assert.match(await js('document.querySelector(".toast-copy").textContent'), /12.0 MiB \/ 32.0 MiB/);
  await settle();
  await writeScreenshot(send, 'banner.png');
  await slide(150, 45, 165, 1);
  await until('!document.querySelector(".toast")', 'swipe hides banner');
  assert.equal(await js('fixture.ongoing.value.length'), 1);
  await js(`fixture.recordNotice({text:'「文献整理」的工作已完成',sessionId:'done',tone:'success'});
    fixture.recordNotice({text:'「行程规划」在等你回答',detail:'你更想去湖边，还是去看雪山？',sessionId:'question',icon:'question'});`);
  assert.equal(await js('fixture.unread.value'), 2);
  await slide(120, 290, 0, 120);
  assert.equal(await js('fixture.notificationsOpen.value'), false);
  await slide(115, 28, 2, 130);
  await until(`!!${visible}`, 'pull on app header opens shade');
  assert.equal(await js('fixture.unread.value'), 0);
  await js('fixture.chunk(8*1024*1024)');
  await until(`${percent}==='62'`, 'the same ongoing download is updated after opening');
  await settle();
  await writeScreenshot(send, 'shade-390.png');
  await slide(
    155,
    await js(`document.querySelector('.shade-group .toast:not(.has-progress)').getBoundingClientRect().top + 30`),
    155,
    0,
  );
  await until('fixture.recent.value.length===1', 'swipe removes one recent item');
  await size(1100);
  await settle();
  await writeScreenshot(send, 'shade-1100.png');
  await click('.notice-shade .modal-head-actions button:first-child');
  assert.deepEqual(await js('[fixture.recent.value.length,fixture.ongoing.value.length]'), [0, 1]);
  await js('fixture.chunk(12*1024*1024);fixture.end();saving');
  assert.deepEqual(
    await js('[fixture.saved.length,fixture.ongoing.value.length,fixture.recent.value.length]'),
    [1, 0, 1],
  );
  await js(`window.saving=fixture.start(true);fixture.chunk(1024);void 0`);
  await until(
    `document.querySelector('.has-progress small')?.textContent.includes('1.0 KiB')`,
    'compressed body reports decoded bytes',
  );
  assert.equal(await js(percent), null);
  await js('fixture.fail();saving');
  assert.deepEqual(await js('[fixture.saved.length,fixture.ongoing.value.length,fixture.recent.value[0].tone]'), [
    1,
    0,
    'error',
  ]);
  await js(`fixture.toast('另一个会话有消息',{sessionId:'other'})`);
  assert.equal(
    await js(`document.querySelector('.shade-group a.toast-main').closest('.toast').querySelector('.toast-actions')`),
    null,
  );
  await click('.shade-group a.toast-main');
  await until(
    `!document.querySelector('.notice-shade') && fixture.router.currentRoute.value.path==='/s/other'`,
    'open the matching session',
  );
  assert.deepEqual(
    await js('fixture.recent.value.map(n=>n.sessionId??null)'),
    [null, null],
    'only the opened item is consumed',
  );
  await js(`fixture.toast('会话结束',{sessionId:'banner'});void 0`);
  await until(`!!document.querySelector('.toast-region a.toast-main')`, 'linked banner');
  assert.equal(await js('fixture.unread.value'), 1);
  await settle();
  await writeScreenshot(send, 'session-banner.png');
  await click('.toast-region a.toast-main');
  await until(
    `fixture.router.currentRoute.value.path==='/s/banner' && fixture.unread.value===0`,
    'banner opens and consumes its unread notification',
  );
  assert.equal(await js('fixture.recent.value.length'), 2);
  await settle();
  await size(390);
  await js(`fixture.recordNotice({text:'previous',tone:'warning'})`);
  await click('.app-menu-button');
  await until(
    `document.querySelector('.app-menu-notifications .icon-badge')?.textContent==='1'`,
    'menu shows unread count',
  );
  await settle();
  const icons = await js(
    `Array.from(document.querySelectorAll('.app-menu .menu-item svg'),icon=>{const box=icon.getBoundingClientRect();return [box.x+box.width/2,box.width,box.height]})`,
  );
  assert.equal(icons.length, 7);
  assert.ok(
    icons.every(([center, w, h]) => center === icons[0][0] && w === 16 && h === 16),
    'bell and menu icons share a centerline and size',
  );
  await js(`Array.from(document.querySelectorAll('.app-menu .menu-item')).find(el=>el.textContent.includes('帮助')).click()`);
  await until(`!!document.querySelector('.help-dialog.modal-page') && !document.querySelector('.app-menu')`, 'phone menu opens help as a page');
  await settle();
  assert.equal(await js(`document.activeElement.matches('input')`),false,'phone help does not summon the keyboard');
  assert.ok(await js(`(()=>{
    const list=document.querySelector('.help-results'), dialog=list.closest('.help-dialog');
    return list.scrollHeight>list.clientHeight && Math.abs(list.getBoundingClientRect().right-dialog.getBoundingClientRect().right)<=1;
  })()`),'help scrollport reaches the right edge');
  await writeScreenshot(send, 'mobile-help.png');
  await click('.help-dialog .modal-head > button');
  await until(`!document.querySelector('.help-dialog')`, 'back closes help');
  await click('.app-menu-button');
  await until(`!!document.querySelector('.app-menu-notifications')`, 'app menu reopens');
  await size(1100);
  await js(`for(let i=1;i<12;i++)fixture.recordNotice({text:'item '+i})`);
  await until(`document.querySelector('.app-menu-notifications .icon-badge')?.textContent==='12'`, 'two unread digits');
  assert.ok(
    await js(
      `(()=>{const badge=document.querySelector('.app-menu-notifications .icon-badge');return badge.scrollHeight<=badge.clientHeight+1 && badge.clientWidth>badge.clientHeight;})()`,
    ),
    'two digits stay on one line',
  );
  await writeScreenshot(send, 'menu.png');
  await click('.app-menu-notifications');
  await until(`!!${visible} && !document.querySelector('.app-menu')`, 'app menu opens the same history');
  await settle();
  assert.ok(
    await js(
      `(()=>{const r=document.querySelector('.notice-shade').getBoundingClientRect();return Math.abs(r.x+r.width/2-innerWidth/2)<1 && Math.abs(r.y+r.height/2-innerHeight/2)<1})()`,
    ),
    'desktop notifications use centered modal positioning',
  );
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await until(`!document.querySelector('.notice-shade')`, 'Escape closes the shade');
  await js(`window.saving=fixture.native();fixture.report({progress:true,received:100,total:400})`);
  await until(`${percent}==='25'`, 'native byte counts');
  await js(`fixture.report({id:'stale',progress:true,received:400,total:400})`);
  assert.equal(await js(percent), '25');
  await js(`fixture.report({location:'Downloads/导出.zip'});saving`);
  assert.equal(await js('fixture.recent.value[0].detail'), 'Downloads/导出.zip');
  await js('window.saving=fixture.native();fixture.setBaseUrl("/next");fixture.report({location:"old.zip"});saving');
  assert.deepEqual(
    await js('[fixture.recent.value.length,fixture.ongoing.value.length,fixture.unread.value]'),
    [0, 0, 0],
  );
  console.log(
    'Notification shade, streaming Web/Android transfers, gestures, dismissal, jumps and scope isolation passed',
  );
});
