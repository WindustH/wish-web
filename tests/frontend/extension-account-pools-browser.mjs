import assert from 'node:assert/strict';
import { browserFixture } from './browserFixture.mjs';
import { writeArtifact } from '../artifacts.mjs';
import { extensionPoolHtml } from './extensionPoolFixture.mjs';
await browserFixture(extensionPoolHtml,async({js,until,send,click})=>{
 const press=async sel=>{await until(`!!document.querySelector(${JSON.stringify(sel)})`,sel);await js(`document.querySelector(${JSON.stringify(sel)}).click()`)};
 for(const layout of ['desktop-1100','sidebar-270','mobile-390']){
  const mobile=layout==='mobile-390';await send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1100,height:844,deviceScaleFactor:1,mobile});
  for(const section of ['search','fetch','image_generation']){
   await js(`fixture.reset('${section}')`);const saved=`fixture.save().${section}.providers.main`;
   await press(mobile?'.settings-item-row':'.settings-item-title');await until('!!document.querySelector(".pool-add")','backup action');
   if(layout==='sidebar-270')await js(`document.querySelector('.pool-editor').style.width='270px'`);
   const rect=sel=>js(`document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().toJSON()`);
   const prepare=async()=>await js(`(async()=>{const el=document.querySelector('.pool-editor');await document.fonts.ready;await Promise.all(document.getAnimations().filter(a=>a.effect?.target?.contains(el)).map(a=>a.finished.catch(()=>{})));el.scrollIntoView({block:'center'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`);
   await prepare();const editor=await rect('.pool-editor');assert.equal(await js('!!document.querySelector(".account-picker .icon-only")'),['search','fetch'].includes(section));
   await press('.pool-add');await js('document.querySelector(".pool-select").focus()');for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
   await until('!!document.querySelector(".control-select-option[data-value=b]")','backup candidate');assert.deepEqual(await js('[...document.querySelectorAll(".control-select-option")].map(e=>e.dataset.value)'),['b','d']);await click('.control-select-option[data-value=b]');await until(`${saved}.credential_ids?.join()==='a,b' && !('credential_id' in ${saved})`,'ordered pool survives serialize');
   await js('fixture.persist()');assert.deepEqual(await js(`fixture.lastPut.config.${section}.providers.main.credential_ids`),['a','b']);assert.equal(await js(`'credential_id' in fixture.lastPut.config.${section}.providers.main`),false);
   assert.match(await js('document.querySelector(".settings-item").textContent'),/Alpha \+1/);assert.match(await js('document.querySelector(".settings-item").textContent'),/冷却中|Cooling down/);
   await prepare();const frame=await rect('.pool-surface');// Multi-account surfaces still span a narrow editor, or occupy its first track when wide.
   const expectedWidth=editor.width<=450?editor.width:editor.width-2*((mobile?44:36)+6);
   assert.ok(Math.abs(frame.x-editor.x)<1.1 && Math.abs(frame.width-expectedWidth)<1.1,`${section} ${layout} ${frame.width} vs ${expectedWidth}`);
   assert.deepEqual(await js('[...document.querySelectorAll(".pool-name")].map(e=>e.textContent)'),['Alpha','Beta']);assert.equal(await js('document.querySelectorAll(".pool-identity .provider-icon").length'),2);
   if(process.env.ARTIFACTS_DIR){const {x,y,width,height}=frame;const shot=await send('Page.captureScreenshot',{format:'png',clip:{x,y,width,height,scale:1}});await writeArtifact(`${section}-${layout}.png`,Buffer.from(shot.data,'base64'));}
   await press('.pool-list li:nth-child(2) button:first-of-type');assert.deepEqual(await js(`${saved}.credential_ids`),['b','a']);await press('.pool-list li:last-child button:last-of-type');assert.equal(await js(`${saved}.credential_id==='b' && !('credential_ids' in ${saved})`),true);
   await js('fixture.persist()');assert.equal(await js(`fixture.lastPut.config.${section}.providers.main.credential_id`),'b');assert.equal(await js(`'credential_ids' in fixture.lastPut.config.${section}.providers.main`),false);
  }
 }
 await send('Emulation.setDeviceMetricsOverride',{width:1100,height:844,deviceScaleFactor:1,mobile:false});await js(`fixture.reset('accounts')`);await press('.account-list .provider-add');await press('[data-choice-key=deepseek]');await press('.picker-dialog-actions .primary');await until('!!document.querySelector(".account-editor input[type=password]")','new account editor');await js(`(()=>{const e=document.querySelector('.account-editor input[type=password]');e.value='offline-only';e.dispatchEvent(new Event('input',{bubbles:true}))})()`);await press('.account-editor .primary');await until('document.querySelectorAll(".service-option").length>=3','join choices');await js(`(async()=>{for(const e of [...document.querySelectorAll('.service-option')].filter(e=>/账户池|account pool/i.test(e.innerText))){e.querySelector('input').click();await Promise.resolve()}})()`);await press('[role=dialog]:has(.account-services-dialog) .primary');await until(`fixture.save().search.providers.main.credential_ids?.includes('deepseek')`,'new account joined');assert.equal(await js(`['search','fetch','image_generation'].every(g=>fixture.save()[g].providers.main.credential_ids.includes('deepseek'))`),true);
 await js(`Array.from(document.querySelectorAll('.account-list .settings-item')).find(e=>e.querySelector('.settings-item-title').textContent.includes('Fetch fixture')).querySelector('.settings-item-remove').click()`);await until('!!document.querySelector("[role=dialog] .btn.danger")','remove confirmation');assert.match(await js('document.querySelector("[role=dialog]").innerText'),/账户池|pools/);await press('[role=dialog] .btn.danger');assert.ok(await js(`!fixture.save().accounts.deepseek && ['search','fetch','image_generation'].every(g=>fixture.save()[g].providers.main.credential_id==='a')`));
});console.log('Extension pool: three editors, three layouts, join and remove passed.');
