import assert from 'node:assert/strict';
import test from 'node:test';
import { i18n } from '@wish-web/src/core/i18n/index.ts';
import { describeCodingPlanCheckError, describeError } from '@wish-web/src/core/i18n/errorMessages.ts';

const makeError = (code: string, stage: unknown, reason: unknown) => ({
  code, message: 'vendor text with synthetic-secret /private/path',
  details: { mcp_read: {stage, reason}, payload: 'not for display' },
});

test('recognized Coding Plan diagnostics distinguish discovery, invocation, decoding and validation in both locales', () => {
  const previous = i18n.locale.value;
  try {
    for (const [locale, phrases] of [
      ['en', [/required tool was not found/, /tool request was sent/, /content could not be read/, /format is not supported/]],
      ['zh', [/没有.*找到/, /已发送工具请求/, /无法读取其内容/, /结果格式不受支持/]],
    ] as const) {
      i18n.locale.value = locale;
      const pairs = [
        ['upstream.malformed', 'tools_list', 'tool_not_found'],
        ['upstream.malformed', 'tools_call', 'rpc_id'],
        ['fetch.check_failed', 'result_decode', 'nested_text_not_json'],
        ['fetch.check_failed', 'result_validate', 'reader_body'],
      ] as const;
      for (const [i, [code, stage, reason]] of pairs.entries()) {
        const rendered = describeCodingPlanCheckError(makeError(code, stage, reason), 'fallback');
        assert.match(rendered, phrases[i]!);
        assert.doesNotMatch(rendered, /vendor text|synthetic-secret|private\/path/);
      }
    }
  } finally { i18n.locale.value = previous; }
});

test('unknown and cross-stage diagnostics are never echoed; ordinary errors keep their behavior', () => {
  const previous = i18n.locale.value;
  try {
    i18n.locale.value = 'en';
    const search = (stage: unknown, reason: unknown) => describeCodingPlanCheckError(makeError('upstream.malformed', stage, reason), 'fallback');
    const generic = 'Could not read the upstream response.';
    assert.equal(search('result_decode', 'tool_not_found'), generic);
    assert.equal(search('__proto__', 'tool_not_found'), generic);
    assert.equal(search('tools_list', ['tool_not_found']), generic);
    assert.equal(search('tools_list', 'vendor text /private/path'), generic);
    assert.equal(describeCodingPlanCheckError(makeError('unknown', 'result_decode', 'tool_result'), 'fallback'), 'fallback');
    assert.match(describeCodingPlanCheckError({code:'upstream.failed', details:{status:429}}, 'fallback'), /limiting requests/);
    assert.equal(describeError(makeError('upstream.malformed', 'tools_list', 'tool_not_found')).original, 'vendor text with synthetic-secret /private/path');
  } finally { i18n.locale.value = previous; }
});
