import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = String.raw`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref,provide} from 'vue';
import ReplyText from '/src/domain/chat/ReplyText.vue';import Markdown from '/src/ui/components/Markdown.vue';
import {replyContextKey} from '/src/domain/references/context.ts';import {markdownSourceRanges} from '/src/ui/markdownSelection.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/math.css';
const cases=[
 {id:'scripts',text:'Energy $E=mc^2$ and $x_i$ stay on the same line.'},
 {id:'fraction',text:'Compare $\\frac{a_1^2}{b_2}+\\sqrt{x}$ with **ordinary** text.'},
 {id:'gaps',text:'First fragment; unquoted middle; last $x_i^2$.',parts:['First fragment','last $x_i^2$','First fragment']},
 {id:'wrapped',plain:true,text:'A long plain-text reference wraps onto separate lines without merging their underlines. '.repeat(3)},
];
const revision=ref(0),size=ref(20);window.jumps=[];
createApp({setup(){provide(replyContextKey,{session:ref('s'),revision,links:async source=>{
 const seq=Number(source.split('_')[1]),item=cases[seq];
 return[{input:10+seq,reply:20+seq,references:(item.parts??[item.text]).map((text,index)=>({id:item.id+index,session:'s',source,label:'Quoted text',seq,block:0,start:item.text.indexOf(text),end:item.text.indexOf(text)+text.length,text}))}];
},preview:async()=> 'The reply',jump:seq=>jumps.push(seq)});
return()=>h('main',{style:{fontSize:size.value+'px'}},cases.map((item,seq)=>h('section',{id:item.id},[
 h(ReplyText,{seq,block:0,text:item.text,plain:item.plain},()=>item.plain?h('span',{'data-reply-plain':''},item.text):h(Markdown,{text:item.text}))
])));}}).mount('#app');window.fixture={cases,revision,size,markdownSourceRanges};
</script><style>main{width:min(760px,calc(100% - 48px));margin:24px;overflow:auto}section{margin-bottom:32px}.reply-text{line-height:1.8}#wrapped{white-space:pre-wrap}</style></body></html>`;

await browserFixture(html,async({js,until,send,exceptions})=>{
  await until('document.querySelectorAll("#scripts .reply-underlines i").length>0','backlinks appear');
  await js('document.fonts.ready');
  const lineRects = id => js(`([...document.querySelectorAll('#${id} .reply-underlines i')].map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width}}))`);
  for (const id of ['scripts','fraction']) {
    await until(`document.querySelectorAll('#${id} .reply-underlines i').length===1`,'one baseline for '+id);
    const [line]=await lineRects(id);
    const content=await js(`(()=>{const host=document.querySelector('#${id} .reply-text'),item=fixture.cases.find(v=>v.id==='${id}');return fixture.markdownSourceRanges(host,0,item.text.length).flatMap(range=>[...range.getClientRects()]).filter(r=>r.width&&r.height).reduce((box,r)=>({left:Math.min(box.left,r.left),right:Math.max(box.right,r.right),bottom:Math.max(box.bottom,r.bottom)}),{left:Infinity,right:0,bottom:0})})()`);
    assert.ok(line.y>=content.bottom+1.9, `${id} has breathing room beneath even the lowest script`);
    assert.ok(Math.abs(line.x-content.left)<1 && Math.abs(line.x+line.width-content.right)<1, `${id} covers the phrase once`);
  }
  const gaps=await lineRects('gaps');
  assert.equal(gaps.length,2,'overlapping quotations are deduplicated; unquoted gap remains clear');
  assert.equal(gaps[0].y,gaps[1].y,'separate quoted intervals on the same row share a baseline');
  assert.ok(gaps[1].x-gaps[0].x-gaps[0].width>30,'unquoted words are not bridged');
  const target=await js(`(()=>{const r=document.querySelector('#scripts msup mn').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...target});
  await until('document.querySelector(".reply-preview")?.textContent.includes("The reply")','script still activates its reply preview');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...target});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...target});
  assert.deepEqual(await js('jumps'),[20],'script hit area remains exact');
  const [underline]=await lineRects('scripts');
  const point={x:underline.x+20,y:underline.y+1};
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  await until('document.querySelector(".reply-preview")?.textContent.includes("The reply")','offset underline is still interactive');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
  assert.deepEqual(await js('jumps'),[20,20],'clicking the underline itself jumps to the reply');
  await writeScreenshot(send,'reply-underlines-desktop.png');
  for(const width of [390,320]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:true});
    await js('fixture.size.value=22');
    await until(`document.querySelector('#scripts .reply-text').getBoundingClientRect().width<=${width-48}`,'responsive text width');
    await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const plain=await lineRects('wrapped');
    const expected=await js(`(()=>{const r=document.createRange();r.selectNodeContents(document.querySelector('#wrapped [data-reply-plain]'));return new Set([...r.getClientRects()].filter(b=>b.width&&b.height).map(b=>b.top)).size})()`);
    assert.equal(plain.length,expected,'each wrapped text line has exactly one underline');
    const scripts=await lineRects('scripts');
    assert.ok(scripts.length>1,'narrow layout wraps the quoted sentence');
    assert.ok(scripts.slice(1).every((line,index)=>line.y-scripts[index].y>15),'superscripts do not create extra stacked underlines');
    await writeScreenshot(send,`reply-underlines-${width}.png`);
  }
  assert.deepEqual(exceptions,[]);
});
console.log('Reply underlines: scripts, fractions, mixed fonts, disjoint/overlapping quotes, wrapping and hit targets passed');
