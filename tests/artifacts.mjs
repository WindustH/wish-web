// Successful runs write screenshots only when explicitly requested. Failure evidence
// stays in the ignored tests/.artifacts directory.
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function writeArtifact(name, data, { failure = false } = {}) {
  if (!failure && !process.env.ARTIFACTS_DIR) return;
  const directory = process.env.ARTIFACTS_DIR || fileURLToPath(new URL('./.artifacts/', import.meta.url));
  const path = resolve(directory, basename(process.argv[1] || 'browser', '.mjs'), basename(name));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
  return path;
}

export async function writeScreenshot(send, name, options = {}) {
  if (!options.failure && !process.env.ARTIFACTS_DIR) return;
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  return writeArtifact(name, Buffer.from(shot.data, 'base64'), options);
}
