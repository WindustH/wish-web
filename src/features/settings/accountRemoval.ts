import { providerCredentialIds, applyProviderCredentialIds } from '../../core/provider-presets.ts';
/** All service configurations referencing an account, including legacy search borrowers. */
export function accountRemovalPlan(config: any, accountId: string) {
  const bound = Object.keys(config.providers ?? {}).filter((id) =>
    providerCredentialIds(config.providers[id]).includes(accountId),
  );
  const models = bound.filter((id) => providerCredentialIds(config.providers[id]).length === 1);
  const pools = bound.filter((id) => !models.includes(id));
  const extPools: { group: string; id: string }[] = [];
  function removed(group: string) {
    return Object.keys(config[group]?.providers ?? {}).filter((id) => {
      const p = config[group].providers[id];
      const ids = providerCredentialIds(p);
      if (ids.includes(accountId)) {
        if (ids.length === 1) return true;
        extPools.push({ group, id });
        return false;
      }
      return models.includes(p.auth_provider);
    });
  }
  const searches = removed('search'),
    readers = removed('fetch'),
    images = removed('image_generation');
  const media = ['video_generation', 'audio_generation', 'audio_transcription'].flatMap((group) =>
    removed(group).map((id) => ({ group, id })),
  );
  const mcp = Object.keys(config.mcp?.servers ?? {}).filter((id) =>
    models.includes(config.mcp.servers[id].auth_provider),
  );
  return {
    pools,
    extPools,
    models,
    searches,
    readers,
    images,
    media,
    mcp,
    resetsDefault: models.includes(config.defaults?.provider),
  };
}
export function removeAccountAndServices(config: any, accountId: string) {
  const plan = accountRemovalPlan(config, accountId);
  for (const p of [
    ...plan.pools.map((id) => config.providers[id]),
    ...plan.extPools.map(({ group, id }) => config[group].providers[id]),
  ]) {
    applyProviderCredentialIds(
      p,
      providerCredentialIds(p).filter((k) => k !== accountId),
    );
  }
  for (const id of plan.models) delete config.providers[id];
  for (const id of plan.mcp) delete config.mcp.servers[id];
  for (const [group, ids] of [
    [config.search, plan.searches],
    [config.fetch, plan.readers],
    [config.image_generation, plan.images],
  ] as const) {
    if (!group) continue;
    for (const id of ids) delete group.providers[id];
    if (group.order) group.order = group.order.filter((id: string) => !ids.includes(id));
  }
  for (const { group, id } of plan.media) {
    delete config[group].providers[id];
    config[group].order = config[group].order.filter((key: string) => key !== id);
  }
  if (plan.resetsDefault) {
    config.defaults.provider = '';
    config.defaults.model = '';
  }
  delete config.accounts[accountId];
}
