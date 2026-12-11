import { FALLBACK_EFFORT_LEVELS, STANDARD_EFFORTS, type ModelInfo } from '../../core/provider-catalog.ts';
import { resolvedEffort } from './reasoningLabels.ts';

export interface ModelEffortOption {
  value: string;
  label: string;
  isDefault: boolean;
}

export interface ModelEffortSpec {
  options: ModelEffortOption[];
  defaultEffort: string;
  unsupported: boolean;
}

export function formatEffortName(level: string): string {
  switch (level) {
    case 'none':
      return 'None';
    case 'off':
      return 'Off';
    case 'minimal':
      return 'Minimal';
    case 'low':
      return 'Low';
    case 'medium':
      return 'Medium';
    case 'high':
      return 'High';
    case 'xhigh':
      return 'Extra High';
    case 'max':
      return 'Max';
    case 'ultra':
      return 'Ultra';
    case 'adaptive':
      return 'Adaptive';
    case 'enabled':
      return 'Enabled';
    default:
      return level;
  }
}

export function resolveModelEfforts(
  model: Omit<ModelInfo, 'id'> | undefined,
  providerEfforts: Record<string, string | number>,
  currentEffort?: string,
): ModelEffortSpec {
  const unsupported = model?.supports_reasoning === false;
  const required = model?.reasoning_required === true;
  const levels = Object.keys(model?.reasoning_efforts ?? providerEfforts).filter(
    (level) => level !== 'none' && level !== 'auto',
  );
  const defaultLevel = model?.default_reasoning_effort;
  if (defaultLevel && !levels.includes(defaultLevel)) levels.push(defaultLevel);
  if (!levels.length && !unsupported) levels.push(...FALLBACK_EFFORT_LEVELS);
  const order = ['off', ...STANDARD_EFFORTS];
  levels.sort(
    (a, b) =>
      (order.includes(a) ? order.indexOf(a) : order.length) - (order.includes(b) ? order.indexOf(b) : order.length),
  );

  const defaultEffort = resolvedEffort(undefined, model, providerEfforts);
  const list: string[] = [];
  if (!required && !unsupported) list.push('none');
  if (!unsupported) {
    for (const level of levels) {
      if (!list.includes(level)) list.push(level);
    }
  }
  if (currentEffort && !unsupported && !required && !list.includes(currentEffort)) {
    list.push(currentEffort);
  }
  return {
    options: list.map((value) => ({
      value,
      label: formatEffortName(value),
      isDefault: value === defaultEffort,
    })),
    defaultEffort,
    unsupported,
  };
}
