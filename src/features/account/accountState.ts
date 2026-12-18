// What a provider reports about its account (GET /api/providers/{id}/account), and
// how to show it. The server keeps every number exactly as the service wrote it,
// as a decimal string; these helpers only format them, and leave out what is missing
// rather than inventing a zero.
import { tr, intlLocale } from '../../core/i18n/tr.ts';
import { cooldownMinutes } from '../../core/util/cooldown.ts';
import { compactNumber } from '../../core/util/fmt.ts';

export interface QuotaWindow {
  id: string;
  name: string | null;
  /** `tokens`, `requests`, `credits`, `time`, `currency_minor`, `unknown` or the service's own. */
  unit: string;
  used: string | null;
  limit: string | null;
  remaining: string | null;
  used_percent: string | null;
  /** Usually `{ duration, unit }`; kept as the service shaped it. */
  window: unknown;
  resets_at: string | null;
  reached: boolean | null;
  unlimited: boolean | null;
  /** How the amount spent divides among what shares the allowance, e.g. tools. */
  parts?: QuotaPart[];
}
export interface QuotaPart {
  id: string;
  used: string | null;
}
export interface Balance {
  currency: string;
  available: string | null;
  total: string | null;
  cash: string | null;
  granted: string | null;
  topped_up: string | null;
  voucher: string | null;
  credit: string | null;
  owed: string | null;
  minor_unit: number | null;
}
export type FailureKind = 'Unauthorized' | 'Unpaid' | 'Throttled' | 'Unknown';
export interface AccountFailure {
  kind: FailureKind;
  code: string | null;
  message: string;
}
export interface AccountCooldown {
  scope: string;
  until_ms: number;
  reason: 'quota_exhausted' | 'rate_limited' | 'auth_failed' | 'renewal_failed';
}
export interface PooledAccountState {
  account_id: string;
  name: string;
  state: AccountState | null;
  error: string | null;
  error_code?: string | null;
  error_details?: unknown;
  cooldown_until: number | null;
  cooldowns?: AccountCooldown[];
}
export function activeCooldowns(cooldowns: AccountCooldown[] | undefined, now: number) {
  return (cooldowns ?? []).filter((c) => c.until_ms > now).sort((a, b) => a.until_ms - b.until_ms);
}
export function cooldownLabel(c: AccountCooldown, now: number) {
  const reason = {
    quota_exhausted: tr('额度已耗尽', 'Quota exhausted'),
    rate_limited: tr('请求限流', 'Rate limited'),
    auth_failed: tr('认证失败', 'Authentication failed'),
    renewal_failed: tr('凭据需刷新', 'Credentials need renewal'),
  }[c.reason];
  const scope =
    c.scope === 'global'
      ? tr('整个账户', 'All models')
      : c.scope === 'model:<catalog>'
        ? tr('模型列表', 'Model catalog')
        : c.scope.replace(/^model:/, '');
  const min = cooldownMinutes(c.until_ms, now);
  return tr(`${scope} · ${reason} · 约 ${min} 分钟后可重试`, `${scope} · ${reason} · retry in ~${min} min`);
}
export interface AccountState {
  accounts?: PooledAccountState[];
  cooldowns?: AccountCooldown[];
  protocol: string;
  quotas: QuotaWindow[];
  balances: Balance[];
  failure: AccountFailure | null;
  warnings: string[];
  availability: string | null;
  plan_type: string | null;
}

