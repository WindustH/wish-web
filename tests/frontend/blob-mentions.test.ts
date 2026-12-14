import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseFileMention,
  blobMentionHref,
  readBlobMention,
  resolveEnvironmentMention,
} from '@wish-web/src/core/blobMentions.ts';
import { rowBlobMentions } from '@wish-web/src/features/sessions/rowBlobMentions.ts';

test('Wish references round-trip with exact PDF page and fractional video time', () => {
  const file = { owner: 's', id: 'a'.repeat(64), page: 7, time: 1.25 };
  assert.deepEqual(parseFileMention(blobMentionHref(file)), { kind: 'blob', ...file });
  assert.deepEqual(readBlobMention({ ...file, name: 'file', extra: 'ignored' }), { ...file, name: 'file' });
  assert.equal(parseFileMention(blobMentionHref({ ...file, page: 0 })), undefined);
  assert.equal(parseFileMention(blobMentionHref({ ...file, time: -1 })), undefined);
});
test('Markdown local paths decode once without taking over web, relative or API links', () => {
  const path = '/home/example/Downloads/素材/中文 前倾版.png';
  assert.equal((parseFileMention(encodeURI(path)) as any).path, path);
  assert.equal((parseFileMention('file:///tmp/a%2520b.png') as any).path, '/tmp/a%20b.png');
  assert.deepEqual(parseFileMention('/tmp/report.pdf#page=3'), {
    kind: 'local',
    path: '/tmp/report.pdf',
    page: 3,
    time: undefined,
  });
  for (const href of [
    'https://example.com/a.png',
    '//example.com/a.png',
    'relative.png',
    '/api/sessions/s',
    'javascript:alert(1)',
    'data:text/plain,abc',
    '/tmp/%00file',
    '/tmp/%GG',
    'file://remote/a.txt',
  ])
    assert.equal(parseFileMention(href), undefined, href);
  assert.equal(parseFileMention('wish://blob/s/not-a-digest'), undefined);
  assert.equal(parseFileMention(`wish://blob/a%2Fb/${'a'.repeat(64)}`), undefined);
});
test('only durable blob mention results become visible transcript cards', () => {
  const mention = { owner: 's', id: 'a'.repeat(64), page: 2, name: 'file.pdf' };
  const step = {
    key: 'result-1',
    kind: 'entry',
    entry: { payload: { tool_name: 'blob', result: { status: 'success', output: { mention } } } },
  };
  const chip = { type: 'process', steps: [step] };
  const expected = [{ key: 'result-1', mention }];
  for (const row of [
    chip,
    { type: 'chips', chips: [chip] },
    { type: 'entry', before: [chip] },
    { type: 'image_album', items: [{ before: [chip] }] },
  ])
    assert.deepEqual(rowBlobMentions(row), expected);
  assert.deepEqual(
    rowBlobMentions({
      type: 'process',
      steps: [{ ...step, entry: { payload: { tool_name: 'shell', result: { output: { mention } } } } }],
    }),
    [],
  );
});

test('environment mentions resolve against their owning session and preserve media locations', () => {
  const id = 'a'.repeat(64);
  const env = {
    WISH_BLOB_ROOT: '/data/blobs/self',
    WISH_BLOB_ID_0: id,
    WISH_SESSION_ID_0: 'self',
    WISH_SESSION_ID_1: 'peer',
  };
  for (const href of [
    '$WISH_BLOB_ROOT/$WISH_BLOB_ID_0#page=2',
    '${WISH_BLOB_ROOT}/${WISH_BLOB_ID_0}#page=2',
    'wish://blob/$WISH_SESSION_ID_0/$WISH_BLOB_ID_0?page=2',
    '$WISH_BLOB_ID_0#page=2',
  ]) {
    assert.equal(parseFileMention(href)?.kind, 'environment');
    const resolved = resolveEnvironmentMention(href, env, 'self');
    assert.equal(resolved?.kind, 'blob');
    if (resolved?.kind === 'blob')
      assert.deepEqual([resolved.owner, resolved.id, resolved.page], ['self', id, 2]);
  }
  const peer = resolveEnvironmentMention(
    'wish://blob/$WISH_SESSION_ID_1/$WISH_BLOB_ID_0?time=12.5',
    env,
    'self',
  );
  assert.equal(peer?.kind, 'blob');
  if (peer?.kind === 'blob') assert.equal(peer.owner, 'peer');
  assert.equal(resolveEnvironmentMention('$WISH_BLOB_ROOT/$WISH_BLOB_ID_99', env, 'self'), undefined);
  assert.equal(
    resolveEnvironmentMention('$WISH_SESSION_TOKEN', { WISH_SESSION_TOKEN: 'secret' }, 'self'),
    undefined,
  );
  assert.equal(resolveEnvironmentMention('$WISH_BLOB_ID_0#page=0', env, 'self'), undefined);
  assert.equal(
    resolveEnvironmentMention('$WISH_BLOB_ID_0', { ...env, WISH_BLOB_ID_0: 'b'.repeat(64) }, 'other')?.kind,
    'blob',
  );
});

