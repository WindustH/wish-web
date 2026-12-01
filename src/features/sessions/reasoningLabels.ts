import { FALLBACK_EFFORT_LEVELS, STANDARD_EFFORTS, type ModelInfo } from '../../core/provider-catalog.ts';
export function effortLabel(level?: string) {
  return level || '…';
}
// Prefer the catalog default, then the strongest declared level, then the generic fallback.
export function resolvedEffort(
  explicit: string | undefined,
  model: Omit<ModelInfo, 'id'> | undefined,
  providerLevels: Record<string, string | number>,
) {
  if (model?.reasoning_required != null && explicit && !Object.hasOwn(model.reasoning_efforts ?? {}, explicit))
    explicit = undefined;
  if (explicit) return explicit;
  if (model?.default_reasoning_effort) return model.default_reasoning_effort;
  if (model?.supports_reasoning === false) return 'none';
  const levels = model?.reasoning_efforts ?? providerLevels;
  return (
    [...[...STANDARD_EFFORTS].reverse(), 'off'].find((level) => Object.hasOwn(levels, level)) ??
    ['enabled', 'adaptive'].find((level) => Object.hasOwn(levels, level)) ??
    FALLBACK_EFFORT_LEVELS[FALLBACK_EFFORT_LEVELS.length - 1]
  );
}
