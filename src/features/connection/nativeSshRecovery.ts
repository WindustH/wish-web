import { platform } from '../../platform/index.ts';
import { nativeSshLogin } from '../../platform/native.ts';
import { getKey, hostPinKey } from './sshKeys.ts';

export async function restoreSsh(resumeBase?: string, signal?: AbortSignal) {
  const store = platform('storage');
  const address = store.get('ssh.address') || '';
  const fingerprint = store.get(hostPinKey(address));
  if (!fingerprint || !address) throw new Error('Missing trusted SSH host');
  const id = store.get('ssh.identity');
  const key = id ? await getKey(id) : undefined;
  if (id && !key) throw new Error('Saved SSH identity is missing');
  const result = await nativeSshLogin(
    {
      address,
      fingerprint,
      publicKey: key?.publicKey || '',
      apiPort: Number(store.get('ssh.apiPort') || 9780),
      resumeBase,
    },
    key?.privateKey,
    signal,
  );
  if (!result.ok || !result.base) throw new Error('SSH reconnect failed');
  return result.base;
}