test('uppercase base36 alias suffixes resolve after digit 9 and letter Z', () => {
  const id = 'c'.repeat(64);
  for (const suffix of ['9', 'A', 'Z', '10', '1Z', 'ZZ', '100']) {
    const href = `wish://blob/$WISH_SESSION_ID_${suffix}/$WISH_BLOB_ID_${suffix}`;
    assert.equal(parseFileMention(href)?.kind, 'environment');
    const resolved = resolveEnvironmentMention(
      href,
      { [`WISH_SESSION_ID_${suffix}`]: 'peer', [`WISH_BLOB_ID_${suffix}`]: id },
      'self',
    );
    assert.equal(resolved?.kind, 'blob');
    if (resolved?.kind === 'blob') assert.equal(resolved.id, id);
  }
});

test('line is a strict, exclusive 1-based coordinate and is generated as a fragment', () => {
  const id = 'a'.repeat(64);
  const blob = `wish://blob/s/${id}`;
  const file = { owner: 's', id, line: Number.MAX_SAFE_INTEGER };
  assert.equal(blobMentionHref(file), `${blob}#line=9007199254740991`);
  assert.deepEqual(parseFileMention(blobMentionHref(file)), { kind: 'blob', ...file });
  assert.deepEqual(parseFileMention(`${blob}?line=0003`), { kind: 'blob', owner: 's', id, line: 3 });
  assert.deepEqual(
    readBlobMention({ ...file, page: null, time: null }),
    file,
    'Core DTO keeps null media fields',
  );
  for (const line of ['3', 0, -1, 1.5, 2 ** 53, Infinity, NaN, true, null])
    assert.equal(readBlobMention({ owner: 's', id, line }), undefined, String(line));
  for (const suffix of [
    '#line=',
    '#line=0',
    '#line=-3',
    '#line=+3',
    '#line=%2B3',
    '#line=1e2',
    '#line=1.0',
    '#line=%0A3',
    '#line=3%0A',
    '#line=3 ',
    '#line=3\u0000',
    '?line=3 ',
    '#line=%203',
    '#line=３',
    '#line=9007199254740992',
    '#line=3&line=3',
    '?line=3#line=3',
    '?page=1#line=3',
    '?line=3#time=0',
    '#line=3&t=0',
    '#line=3&page=',
  ])
    assert.equal(parseFileMention(blob + suffix), undefined, suffix);
  for (const media of [{ page: 1 }, { time: 0 }, { t: 0 }])
    assert.equal(readBlobMention({ ...file, ...media }), undefined);
});

test('line fragments on literal paths, file URLs and public aliases keep encoded filename characters intact', () => {
  const id = 'b'.repeat(64);
  const path = '/tmp/source #1 %20.ts';
  const encoded = '/tmp/source%20%231%20%2520.ts';
  for (const href of [encoded, `file://${encoded}`])
    assert.deepEqual(parseFileMention(`${href}#line=7`), { kind: 'local', path, line: 7 });
  assert.equal(parseFileMention('/tmp/source.ts#line=7&time=2'), undefined);
  assert.equal(parseFileMention('file:///tmp/source.ts?time=2#line=7'), undefined);
  assert.equal(parseFileMention('file:///tmp/source.ts#line=7 '), undefined);
  assert.equal(parseFileMention('/tmp/source.ts?t=2#line=7'), undefined);
  assert.equal(parseFileMention('file:///tmp/source.ts?line=7#line=7'), undefined);
  const env = {
    WISH_BLOB_ROOT: '/data/a # b',
    WISH_TMPDIR: '/tmp',
    WISH_BLOB_ID_0: id,
    WISH_SESSION_ID_0: 'owner',
  };
  for (const href of [
    '$WISH_BLOB_ID_0#line=7',
    '$WISH_BLOB_ROOT/$WISH_BLOB_ID_0#line=7',
    '$%7BWISH_BLOB_ROOT%7D/$%7BWISH_BLOB_ID_0%7D#line=7',
    'wish://blob/$WISH_SESSION_ID_0/$WISH_BLOB_ID_0#line=7',
  ]) {
    const parsed = parseFileMention(href);
    assert.ok(parsed?.kind === 'environment');
    assert.deepEqual(resolveEnvironmentMention(parsed.href, env, 'owner'), {
      kind: 'blob',
      owner: 'owner',
      id,
      line: 7,
    });
  }
  const local = parseFileMention('$WISH_TMPDIR/source%20%231%20%2520.ts#line=7');
  assert.ok(local?.kind === 'environment');
  assert.deepEqual(resolveEnvironmentMention(local.href, env, 'owner'), { kind: 'local', path, line: 7 });
});


test('workspace aliases resolve only from the owning session and preserve local coordinates', () => {
  const env = { WISH_WORKSPACE: '/home/me/my #workspace' };
  for (const prefix of ['$WISH_WORKSPACE', '${WISH_WORKSPACE}', '$%7BWISH_WORKSPACE%7D']) {
    const mention = parseFileMention(`${prefix}/source%20file.ts#line=7`);
    assert.ok(mention?.kind === 'environment');
    assert.deepEqual(resolveEnvironmentMention(mention.href, env, 'owner'), {
      kind: 'local', path: '/home/me/my #workspace/source file.ts', line: 7,
    });
    assert.equal(resolveEnvironmentMention(mention.href, {}, 'other'), undefined);
  }
});