const number = (value: string | null | undefined) => {
  if (value == null || value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/** Share of the allowance spent, 0–100; null when unlimited or not reported. */
export function quotaPercent(quota: QuotaWindow): number | null {
  if (quota.unlimited) return null;
  const reported = number(quota.used_percent);
  const used = number(quota.used),
    limit = number(quota.limit),
    remaining = number(quota.remaining);
  const percent =
    reported ??
    (limit && limit > 0
      ? remaining != null
        ? (1 - remaining / limit) * 100
        : used != null
          ? (used / limit) * 100
          : null
      : null);
  // A window the service marks reached but gives no share of its own reads as full: the
  // percentage is the only thing the card shows, so "reached" has to become one. A window
  // that does report a share keeps it — on the codex endpoint the flag arrives per meter,
  // not per window, so it is stamped on a weekly window that is barely touched too.
  if (percent == null && quota.reached === true) return 100;
  return percent == null ? null : Math.min(100, Math.max(0, percent));
}

/** Account cards show what is left; missing readings must not look like a full allowance. */
export function quotaRemainingPercent(quota: QuotaWindow): number | null {
  const used = quotaPercent(quota);
  return used == null ? null : 100 - used;
}

/** Same thresholds as the context gauge: plenty, getting close, nearly spent. */
export function quotaLevel(quota: QuotaWindow): 'low' | 'mid' | 'high' {
  // The share decides, never the reached flag on its own: a reached window without a share
  // is read as 100 by quotaPercent and lands high, while one that reports 1% stays low.
  const percent = quotaPercent(quota);
  if ((percent ?? 0) >= 85) return 'high';
  return (percent ?? 0) >= 60 ? 'mid' : 'low';
}

const MINUTES: Record<string, number> = {
  second: 1 / 60,
  seconds: 1 / 60,
  minute: 1,
  minutes: 1,
  hour: 60,
  hours: 60,
  day: 1440,
  days: 1440,
  week: 10080,
  weeks: 10080,
};

/** The window's length in minutes, when it is described as `{ duration, unit }`. */
function windowMinutes(window: unknown): number | null {
  if (!window || typeof window !== 'object') return null;
  const { duration, unit } = window as { duration?: unknown; unit?: unknown };
  const scale = typeof unit === 'string' ? MINUTES[unit.toLowerCase()] : undefined;
  return typeof duration === 'number' && duration > 0 && scale ? duration * scale : null;
}

function windowLabel(minutes: number): string {
  if (minutes >= 1440 && minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 7 ? tr('每周', 'Weekly') : tr(`${days} 天`, `${days} days`);
  }
  if (minutes >= 60 && minutes % 60 === 0) return tr(`${minutes / 60} 小时`, `${minutes / 60} hours`);
  return tr(`${minutes} 分钟`, `${minutes} min`);
}

/** "5 hours", "Weekly", "Monthly": how long a window lasts, when it says. */
function windowText(window: unknown, compact = false): string | null {
  if (window && typeof window === 'object') {
    // A calendar month has no fixed length, so it arrives in months rather than minutes.
    const { duration, unit } = window as { duration?: unknown; unit?: unknown };
    if (typeof duration === 'number' && typeof unit === 'string' && /^months?$/i.test(unit)) {
      if (duration === 1) return tr(compact ? '月额度' : '每月', 'Monthly');
      return tr(`${duration} 个月`, `${duration} months`);
    }
  }
  const minutes = windowMinutes(window);
  if (!minutes) return null;
  if (!compact) return windowLabel(minutes);
  if (minutes === 10080) return tr('周额度', 'Weekly');
  if (minutes === 1440) return tr('日额度', 'Daily');
  const period = minutes % 1440 === 0 ? `${minutes / 1440}d` : minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
  return tr(`${period} 额度`, `${period} quota`);
}

/** Short period labels for the sidebar; the tooltip retains the full unit and period. */
export function quotaShortLabel(quota: QuotaWindow): string {
  return windowText(quota.window, true) || quota.name || tr('剩余额度', 'Remaining');
}

const UNIT_NOUNS: Record<string, [string, string]> = {
  requests: ['调用次数', 'Calls'],
  credits: ['额度', 'Credits'],
  time: ['时长', 'Time'],
  currency_minor: ['金额', 'Amount'],
};

// What a service's own window names mean, keyed by the protocol that read them.
const WINDOW_NOUNS: Record<string, [string, string]> = {
  // Zhipu / Z.AI coding plans: the monthly calls to their MCP tools (search, reader, repositories).
  'ZaiCodingPlanMonitor:TIME_LIMIT': ['MCP 调用次数', 'MCP calls'],
  // GitHub Copilot's monthly allowances, by the snapshot each comes from.
  'GitHubCopilotUsage:chat': ['对话请求', 'Chat requests'],
  'GitHubCopilotUsage:completions': ['代码补全', 'Code completions'],
  'GitHubCopilotUsage:premium_interactions': ['高级请求', 'Premium requests'],
};

/** Known units describe remaining quota; upstream display names stay unchanged. */
export function quotaTitle(quota: Pick<QuotaWindow, 'window' | 'name' | 'unit' | 'id'>, protocol?: string): string {
  const window = windowText(quota.window);
  const noun = WINDOW_NOUNS[`${protocol}:${quota.name}`] ?? UNIT_NOUNS[quota.unit];
  if (!window && !noun && quota.unit === 'unknown') return quota.name ?? quota.id;
  const unit = noun ? tr(noun[0], noun[1]) : quota.unit;
  const what =
    !noun && (unit === 'tokens' || unit === 'unknown')
      ? tr('剩余额度', 'Remaining quota')
      : tr(`剩余${unit}`, `${unit} remaining`);
  return window ? `${what} · ${window}` : what;
}

/** Reset times arrive as Unix seconds, Unix milliseconds or a date string. */
export function parseInstant(value: string | null | undefined): Date | null {
  if (!value) return null;
  const numeric = number(value);
  const date = numeric != null ? new Date(numeric > 1e12 ? numeric : numeric * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "Resets in 3 hours" for the next day or so, then the date itself. */
export function resetLabel(value: string | null | undefined, now = Date.now()): string | null {
  const date = parseInstant(value);
  if (!date) return null;
  const seconds = (date.getTime() - now) / 1000;
  if (seconds <= 0) return tr('即将重置', 'Resets soon');
  if (seconds < 36 * 3600) {
    const format = new Intl.RelativeTimeFormat(intlLocale(), { numeric: 'always' });
    const text =
      seconds < 3600
        ? format.format(Math.ceil(seconds / 60), 'minute')
        : format.format(Math.round(seconds / 3600), 'hour');
    return tr(`${text}重置`, `Resets ${text}`);
  }
  const when = date.toLocaleString(intlLocale(), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return tr(`${when} 重置`, `Resets ${when}`);
}

/** Remaining / total in the window's own unit, without inventing missing amounts. */
export function quotaAmounts(quota: QuotaWindow): string | null {
  if (quota.unlimited) return tr('不限量', 'Unlimited');
  const show = (value: string | null) => {
    const n = number(value);
    return n == null ? value : compactNumber(n);
  };
  const used = number(quota.used),
    limit = number(quota.limit);
  const remaining = quota.remaining ?? (used != null && limit != null ? String(Math.max(0, limit - used)) : null);
  if (remaining != null && quota.limit != null) return `${show(remaining)} / ${show(quota.limit)}`;
  if (remaining != null) return tr(`剩余 ${show(remaining)}`, `${show(remaining)} left`);
  return null;
}

// Names for the ids services give the parts of an allowance.
const PART_NAMES: Record<string, [string, string]> = {
  'search-prime': ['联网搜索', 'Web search'],
  'web-reader': ['网页读取', 'Web reader'],
  zread: ['开源仓库', 'Repository reader'],
};

/** "Web search 4 · Web reader 0 · Repository reader 0", or null without a breakdown. */
export function quotaParts(quota: QuotaWindow): string | null {
  const parts = quota.parts ?? [];
  if (!parts.length) return null;
  return parts
    .map((part) => {
      const name = PART_NAMES[part.id];
      const used = number(part.used);
      return `${name ? tr(name[0], name[1]) : part.id} ${used == null ? (part.used ?? '—') : compactNumber(used)}`;
    })
    .join(' · ');
}

/** An amount in its currency; minor units are scaled, unknown units are named after the number. */
export function formatAmount(value: string | null, currency: string, minorUnit: number | null = null): string | null {
  const parsed = number(value);
  if (parsed == null) return value;
  const amount = minorUnit ? parsed / 10 ** minorUnit : parsed;
  if (/^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat(intlLocale(), { style: 'currency', currency, maximumFractionDigits: 2 }).format(
        amount,
      );
    } catch {
      /* not an ISO currency after all */
    }
  }
  return `${new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 4 }).format(amount)} ${currency}`;
}

/** The labelled parts of a balance that the service reported, beside the headline amount. */
export function balanceParts(balance: Balance): { label: string; value: string }[] {
  const parts: [keyof Balance, string, string][] = [
    ['total', '总额', 'Total'],
    ['topped_up', '充值', 'Topped up'],
    ['granted', '赠送', 'Granted'],
    ['cash', '现金', 'Cash'],
    ['voucher', '代金券', 'Vouchers'],
    ['credit', '信用额度', 'Credit'],
    ['owed', '欠款', 'Owed'],
  ];
  const headline = balance.available != null ? 'available' : 'total';
  return parts
    .filter(([key]) => key !== headline && balance[key] != null)
    .map(([key, zh, en]) => ({
      label: tr(zh, en),
      value: formatAmount(balance[key] as string, balance.currency, balance.minor_unit) ?? '',
    }));
}

export function failureLabel(kind: FailureKind): string {
  switch (kind) {
    case 'Unauthorized':
      return tr('凭据无效或无权查询账户', 'The credentials were refused');
    case 'Unpaid':
      return tr('账户余额不足', 'The account has nothing left to spend');
    case 'Throttled':
      return tr('服务暂时限制了请求', 'The service is limiting requests for now');
    default:
      return tr('服务报告了一个问题', 'The service reported a problem');
  }
}
