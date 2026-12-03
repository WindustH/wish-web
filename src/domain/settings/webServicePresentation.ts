import { tr } from '../../core/i18n/tr.ts';

import { providerName, regionAndBilling } from '../providers/providerPresentation.ts';
import { codingPlanForService } from './accountCompatibility.ts';

type WebPreset = { name?: string; brand?: string; region?: string; billing?: string };
const readerBrands: Record<string, string> = { deepseek_fetch: 'DeepSeek', jina_reader: 'Jina', codex_fetch: 'OpenAI' };

export function webServiceIdentity(id: string, preset?: WebPreset) {
  const plan = codingPlanForService(id);
  const metered = id === 'zai_search' || id === 'zai_reader';
  const brand = preset?.brand ?? plan?.brand ?? (metered ? 'Z.AI' : readerBrands[id]);
  const region =
    preset?.region ?? (plan?.account === 'zhipu_coding_cn' ? 'cn' : plan || metered ? 'global' : undefined);
  const billing = preset?.billing ?? (plan ? 'coding_plan' : metered ? 'payg' : undefined);
  // Retain meaningful variant names for other protocols (e.g. "ChatGPT / Codex").
  const title =
    plan || metered
      ? providerName(brand ?? preset?.name ?? id)
      : id === 'codex_fetch'
        ? 'ChatGPT / Codex'
        : preset?.name || id;
  return {
    title,
    brand,
    description: regionAndBilling(region, billing),
    search: [id, brand, region, billing].filter(Boolean).join(' '),
  };
}

export const codingPlanAccountHint = () => tr('请先在「账户」配置套餐账户', 'Set up a plan account in Accounts first');

export const webServiceSubtitle = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');
