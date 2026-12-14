import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const html = `<div id="app"></div><script type="module">
import {createApp,ref,h} from 'vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';
import ThinkingViewport from '/src/features/sessions/ThinkingViewport.vue';
const text=ref('Initial thought'),tool=ref(null);window.testThinking={text,tool};window.fixture=true;
createApp({setup:()=>()=>h(ThinkingViewport,{text:text.value,tool:tool.value})}).mount('#app');
</script>`;
await browserFixture(html, async ({ send, js, exceptions }) => {
  for(const width of [1280,390]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    await js(`(()=>{const e=document.querySelector('.live-reasoning');e.scrollTop=e.scrollHeight;e.dispatchEvent(new Event('scroll'))})()`);
    await js(`testThinking.tool.value=null;testThinking.text.value=Array.from({length:80},(_,i)=>'Thought '+i).join('\\n')`);await delay(100);
    const box=await js(`(()=>{const e=document.querySelector('.live-reasoning');return {height:e.clientHeight,total:e.scrollHeight,top:e.scrollTop}})()`);
    assert(box.height<=240&&box.total>box.height&&box.top>0,JSON.stringify(box));
    await js(`document.querySelector('.live-reasoning').scrollTop=0`);await delay(80);
    await js(`testThinking.text.value+='\\nMore thinking'`);await delay(80);
    assert.equal(await js(`document.querySelector('.live-reasoning').scrollTop`),0,'manual history position retained');
    await js(`testThinking.tool.value='Shell'`);await delay(100);
    assert(await js(`document.querySelector('.thinking-tool').textContent.includes('Shell')`));
    assert(await js(`document.querySelector('.thinking-fold').getBoundingClientRect().height>0`),'hint precedes collapse');
    await delay(900);
    assert.equal(await js(`document.querySelector('.thinking-fold').getBoundingClientRect().height`),0,'collapsed frees space');
    await js(`document.querySelector('.thinking-tool').click()`);await delay(300);
    assert(await js(`document.querySelector('.thinking-fold').getBoundingClientRect().height>0`),'can reopen');
    await js(`testThinking.tool.value=null;testThinking.text.value+='\\nNext thought'`);await delay(300);
    assert.equal(await js(`!!document.querySelector('.thinking-tool')`),false);
  }
  assert.deepEqual(exceptions,[]);
  console.log('PASS: desktop/mobile bounded thinking, auto-follow, manual scroll, tool hint, animated collapse and reopen');
});
