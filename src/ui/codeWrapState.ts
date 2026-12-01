// Page-memory only: remounted previews of the same code recover the choice.
const wrapped = new Set<string>();
export const isWrapped = (key: string) => wrapped.has(key);
export function setWrapped(key: string, value: boolean) {
  if (!value) wrapped.delete(key);
  else {
    wrapped.add(key);
    if (wrapped.size > 512) wrapped.delete(wrapped.values().next().value!);
  }
}
