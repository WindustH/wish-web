// Identity used by account-scoped storage. It need not know how HTTP is sent.
import { cfg } from './config.ts';

let scope = cfg.api.baseUrl as string;
export const getConnectionScope = () => scope;

// Commit with the base URL, synchronously, in api/client.ts.
export function setConnectionScope(value: string) {
  scope = value;
}
