import test from 'node:test';
import assert from 'node:assert/strict';
import type { SettingsConfig } from '@wish-web/src/core/configTypes.ts';
import type { ServiceCatalogs } from '@wish-web/src/domain/settings/accountServices.ts';
import { accountServices } from '@wish-web/src/domain/settings/accountServices.ts';

function fixture() {
  const config = {
    accounts: { account: { name: 'Example', preset: 'example', api_key: 'key', credentials: {}, credentials_env: {}, proxy_enabled: true } },
    providers: { example: { preset: 'example', credential_id: 'other', enabled: false } },
    search: { order: ['old'], providers: { old: { preset: 'other', credential_id: 'other' } } },
    fetch: { order: [], providers: {} },
    defaults: { provider: 'example', model: 'keep' },
  } as unknown as SettingsConfig;
  const catalogs = {
    models: { presets: [{ id: 'example', provider: 'Example', protocols: ['openai_chat'], required_credentials: ['api_key'], variants: {
      openai_chat: { preset: 'example', enabled: true, protocol: 'openai_chat', models: {}, credentials: {}, headers: {} },
    } }] },
    search: [{ id: 'search', name: 'Search', key: 'borrowed', borrows_from: ['example'] },
      { id: 'free', name: 'Free', key: 'none' }, { id: 'other', key: 'required' }],
    fetch: [{ id: 'reader', name: 'Reader', key: 'required', account_preset: 'example' }],
    image: [{ id: 'image', name: 'Image', account_presets: ['example'], model: 'image-model' }],
  } as unknown as ServiceCatalogs;
  return { config, catalogs };
}

test('account suggestions cover compatible services without mutating configuration', () => {
  const {config, catalogs} = fixture();
  const before = structuredClone(config);
  const choices = accountServices(config, 'account', catalogs);
  assert.deepEqual(choices.map(choice => choice.key), ['providers:example', 'search:search', 'fetch:reader', 'image_generation:image']);
  assert.deepEqual(config, before, 'opening or dismissing the prompt is read-only');
  for (const choice of choices) { choice.add(); choice.add(); }
  assert.equal(Object.keys(config.providers).length, 2, 'existing provider id is not overwritten');
  assert.equal(config.providers.example!.enabled, false);
  assert.deepEqual(config.defaults, before.defaults, 'default model is not changed');
  assert.deepEqual(config.search.order, ['old', 'search']);
  assert.equal(config.search.providers.search!.credential_id, 'account');
  assert.equal(config.image_generation!.providers.image!.model, 'image-model');
  assert.equal(accountServices(config, 'account', catalogs).length, 0, 'already linked presets are skipped');
  assert.deepEqual(catalogs, fixture().catalogs, 'catalog templates are immutable');
});

test('missing credentials, unknown and custom account types do not get speculative services', () => {
  const {config, catalogs} = fixture();
  config.accounts.account!.api_key = '';
  assert.deepEqual(accountServices(config, 'account', catalogs), []);
  config.accounts.account!.api_key_env = 'EXAMPLE_API_KEY';
  assert.equal(accountServices(config, 'account', catalogs).length, 4);
  catalogs.image[0]!.required_credentials = ['access_key_id', 'secret_access_key'];
  assert.ok(!accountServices(config, 'account', catalogs).some(choice => choice.key === 'image_generation:image'));
  config.accounts.account!.preset = 'custom';
  assert.deepEqual(accountServices(config, 'account', catalogs), []);
  assert.deepEqual(accountServices(config, 'missing', catalogs), []);
});

test('add a compatible account to an existing pool without creating a service or changing defaults',()=>{
 const {config,catalogs}=fixture(); catalogs.models.account_pools=true;
 config.accounts.other={...config.accounts.account!,name:'Other'};
 const original=structuredClone(config.defaults);
 const choice=accountServices(config,'account',catalogs).find(c=>c.key==='pool:example');
 assert.ok(choice); choice.add();choice.add();
 assert.deepEqual(config.providers.example!.credential_ids,['other','account']);
 assert.equal(config.providers.example!.credential_id,undefined);
 assert.deepEqual(Object.keys(config.providers),['example']);assert.deepEqual(config.defaults,original);
 assert.ok(!accountServices(config,'account',catalogs).some(c=>c.key==='pool:example'||c.key==='providers:example'));
});

