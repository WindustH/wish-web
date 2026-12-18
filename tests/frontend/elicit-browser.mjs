import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html=`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1">
<body><div id="app" style="display:flex;width:100vw;height:100dvh"></div><script type="module">
import { createApp,h } from 'vue';
import ElicitPane from '/src/features/sessions/elicit/ElicitPane.vue';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'elicit-test',version:1});
const doc={id:'draft',title:'让收藏重新有用',format:'wish.elicit/1',revision:1,history:[],nodes:[
 {id:'goal',question:'哪一刻最希望看到过去的收藏？',topic:'阅读场景',options:['在通勤路上，想读点东西','在家整理资料，想找回原文','正在写作，想引用一个例子']},
 {id:'source',question:'通常从哪里收藏？',options:['手机分享菜单','电脑浏览器']},
 {id:'offline',parent:'goal',when:'在通勤路上，想读点东西',topic:'离线阅读',question:'地铁里没有信号，你更希望保留什么？',options:['最近收藏的几篇全文','所有标题，等联网再打开']},
 {id:'count',parent:'offline',when:'最近收藏的几篇全文',question:'想留几篇？',options:['三篇','十篇']},
 {id:'home',parent:'goal',when:'在家整理资料，想找回原文',question:'还记得哪些线索？',options:['来源','大意']},
 {id:'other',parent:'goal',when:'uncertain',question:'换个角度，你一般有多久？',options:['几分钟','半小时']}
]};
window.fixture={doc,requests:[],hold:true};
window.fetch=async(url,opts)=>{
 const p=JSON.parse(opts.body);fixture.requests.push(p);
 if(p.action==='list')return Response.json([{...doc,answered:0,total:6}]);
 if(p.action==='decide'){
  if(fixture.hold)await new Promise(resolve=>fixture.resume=resolve);
  if(doc.revision!==p.revision)return Response.json({code:'elicit.conflict'},{status:409});
  for(const d of p.decisions)doc.history.push({revision:++doc.revision,decisions:[d]});
 }
 return Response.json({...doc,supports_multi_select:true})
};
createApp({render:()=>h(ElicitPane,{session:'s',active:true,enabled:true})}).mount('#app');
</script></body></html>`;
await browserFixture(html,async({js,click,send,until})=>{
 const size=width=>send('Emulation.setDeviceMetricsOverride',{width,height:740,deviceScaleFactor:1,mobile:true});
 const contains=t=>until(`document.querySelector('.elicit-pane').innerText.includes('${t}')`,t);

 const option=i=>click(`.option:nth-child(${i})`);
 await size(390);await contains('让收藏');await click('.file');await contains('哪一刻');
 assert.ok(await js(`document.querySelector('.question .options + .unsure')?.innerText.trim()==='不确定' && document.querySelectorAll('.question [data-kind]').length===1 && !/无所谓|都不像/.test(document.querySelector('.question').innerText) && document.querySelector('footer .more').innerText.trim()==='补充问题'`));
 assert.ok(await js(`!document.querySelector('.question .hint')`));
 assert.equal(await js(`document.querySelector('.elicit-pane nav')`),null);
 await click('.next');await contains('通常从哪里');assert.ok(await js(`document.querySelector('.next').disabled`));
 await click('.previous');await contains('哪一刻');assert.equal(await js(`fixture.requests.filter(p=>p.action==='decide').length`),0);
 const positions=()=>js(`['.previous','.next','.more'].map(s=>{const {x,y,width,height}=document.querySelector(s).getBoundingClientRect();return [x,y,width,height]})`);
 for(const width of [320,390,540]){
  await size(width);const before=await positions();await click('.multi');
  assert.deepEqual(await positions(),before,'toggling multi-select keeps the action bar fixed');
  assert.ok(await js(`!document.querySelector('.more').disabled && document.querySelector('.more').getBoundingClientRect().right<=innerWidth`));
  await click('.multi');
  await click('.next');await contains('通常从哪里');assert.deepEqual(await positions(),before,'different question height');
  await click('.previous');await contains('哪一刻');
  assert.ok(await js(`(()=>{const body=document.querySelector('.ask'),footer=document.querySelector('footer');
    const title=document.querySelector('.question h3');fixture.original=title.textContent;title.textContent=fixture.original.repeat(60);
    body.scrollTop=body.scrollHeight;
    return body.scrollTop>0 && Math.abs(footer.getBoundingClientRect().bottom-innerHeight)<1 && document.querySelector('.unsure').getBoundingClientRect().bottom<=footer.getBoundingClientRect().top;})()`),'long prompt scrolls independently and last options stay reachable');
  assert.deepEqual(await positions(),before,'scrolling did not move controls');
  await js(`document.querySelector('.question h3').textContent=fixture.original;document.querySelector('.ask').scrollTop=0`);
 }
 const setNote=value=>js(`(()=>{const q=document.querySelector('.note-field textarea');q.value=${JSON.stringify(value)};q.dispatchEvent(new Event('input',{bubbles:true}))})()`);
 const note=()=>js(`document.querySelector('.note-field textarea').value`);
 await size(390);await setNote('地铁上也想读');await click('.multi');await option(2);await option(1);await option(3);await option(3);
 assert.equal(await js(`fixture.requests.filter(p=>p.action==='decide').length`),0);
 await until(`['.previous','.next'].map(s=>getComputedStyle(document.querySelector(s)).backgroundColor).every((v,i,a)=>v===a[0])`,'same navigation surface in multi-select');
 await writeScreenshot(send,'multi.png');await click('.next');await contains('地铁里');assert.ok(await js(`!document.querySelector('.trail') && !document.querySelector('.question').innerText.includes('离线阅读')`));await writeScreenshot(send,'offline.png');
 const multi=()=>js(`document.querySelector('.multi').getAttribute('aria-pressed')==='true'`);
 assert.ok(await multi(),'mode stays on for the next question');
 assert.equal(await js(`document.querySelectorAll('.option[aria-pressed=true]').length`),0,'fresh question has no checks');
 assert.equal(await note(),'');await option(1);await contains('地铁里');await click('.next');await contains('想留几篇');
 assert.equal(await js('fixture.doc.history.length'),0,'children render before network acknowledgment');
 await click('[data-kind=uncertain]');await contains('还记得');assert.ok(await multi(),'special answer keeps multi-select');await option(1);await click('.next');await contains('通常从哪里');
 await js('fixture.hold=false;fixture.resume()');await until('fixture.doc.revision===5','serialized writes');
 assert.equal(await js('fixture.doc.history[0].decisions[0].answer.note'),'地铁上也想读');
 assert.deepEqual(await js('fixture.doc.history[0].decisions[0].answer.selected'),['在通勤路上，想读点东西','在家整理资料，想找回原文']);
 for(const q of ['还记得','想留几篇','地铁里','哪一刻']){await click('.previous');await contains(q)}
 assert.equal(await js(`document.querySelectorAll('.option[aria-pressed=true]').length`),2);
 await click('.next');await contains('地铁里');assert.equal(await js('fixture.doc.revision'),5);
 await click('.next');await contains('想留几篇');assert.equal(await js('fixture.doc.revision'),5);
 await click('.previous');await click('.previous');await option(1);await click('.next');await contains('通常从哪里');
 await click('.previous');await contains('还记得');await click('.previous');await contains('哪一刻');
 assert.ok(await multi());await option(1);await click('[data-kind=uncertain]');await contains('换个角度');
 await until(`fixture.doc.history.at(-1).decisions[0].answer.kind==='uncertain'`,'exclusive special');
 await click('.previous');assert.ok(await multi());await click('.next');await contains('换个角度');
 await click('.multi');assert.equal(await multi(),false);await click('.previous');assert.equal(await multi(),false,'explicit off survives back');
 assert.ok(await js(`!document.querySelector('.question-tools .icon-only')`));
 assert.equal(await note(),'地铁上也想读');await click('.next');await contains('换个角度');
 await setNote('只想听播客');await click('.previous');assert.equal(await note(),'地铁上也想读');await click('.next');assert.equal(await note(),'只想听播客');
 await click('.next');await contains('通常从哪里');await until(`fixture.doc.history.at(-1).decisions[0].answer.kind==='custom'`,'standalone note');
 await size(320);await click('.previous');await contains('换个角度');assert.equal(await note(),'只想听播客');
 assert.ok(await js(`document.querySelector('.elicit-pane').scrollWidth<=innerWidth`));
 assert.equal(await js(`fixture.requests.filter(p=>p.action==='more').length`),0);
 assert.equal(await multi(),false);await click('.multi');await option(1);await option(2);
 const count=await js(`fixture.requests.filter(p=>p.action==='decide').length`);
 const beforeRequest=await positions();await click('footer .more');await until(`fixture.requests.some(p=>p.action==='more')`,'manual follow-up');
 await until(`document.querySelector('.more').innerText.includes('已请求')`,'refill sent');
 assert.deepEqual(await positions(),beforeRequest,'request status preserves button bounds');
 assert.equal(await js(`fixture.requests.filter(p=>p.action==='decide').length`),count,'refill does not submit a draft');
 assert.equal(await js(`document.querySelectorAll('.option[aria-pressed=true]').length`),2,'refill keeps draft');
 await click('.bar button');await until(`!!document.querySelector('.file')`,'files');await click('.file');await contains('通常从哪里');
 assert.ok(await multi(),'reopening the same file retains multi-select');
 await click('.multi');await option(1);await contains('这条路径已走完');
 await click('.previous');assert.equal(await multi(),false,'single tap resumes after turning off');
 console.log('Elicit: single pane, multi-select, both paths, deselect, special answers, per-question notes and manual expansion passed.');
});
