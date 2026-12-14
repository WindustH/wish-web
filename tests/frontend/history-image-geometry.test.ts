import assert from 'node:assert/strict';
import test from 'node:test';
import { entryView, type ContentBlock } from '@wish-web/src/core/api/projections.ts';

const blob = 'e'.repeat(64), owner = 'local-session';
const entry = (type: string, value: any) => entryView({record:{sequence:42, recorded_at:1},content:{kind:'entry',value:{id:3, message:{[type]:value}}}},owner).payload.content?.find((block): block is ContentBlock & { type: 'image' } => block.type === 'image');
test('original attachments, projected references, and retained tool image refs carry their own geometry',()=>{
  const stored={mime_type:'image/png',blob_id:blob,byte_count:200};
  const attachment=entry('User',{metadata:{input_parts:[{type:'attachment',index:0}], attachments:[{kind:'image',id:blob,name:'portrait.png',dimensions:[600,900]}]},content:[{ImageRef:{...stored,dimensions:[300,450]}}]});
  assert.deepEqual(attachment?.dimensions,[600,900]);assert.equal(attachment?.blob_id,owner+'/'+blob);
  const tool=entry('User',{metadata:{tool_name:'view_image'},content:[{ImageRef:{...stored,dimensions:[300,450]}}]});
  assert.deepEqual(tool?.dimensions,[300,450]);
  const projected=entry('Assistant',{content:[{Image:{mime_type:'image/png',image_blob_id:blob,data_base64:'[image bytes represented by blob reference]',dimensions:[300,450]}}]});
  assert.equal(projected?.blob_id,owner+'/'+blob);assert.deepEqual(projected?.dimensions,[300,450]);assert.equal(projected?.data_base64,undefined);
  const old=entry('User',{content:[{ImageRef:stored}]});assert.equal(old?.dimensions,undefined);assert.equal(old?.blob_id,owner+'/'+blob);
});
