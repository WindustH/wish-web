import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

// Desktop device emulation has no iOS software keyboard. Replay WebKit's independent
// visual-viewport resize/pan, late focusout updates and leftover document scroll
// against the real app CSS, editor sizing and portalled modal components.
import { keyboard as html } from './compatFixtures.mjs';

await browserFixture(html, async ({ js, until, send }) => {
  await send('Emulation.setDeviceMetricsOverride', { width:390,height:844,deviceScaleFactor:1,mobile:true });
  await send('Emulation.setTouchEmulationEnabled', {enabled:true});
  const flush = () => js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  const bounds = () => js(`(()=>{const app=document.querySelector('#app').getBoundingClientRect(),footer=document.querySelector('footer').getBoundingClientRect();return {top:app.top,height:app.height,bottom:footer.bottom}})()`);
  await js('fixture.viewport(844);document.querySelector("#messages").scrollTop=140');await flush();
  assert.deepEqual(await bounds(),{top:0,height:844,bottom:844});
  assert.equal(await js('document.scrollingElement.scrollHeight<=document.documentElement.clientHeight'),true,'the page is not a second scroll container');

  await js('document.querySelector("#editor").focus();fixture.viewport(440,80)');await flush();
  assert.deepEqual(await bounds(),{top:80,height:440,bottom:520},'app and composer fit the keyboard viewport, including Safari pan');
  assert.equal(await js('document.querySelector("#messages").scrollTop'),140,'keyboard opening preserves the history position');
  await js('fixture.text.value=Array(30).fill("A long message").join("\\n")');await flush();
  const editor = await js('({height:document.querySelector("#editor").offsetHeight,max:440*fixture.ratio})');
  assert.ok(editor.height<=editor.max+1,'multiline composer shrinks to the visible viewport');

  await js('fixture.modal.value=true');await until('!!document.querySelector("#modal-field")','form modal');
  await js('document.querySelector("#modal-field").focus()');await flush();
  assert.equal(await js(`(()=>{const r=document.querySelector('.modal-card').getBoundingClientRect();return r.top>=80&&r.bottom<=520})()`),true,'portalled input dialog stays above the keyboard too');
  const calls = await js('fixture.scrollCalls()');
  await js('fixture.residual(50);fixture.viewport(440,80)');await flush();
  assert.equal(await js('fixture.scrollCalls()'),calls,'switching fields does not fight keyboard panning');

  // No resize event: the delayed focusout checks must notice the final viewport.
  await js('document.activeElement.blur();fixture.modal.value=false;setTimeout(()=>fixture.viewport(844,80,false),200)');
  await until('document.querySelector("#app").getBoundingClientRect().height===844&&scrollY===0','late keyboard dismissal restores page and document origin');
  assert.deepEqual(await bounds(),{top:0,height:844,bottom:844},'stale offsetTop cannot leave the page raised after dismissal');
  assert.equal(await js('document.querySelector("#messages").scrollTop'),140,'restoring the page does not reset the conversation scroll');
  await js('document.querySelector("#messages").scrollTop+=100');
  assert.equal(await js('document.querySelector("#messages").scrollTop'),240,'message scrolling still works');

  // The system keyboard can be dismissed while the editor keeps focus.
  await js('document.querySelector("#editor").focus();fixture.viewport(400,120)');await flush();
  await js('fixture.residual(70);fixture.viewport(844,120)');await flush();
  assert.deepEqual(await bounds(),{top:0,height:844,bottom:844});
  assert.equal(await js('scrollY'),0);
  assert.equal(await js('document.activeElement.id'),'editor','restoration never forcibly blurs the editor');

  await send('Emulation.setDeviceMetricsOverride',{width:844,height:390,deviceScaleFactor:1,mobile:true});
  await js('fixture.viewport(220,20)');await flush();
  assert.deepEqual(await bounds(),{top:20,height:220,bottom:240},'orientation changes use the current viewport');
  await js('document.activeElement.blur();fixture.viewport(390)');await flush();
  assert.deepEqual(await bounds(),{top:0,height:390,bottom:390});
  await js('fixture.residual(35);fixture.viewport(195,60,true,2)');await flush();
  assert.equal(await js('scrollY'),35,'pinch zoom pan is not mistaken for leftover keyboard scroll');
  assert.equal((await bounds()).height,390,'pinch zoom does not reflow the app');
  await js('fixture.viewport(390)');await flush();
  assert.equal(await js('scrollY'),0);
  // iPadOS sometimes announces rotation while scale and viewport height still
  // describe the old orientation. The final metrics need not signal another resize.
  await js('fixture.viewport(390,0,false,1.25);window.dispatchEvent(new Event("orientationchange"))');
  await send('Emulation.setDeviceMetricsOverride',{width:820,height:1180,deviceScaleFactor:1,mobile:true});
  await flush();
  assert.deepEqual(await bounds(),{top:0,height:1180,bottom:1180},'no stale landscape height during rotation');
  await js('fixture.viewport(1180,0,false)');
  await until(`document.documentElement.style.getPropertyValue('--viewport-height')==='1180px'`,'late scale recovery without another event');
  await send('Emulation.setDeviceMetricsOverride',{width:1180,height:820,deviceScaleFactor:1,mobile:true});
  await js(`fixture.viewport(820);window.dispatchEvent(new Event('orientationchange'))`);await flush();
  assert.deepEqual(await bounds(),{top:0,height:820,bottom:820},'tablet landscape after round trip');
  await js('fixture.stop();fixture.viewport(200)');await flush();
  assert.equal(await js('document.documentElement.style.getPropertyValue("--viewport-height")'),'','teardown removes viewport state and pending listeners');
  console.log('Keyboard viewport: resize/pan, editor/dialog bounds, delayed dismissal, focused dismissal, inner scroll, rotation and zoom passed');
});
