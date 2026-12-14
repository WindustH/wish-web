import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = `<!doctype html><html lang="zh"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp, h, ref} from 'vue';
import {TooltipProvider} from 'reka-ui';
import {fileMentionKey} from '/src/domain/references/useFileMention.ts';
import ActivityDialogs from '/src/features/sessions/ActivityDialogs.vue';
import ToolSettingsDialog from '/src/domain/settings/ToolSettingsDialog.vue';
import ToolSwitchRows from '/src/domain/settings/ToolSwitchRows.vue';
import CommandPanel from '/src/ui/components/CommandPanel.vue';
import Modal from '/src/ui/components/Modal.vue';
import {i18n} from '/src/core/i18n/index.ts';
import '/src/styles/tokens.css'; import '/src/styles/base.css'; import '/src/styles/components.css';
import '/src/styles/features.css'; import '/src/domain/settings/settings.css';
i18n.setLocale('zh');
const view = ref('files'), count = ref(3), close = () => view.value = '';
const files = [{name:'设计说明.pdf', page:4}, {name:'Modal.vue', line:32}, {name:'交互演示.mp4', time:75}];
const chips = [];
function surface() {
  const title = '内置工具';
  if (view.value === 'files') {
    const mentions = Array.from({length:count.value}, (_, i) => ({key:String(i), mention:{id:String(i), ...files[i%3]}}));
    return h(ActivityDialogs, {chips, session:'fixture', request:{requestId:1, chipKey:'files', mentions}, onDismiss:close});
  }
  if (view.value === 'tools') return h(ToolSettingsDialog, {open:true, title, onClose:close}, () =>
    h(ToolSwitchRows, {shortLabels:true, modelValue:{shell:true, task_delivery:'command', browser:true, browser_delivery:'tool'}}));
  if (view.value === 'command') return h(CommandPanel, {title, onClose:close}, () => h('input'));
  if (view.value) return h(Modal, {open:true, title, compact:true, contentClass:view.value, onClose:close}, () => h('p', '选择工具'));
}
createApp({render:() => h(TooltipProvider, {}, surface)}).provide(fileMentionKey, async()=>{}).mount('#app');
window.fixture = {view, count};
</script></body></html>`;

await browserFixture(html, async ({js, until, send, click}) => {
  const settled = selector => until(`(() => {
    const el=document.querySelector('${selector}');
    return !!el && !el.getAnimations().length;
  })()`, `${selector} settles`);
  const show = async (view, selector) => {
    await js(`fixture.view.value='${view}'`);
    await settled(selector);
  };
  const resize = width => send('Emulation.setDeviceMetricsOverride', {width, height:800, deviceScaleFactor:1, mobile:width<900});
  await settled('.modal-head');
  await settled('.modal-card');
  for (const theme of ['light', 'dark']) {
    await js(`document.documentElement.dataset.theme='${theme}'`);
    await writeScreenshot(send, `files-${theme}.png`);
  }
  const size = await js(`(() => {
    const head=document.querySelector('.modal-head'), body=document.querySelector('.modal-body');
    const button=head.querySelector('button'), title=head.querySelector('h2');
    return {height:head.offsetHeight, border:getComputedStyle(head).borderBottomWidth,
      inset:getComputedStyle(body).paddingTop, aligned:title.getBoundingClientRect().left === body.firstElementChild.getBoundingClientRect().left,
      button:button.offsetWidth, heading:getComputedStyle(title).fontSize};
  })()`);
  assert.ok(size.height <= 46 && size.aligned && size.inset === '0px' && size.border === '0px', JSON.stringify(size));
  assert.equal(size.button, 32);
  assert.equal(size.heading, '15px');
  await resize(390);
  await settled('.modal-sheet');
  await writeScreenshot(send, 'files-phone.png');
  assert.equal(await js('document.querySelector(".modal-head button").offsetWidth'), 36);
  await js('fixture.count.value=40');
  await until('document.querySelectorAll(".blob-mention-card").length===40', 'long list');
  assert.ok(await js(`(() => {
    const body=document.querySelector('.modal-body'), head=document.querySelector('.modal-head');
    const y=head.getBoundingClientRect().top;
    body.scrollTop=body.scrollHeight;
    return body.scrollTop>0 && y===head.getBoundingClientRect().top && y>0 && body.getBoundingClientRect().bottom<=innerHeight;
  })()`), 'sheet scrolls without losing the close control');
  await click('.modal-head button');
  await until('fixture.view.value===""', 'sheet closes');
  await resize(1100);
  await js('document.documentElement.dataset.theme="light"');
  await show('tools', '.tool-settings-dialog');
  await writeScreenshot(send, 'tools.png');
  assert.equal(await js('getComputedStyle(document.querySelector(".modal-foot")).borderTopWidth'), '0px');
  await click('.modal-foot button');
  await until('fixture.view.value===""', 'footer still closes the window');
  await show('prompt', '.prompt');
  assert.ok(await js('!!document.querySelector(".modal-flow-title") && !document.querySelector(".modal-head")'), 'short prompts have no toolbar');
  const palette = async (view, selector) => {
    await show(view, selector);
    return js(`(() => {
      const el=document.querySelector('${selector}'), {x,y,width}=el.getBoundingClientRect();
      return {x,y,width,radius:getComputedStyle(el).borderRadius};
    })()`);
  };
  for (const width of [1100, 390]) {
    await resize(width);
    const command = await palette('command', '.command-panel');
    assert.deepEqual(await palette('launcher', '.launcher'), command, 'same palette position across result types');
    assert.ok(command.y > 0 && command.y <= 96 && command.width <= width - 24);
  }
  // WebView resizes the entire layout for the IME; some browsers resize and
  // pan only the visual viewport. Compare against the top of the *visible* area.
  for (const [view,selector] of [['command','.command-panel'],['launcher','.launcher']]) {
    await show(view,selector);
    const top = await js(`document.querySelector('${selector}').getBoundingClientRect().top`);
    for (const height of [650,430,320,510,800]) {
      await send('Emulation.setDeviceMetricsOverride',{width:390,height,deviceScaleFactor:1,mobile:true});
      const box=await js(`document.querySelector('${selector}').getBoundingClientRect().toJSON()`);
      assert.equal(box.top,top,`${view} stays anchored at ${height}px`);
      assert.ok(box.bottom<=height,`${view} fits above the keyboard`);
    }
    await js(`document.documentElement.style.setProperty('--viewport-top','64px');document.documentElement.style.setProperty('--viewport-height','390px')`);
    assert.equal(await js(`document.querySelector('${selector}').getBoundingClientRect().top-64`),top,`${view} follows viewport pan`);
    await js(`document.documentElement.style.removeProperty('--viewport-top');document.documentElement.style.removeProperty('--viewport-height')`);
  }
  console.log('Window heading, toolbar, scrollable sheet, footer, short prompt and palettes passed', size);
});
