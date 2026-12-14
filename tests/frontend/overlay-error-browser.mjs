import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

const html = `<!doctype html><html><body><div id="app"></div><script type="module">
import { createApp, h } from 'vue';
import { TooltipProvider } from 'reka-ui';
import ErrorDialogHost from '/src/ui/components/ErrorDialogHost.vue';
import ImageSidebar from '/src/domain/media/ImageSidebar.vue';
import { showError } from '/src/ui/errorDialog.ts';
import { showSidebarImage } from '/src/ui/imageSidebar.ts';
import { registerBrowserPlatform } from '/src/platform/browser/index.ts';
import { bus } from '/src/core/bus.ts';
import { installConnectionLifecycle } from '/src/features/connection/connectionLifecycle.ts';
import { useToasts, dismissAllToasts, dismissToast } from '/src/ui/toast.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'layer-errors',version:1});
Object.defineProperty(document,'hidden',{get:()=>true}); // No transport or session lookup.
const link=installConnectionLifecycle();
createApp({render:()=>h(TooltipProvider,{},()=>[h(ImageSidebar),h(ErrorDialogHost)])}).mount('#app');
window.fixture={image:()=>showSidebarImage('data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>'),'picture'), error:()=>showError({title:'Fixture error',message:'Local fixture'}), denied:()=>bus.emit('connection.denied'), items:useToasts(), dismissToast, dismissAllToasts, link};
</script></body></html>`;

await browserFixture(html, async ({ js, until, send }) => {
  await js('fixture.image()');
  await until('!!document.querySelector("#image-sidebar")', 'image viewer is mounted');
  await js('fixture.error()');
  await until('!!document.querySelector(".error-dialog")', 'error over an open viewer');
  const topmost = await js(`(()=>{const el=document.querySelector('.error-dialog');const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()`);
  assert.equal(topmost, true, 'the error can receive pointer input');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
  await until('!document.querySelector(".error-dialog")', 'Escape closes the upper error dialog');
  assert.equal(await js('!!document.querySelector("#image-sidebar")'), true);
  assert.equal(await js('fixture.denied();fixture.denied();fixture.items.value.length'), 1);
  assert.equal(await js('fixture.dismissAllToasts();fixture.denied();fixture.items.value.length'), 1);
  assert.equal(await js('fixture.dismissToast(fixture.items.value[0].id,true);fixture.denied();fixture.items.value.length'), 1);
  assert.equal(await js('fixture.link.dispose();fixture.items.value.length'), 0);
});