test('extensions suggest joining an existing same-preset pool without a capability handshake',()=>{
 const {config,catalogs}=fixture(); config.accounts.other={...config.accounts.account!,name:'Other'};
 const families=[['search','search','search'],['fetch','fetch','reader'],['image_generation','image','image']] as const;
 for(const [section,,preset] of families)Object.assign(config,{[section]:{order:['existing'],providers:{existing:{preset,credential_id:'other'}}}});
 for(const [section,key] of families){const choice=accountServices(config,'account',catalogs).find(c=>c.key===`pool:${key}:existing`); assert.ok(choice);assert.equal(choice.initiallySelected,false);choice.add();choice.add();
  const service=config[section]!.providers.existing!;assert.deepEqual(service.credential_ids,['other','account']);assert.equal('credential_id' in service,false);}
 assert.equal(accountServices(config,'account',catalogs).filter(c=>c.key.startsWith('pool:')).length,0);
});

test('Coding Plan suggestions are exact, explicit, and never recommend REST to a new subscription account', () => {
  const {config, catalogs} = fixture();
  config.accounts.cn = { ...config.accounts.account!, preset: 'zhipu_coding_cn' };
  config.accounts.intl = { ...config.accounts.account!, preset: 'zai_coding_global', api_key: null, api_key_env: 'FIXTURE' };
  config.accounts.rest = { ...config.accounts.account!, preset: 'zai_global' };
  config.accounts.empty = { ...config.accounts.account!, preset: 'zhipu_coding_cn', api_key: null };
  catalogs.models.presets = [];
  catalogs.search = [
    { id: 'zhipu_coding_search', name: 'China', key: 'required', protocol: 'coding_plan_mcp', borrows_from: ['zhipu_coding_cn'] },
    { id: 'zai_coding_search', name: 'International', key: 'required', protocol: 'coding_plan_mcp', borrows_from: ['zai_coding_global'] },
    { id: 'zai_search', name: 'REST', key: 'required', protocol: 'zai_search' },
  ];
  catalogs.fetch = [
    { id: 'zhipu_coding_fetch', name: 'China', key: 'required', account_preset: 'zhipu_coding_cn' },
    { id: 'zai_coding_fetch', name: 'International', key: 'required', account_preset: 'zai_coding_global' },
    { id: 'zai_reader', name: 'REST', key: 'required' },
  ];
  const before = structuredClone(config);
  for (const [region, prefix] of [['cn', 'zhipu'], ['intl', 'zai']]) {
    const suggestions = accountServices(config, region!, catalogs);
    assert.deepEqual(suggestions.map(choice => [choice.key, choice.initiallySelected]), [
      [`search:${prefix}_coding_search`, false], [`fetch:${prefix}_coding_fetch`, false],
    ]);
    for (const choice of suggestions) choice.add();
    assert.equal(config.search.providers[`${prefix}_coding_search`]?.credential_id, region);
    assert.equal(config.fetch.providers[`${prefix}_coding_fetch`]?.credential_id, region);
  }
  assert.deepEqual(accountServices(config, 'empty', catalogs), []);
  assert.deepEqual(accountServices(config, 'rest', catalogs).map(choice => choice.key), ['fetch:zai_reader']);
  assert.deepEqual(config.defaults, before.defaults);
  assert.deepEqual(config.accounts, before.accounts);
  assert.deepEqual(config.search.providers.old, before.search.providers.old);
  // An inconsistent catalog must not open the regional transports to the other region.
  const other = catalogs.search[0]!;
  other.borrows_from = ['zai_coding_global'];
  catalogs.fetch[0]!.account_preset = 'zai_coding_global';
  config.accounts.spare = { ...config.accounts.intl! };
  assert.deepEqual(accountServices(config, 'spare', catalogs).map(choice => choice.key), [
    'pool:search:zai_coding_search', 'pool:fetch:zai_coding_fetch',
    'search:zai_coding_search', 'fetch:zai_coding_fetch',
  ]);
});
