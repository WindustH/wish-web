import assert from 'node:assert/strict';
import test from 'node:test';
import { accountRemovalPlan, removeAccountAndServices } from '@wish-web/src/features/settings/accountRemoval.ts';
test('account removal includes linked services, legacy borrowers, order and default model',()=>{
 const config:any={accounts:{target:{},keep:{}},providers:{a:{credential_id:'target'},b:{credential_id:'keep'}},search:{order:['direct','borrowed','keep'],providers:{direct:{credential_id:'target'},borrowed:{auth_provider:'a'},keep:{credential_id:'keep'}}},fetch:{order:['reader','keep'],providers:{reader:{credential_id:'target'},keep:{credential_id:'keep'}}},defaults:{provider:'a',model:'model',cwd:'/work'}};
 const before=structuredClone(config);
 assert.deepEqual(accountRemovalPlan(config,'target'),{pools:[],extPools:[],models:['a'],searches:['direct','borrowed'],readers:['reader'],images:[],mcp:[],resetsDefault:true});
 assert.deepEqual(config,before,'planning does not delete anything');
 removeAccountAndServices(config,'target');
 assert.deepEqual(Object.keys(config.accounts),['keep']);assert.deepEqual(Object.keys(config.providers),['b']);
 assert.deepEqual(config.search.order,['keep']);assert.deepEqual(Object.keys(config.search.providers),['keep']);
 assert.deepEqual(config.fetch.order,['keep']);assert.deepEqual(Object.keys(config.fetch.providers),['keep']);
 assert.deepEqual(config.defaults,{provider:'',model:'',cwd:'/work'});
});
test('unlinked account deletion preserves all other configuration',()=>{
 const config:any={accounts:{target:{},keep:{}},providers:{b:{credential_id:'keep'}},defaults:{provider:'b',model:'model'}};
 removeAccountAndServices(config,'target');
 assert.deepEqual(config,{accounts:{keep:{}},providers:{b:{credential_id:'keep'}},defaults:{provider:'b',model:'model'}});
});

test('all extension groups detach pooled accounts without orphaning required services',()=>{
 for(const group of ['search','fetch','image_generation']){
 const cfg:any={accounts:{a:{},b:{},c:{}},providers:{},[group]:{order:['p'],providers:{p:{credential_ids:['a','b','c']}}}};
 assert.deepEqual(accountRemovalPlan(cfg,'b').extPools,[{group,id:'p'}]);removeAccountAndServices(cfg,'b');assert.deepEqual(cfg[group].providers.p,{credential_ids:['a','c']});
 removeAccountAndServices(cfg,'a');assert.deepEqual(cfg[group].providers.p,{credential_id:'c'});assert.deepEqual(cfg[group].order,['p']);
 removeAccountAndServices(cfg,'c');assert.deepEqual(cfg[group],{order:[],providers:{}});}
});
