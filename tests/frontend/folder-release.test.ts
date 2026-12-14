import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, setBaseUrl } from '@wish-web/src/core/api/client.ts';
import { folderPreview, releaseFolder } from '@wish-web/src/core/api/endpoints.ts';
import { describeError } from '@wish-web/src/core/i18n/errorMessages.ts';
import { i18n } from '@wish-web/src/core/i18n/index.ts';

test('folder mutations send the confirmed tree revision and preserve returned member IDs', async (t) => {
  setBaseUrl('https://wish.test/api');
  const preview = { sessions: 2, subfolders: 1, revision: 'a+b' };
  const released = { session_ids: ['a', 'b'], subfolders: 1, archive: null };
  const calls: string[][] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL | string, opts: RequestInit) => {
    calls.push([opts.method!, String(url)]);
    return Response.json(opts.method === 'GET' ? preview : released);
  });
  const result = await folderPreview('folder/id');
  assert.deepEqual(result, preview);
  for (const archive of [false, true])
    assert.deepEqual(await releaseFolder('folder/id', result.revision, archive), released);
  assert.deepEqual(calls, [
    ['GET', 'https://wish.test/api/folders/folder%2Fid/preview'],
    ['DELETE', 'https://wish.test/api/folders/folder%2Fid?revision=a%2Bb'],
    ['POST', 'https://wish.test/api/folders/folder%2Fid/archive?revision=a%2Bb'],
  ]);
});

test('folder revision conflicts request a fresh confirmation regardless of diagnostic text', () => {
  i18n.setLocale('zh');
  assert.match(
    describeError(new ApiError(409, 'folder.contents_changed', 'Arbitrary title', 'Arbitrary detail', false)).message,
    /核对最新数量/,
  );
});

test('an in-progress session archive explains why an operation is temporarily unavailable', () => {
  i18n.setLocale('zh');
  assert.equal(
    describeError(new ApiError(409, 'session.archiving', 'Reworded', 'New detail', false)).message,
    '会话正在归档，暂时无法执行此操作。',
  );
});
