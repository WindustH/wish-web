// An oscillator feeds a real MediaRecorder. No microphone, external API or model is used.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { browserFixture } from './browserFixture.mjs';
import { writeScreenshot } from '../artifacts.mjs';

const video=process.env.VIDEO_SAMPLE ? await readFile(process.env.VIDEO_SAMPLE) : null;
let wav;
const html=`<!doctype html><html lang="zh" data-theme="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="app"></div><script type="module">
import {createApp,h,ref} from 'vue';import {TooltipProvider} from 'reka-ui';
import {registerBrowserPlatform} from '/src/platform/browser/index.ts';
import {chat} from '/src/core/state/chatSlice.ts';
import {uploadAttachments,attachmentDraftsFor} from '/src/core/attachments.ts';
import {messageSend} from '/src/core/api/endpoints.ts';
import {fileMentionKey} from '/src/domain/references/useFileMention.ts';
import AttachmentPreview from '/src/domain/media/AttachmentPreview.vue';
import HoverHintHost from '/src/ui/components/HoverHintHost.vue';
import {routeLocationKey} from 'vue-router';
import Composer from '/src/domain/chat/Composer.vue';
import UserEntry from '/src/domain/chat/entries/UserEntry.vue';
import '/src/styles/tokens.css';import '/src/styles/base.css';import '/src/styles/components.css';import '/src/styles/features.css';
registerBrowserPlatform({namespace:'voice-attachments',version:1});
const owner=ref('s1'),content=ref([]),mobile=ref(true);
chat.sessionId.value='s1';
const setAudio=enabled=>chat.capabilities.value={status:'ok',data:{input_modalities:enabled?['audio']:['text']}};
setAudio(true);
const t=window.fixture={chat,owner,content,mobile,setAudio,sends:0,calls:0,grants:[],items:()=>attachmentDraftsFor(owner.value),draft:()=>attachmentDraftsFor(owner.value)[0]};
const ctx=new AudioContext();
const Audio=window.AudioContext;
window.AudioContext=class extends Audio {
  constructor(){super();t.analysis=this}
};
const chart=document.createElement('canvas');chart.width=180;chart.height=100;
const pen=chart.getContext('2d');pen.fillStyle='#336699';pen.fillRect(0,0,180,100);
t.paintFrame=()=>{pen.fillStyle=pen.fillStyle==='#336699'?'#327b87':'#336699';pen.fillRect(0,0,180,100)};
navigator.mediaDevices.getUserMedia=async({audio,video})=>{
  if(video){
    if(audio)throw Error('Camera must not request the microphone');
    const stream=chart.captureStream(10);t.camera=stream.getVideoTracks()[0];
    setTimeout(()=>{pen.fillRect(0,0,180,100);t.camera.requestFrame()},150);return stream;
  }
  t.calls++;
  await ctx.resume();
  const osc=ctx.createOscillator();const dest=ctx.createMediaStreamDestination();
  const level=ctx.createGain();
  level.gain.value=0;
  t.tone=gain=>{level.gain.cancelScheduledValues(ctx.currentTime);level.gain.setValueAtTime(gain,ctx.currentTime)};
  t.phrase=()=>[0.01,0.06,0.25,0.04,0.008,0,0.005,0.02,0.1,0.03,0.02,0,0.015,0.1,0.25,0.11,0,0.01,0.002,0,0.01,0.03,0.18,0.03,0.01,0,0.12,0.3,0.07,0.01,0].forEach((gain,i)=>level.gain.setValueAtTime(gain,ctx.currentTime+i/16));
  osc.connect(level).connect(dest);osc.start();osc.stop(ctx.currentTime+15);
  t.track=dest.stream.getAudioTracks()[0];
  return dest.stream;
};
const original=window.fetch.bind(window);
window.fetch=async(input,init)=>{
  const path=new URL(String(input),location.href).pathname;
  if(path.endsWith('/version'))return Response.json({auto_perceive:t.automatic});
  if(path.endsWith('/input')){t.sent=JSON.parse(init.body);return Response.json({entry:1,request_id:t.sent.request_id});}
  if(path.endsWith('/playback')){t.grants.push(path);return Response.json({path:path.includes('movie')?'/movie.webm':'/voice.wav',expires_at:Date.now()/1000+300});}
  if(path.startsWith('/api/'))return Response.json({items:[]});
  return original(input,init);
};
chat.submitDraft=async(id,text,attachments)=>{
  t.sends++;t.draftOnSubmit=!!t.draft() || !!document.querySelector('.inline-attachment-token');
  const {blocks}=await uploadAttachments(id,attachments,{upload:async(_,buffer)=>({sha256:'c'.repeat(64),byte_count:buffer.byteLength,mime_type:'audio/wav'})});
  await messageSend(id,{blocks,content:text,request_id:'voice-1'});
  return !t.draftOnSubmit;
};
createApp({render:()=>h(TooltipProvider,{},()=>h('div',{class:'chat-pane',style:'height:100dvh'},[
  h('div',{style:'padding:18px 20px'},[h(UserEntry,{seq:1,content:content.value})]),
  h(HoverHintHost), h(AttachmentPreview), h(Composer,{mobile:mobile.value,owner:owner.value})
]))}).provide(routeLocationKey,{fullPath:'/s/s1'}).provide(fileMentionKey,async item=>t.opened=item).mount('#app');
</script></body></html>`;
await browserFixture(html,async({js,send,until,click})=>{
  const resize=width=>send('Emulation.setDeviceMetricsOverride',{width,height:810,deviceScaleFactor:2,mobile:width<900});
  await resize(390);
  const start=async()=>{
    await until('!!document.querySelector(".voice-btn:not(:disabled)")','empty draft offers voice');
    await click('.voice-btn');
    await until('!!document.querySelector(".voice-finish")','recording starts');
  };
  assert.equal(await js('fixture.calls'),0);
  await writeScreenshot(send,'idle.png');
  // Grant Chrome user activation for the synthetic AudioContext before any touch-down.
  await start();await click('.voice-cancel');await until(`fixture.track.readyState==='ended'`,'audio ready');
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const center=selector=>js(`(()=>{const b=document.querySelector('${selector}').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()`);
  const touch=(type,p)=>send('Input.dispatchTouchEvent',{type,touchPoints:p?[{...p,id:1}]:[]});
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const hold=async()=>{
    const mic=await center('.voice-btn');
    await touch('touchStart',mic);
    await until(`!!document.querySelector('.voice-discard') && !!document.querySelector('.voice-time')`,'hold replaces stop with discard');
    assert.ok(await js(`!document.querySelector('.voice-finish,.voice-cancel') && !fixture.sent`));
    await js('fixture.phrase()');
    return mic;
  };
  await js('fixture.audioContext=window.AudioContext;window.AudioContext=undefined');
  await touch('touchStart',await center('.voice-btn'));await touch('touchEnd');await pause(180);
  await js('window.AudioContext=fixture.audioContext');
  await until(`!!document.querySelector('.voice-finish')`,'tap keeps recording for review');
  await click('.voice-cancel');
  await until(`fixture.track.readyState==='ended'`,'tap cancel');
  await js(`fixture.getMedia=navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia=async args=>{await new Promise(r=>fixture.grant=r);return fixture.getMedia(args)};fixture.track=null`);
  await touch('touchStart',await center('.voice-btn'));
  await until(`!!document.querySelector('.voice-discard')`,'hold while requesting permission');
  await touch('touchEnd');await js(`fixture.grant();navigator.mediaDevices.getUserMedia=fixture.getMedia`);
  await until(`fixture.track?.readyState==='ended' && !document.querySelector('.voice-strip')`,'late permission cannot start a released hold');
  await hold();await touch('touchCancel');
  await until(`!document.querySelector('.voice-strip') && fixture.track.readyState==='ended'`,'interrupted hold is discarded');
  await hold();await pause(600);
  await touch('touchMove',await center('.voice-discard'));
  await until(`!!document.querySelector('.voice-discard.targeted')`,'slide lights up discard');
  await writeScreenshot(send,'hold-cancel.png');
  await touch('touchEnd');await pause(180);
  assert.ok(await js(`!fixture.sent && !fixture.draft() && fixture.track.readyState==='ended' && !document.querySelector('.voice-strip')`));
  const mic=await hold();await pause(600);
  await touch('touchMove',await center('.voice-discard'));
  await until(`!!document.querySelector('.voice-discard.targeted')`,'can reverse a slide');
  await touch('touchMove',mic);
  await until(`!!document.querySelector('.voice-discard:not(.targeted)')`,'sliding back disarms cancellation');
  await writeScreenshot(send,'hold-send.png');
  await touch('touchEnd');
  await until('fixture.sent?.attachments?.[0]?.perceive','release submits a voice message');
  assert.match(await js('fixture.sent.text'),/^<file-[a-f0-9]{64}>$/);
  assert.ok(await js(`fixture.sends===1 && !fixture.draft() && !fixture.draftOnSubmit && fixture.track.readyState==='ended' && !document.querySelector('.inline-attachment-token,.voice-strip')`));
  await js('fixture.sent=null');
  await hold();await touch('touchEnd');
  await until('fixture.sends===2 && !!fixture.sent','stationary release sends exactly once');
  await js('fixture.sent=null');
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await start();
  await until('fixture.analysis?.state==="running"','analysis is live');
  await click('.voice-cancel');
  await until('fixture.analysis.state==="closed"','discard releases analysis');
  await until('fixture.track.readyState==="ended"&&!fixture.draft()','discard stops capture');
  await start();await js('window.dispatchEvent(new Event("wish:android-pause"))');
  await until('fixture.track.readyState==="ended"&&!fixture.draft()','background stops capture');
  await start();await js('fixture.owner.value="s2"');
  await until('fixture.track.readyState==="ended"&&!fixture.draft()','session switch stops capture');
  await js('fixture.owner.value="s1"');
  await start();
  // Read only the newest completed bars, above the quiet baseline. A looped
  // animation would not follow the gain changes on the recorded stream.
  await js(`fixture.signal=()=>{
    const canvas=document.querySelector('.voice-timeline canvas');
    const scale=canvas.width/canvas.clientWidth;
    const data=canvas.getContext('2d').getImageData(canvas.width/2-14*scale,5*scale,12*scale,10*scale).data;
    return data.some((value,i)=>i%4===3 && value>100);
  }`);
  await until('document.querySelector(".voice-time").textContent.includes("0:01")','elapsed recording time');
  assert.equal(await js('fixture.signal()'),false,'silence stays flat');
  await js('fixture.tone(0.5)');
  await until('fixture.signal()','loud input raises the envelope');
  await js('fixture.tone(0)');
  await until('!fixture.signal()','returning to silence settles the waveform');
  await js('fixture.phrase()');
  await new Promise(resolve=>setTimeout(resolve,1900));
  assert.ok(await js(`getComputedStyle(document.querySelector('.voice-strip')).backgroundColor==='rgba(0, 0, 0, 0)' && getComputedStyle(document.querySelector('.composer-menu')).visibility==='hidden' && getComputedStyle(document.querySelector('.voice-finish')).visibility==='visible'`),'recorder has no second panel behind its controls');
  await writeScreenshot(send,'recording.png');
  await click('.voice-finish');
  await until('document.querySelector(".inline-attachment-token")','audio token');
  await click('.inline-attachment-token');
  await until('fixture.draft()?.mime==="audio/wav" && document.querySelector("#attachment-preview audio")?.duration>0','reviewable native recording');
  assert.equal(await js('fixture.track.readyState'),'ended');
  assert.equal(await js('fixture.analysis.state'),'closed');
  assert.equal(await js('!!fixture.sent'),false);
  wav=Buffer.from(await js('Array.from(new Uint8Array(fixture.draft().bytes))'));
  assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.readUInt32LE(24),16000);
  assert.equal(wav.readUInt16LE(22),1);assert.equal(wav.readUInt16LE(34),16);
  assert.ok(wav.subarray(44).some(n=>n>0));
  await writeScreenshot(send,'review.png');
  await click('#attachment-preview .clip-play');
  await until('!document.querySelector("#attachment-preview audio").paused','preview plays locally');
  await click('#attachment-preview .clip-play');
  await js('fixture.setAudio(false)');
  await until('!document.querySelector(".caps-error, .perception-mode") && !document.querySelector(".send-btn").disabled','unsupported model keeps send enabled without a manual mode switch');
  await click('.send-btn');
  await until('!!fixture.sent?.attachments?.length','legacy server receives the file');
  assert.ok(await js('!fixture.sent.attachments[0].perceive && !fixture.sent.attachments[0].auto_perceive'));
  await js('fixture.setAudio(true)');
  await click('.send-btn');
  await until('fixture.sent?.attachments?.[0]?.perceive','native audio requested');
  assert.equal(await js('fixture.sent.attachments[0].byte_count'),wav.length);
  assert.match(await js('fixture.sent.text'),/^<file-[a-f0-9]{64}>$/);
  await js('fixture.automatic=true');
  await click('.send-btn');
  await until('fixture.sent?.attachments?.[0]?.auto_perceive && !fixture.sent.attachments[0].perceive','new server decides natively, without strict mode');
  await click('[data-token-remove]');
  await until('!!document.querySelector(".voice-btn")','removing the clip restores voice');
  await js(`fixture.content.value=[{type:'file',filename:'语音消息.wav',blob_id:'s1/clip',byte_count:${wav.length}}]`);
  await until('!!document.querySelector(".message-file .clip-play")','history audio');
  assert.deepEqual(await js('fixture.grants'),[]);
  await click('.message-file .clip-play');
  await until('document.querySelector(".message-file audio").currentTime>0','history audio plays inline');
  await click('.message-file .clip-play');
  await click('.message-file-preview');
  assert.equal(await js('fixture.opened.id'),'clip');
  if(video){
    await js(`fixture.content.value.push({type:'file',filename:'示例视频.webm',blob_id:'s1/movie',byte_count:${video.length}})`);
    await until('!!document.querySelector(".message-video img")','poster from shared library thumbnail');
    await writeScreenshot(send,'history.png');
    await click('.message-video.cover');
    await until('document.querySelector(".message-video video")?.currentTime>0','history video plays inline');
    await writeScreenshot(send,'playing.png');
  }
  // The menu remains useful for mixed drafts, not only an empty composer.
  const select=async label=>{
    await click('.composer-menu');
    await until('!!document.querySelector(".menu-pop .menu-item")','capture menu');
    await js(`Array.from(document.querySelectorAll('.menu-pop .menu-item')).find(el=>el.textContent.trim()===${JSON.stringify(label)}).dataset.captureTest='yes'`);
    await click('[data-capture-test=yes]');
    await until('!document.querySelector(".menu-pop")','capture menu closed');
  };
  await js(`fixture.content.value=[];fixture.sent=null;document.querySelector('.composer-input').focus()`);
  await send('Input.insertText',{text:'保留草稿'});
  await until('!document.querySelector(".voice-btn")','send replaces the quick recorder');
  await select('录音');
  await until('!!document.querySelector(".voice-finish")','record from menu');
  await js('fixture.tone(0.1)');
  await new Promise(resolve=>setTimeout(resolve,480));
  await click('.voice-finish');
  await until('fixture.draft()?.mime==="audio/wav" && !!document.querySelector(".inline-attachment-token")','recording appended');
  await js(`window.inputClick=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){
    if(this.type!=='file')return inputClick.call(this);
    fixture.picker=this;
  }`);
  await select('拍照');
  assert.deepEqual(await js('[fixture.picker.accept,fixture.picker.getAttribute("capture"),fixture.picker.multiple]'),['image/*','environment',false]);
  await js(`(()=>{const dt=new DataTransfer();dt.items.add(new File([Uint8Array.of(255,216,255,224,1,2,3,4,5,6,7,8)],'photo.jpg',{type:'image/jpeg'}));fixture.picker.files=dt.files;fixture.picker.dispatchEvent(new Event('change'));})()`);
  await until('document.querySelectorAll(".inline-attachment-token").length===2','camera photo appended');
  assert.ok(await js(`document.querySelector('.composer-input').textContent.includes('保留草稿')&&!fixture.sent`));
  await select('拍照');
  await js(`fixture.picker.dispatchEvent(new Event('cancel'));`);
  assert.equal(await js('document.querySelectorAll(".inline-attachment-token").length'),2);
  await select('录像');
  assert.deepEqual(await js('[fixture.picker.accept,fixture.picker.getAttribute("capture"),fixture.picker.multiple]'),['video/*','environment',false]);
  await js(`(()=>{const dt=new DataTransfer();dt.items.add(new File(['mock movie'],'clip.mp4',{type:'video/mp4'}));fixture.picker.files=dt.files;fixture.picker.dispatchEvent(new Event('change'));HTMLInputElement.prototype.click=inputClick})()`);
  await until('document.querySelectorAll(".inline-attachment-token").length===3','video attached');
  assert.ok(await js(`fixture.items().some(item=>item.kind==='file'&&item.mime==='video/mp4')&&!fixture.sent`));
  // iPadOS can advertise a desktop Mac and cross the layout breakpoint on rotation.
  await js(`Object.defineProperties(navigator,{platform:{value:'MacIntel',configurable:true},maxTouchPoints:{value:5,configurable:true}});
    HTMLInputElement.prototype.click=function(){if(this.type==='file')fixture.picker=this;else inputClick.call(this)};fixture.mobile.value=false`);
  await resize(1100);
  await select('拍照');
  assert.deepEqual(await js(`[fixture.picker.accept,fixture.picker.getAttribute('capture')]`),['image/*','environment']);
  await js(`fixture.picker.dispatchEvent(new Event('cancel'))`);
  await select('录像');
  assert.deepEqual(await js(`[fixture.picker.accept,fixture.picker.getAttribute('capture')]`),['video/*','environment']);
  await js(`fixture.picker.dispatchEvent(new Event('cancel'));fixture.getMedia=navigator.mediaDevices.getUserMedia;navigator.mediaDevices.getUserMedia=undefined;fixture.mobile.value=true`);
  await resize(820);
  await select('录音');
  await until(`!!document.querySelector('.recording-help')`,'unsupported live recording explains the fallback');
  await js(`document.querySelector('.recording-help .primary').click()`);
  assert.equal(await js('fixture.picker.accept'),'audio/*');
  await js(`fixture.picker.dispatchEvent(new Event('cancel'));fixture.mobile.value=false`);
  await resize(1100);
  await select('拍照');
  assert.equal(await js('fixture.picker.accept'),'image/*','no getUserMedia requirement for iPad landscape');
  await js(`fixture.picker.dispatchEvent(new Event('cancel'));navigator.mediaDevices.getUserMedia=fixture.getMedia;delete navigator.platform;delete navigator.maxTouchPoints;HTMLInputElement.prototype.click=inputClick;fixture.mobile.value=true`);
  await js('fixture.mobile.value=false');
  await select('相机');
  await until('document.querySelector(".camera-preview")?.readyState>=2','live desktop camera');
  await until('!document.querySelector(".modal-card").getAnimations().length','preview open');
  await click('.camera-photo');
  await until('fixture.camera.readyState==="ended" && document.querySelectorAll(".inline-attachment-token").length===4','desktop camera releases after capture');
  assert.ok(await js('!fixture.sent'));
  await select('相机');
  await until('!!document.querySelector(".camera-record:not(:disabled)") && !document.querySelector(".modal-card").getAnimations().length','camera offers video');
  await click('.camera-record');
  await until('!!document.querySelector(".camera-stop")','video recording starts');
  await js(`fixture.phrase();fixture.paint=setInterval(fixture.paintFrame,100)`);
  await until('document.querySelector(".camera-time").textContent.includes("0:01")','recording timer');
  await writeScreenshot(send,'web-video.png');
  await click('.camera-stop');
  await until('fixture.camera.readyState==="ended" && fixture.track.readyState==="ended" && fixture.items().length===5','video saved and both tracks stopped');
  await js('clearInterval(fixture.paint)');
  assert.ok(await js(`(async()=>{
    const clip=fixture.items().at(-1);
    if (fixture.sent || !clip.mime.startsWith('video/') || clip.kind!=='file') return false;
    const v=document.createElement('video');v.muted=true;
    v.src=URL.createObjectURL(new Blob([clip.bytes],{type:clip.mime}));
    try {await v.play();return v.videoWidth===180 && v.videoHeight===100} finally {v.pause(); URL.revokeObjectURL(v.src)}
  })()`),'recorded file is playable in the browser');
  await select('相机');
  await until('fixture.camera.readyState==="live"','desktop camera reopens');
  await js('fixture.owner.value="s3"');
  await until('fixture.camera.readyState==="ended" && !document.querySelector(".camera-preview") && !fixture.draft()','switch closes camera without attaching a frame');
  await js('fixture.mobile.value=false;fixture.content.value=[]');
  await resize(1100);
  const button=await center('.voice-btn');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',...button});
  await until(`!!document.querySelector('.control-tooltip')`,'idle microphone hint');
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...button});
  await until(`!!document.querySelector('.voice-discard')`,'mouse hold');
  const target=await center('.voice-discard');
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,...target});
  await until(`!!document.querySelector('.voice-discard.targeted')`,'mouse reached discard');
  await pause(900); // Stay past the tooltip delay while the pointer is captured on the mic.
  assert.equal(await js(`!!document.querySelector('.control-tooltip')`),false,'no tooltip covers discard');
  assert.ok(Math.abs((await center('.voice-release')).x-(await center('.voice-timeline')).x)<1);
  await writeScreenshot(send,'desktop-discard.png');
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...target});
  await until(`!document.querySelector('.voice-strip') && fixture.track.readyState==='ended'`,'mouse discard');
  await start();
  await js("document.documentElement.dataset.theme='light';fixture.phrase()");
  await new Promise(resolve=>setTimeout(resolve,1850));
  await writeScreenshot(send,'desktop.png');
  await click('.voice-cancel');
  await until('fixture.track.readyState==="ended"','desktop discard');
  await js('window.AudioContext=undefined');
  await start();
  assert.ok(await js('!document.querySelector(".voice-timeline") && !!document.querySelector(".voice-time")'),'analysis is optional');
  await click('.voice-cancel');
  console.log('Synthetic microphone, cancellation, WAV, review, native payload and inline playback passed',{video:!!video});
},{middleware(req,res,next){
  const movie=req.url==='/api/movie.webm';
  if(!movie&&req.url!=='/api/voice.wav')return next();
  const bytes=movie?video:wav;
  res.setHeader('Content-Type',movie?'video/webm':'audio/wav');
  res.setHeader('Content-Length',bytes.length);res.end(bytes);
}});
