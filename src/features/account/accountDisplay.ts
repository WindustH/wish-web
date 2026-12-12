import type { AccountRow } from './useAccountStates.ts';
import type { PooledAccountState, AccountState } from './accountState.ts';
import {
  quotaRemainingPercent,
  quotaAmounts,
  formatAmount,
  quotaLevel,
  quotaTitle,
  windowMinutes,
} from './accountState.ts';
import { tr } from '../../core/i18n/tr.ts';

export interface DisplayAccount {
  service: AccountRow;
  member?: PooledAccountState;
  rank: number;
  name: string;
}
// Pool order is a routing contract. Order a projection, never the provider or its members.
export function displayAccounts(rows: AccountRow[]): DisplayAccount[] {
  const accounts: DisplayAccount[] = [];
  for (const service of rows) {
    const bindings = service.bindings ?? [];
    if (service.state?.accounts?.length) {
      for (const member of service.state.accounts) {
        const binding = bindings.find((b) => b.id === member.account_id);
        accounts.push({
          service,
          member,
          rank: binding?.rank ?? Infinity,
          name: binding?.name || member.name || member.account_id,
        });
      }
    } else {
      accounts.push({ service, rank: firstRank(service), name: bindings.length === 1 ? bindings[0]!.name : '' });
    }
  }
  return accounts.sort((a, b) => a.rank - b.rank);
}
export function firstRank(row: AccountRow) {
  return Math.min(...(row.bindings ?? []).map((b) => b.rank));
}

function meters(state: AccountState) {
  const quotas = (state.quotas ?? []).filter((q) => quotaRemainingPercent(q) != null);
  return quotas.slice(0, 2).map((q) => {
    const minutes = windowMinutes(q.window);
    const label =
      minutes === 10080
        ? tr('每周', 'Week')
        : minutes && minutes % 1440 === 0
          ? `${minutes / 1440}d`
          : minutes && minutes % 60 === 0
            ? `${minutes / 60}h`
            : minutes
              ? `${minutes}m`
              : q.name || q.id;
    return {
      label,
      title: quotaTitle(q, state.protocol),
      remaining: Math.round(quotaRemainingPercent(q)!),
      level: quotaLevel(q),
    };
  });
}
export function firstReading(rows: AccountRow[]) {
  for (const { service, member, name, rank } of displayAccounts(rows)) {
    const state = member ? member.state : service.state;
    if (!state || service.error || member?.error || member?.error_code || state.failure) continue;
    const bars = meters(state);
    const balance = state.balances?.find((b) => b.available != null || b.total != null);
    const amount =
      (balance && formatAmount(balance.available ?? balance.total, balance.currency, balance.minor_unit)) ||
      state.quotas?.map(quotaAmounts).find(Boolean);
    if (bars.length || amount)
      return {
        rank,
        name: name || service.label || service.id,
        brand: service.brand,
        bars,
        amount,
        checkedAt: service.checkedAt,
      };
  }
}
