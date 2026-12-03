const codingPlanServices = [
  { account: 'zhipu_coding_cn', search: 'zhipu_coding_search', fetch: 'zhipu_coding_fetch', brand: 'Zhipu' },
  { account: 'zai_coding_global', search: 'zai_coding_search', fetch: 'zai_coding_fetch', brand: 'Z.AI' },
] as const;

export const codingPlanForAccount = (id: string) => codingPlanServices.find((plan) => plan.account === id);
export const codingPlanForService = (id: string) =>
  codingPlanServices.find((plan) => plan.search === id || plan.fetch === id);

type Account = {
  name?: string;
  preset?: string | null;
  api_key?: string | null;
  api_key_env?: string | null;
  credentials?: Record<string, unknown>;
  credentials_env?: Record<string, unknown>;
};
// Reader endpoints use the account platform, not merely the same API-key format.
export function codingPlanAccountPresets(preset: string, declared: string[] = []): string[] | undefined {
  const plan = codingPlanForService(preset);
  // The regional transport requires this account type even if a stale or malformed catalog says otherwise.
  return plan ? (declared.includes(plan.account) ? [plan.account] : []) : undefined;
}
export function fetchAccountPresets(preset: string, accountPreset?: string): string[] {
  const declared = accountPreset ? [accountPreset] : [];
  const codingPlan = codingPlanAccountPresets(preset, declared);
  if (codingPlan) return codingPlan;
  if (declared.length) return declared;
  return (
    (
      {
        deepseek_fetch: ['deepseek'],
        zai_reader: ['zai_global', 'zai_coding_global'],
        jina_reader: ['jina_reader'],
        codex_fetch: ['openai_codex'],
      } as Record<string, string[]>
    )[preset] ?? []
  );
}
export function compatibleAccounts(accounts: Record<string, Account>, allowed?: string[]) {
  return Object.entries(accounts).filter(
    ([, account]) => allowed === undefined || allowed.includes(account.preset ?? ''),
  );
}
export function hasAccountCredentials(account: Account, required: string[] = []): boolean {
  const field = (name: string) =>
    [account.credentials?.[name], account.credentials_env?.[name]].some(
      (value) => typeof value === 'string' && value.trim().length > 0,
    );
  if (required.length)
    return required.every((name) =>
      name === 'api_key' ? Boolean(account.api_key?.trim() || account.api_key_env?.trim()) : field(name),
    );
  if (
    account.preset === 'volcengine_visual' ||
    account.preset?.startsWith('aws') ||
    field('access_key_id') ||
    field('secret_access_key')
  ) {
    return (
      field('access_key_id') && field('secret_access_key') && (!account.preset?.startsWith('aws') || field('region'))
    );
  }
  return [
    account.api_key,
    account.api_key_env,
    account.credentials?.access_token,
    account.credentials_env?.access_token,
    account.credentials?.refresh_token,
    account.credentials_env?.refresh_token,
  ].some((v) => typeof v === 'string' && v.trim().length > 0);
}
export function defaultAccount(
  accounts: Record<string, Account>,
  allowed?: string[],
  required: string[] = [],
): string | null {
  return (
    compatibleAccounts(accounts, allowed).find(([, account]) => hasAccountCredentials(account, required))?.[0] ?? null
  );
}
