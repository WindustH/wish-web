import { tr } from '../../core/i18n/tr.ts';

import { codingPlanForService } from './accountCompatibility.ts';

export function webServiceName(id: string, fallback = id): string {
  const plan = codingPlanForService(id);
  if (plan?.account === 'zhipu_coding_cn') return tr('智谱 GLM Coding Plan（中国）', 'Zhipu GLM Coding Plan (China)');
  if (plan?.account === 'zai_coding_global')
    return tr('Z.AI GLM Coding Plan（国际）', 'Z.AI GLM Coding Plan (International)');
  if (id === 'zai_search' || id === 'zai_reader') return tr('Z.AI（国际按量 API）', 'Z.AI (Global pay-as-you-go API)');
  return fallback;
}

export function codingPlanDescription(accountName?: string): string {
  return accountName
    ? tr(`复用套餐账户 ${accountName}，无需另填密钥`, `Uses the subscription account ${accountName}; no separate key`)
    : tr(
        '请先在「账户」中配置对应地区的 Coding Plan 账户',
        'Set up a Coding Plan account for this region in Accounts first',
      );
}
