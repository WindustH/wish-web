import test from 'node:test';
import assert from 'node:assert/strict';
import {providerCredentialIds,applyProviderCredentialIds,type CredentialBinding} from '@wish-web/src/core/provider-presets.ts';
import {hasReadyProvider} from '@wish-web/src/core/providerReadiness.ts';
import {accountRemovalPlan,removeAccountAndServices} from '@wish-web/src/features/settings/accountRemoval.ts';
import {activeCooldowns,cooldownLabel} from '@wish-web/src/features/account/accountState.ts';

test('pool writes are ordered, duplicate-free and mutually exclusive',()=>{
 const service:CredentialBinding={credential_id:'A'};
 applyProviderCredentialIds(service,['B','A','B']);assert.deepEqual(service,{credential_ids:['B','A']});assert.deepEqual(providerCredentialIds(service),['B','A']);
 applyProviderCredentialIds(service,['A']);assert.deepEqual(service,{credential_id:'A'});
 applyProviderCredentialIds(service,[]);assert.deepEqual(service,{});
});
test('a ready backup suffices; removing a pool member preserves provider, borrowers and defaults',()=>{
 const c={accounts:{a:{},b:{api_key:'<redacted>'}},providers:{pool:{credential_ids:['a','b'],base_url:'http://localhost',path:'/chat',auth:'bearer'}},defaults:{provider:'pool',model:'test'}};
 assert.equal(hasReadyProvider(c),true);assert.equal(hasReadyProvider({...c,accounts:{a:{},b:{}}}),false);
 assert.deepEqual(accountRemovalPlan(c,'a').pools,['pool']);removeAccountAndServices(c,'a');
 assert.deepEqual(providerCredentialIds(c.providers.pool),['b']);assert.equal(c.defaults.model,'test');
 assert.deepEqual(accountRemovalPlan(c,'b').models,['pool']);removeAccountAndServices(c,'b');assert.deepEqual(c.providers,{}); assert.equal(c.defaults.model,'');
});
test('only active cooldowns are shown, with scope and time remaining',()=>{
 const rows=activeCooldowns([{scope:'global',until_ms:500,reason:'auth_failed'},{scope:'model:M1',until_ms:121100,reason:'rate_limited'}],1100);
 assert.equal(rows.length,1);assert.match(cooldownLabel(rows[0]!,1100),/M1.*2/);
});
