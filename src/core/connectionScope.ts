// Identity used by account-scoped storage. It need not know how HTTP is sent.
import { shallowRef } from 'vue';
import { cfg } from './config.ts';

const scope = shallowRef<string>(cfg.api.baseUrl);
export const getConnectionScope = () => scope.value;

// Commit with the base URL, synchronously, in api/client.ts.
export function setConnectionScope(value: string) {
  scope.value = value;
}
