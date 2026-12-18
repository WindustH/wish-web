import assert from 'node:assert/strict';
import { writeScreenshot } from '../artifacts.mjs';
import { browserFixture } from './browserFixture.mjs';
const html = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="app"></div>
<script>window.__BUILD_ID__='fixture'</script><script type="module">
import { createApp,h,ref } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { use } from '/src/platform/index.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import DirectoryPicker from '/src/ui/components/DirectoryPicker.vue';
import WorkingDirectoryField from '/src/domain/settings/WorkingDirectoryField.vue';
import { i18n } from '/src/core/i18n/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({namespace:'workdir',version:1});i18n.setLocale('zh');
use('clipboard',{writeText:async text=>window.copied=text});
const original=window.fetch, paths=[], cwd=ref('/project');
window.fetch=async(input,init)=>{
 const url=new URL(String(input),location.href);
 if(!url.pathname.startsWith('/api/'))return original(input,init);
 if(url.pathname!='/api/directories') throw Error(url.pathname);
 const path=url.searchParams.get('path');paths.push(path);
 return Response.json({path:path==='~'?'/home':path,parent:null,directories:[]});
};
const mobile=ref(false);
const binding=()=>({modelValue:cwd.value,'onUpdate:modelValue':path=>cwd.value=path});
createApp({render:()=>h(TooltipProvider,{},()=>h('div',{style:'padding:16px;max-width:410px'},[
  h(DirectoryPicker,{...binding(),allowAuto:true}),h('div',{class:mobile.value?'mobile-settings-list':'set-card'},[h(WorkingDirectoryField,{...binding(),mobileRow:mobile.value})]),
  h(DirectoryPicker,{modelValue:'/skills',title:'Skills'})
]))}).mount('#app');window.fixture={paths,cwd,mobile};
</script>`;
await browserFixture(html, async ({ js, send, until, click }) => {
  for (const width of [1100, 360]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 900 });
    await js(`fixture.mobile.value=${width<900};fixture.cwd.value='/project';document.querySelector('.cwd-trigger').click()`);
    await until("document.querySelector('.directory-auto')", 'auto action');
    assert.deepEqual(await js(`(()=>{
      const b = document.querySelector('.directory-auto');
      return [b.textContent.trim(), b.getAttribute('aria-pressed'), +getComputedStyle(b).fontWeight >= 700];
    })()`), ['AUTO', 'false', true]);
    assert.ok(
      await js(
        `(()=>{const r=document.querySelector('.directory-auto').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()`,
      ),
    );
    await js("document.querySelector('.directory-auto').click()");
    await until("!document.querySelector('.directory-picker') && fixture.cwd.value==='auto'", 'select Auto');
    assert.equal(await js("document.querySelector('.cwd-trigger span').textContent"), '自动分配');
    assert.equal(await js("document.querySelector('.workdir-field small').textContent"), '自动分配');
    assert.equal(await js("document.querySelectorAll('.workdir-field input,.workdir-field button').length"),0);
    assert.equal(await js("!!document.querySelector('.workdir-copy')"), false);
    await writeScreenshot(send, `workdir-${width}.png`);
    await js("document.querySelector('.workdir-field').click()");
    await until("document.querySelector('.directory-footer .primary:enabled')", 'manual selection');
    assert.equal(await js(`document.querySelector('.directory-auto').getAttribute('aria-pressed')`),'true');
    assert.equal(await js('fixture.paths.at(-1)'), '~');
    await js("document.querySelector('.directory-footer .primary').click()");
    await until("!document.querySelector('.directory-picker') && fixture.cwd.value==='/home'", 'manual directory');
    assert.equal(await js("document.querySelector('.workdir-field small').textContent"), '/home');
    await js(`document.querySelector('.workdir-field').click()`);
    await until(`document.querySelector('.directory-footer .primary:enabled')`, 'open current directory');
    await js(`(()=>{const input=document.querySelector('.directory-path input');input.value='/tmp/manual';input.dispatchEvent(new Event('input',{bubbles:true}));input.form.requestSubmit()})()`);
    await until(`fixture.paths.at(-1)==='/tmp/manual' && document.querySelector('.directory-footer .primary:enabled')`, 'typed path resolves');
    await js("document.querySelector('.directory-footer .primary').click()");
    await until("!document.querySelector('.directory-picker') && fixture.cwd.value==='/tmp/manual'", 'typed directory saved');
    const path = '/home/me/.local/share/wish/workspaces/长路径 with spaces/396e05f8-f415-4492-84de-18036ec611ee';
    await js(`fixture.cwd.value=${JSON.stringify(path)};window.copied=null`);
    await until(`document.querySelector('.workdir-field small').title===${JSON.stringify(path)}`, 'long directory rendered');
    await click('.workdir-copy');
    await until(`window.copied===${JSON.stringify(path)}`, 'copies the full untruncated path');
    assert.equal(await js("!!document.querySelector('.directory-picker')"), false);
    assert.equal(await js(`(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      const path=rect('.workdir-field small'),copy=rect('.workdir-copy'),arrow=rect('.workdir-field .icon');
      return path.right<=copy.left && copy.right<=arrow.left && arrow.right<=innerWidth;
    })()`), true);
    await writeScreenshot(send, `workdir-copy-${width}.png`);
    await js(`document.querySelector('.workdir-field').click()`);
    await until(`document.querySelector('.directory-auto')?.textContent.trim()==='AUTO'`,'return to automatic');
    await js(`document.querySelector('.directory-auto').click()`);
    await until("!document.querySelector('.directory-picker') && fixture.cwd.value==='auto'",'automatic restored');
    await js(`document.querySelectorAll('.cwd-trigger')[1].click()`);
    await until("document.querySelector('.directory-picker')", 'skills picker');
    assert.equal(await js("!!document.querySelector('.directory-auto')"), false);
    await js("document.querySelector('.directory-footer .primary').click()");
    await until("!document.querySelector('.directory-picker')", 'close skills');
  }
  console.log('Passed Auto and manual switching, home fallback and non-workdir isolation on phone and desktop.');
});
