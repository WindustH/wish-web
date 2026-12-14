import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { libraryMenu } from './libraryMenu.mjs';
import { writeScreenshot } from '../artifacts.mjs';
const html = `<!doctype html><html data-theme="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import {createBackLayers,setBackLayers} from '/src/ui/backLayers.ts';setBackLayers(createBackLayers(window));
import Library from '/src/features/sessions/SessionLibrary.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';
window.calls=[];window.fail=true;window.folders=[];const session=ref('fixture'),mobile=ref(false);
window.fetch=async(input,options={})=>{
const url=new URL(String(input),location.href);let data={items:[],next:null,total:0,folders:window.folders};let status=200;
if(url.pathname.endsWith('/library/link')){const body=JSON.parse(options.body);window.calls.push({path:body.path,parent:body.parent,owner:url.pathname});if(body.path.includes('bad')&&window.fail){status=400;data={error:{message:'Path not found'}};}else if(body.path==='/tmp/storyboards'){const folder={id:'folder_storyboards',name:'storyboards',linked_path:body.path,parent:body.parent};window.folders=[folder];data={kind:'folder',folder};}else data={kind:'file',blob:{id:'a'.repeat(64),linked:true}};}
else if(url.pathname.endsWith('/directories')){const raw=url.searchParams.get('path');const path=raw==='~'?'/home/test':raw.replace(/\\/$/,'')||'/';data={path,parent:path==='/'?null:path.slice(0,path.lastIndexOf('/'))||'/',directories:['sub'],files:['one.pdf','two.pdf']};}
return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
};
createApp({render:()=>h(TooltipProvider,{},()=>h(Library,{session:session.value,mobile:mobile.value,open:true,entries:[],libraryRevision:0}))}).mount('#app');window.fixture={session,mobile};
</script></body></html>`;
await browserFixture(html,async({js,until,click,send})=>{
 const menu = label => libraryMenu({js,until,click},label);
 await until('!!document.querySelector(".library-menu-trigger")','library');
 await menu('^Link$|^链接$');
 await until('!!document.querySelector(".library-link-form textarea")','multiline input');
 await js(String.raw`(()=>{const el=document.querySelector('.library-link-form textarea');el.value='/tmp/a file.pdf\n/tmp/bad.pdf\n\n/tmp/storyboards\n/tmp/a file.pdf';el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await js(`document.querySelector('.library-link-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))`);
 await until('calls.length===3 && !!document.querySelector(".library-link-error")','partial failure');
 assert.deepEqual(await js('calls.map(x=>x.path)'),['/tmp/a file.pdf','/tmp/bad.pdf','/tmp/storyboards']);
 assert.equal(await js('calls.every(x=>x.parent===null)'),true);
 assert.equal(await js('document.querySelector(".library-link-form textarea").value'),'/tmp/bad.pdf');
 await js(`window.fail=false;document.querySelector('.library-link-form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))`);
 await until('!document.querySelector(".library-link-form")','successful retry closes');
 assert.equal(await js('calls.length'),4);
 await until('!!document.querySelector("[data-folder-id=folder_storyboards]")','mixed batch publishes folder');
 await writeScreenshot(send,'mixed-links-desktop.png');
 await click('.library-menu-trigger');
 await until('!!document.querySelector(".menu-pop")','menu');
 assert.equal(await js(`[...document.querySelectorAll('[role=menuitem]')].filter(el=>/链接|Link/.test(el.textContent)).length`),1,'single shared link entry');
 await js(`[...document.querySelectorAll('[role=menuitem]')].find(el=>/^Link$|^链接$/.test(el.textContent)).click()`);
 await until('!!document.querySelector(".library-link-form textarea")','reopen');
 assert.equal(await js('document.querySelector(".library-link-form textarea").value'),'');
 await click('.library-path-picker button');
 await until('document.querySelectorAll(".file-row").length===2','browse files');
 await js(`document.querySelectorAll('.file-row')[0].click();document.querySelectorAll('.file-row')[1].click()`);
 await click('.directory-select');
 await until('document.querySelectorAll(".file-row[aria-pressed=true]").length===2','two selected');
 await writeScreenshot(send,'mixed-link-picker-desktop.png');
 assert.ok(await js('(()=>{const b=document.querySelector(".directory-footer .primary");return b.clientWidth>80 && b.scrollWidth<=b.clientWidth+1})()'),'multi-file text button is not squeezed into an icon square');
 await click('.directory-footer .primary');
 await until('document.querySelector(".library-link-form textarea").value.split("\\n").length===3','picker fills mixed paths');
 assert.equal(await js('document.querySelector(".library-link-form textarea").value.includes("/home/test/sub")'),true);
 // In a mobile sheet the same picker keeps both selections and its confirmation visible.
 await until('!document.querySelector(".directory-picker")','picker finishes closing');
 await click('.modal-card:has(.library-link-form) .modal-actions .ghost');
 await until('!document.querySelector(".library-link-form")','close link form before changing layout');
 await js('fixture.mobile.value=true');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await menu('^Link$|^链接$');
 await until('!!document.querySelector(".library-link-form textarea")','mobile link sheet');
 await click('.library-path-picker button');
 await until('document.querySelectorAll(".file-row[aria-pressed=true]").length===2','mixed selection restored');
 assert.equal(await js('document.querySelector(".directory-select").getAttribute("aria-pressed")'),'true');
 await writeScreenshot(send,'mixed-link-picker-mobile.png');
 await click('.directory-choice > .directory-row:not(.directory-select)');
 await until('document.querySelector(".directory-path input").value.endsWith("/sub")','browse selected folder without deselecting it');
 await until('document.querySelector(".current-directory-selection")?.getAttribute("aria-pressed")==="true"','current folder is selected');
 // The parent button is a navigation choice too, not the same as system Back.
 const at=path=>`document.querySelector('.directory-path input')?.value===${JSON.stringify(path)} && document.querySelector('.directory-list')?.getAttribute('aria-busy')==='false'`;
 await click('.directory-path button:first-child');await until(at('/home/test'),'parent jump');
 await js('history.back()');await until(at('/home/test/sub'),'Back retraces parent jump');
 await js('history.back()');await until(at('/home/test'),'Back restores initial directory');
 assert.equal(await js('document.querySelectorAll(".file-row[aria-pressed=true]").length'),2,'browsing history does not change selections');
 await js('history.back()');await until('!document.querySelector(".directory-picker") && !!document.querySelector(".library-link-form")','empty picker history closes only picker');
 await click('.library-path-picker button');await until(at('/home/test'),'new picker visit');
 await click('.directory-footer .primary');
 assert.equal(await js('document.querySelector(".library-link-form textarea").value.split("\\n").length'),3);
 console.log('Mixed path links: one entry, files/folders, spaces, blanks, deduplication, partial success, retry and mixed picker selection passed');
});
