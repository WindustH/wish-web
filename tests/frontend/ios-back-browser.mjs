import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

// Use the real hash router and WebKit's desktop-mode iPad identity. A committed
// swipe delivers a history traversal; a cancelled one delivers no touch command.
const html = `<div id="app"></div><script type="module">
import {effectScope, ref} from 'vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {backLayers} from '/src/ui/backLayers.ts';
import {useMobileBackNavigation} from '/src/features/shell/useMobileBackNavigation.ts';
import {backFromNewChat} from '/src/features/shell/sessionNavigation.ts';
import {isIosTraversal, returnToPage} from '/src/features/shell/iosNavigation.ts';
Object.defineProperties(navigator,{platform:{value:'MacIntel'},maxTouchPoints:{value:5}});
registerBrowserPlatform({namespace:'ios-back',version:1});
const {router}=await import('/src/router.ts');
const mobile=ref(true), visits=[], pops=[], closed=[];
const layers=backLayers();
const nav=effectScope().run(()=>useMobileBackNavigation(router,mobile,()=>'/s/a'));
await router.push('/sessions');
router.afterEach((to,from,failure)=>{if(!failure)visits.push([to.fullPath,isIosTraversal(to)])});
// Capture even local traversals by observing the actual history APIs.
const forward=history.forward.bind(history);
history.forward=()=>{pops.push('forward');forward()};
function open(id){const release=layers.add(()=>{closed.push(id); release()});return release}
window.fixture={router,nav,mobile,visits,closed,pops,open,newBack:()=>backFromNewChat(router),
  closeSettings:()=>returnToPage(router,'/s/a')};
</script>`;
await browserFixture(html, async ({js,until})=>{
  const go = path=>js(`fixture.router.push('${path}')`);
  const step = async (target, action='history.back()')=>{
    await js(`fixture.visits.length=0;${action}`);
    await until('fixture.visits.length>0', `returned to ${target}`);
    assert.deepEqual(await js('fixture.visits'),[[target,true]]);
    assert.equal(await js('!!history.state.__wishBackLayer || fixture.nav.exitRequested.value'),false);
  };
  const initial=await js('history.length');
  await go('/sessions/all');
  assert.equal(await js(`Promise.race([fixture.router.push('/s/a').then(()=>true),
    new Promise(resolve=>setTimeout(()=>resolve(false),0))])`),true,'cold chat visit commits within the tap task');
  await js('fixture.mobile.value=false');await js('fixture.mobile.value=true');
  assert.equal(await js('history.length'),initial+2,'one entry per visit even across rotation');
  assert.deepEqual(await js('fixture.visits'),[['/sessions/all',false],['/s/a',false]]);
  await js(`fixture.open('sheet');fixture.open('picker');history.back()`);
  await until('fixture.closed.length===1 && !!history.state.__wishBackLayer','outer layer remains');
  assert.deepEqual(await js('fixture.pops.splice(0)'),['forward'],'outer layer retains its original boundary');
  await js('history.back()');
  await until('fixture.closed.length===2 && !history.state.__wishBackLayer','sheet closed');
  assert.deepEqual(await js('fixture.closed'),['picker','sheet']);
  await js(`fixture.open('menu')`);
  await go('/settings');await go('/settings?section=tools');
  await step('/settings');await step('/s/a','fixture.closeSettings()');
  await step('/sessions/all');await step('/sessions');
  assert.deepEqual(await js('fixture.pops'),[],'no forward bounce');
  await step('/sessions/all','history.forward()');
  await go('/new');await step('/sessions/all','fixture.newBack()');await step('/sessions');
});
