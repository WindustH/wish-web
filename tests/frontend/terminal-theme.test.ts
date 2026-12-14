import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTerminalTheme, terminalThemeSizeLimit } from '@wish-web/src/ui/terminalThemeImport.ts';

test('terminal JSON themes normalize xterm and Wish envelopes and ignore metadata', () => {
  const wrappers: ((colors: Record<string, string>) => object)[] = [
    colors => colors,
    colors => ({ colors }),
    colors => ({ theme: colors }),
    colors => ({ terminal: { colors } }),
  ];
  for (const wrap of wrappers) {
    assert.deepEqual(parseTerminalTheme(JSON.stringify(wrap({ background: '#AbC', cursorColor: '#123456', name: 'My theme' }))), { background: '#aabbcc', cursor: '#123456' });
  }
});
test('terminal theme parsing rejects incomplete, unsupported and oversized palettes atomically', () => {
  for (const value of [null, [], {}, { name: 'Only metadata' }, { background: '#123456', red: 'url(https://example.com)' }, { foreground: '#123456ff' }, { cursor: 123 }]) {
    assert.throws(() => parseTerminalTheme(JSON.stringify(value)), /theme_/);
  }
  assert.throws(() => parseTerminalTheme('{'), /theme_format/);
  assert.throws(() => parseTerminalTheme(' '.repeat(terminalThemeSizeLimit + 1)), /theme_size/);
});
