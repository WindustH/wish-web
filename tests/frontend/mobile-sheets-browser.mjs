import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html=String.raw`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import Detail from '/src/features/sessions/entries/ProcessDetail.vue';
import Modal from '/src/ui/components/Modal.vue';
import IslandSidebar from '/src/ui/components/IslandSidebar.vue';
import AnimatedDetails from '/src/ui/components/AnimatedDetails.vue';
import ShortcutSettings from '/src/features/settings/ShortcutSettings.vue';
import SignOutDialog from '/src/features/connection/SignOutDialog.vue';
import NewFolderDialog from '/src/features/sessions/NewFolderDialog.vue';
import {useIsMobile} from '/src/ui/composables/useMedia.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/domain/settings/settings.css';
registerBrowserPlatform({namespace:'mobile-sheets',version:1});
const detail=ref(false),panel=ref(false),page=ref(false),settings=ref(false),confirm=ref(false),folder=ref(false);
const step={kind:'block',block:{type:'tool_call',name:'shell',arguments:{command:Array.from({length:80},(_,i)=>'echo command '+i).join('\n')}}};
createApp({setup(){const mobile=useIsMobile();return()=>h(TooltipProvider,{},()=>h('main',{style:'display:flex;height:100dvh'},[
 h(AnimatedDetails,{id:'animated'},()=>[h('summary','Expand'),h('p',{style:'height:100px'},'Details')]),
 detail.value?h(Detail,{step,onClose:()=>detail.value=false}):null,
 h(IslandSidebar,{title:'Library',open:panel.value,overlay:mobile.value,onClose:()=>panel.value=false,onBack:()=>panel.value=false},{default:()=>h('div',{style:'overflow:auto;height:100%'},[h('div',{id:'pan-image',style:'touch-action:none;height:80px'},'Image'),h('div',{id:'code-scroll',style:'overflow:auto;width:200px'},h('pre',{style:'width:2000px'},'code')),h('div',{id:'drag-file',draggable:true},'Draggable file'),h('div',{id:'editable-empty',contenteditable:''},h('span','Edit text')),h('div',{id:'editable-plain',contenteditable:'plaintext-only'},'Edit plain text'),...Array.from({length:100},(_,i)=>h('p','File '+i))])}),
 h(Modal,{open:page.value,title:'Full page',page:true,onClose:()=>page.value=false},()=>h('input',{value:'Form'})),
 h(SignOutDialog,{open:confirm.value,onClose:()=>confirm.value=false}),
 folder.value?h(NewFolderDialog,{parent:null,onClose:()=>folder.value=false}):null,
 settings.value?h('div',{class:'native-settings',style:'width:100%;overflow:auto;padding:16px'},[h(ShortcutSettings)]):null
]))}}).mount('#app');
window.fixture={detail,panel,page,settings,confirm,folder};
</script></body></html>`;

