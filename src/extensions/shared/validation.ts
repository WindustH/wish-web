export const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
export function imageArtifact(value: unknown): boolean {
  const item = record(value);
  return (
    !!item &&
    typeof item.id === 'string' &&
    /^[a-f0-9]{64}$/.test(item.id) &&
    typeof item.mime_type === 'string' &&
    typeof item.path === 'string'
  );
}
