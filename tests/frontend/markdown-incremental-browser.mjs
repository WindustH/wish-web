import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';

// Compare every streamed prefix with a fresh, whole-document parse, including
// exact source mappings. A visually correct HTML result alone is insufficient.
const cases = [
  'start\n\n1. one\n\n2. two\n\n3. three\n\nend',
  'start\n\n1) one\n\n2) two\n\nend',
  'start\n\n- one\n\n- two\n\nend',
  'start\n\n\\[a\n\nb\n\nc\\]\n\nend',
  '开头 **（强调）** 与 &amp;。\n\n# 标题\n\n正文 `code` 和 [链接](https://example.com)。\n\n结尾',
  'start\n\nA paragraph\nsetext heading\n---\n\nend',
  'start\n\n- first\n\n  continuation\n  - nested\n\n- second\n\nend',
  'start\n\n> quote\n>\n> - item\n>   continuation\nlazy continuation\n\nend',
  'start\n\n    code\n\n    more code\n\nend',
  'start\n\n| a | b |\n| --- | --- |\n| x\\|y | **bold** |\n| more | $x^2$ |\n\nend',
  'start\n\n```ts\nconst x = 1;\n\nnot a new paragraph\n```\n\nnext\n\n~~~md\n**raw**\n~~~\n\nend',
  'start\n\n$$\nx^2 + y^2\n\n=z^2\n$$\n\ninline $a^2$ and \\(b\\)\n\n\\[c + d\\]\n\nend',
  'start\n\n```math\nx^2\n```\n\nend',
  '[forward][ref]\n\nsecond\n\n[ref]: https://example.com\n  "title"\n\nend',
  'start\n\n[ref]: https://a.test\n\n[ref]\n\n[ref]: https://b.test\n\nend',
  '[forward]\n\nsecond\n\n> [forward]: https://example.com\n\nend',
  '[multi\nline]\n\nsecond\n\n[multi\nline]: https://example.com\n\nend',
  'start\n\nSmart "quotes", (c) ... -- and <br> break\n\nhttps://example.com\n\nend',
  'first\r\n\r\n**bold** &amp;\r\n\r\nthird\r\n\r\nend',
  'first\r\r**bold**\r\rthird\r\rend',
  'start\n\n<iframe src="javascript:alert(1)">\n\n[x](javascript:alert(1))\n\nend',
  'start\n\n[文件]($WISH_BLOB_DIR/a.md)\n\n![image](https://example.com/a.png)\n\nend',
  'start\n\n- list\n\n      code\n\n  > quote\n\n      more\n\nend',
  'start\n\nA\n\n---\n\nB\n\n***\n\nC',
  'start\n\ntext with unmatched ` then\n\nmore ` text\n\nend',
  'start\n\n- item\n\n<!-- comment -->\n\n- item\n\nend',
];
const html = `<!doctype html><html><body><div id="app"></div><script type="module">
import {createApp,h,ref,nextTick} from 'vue';
import {createMarkdownBlocks} from '/src/ui/markdown.ts';
import Markdown from '/src/ui/components/Markdown.vue';
import {markdownSelection} from '/src/ui/markdownSelection.ts';
const content=ref(''), streaming=ref(true);
createApp({render:()=>h(Markdown,{text:content.value,streaming:streaming.value})}).mount('#app');
window.update=async(text,live=true)=>{content.value=text;streaming.value=live;await nextTick()};
window.extract=selector=>{
 const r=document.createRange();r.selectNodeContents(document.querySelector(selector));
 return markdownSelection(r,document.querySelector('#app'),r.toString());
};
window.verify=(source,step)=>{
 const render=createMarkdownBlocks();let count=0;
 const verify=(text,label='Copy',streaming=true)=>{
  const actual=render(text,label,streaming),expected=createMarkdownBlocks()(text,label,streaming);
  if(JSON.stringify(actual)!==JSON.stringify(expected))return {text,actual,expected};
  count++;return null;
 };
 for(let i=1;i<=source.length;i+=step){const error=verify(source.slice(0,i));if(error)return error;}
 // Finish, edit, replace, change locale, truncate and reuse the renderer.
 for(const [text,label,streaming] of [
  [source,'Copy',true],[source,'Copy',false],[source+' tail','Copy',true],
  [source.replace('start','edited'),'Copy',true],[source,'复制',true],
  [source.slice(0,source.length/2),'复制',true],['','Copy',true],
  ['fresh\\n\\nnew','Copy',true],['fresh\\n\\nnew tail','Copy',false],
 ]){const error=verify(text,label,streaming);if(error)return error;}
 return {count};
};
window.cacheRetention=()=>{
 const render=createMarkdownBlocks();
 const source='first\\r\\n\\r\\n**second**\\r\\n\\r\\nthird\\r\\n\\r\\nlast';
 const initial=render(source,'Copy',true);
 const next=render(source+' grows','Copy',true);
 const final=render(source+' grows','Copy',false);
 return {during:initial[0]===next[0],after:next[0]===final[0],crlf:next[1]===final[1]};
};
window.fixture=true;
</script></body></html>`;
await browserFixture(html, async ({ js }) => {
  assert.deepEqual(await js('window.cacheRetention()'), {during:true,after:true,crlf:true},
    'stable caches survive suffix offsets and final full parsing');
  let count = 0;
  for (const source of cases) for (const step of [1, 7, 31]) {
    const result = await js(`window.verify(${JSON.stringify(source)},${step})`);
    assert.ok(!('actual' in result), JSON.stringify({ source, step, ...result }));
    count += result.count;
  }
  // Deterministic mixed block boundaries exercise provisional list markers,
  // indentation and nested containers across chunks, rather than just prose.
  const fragments = ['text', '', '', '1. item', '2. next', '- bullet', '  continuation',
    '> quote', '> ', '    code', '# title', '---', '***', '```', '$$x$$',
    '| a | b |', '| - | - |', 'A &amp; **bold**', '[ref]', '[ref]: https://example.com'];
  let seed = 0x51a7;
  for (let n = 0; n < 64; n++) {
    let source = 'intro\n\n';
    for (let i = 0; i < 18; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      source += fragments[seed % fragments.length] + '\n';
    }
    const result = await js(`window.verify(${JSON.stringify(source)},7)`);
    assert.ok(!('actual' in result), JSON.stringify({ source, ...result }));
    count += result.count;
  }
  await js(`update('first\\r\\n\\r\\n**bold** &amp;\\r\\n\\r\\nlast')`);
  await js('window.stable=document.querySelector("strong")');
  await js(`update('first\\r\\n\\r\\n**bold** &amp;\\r\\n\\r\\nlast continues\\r\\n\\r\\n$x^2$')`);
  assert.equal(await js('document.querySelector("strong")===window.stable'), true);
  assert.equal(await js('extract("strong")'), '**bold**');
  assert.equal(await js('extract("[data-md-atom]")'), '$x^2$');
  await js(`update('[forward][ref]\\n\\nsecond')`);
  await js(`update('[forward][ref]\\n\\nsecond\\n\\n[ref]: https://example.com')`);
  assert.equal(await js('document.querySelector("a").getAttribute("href")'), 'https://example.com');
  assert.equal(await js('extract("a")'), '[forward][ref]');
  console.log(`Incremental Markdown: ${count} streamed/edited snapshots match full HTML and source mappings; DOM retention and selections passed`);
});