await browserFixture(html,async({js,until,send,click})=>{
  const resize=width=>send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<900});
  await until('!!document.querySelector("#animated summary")','animated details mounts');
  await js('document.querySelector("#animated summary").click();document.querySelector("#animated").getAnimations()[0].cancel()');
  await until('document.querySelector("#animated").open&&document.querySelector("#animated").style.overflow===""','external animation cancellation settles expanded state');
  await js('document.querySelector("#animated summary").click();document.querySelector("#animated").getAnimations()[0].pause()');
  await until('!document.querySelector("#animated").open&&document.querySelector("#animated").style.overflow===""','deadline settles an animation whose finish event never arrives');
  await resize(390);
  await js('fixture.detail.value=true');
  await until('!!document.querySelector(".process-detail.modal-sheet")','tool detail uses shared sheet');
  await until(`(()=>{const r=document.querySelector('.process-detail').getBoundingClientRect();return Math.abs(r.bottom-844)<2&&Math.abs(r.width-390)<2})()`,'tool sheet finishes entering');
  await writeScreenshot(send,'tool-sheet.png');
  const geometry=selector=>js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,top:r.top,width:r.width,animation:getComputedStyle(e).animationName}})()`);
  let box=await geometry('.process-detail');
  assert.ok(Math.abs(box.bottom-844)<2&&Math.abs(box.width-390)<2&&box.top>140,'sheet is full width, bottom aligned and bounded');
  assert.equal(box.animation,'sheet-in');
  await js(`document.querySelector('.process-detail .modal-body').scrollTop=150`);
  assert.ok(await js('document.querySelector(".process-detail .modal-body").scrollTop>0'),'long commands scroll inside the card');
  await resize(1200);
  await until('!document.querySelector(".process-detail").classList.contains("modal-sheet")','desktop returns to centered card');
  await new Promise(r=>setTimeout(r,350));
  box=await geometry('.process-detail');
  assert.ok(box.left>100&&box.right<1200&&box.width<=761,'desktop detail retains bounded width');
  await js('fixture.detail.value=false');
  await resize(390);
  await js('fixture.panel.value=true');
  await until('!!document.querySelector(".island-sheet")','mobile sidebar is a sheet');
  await until(`(()=>{const r=document.querySelector('.island-sheet').getBoundingClientRect();return Math.abs(r.bottom-844)<2&&Math.abs(r.width-390)<2})()`,'panel finishes entering');
  await writeScreenshot(send,'sidebar-sheet.png');
  box=await geometry('.island-sheet');
  assert.ok(Math.abs(box.bottom-844)<2&&box.top>60&&Math.abs(box.width-390)<2,'mobile panel leaves backdrop above: '+JSON.stringify(box));
  assert.equal(box.animation,'sheet-in');
  assert.ok(await js('document.querySelector(".island-heading").getBoundingClientRect().height<=44'),'mobile heading leaves more height for content');
  await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  const pullHandle=async(dy,cancel=false)=>{
    const point=await js(`(()=>{const r=document.querySelector('.island-sheet-handle').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,id:1}]});
    for(let step=1;step<=4;step++)await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x,y:point.y+dy*step/4,id:1}]});
    await send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
  };
  const compactHeight=await js('document.querySelector(".island-body").clientHeight');
  await pullHandle(-55);
  await until(`document.querySelector('.island-sheet-handle').getAttribute('aria-expanded')==='true'&&document.querySelector('.island-sheet').getBoundingClientRect().top<10`,'pulling the handle up expands the sheet without a stray click collapsing it');
  assert.ok(await js('document.querySelector(".island-body").clientHeight')>compactHeight+40,'expanded height is allocated to reading content');
  await writeScreenshot(send,'sidebar-sheet-expanded.png');
  await pullHandle(65);
  await until(`document.querySelector('.island-sheet-handle').getAttribute('aria-expanded')==='false'&&document.querySelector('.island-sheet').getBoundingClientRect().top>60`,'pulling the expanded handle down returns to compact height');
  assert.ok(await js('fixture.panel.value'),'collapsing the sheet keeps it open');
  await pullHandle(-35,true);
  await until(`document.querySelector('.island-sheet').getBoundingClientRect().top>60`,'cancelling a resize restores its previous height');
  await click('.island-sheet-handle');
  await until(`document.querySelector('.island-sheet').getBoundingClientRect().top<10`,'tapping the handle also expands');
  await send('Emulation.setDeviceMetricsOverride',{width:768,height:390,deviceScaleFactor:1,mobile:true});
  await until(`(()=>{const b=document.querySelector('.island-sheet').getBoundingClientRect();return b.top>=7&&b.top<=10&&Math.abs(b.bottom-390)<2})()`,'expanded sheet adapts to landscape height');
  await resize(390);
  await js(`document.documentElement.style.setProperty('--viewport-height','510px');document.documentElement.style.setProperty('--viewport-bottom','334px')`);
  await until(`(()=>{const b=document.querySelector('.island-sheet').getBoundingClientRect();return b.top>=7&&b.top<=10&&Math.abs(b.bottom-510)<2})()`,'expanded sheet stays inside the visible area with a software keyboard');
  await js(`document.documentElement.style.removeProperty('--viewport-height');document.documentElement.style.removeProperty('--viewport-bottom')`);
  await until(`(()=>{const b=document.querySelector('.island-sheet').getBoundingClientRect();return b.top<10&&Math.abs(b.bottom-844)<2})()`,'expanded sheet grows back after keyboard dismissal');
  await js(`document.querySelector('.island-sheet-handle').focus();document.querySelector('.island-sheet-handle').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}))`);
  await until(`document.querySelector('.island-sheet').getBoundingClientRect().top>60`,'keyboard users can collapse the handle');
  const handlePoint=await js(`(()=>{const r=document.querySelector('.island-sheet-handle').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...handlePoint,id:1}]});
  await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:handlePoint.x,y:handlePoint.y-35,id:1}]});
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:handlePoint.x,y:handlePoint.y-35,id:1},{x:handlePoint.x+30,y:handlePoint.y-35,id:2}]});
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await until(`document.querySelector('.island-sheet').getBoundingClientRect().top>60&&document.querySelector('.island-sheet-handle').getAttribute('aria-expanded')==='false'`,'second pointer cancels handle expansion');
  await pullHandle(160);
  await until('!fixture.panel.value','pulling the compact handle farther down dismisses the panel');
  await js('fixture.panel.value=true');
  await until(`document.querySelector('.island-sheet')?.getBoundingClientRect().top>60&&document.querySelector('.island-sheet')?.getBoundingClientRect().bottom<845`,'reopened panel has no stale drag height or displacement');
  for (const [selector,dx,dy] of [['#pan-image',0,350],['#code-scroll pre',90,6],['#drag-file',0,350],['#editable-empty span',0,350],['#editable-plain',0,350],['.island-heading',100,5]]) {
    const cancelled=await js(`(()=>{const el=document.querySelector('${selector}');const fire=(type,x,y,end=false)=>{const t=new Touch({identifier:1,target:el,clientX:100+x,clientY:300+y});const event=new TouchEvent(type,{bubbles:true,cancelable:true,touches:end?[]:[t],changedTouches:[t]});el.dispatchEvent(event);return event.defaultPrevented};fire('touchstart',0,0);const blocked=fire('touchmove',${dx},${dy});fire('touchend',${dx},${dy},true);return blocked;})()`);
    assert.equal(cancelled,false,selector+' keeps its gesture');
    assert.ok(await js('fixture.panel.value'),'inner gesture must not dismiss the sheet');
    assert.equal(await js('document.querySelector("#session-sidebar").style.translate'),'');
  }
  await js(`(()=>{const el=document.querySelector('.island-heading');const t=(id,y)=>new Touch({identifier:id,target:el,clientX:100,clientY:y});const fire=(type,touches)=>el.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches,changedTouches:touches}));fire('touchstart',[t(1,200)]);fire('touchmove',[t(1,240)]);fire('touchstart',[t(1,240),t(2,245)]);fire('touchend',[]);})()`);
  await until('document.querySelector("#session-sidebar").style.translate===""','adding a second finger cancels a partial sheet drag');
  assert.ok(await js('fixture.panel.value'),'multi-touch never dismisses the sheet');
  await click('.island-close');
  await until('!document.querySelector("#session-sidebar")','close control dismisses panel');
  await js('fixture.panel.value=true');
  await until('!!document.querySelector("#session-sidebar")','panel can reopen');
  await new Promise(r=>setTimeout(r,350));
  await js(`(()=>{const el=document.querySelector('.island-heading');const y=el.getBoundingClientRect().top+10;const fire=(type,dy,end=false)=>{const touch=new Touch({identifier:1,target:el,clientX:100,clientY:y+dy});el.dispatchEvent(new TouchEvent(type,{bubbles:true,cancelable:true,touches:end?[]:[touch],changedTouches:[touch]}));};fire('touchstart',0);fire('touchmove',350);fire('touchend',350,true);})()`);
  await until('!fixture.panel.value','downward pull closes panel');
  await js('fixture.panel.value=true');
  await until('!!document.querySelector("#session-sidebar")','reopen after dragging');
  await new Promise(r=>setTimeout(r,350));
  assert.equal(await js('document.querySelector("#session-sidebar").style.translate'),'','drag displacement does not persist');
  for (const kind of ['confirm','folder']) {
    await js(`fixture.${kind}.value=true`);
    await until('!!document.querySelector(".modal-card[data-state=open]")',kind+' prompt opens over panel');
    await js('Promise.all(document.querySelector(".modal-card").getAnimations().map(a=>a.finished.catch(()=>{})))');
    assert.equal(await js('document.querySelector(".modal-card").classList.contains("modal-sheet")'),false,kind+' uses a centered dialog');
    box=await geometry('.modal-card');
    assert.ok(box.left>0&&box.right<390&&Math.abs((box.top+box.bottom)/2-422)<2,kind+' stays centered with margins: '+JSON.stringify(box));
    await writeScreenshot(send,kind+'-dialog.png');
    await click('.modal-card .modal-actions .btn.ghost');
    await until('!document.querySelector(".modal-card")',kind+' cancels');
    assert.ok(await js('!!document.querySelector(".island-sheet")'),'dismissing '+kind+' leaves the content sheet open');
  }
  await js('fixture.panel.value=false;fixture.page.value=true');
  await until('!!document.querySelector(".modal-page")','explicit page form stays a page');
  assert.equal(await js('document.querySelector(".modal-page").classList.contains("modal-sheet")'),false);
  await js('fixture.page.value=false;fixture.settings.value=true');
  await until('!!document.querySelector(".shortcut-settings")','shortcut settings mounts');
  await until(`[...document.querySelectorAll('.modal-card,.island-sidebar')].every(e=>!e.getClientRects().length)`,'overlays finish closing before settings interaction');
  for(const width of [320,390,768]){
    await resize(width);
    await until('document.documentElement.clientWidth==='+width,'viewport width updates');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth+1'),'settings does not overflow at '+width);
    assert.ok(await js(`(() => {
      const rows = [...document.querySelectorAll('.shortcut-row')].filter(row=>row.checkVisibility());
      return rows.length && rows.every(row=>row.getBoundingClientRect().height >= 44 && row.scrollWidth <= row.clientWidth + 1);
    })()`), 'shortcut controls fit and provide touch-sized rows');
    if(width===390) await writeScreenshot(send,'shortcut-settings.png');
  }
  console.log('Mobile dialogs: centered confirmation and quick input, tool details and sidebar sheets, nested dismissal, desktop resize, scrolling, explicit pages and shortcut layout passed');
});
