import {test} from 'node:test';
import assert from 'node:assert/strict';
import {orderedUserContent,userBubbles} from '@wish-web/src/core/api/userContent.ts';
import {validReference,type ReplyReference} from '@wish-web/src/core/replyReferences.ts';
import {splitAttachmentText} from '@wish-web/src/core/attachmentPlaceholders.ts';
import {uploadAttachments,type AttachmentInput} from '@wish-web/src/core/attachments.ts';
import {sessionPrompts} from '@wish-web/src/domain/chat/promptHistory.ts';
const ref:ReplyReference={id:'a'.repeat(64),session:'s',source:'message_42',seq:42,block:0,start:27,end:35,text:'**same**',label:'same'};
test('first-class input_parts references retain atomic display chips',()=>{
 const token=`<reply-${ref.id}>`;
 const structured=orderedUserContent({metadata:{references:[ref],attachments:[],input_parts:[{type:'text',text:'Explain '},{type:'reference',index:0}]}},'s',[]);
 assert.deepEqual(structured,[{type:'text',text:'Explain '},{type:'reply',reference:ref}]);
 assert.deepEqual(userBubbles(structured),structured);
 assert.deepEqual(splitAttachmentText(`before ${token} after`,[{placeholder:token}]).map(p=>p.type),['text','attachment','text']);
 assert.equal(splitAttachmentText(token,[])[0]?.type,'text','unrecognized tokens are never invented as references');
});
test('video references retain a finite playback position alongside original frame coordinates',()=>{
 const video={...ref,blob:'c'.repeat(64),label:'clip.webm · 2.375s',time:2.375,region:{x:40,y:22.5,width:80,height:45,sourceWidth:160,sourceHeight:90,unit:'px' as const}};
 assert.equal(validReference(video),true);
 assert.equal(validReference({...video,time:0}),true);
 for(const time of [-1,NaN,Infinity,'2']) assert.equal(validReference({...video,time}),false);
 const content=orderedUserContent({metadata:{references:[video],attachments:[],input_parts:[{type:'reference',index:0}]}},'s',[]);
 assert.equal(content[0]?.type,'reply');
 if(content[0]?.type==='reply') assert.deepEqual(content[0].reference,video);
});
test('reply crop images upload as temporary blobs without entering input attachments and survive prompt history recall',async()=>{
 const cropRef:ReplyReference={...ref,blob:'b'.repeat(64),imageId:'d'.repeat(64),label:'crop.png',region:{x:1,y:2,width:3,height:4,sourceWidth:10,sourceHeight:10,unit:'px'}};
 const calls:unknown[]=[];
 const cropAttachment:AttachmentInput={
  reply:cropRef,kind:'image',name:'crop.png',mime:'image/png',bytes:new Uint8Array([1,2,3]).buffer,placeholder:`<reply-${cropRef.id}>`,
 };
 const result=await uploadAttachments('s',[cropAttachment],{
  upload: async (owner, bytes, opts) => {
    const size = bytes instanceof Blob ? bytes.size : bytes.byteLength;
    calls.push({owner, size, query: opts?.query});
    return {id: cropRef.imageId!, sha256: cropRef.imageId!, byte_count: size, mime_type: 'image/png'};
  },
 });
 assert.equal(calls.length,1);
 assert.deepEqual((calls[0] as {query:{temporary?:boolean;name?:string}}).query,{temporary:true,name:'crop.png'});
 assert.deepEqual(result.blocks,[]);
 const prompts=sessionPrompts([{id:1,seq:1,created_at:0,kind:'user_message',payload:{content:[],metadata:{input_text:`Check <reply-${cropRef.id}>`,attachments:[],references:[cropRef]}}}],'s');
 assert.equal(prompts.length,1);
 assert.equal(prompts[0]?.text,`Check <reply-${cropRef.id}>`);
 assert.equal(prompts[0]?.attachments.length,1);
 assert.deepEqual(prompts[0]?.attachments[0]?.reply,cropRef);
 assert.equal(prompts[0]?.attachments[0]?.blob_id,`s/${cropRef.imageId}`);
});