// Exercise real Markdown roots, including the Library's rendered document view.
// Count parser/highlighter calls in the fixture only; node identity alone can't
// detect redundant work that happens to produce exactly the same HTML.
const wrapHtml = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';import MarkdownIt from 'markdown-it';import hljs from 'highlight.js/lib/common';
import Markdown from '/src/ui/components/Markdown.vue';import ReferenceMarkdown from '/src/domain/references/ReferenceMarkdown.vue';import SourcePreview from '/src/domain/media/SourcePreview.vue';
import {createMarkdownBlocks,renderMarkdown} from '/src/ui/markdown.ts';
import {isWrapped,setWrapped} from '/src/ui/codeWrapState.ts';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';import {use} from '/src/platform/index.ts';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
registerBrowserPlatform({namespace:'markdown-wrap-test',version:1});
const counts={parse:0,highlight:0,rootScans:0};for(const [target,key] of [[MarkdownIt.prototype,'parse'],[hljs,'highlight']]){const original=target[key];target[key]=function(...args){counts[key]++;return original.apply(this,args)}}
const scan=Element.prototype.querySelectorAll;Element.prototype.querySelectorAll=function(selector){if((selector.includes('code-wrap')||selector.includes('code-block'))&&this.matches('.markdown'))counts.rootScans++;return scan.call(this,selector)};
const code='const longIdentifier = "'+'x'.repeat(500)+'";', fence='~~~js\\n'+code+'\\n~~~',stream=ref(fence),commit=ref(0),copied=[];
use('clipboard',{writeText:async text=>copied.push(text)});
createApp({render:()=>h(TooltipProvider,{},()=>h('main',{},[h(Markdown,{id:'chat',key:commit.value,text:stream.value,streaming:!commit.value}),h(ReferenceMarkdown,{id:'reference',text:fence.replace('longIdentifier','refCode')}),h(SourcePreview,{text:fence.replace('longIdentifier','fileCode'),name:'guide.md',mime:'text/markdown',session:'fixture',blob:'local',scroll:0,mode:'preview'})]))}).mount('#app');
window.fixture={isWrapped,setWrapped,counts,copied,stream,commit,fence,code,cacheLabels(){const render=createMarkdownBlocks();const labels=['Wrap','换行'];return labels.every(label=>[render(fence,'Copy',false,label)[0].html,renderMarkdown(fence,'Copy',label)].every(html=>html.includes('aria-label="'+label+'"')))}};
</script>`;
await browserFixture(wrapHtml,async({js,until,send,click})=>{
  const buttons='.markdown [data-code-wrap]';
  await until(`document.querySelectorAll('${buttons}').length===3 && !!document.querySelector('.source-markdown .code-wrap')`,'chat, reference and library preview');
  assert.ok(await js('fixture.cacheLabels()'),'wrap label alone invalidates document and block caches');
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await js(`window.nodes=[...document.querySelectorAll('.code-block, .markdown pre, .markdown pre .hljs-keyword')];window.before={...fixture.counts}`);
  assert.ok(await js(`[...document.querySelectorAll('.code-head')].every(head=>{const [w,c]=[...head.querySelectorAll('button')].map(b=>b.getBoundingClientRect());return w.width>=36 && w.height>=36 && c.left>=w.right && c.right<=innerWidth && head.scrollWidth<=head.clientWidth})`),'both header buttons fit at 390px');
  const states = () => js(`Array.from(document.querySelectorAll('.code-block'),el=>[el.classList.contains('wrapped'),el.querySelector('.code-wrap').getAttribute('aria-pressed'),getComputedStyle(el.querySelector('pre')).whiteSpace])`);
  const off=[false,'false','pre'], on=[true,'true','pre-wrap'];
  assert.deepEqual(await states(),[off,off,off]);
  assert.ok(await js(`document.querySelector('pre').scrollWidth>document.querySelector('pre').clientWidth`));
  await click('#chat .code-wrap');assert.deepEqual(await states(),[on,off,off]);
  assert.ok(await js(`document.querySelector('pre').scrollWidth<=document.querySelector('pre').clientWidth`),'long tokens fit the wrapped block');
  assert.ok(await js(`nodes.every((n,i)=>n===document.querySelectorAll('.code-block, .markdown pre, .markdown pre .hljs-keyword')[i]) && before.parse===fixture.counts.parse && before.highlight===fixture.counts.highlight && before.parse>0 && before.highlight>0`),'toggle does not parse, highlight or replace nodes');
  await click('#chat .code-copy');await until(`fixture.copied[0]===fixture.code+'\\n'`,'copy preserves original unwrapped code');
  await click('#reference .code-wrap');assert.deepEqual(await states(),[on,on,off]);
  await click('.source-markdown .code-wrap');assert.deepEqual(await states(),[on,on,on]);
  await click('#reference .code-wrap');assert.deepEqual(await states(),[on,off,on]);

  await js(`window.scans=fixture.counts.rootScans; fixture.stream.value+='\\n\\n~~~js\\nconst next'`);
  await until(`document.querySelectorAll('#chat .code-wrap').length===2`,'new streaming fence');
  assert.deepEqual(await states(),[on,off,off,on]);
  await click('#chat .markdown-block:nth-child(2) .code-wrap');
  // Three enabled fences plus 509 unrelated keys fill the FIFO before this append.
  await js(`window.oldFence=document.querySelector('#chat .markdown-block:nth-child(2) .code-block');
    for(let i=0;i<509;i++)fixture.setWrapped('other:'+i,true);
    fixture.stream.value+=' = 42;'`);
  await until(`document.querySelector('#chat .markdown-block:nth-child(2) pre').textContent.includes('42')`,'same-line stream append');
  assert.ok(await js(`!oldFence.isConnected && !fixture.isWrapped(oldFence.dataset.codeKey)
    && fixture.isWrapped(document.querySelector('#chat .code-block').dataset.codeKey)
    && fixture.isWrapped(document.querySelector('#chat .markdown-block:nth-child(2) .code-block').dataset.codeKey)`),
    'growing fence transfers its key without evicting the oldest independent fence');
  assert.deepEqual(await states(),[on,on,off,on]);
  await js(`fixture.stream.value+='\\n~~'`);
  await until(`document.querySelector('#chat .markdown-block:nth-child(2) pre').textContent.includes('~~')`,'partial closing delimiter');
  await js(`fixture.stream.value+='~'`);
  await until(`!!document.querySelector('#chat .markdown-block:nth-child(2) .hljs-keyword')`,'closed fence highlighted');
  assert.deepEqual(await states(),[on,on,off,on]);
  await js(`window.oldChat=document.querySelector('#chat');fixture.commit.value++`);
  await until(`document.querySelector('#chat')!==oldChat`, 'live row replaced by committed Markdown instance');
  assert.deepEqual(await states(),[on,on,off,on]);
  assert.equal(await js('fixture.counts.rootScans-scans'),0,'streams never scan whole Markdown roots');
  await js(`window.reloadMarker=1`);await send('Page.reload');
  await until(`!window.reloadMarker && !!window.fixture && document.querySelectorAll('.code-wrap').length===3`, 'real reload');
  assert.deepEqual(await states(),[off,off,off],'no wrap state persists across page loads');
  console.log('Code wrap: independent DOM toggles, zero toggle parses/highlights, stream append/commit, no persistence, copy and 390px targets passed');
});
