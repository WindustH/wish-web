import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generationServices, generationModelPreset, selectImageModel } from '@wish-web/src/domain/settings/generationServices.ts';
import type { ImagePreset, ImageService } from '@wish-web/src/core/imageGeneration.ts';
import type { SettingsConfig } from '@wish-web/src/core/configTypes.ts';
import { accountServices } from '@wish-web/src/domain/settings/accountServices.ts';

const images: ImagePreset[] = JSON.parse(readFileSync(new URL('./fixtures/image-presets.json', import.meta.url), 'utf8'));

test('generation choices group model variants but preserve regions, accounts and service categories', () => {
  const imageFamilies = generationServices(images);
  assert.equal(imageFamilies.find(g => g.id === 'bfl_images')!.presets.length, 2);
  assert.equal(imageFamilies.find(g => g.id === 'gemini_images')!.presets.length, 2);
  for (const id of ['wan_images_cn', 'wan_images_singapore', 'seedream_images', 'seedream_ark_images', 'openai_images', 'codex_images', 'google_antigravity_images']) {
    assert.equal(imageFamilies.find(g => g.id === id)!.presets.length, 1, id);
  }
  assert.equal(generationServices([...images].reverse()).find(g => g.id === 'bfl_images')!.defaultPreset.id, 'bfl_images');
  assert.equal(generationServices(images.map(({service, ...p}) => p)).length, images.length, 'old catalogs keep every usable template');
});

test('known manual model overrides resolve only within their existing wire protocol', () => {
  const gemini = generationServices(images).find(g => g.id === 'gemini_images')!.presets;
  const defaultModel = gemini.find(p => p.id === 'gemini_images')!;
  const interactions = gemini.find(p => p.id === 'gemini_interactions_images')!;
  assert.equal(generationModelPreset(gemini, defaultModel!.id, defaultModel!.model), defaultModel);
  assert.equal(generationModelPreset(gemini, defaultModel!.id, 'future-model'), undefined);
  assert.equal(generationModelPreset(gemini, defaultModel!.id, interactions!.model), undefined, 'different protocol requires explicit selection');
});

test('image model selection updates the wire template and does not carry incompatible JSON defaults', () => {
  const previous = images.find(p => p.id === 'gemini_images')!;
  const next = images.find(p => p.id === 'gemini_interactions_images')!;
  const service: ImageService = {preset:previous.id, model:previous.model, credential_id:'google', enabled:true, proxy_enabled:false, parameters:{responseModalities:['IMAGE']}};
  assert.equal(selectImageModel(service, previous, next), true);
  assert.deepEqual(service.parameters, {});
  assert.equal(service.preset, next.id);
  assert.equal(service.credential_id, 'google');
  service.parameters={size:'2K'};
  assert.equal(selectImageModel(service, next, {...next,model:'custom'}), false);
  assert.deepEqual(service.parameters, {size:'2K'});
});

test('account service suggestions treat image model variants as one already-linked service', () => {
  const variant = images.find(p => p.id === 'bfl_fill_images')!;
  const preferred = images.find(p => p.id === 'bfl_images')!;
  const config = {
    accounts: { bfl: { name: 'BFL', preset: 'bfl', api_key: 'fixture', credentials: {}, credentials_env: {} } },
    providers: {},
    image_generation: { order: ['legacy'], providers: { legacy: {
      preset: variant.id, model: variant.model, credential_id: 'bfl', enabled: true, proxy_enabled: true, parameters: {},
    } } },
  } as unknown as SettingsConfig;
  const catalogs = { models: { presets: [] }, search: [], fetch: [], image: images };
  const before = structuredClone(config);
  const bflChoices = () => accountServices(config, 'bfl', catalogs).filter(c => c.key === 'image_generation:bfl_images');
  assert.deepEqual(bflChoices(), []);
  assert.deepEqual(config, before);
  config.image_generation = { order: [], providers: {} };
  const [choice] = bflChoices();
  assert.ok(choice);
  choice.add(); choice.add();
  assert.equal(Object.keys(config.image_generation.providers).length, 1);
  assert.equal(config.image_generation.providers.bfl_images!.model, preferred.model);
});
