import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const html = String.raw`<!doctype html><html data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h} from 'vue';
import Cover from '/src/domain/media/LibraryDocumentThumbnail.vue';
import Thumbnail from '/src/domain/media/LibraryThumbnail.vue';
import Icon from '/src/ui/components/Icon.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
import '/src/styles/codeHighlight.css';
const markdown='# 理解 Transformer\n\n## 从输入到注意力\n\n每个词元先经过嵌入层，再加入位置编码。\n\n- Query：当前要查找的内容\n- Key：用于匹配的线索\n- Value：最终聚合的信息\n\n> 注意力让不同位置的信息相互关联。';
const code='# '+ 'long_code_line_'.repeat(10)+'\ndef attention(query, key, value):\n    """Scaled dot-product attention."""\n    scale = query.shape[-1] ** 0.5\n    scores = query @ key.T / scale\n    weights = softmax(scores)\n    return weights @ value\n';
const plain='Project notes\n\nRead the documentation first.\nKeep the original file unchanged.\nLibrary names are display labels.\n';
const texts=[markdown,code,plain];
window.requests=[];
window.fetch=async(url,init={})=>{requests.push({url:String(url),range:new Headers(init.headers).get('range')});return new Response(texts[Number(String(url).at(-1))],{headers:{'Content-Type':'text/plain'}})};
createApp({render:()=>h('main',{},[
 h('h1','Library'),
 h('section',{class:'covers'},[
  h('article',{id:'bookmark'},[h(Cover,{text:markdown+'\n\n![never fetch](https://invalid.test/image.png)\n\n[External link](https://invalid.test)',bookmark:true}),h('p','注意力机制笔记'),h('small','片段书签')]),
  ...['README.md','attention.py','notes.txt'].map((name,index)=>h('article',{id:'file'+index},[h(Thumbnail,{session:'fixture',blob:{id:String(index),name,mime_type:'text/plain',byte_count:1000,modified_at:1}}),h('p',name),h('small','文本文件')]))
 ]),
 h('section',{class:'icons'},['question','chat','new-session','queue'].map(name=>h('div',[h(Icon,{name,size:32}),h('small',name)])))
])}).mount('#app');window.fixture={};
</script><style>
body{overflow:auto}main{width:100%;max-width:860px;margin:0 auto;padding:28px}h1{font-size:24px;margin-bottom:28px}.covers{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}article{min-width:0}article p{margin:10px 0 4px;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}small{font-size:12px;color:var(--fg-muted)}.icons{display:flex;justify-content:space-between;gap:20px;margin-top:50px;padding:30px;border-radius:16px;background:var(--bg-raised)}.icons div{display:grid;justify-items:center;gap:16px}@media(max-width:599px){main{padding:20px}.covers{grid-template-columns:repeat(2,minmax(0,1fr));gap:24px 16px}.icons{padding:20px 12px;gap:12px}.icons small{font-size:10px}}
</style></body></html>`;

await browserFixture(html, async ({js,until,send,exceptions}) => {
  await until('document.querySelectorAll(".library-document-thumbnail").length===4','all text covers loaded');
  assert.equal(await js('document.querySelector("#file0 h1").textContent'),'理解 Transformer','Markdown preserves its document hierarchy');
  assert.ok(await js('!!document.querySelector("#file1 .hljs-keyword")'),'code is highlighted');
  assert.ok(await js('getComputedStyle(document.querySelector("#file1 .hljs-keyword")).color !== getComputedStyle(document.querySelector("#file1 code")).color'),'highlighting uses the code palette');
  assert.match(await js('document.querySelector("#file2 pre").textContent'),/Project notes/,'plain text is readable');
  assert.equal(await js('document.querySelectorAll("#bookmark img,#bookmark [href],#bookmark button").length'),0,'thumbnail has no external media or interactive content');
  assert.equal(await js('requests.length'),3,'only the three local text prefixes are fetched');
  assert.ok(await js('requests.every(r=>r.range==="bytes=0-8191")'),'text requests use bounded ranges');
  for (const [width,theme] of [[1100,'dark'],[390,'dark'],[390,'light'],[1100,'light']]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width<600});
    await js(`document.documentElement.dataset.theme=${JSON.stringify(theme)}`);
    await until(`document.documentElement.clientWidth===${width}`,'viewport resized');
    assert.ok(await js('document.documentElement.scrollWidth<=innerWidth'),'covers do not widen the page');
    assert.ok(await js(`(()=>{
      const page=document.querySelector('#file1 .document-page'),pre=page.querySelector('pre');
      const sheet=page.getBoundingClientRect(),ink=pre.getBoundingClientRect();
      return pre.scrollWidth>pre.clientWidth && getComputedStyle(pre).overflowX==='clip' &&
        ink.left-sheet.left>=9 && sheet.right-ink.right>=9 && Math.abs(ink.left-sheet.left-(sheet.right-ink.right))<1 &&
        getComputedStyle(document.querySelector('#bookmark .document-markdown')).overflowX==='clip';
    })()`),'long lines are clipped inside equal paper margins');
    await writeScreenshot(send, `library-documents-${theme}-${width}.png`);
  }
  assert.deepEqual(exceptions,[]);
});
console.log('Library Markdown, code, text and bookmark covers passed');
