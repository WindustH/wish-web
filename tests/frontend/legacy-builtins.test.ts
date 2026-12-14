import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { installLegacyBuiltins } from '@wish-web/src/core/util/legacyBuiltins.ts';
import { webSource } from '../source.mjs';

const workerFiles = ['pdf.worker.mjs', 'pdf.worker.min.mjs'];
const workerPrefixes = workerFiles.map((file) => {
  const source = readFileSync(webSource(`node_modules/pdfjs-dist/build/${file}`), 'utf8');
  return source.slice(0, source.indexOf('/**'));
});
const installers = [
  ['main', `${installLegacyBuiltins.toString()}\ninstallLegacyBuiltins();`],
  // Both workers ship the identical shim (asserted below); exercise it once.
  [workerFiles[0], workerPrefixes[0]],
];
const builtins = `
  const methods = [
    [Promise, 'withResolvers'], [Promise, 'try'],
    [Map.prototype, 'getOrInsert'], [Map.prototype, 'getOrInsertComputed'], [Math, 'sumPrecise'],
  ];
  const descriptor = ([owner, key]) => Object.getOwnPropertyDescriptor(owner, key);
`;

for (const [name, install] of installers) {
  test(`${name}: installs only missing builtins with native property attributes`, () => {
    runInNewContext(
      `'use strict'; ${builtins}
      delete Math.sumPrecise;
      const existing = methods.map(descriptor);
      {
        ${install}
      }
      const installed = methods.map(descriptor);
      for (let i = 0; i < methods.length; i++) {
        const [, key] = methods[i];
        if (existing[i]) assert.deepEqual(installed[i], existing[i]);
        else {
          const { value, enumerable, writable, configurable } = installed[i];
          assert.equal(typeof value, 'function');
          assert.equal(value.name, key);
          assert.deepEqual([enumerable, writable, configurable], [false, true, true]);
        }
      }
      {
        ${install}
      }
      assert.deepEqual(methods.map(descriptor), installed);`,
      { assert },
    );
  });

  test(`${name}: Promise and Map semantics in a realm missing all five APIs`, async () => {
    await runInNewContext(
      `'use strict'; ${builtins}
      for (const [owner, key] of methods) delete owner[key];
      ${install}
      (async () => {
        class SubPromise extends Promise {}
        const { promise, resolve, reject } = SubPromise.withResolvers();
        assert.ok(promise instanceof SubPromise);
        resolve(42);
        reject(Error('ignored after resolution'));
        assert.equal(await promise, 42);
        const error = Error('rejected');
        const rejected = Promise.withResolvers();
        rejected.reject(error);
        await assert.rejects(rejected.promise, e => e === error);
        assert.throws(() => Promise.withResolvers.call(null), TypeError);

        let called = false;
        const attempt = SubPromise.try((a, b) => {
          called = true;
          return Promise.resolve(a + b);
        }, 19, 23);
        assert.equal(called, true, 'Promise.try callback runs before returning');
        assert.ok(attempt instanceof SubPromise);
        assert.equal(await attempt, 42);
        await assert.rejects(Promise.try(() => { throw error; }), e => e === error);
        await assert.rejects(Promise.try(null), e => e instanceof TypeError);

        const map = new Map([['stored', undefined]]);
        assert.equal(map.getOrInsert('stored', 1), undefined);
        assert.equal(map.getOrInsertComputed('stored', () => assert.fail('cached key')), undefined);
        assert.throws(() => map.getOrInsertComputed('stored', null), TypeError);
        assert.equal(map.getOrInsert(NaN, 1), 1);
        assert.equal(map.getOrInsert(NaN, 2), 1);
        assert.equal(map.getOrInsertComputed(-0, key => {
          assert.equal(key, 0, 'normalize negative zero');
          map.set(key, 1);
          return 2;
        }), 2);
        assert.equal(map.get(0), 2, 'uses callback result even if the callback inserts the key');
        assert.throws(() => map.getOrInsertComputed('new', () => { throw error; }), e => e === error);
        assert.equal(map.has('new'), false);
        assert.throws(() => Map.prototype.getOrInsert.call({}, 0, 0), TypeError);
      })();`,
      { assert },
    );
  });

  test(`${name}: exact finite sums, IEEE special values, and iterable validation`, () => {
    runInNewContext(
      `'use strict'; delete Math.sumPrecise;
      ${install}
      const sum = Math.sumPrecise;
      assert.equal(sum([]), -0);
      assert.equal(sum([-0, -0]), -0);
      assert.equal(sum([0, -0]), 0);
      assert.equal(sum([1, -1]), 0);
      assert.equal(sum(new Set([10, -5, 2])), 7);
      assert.equal(sum([1e16, 1, -1e16]), 1);
      assert.equal(sum([0.1, 0.2]), 0.30000000000000004);
      assert.equal(sum([1, 2**-53]), 1, 'ties round to even');
      assert.equal(sum([1, 2**-53, Number.MIN_VALUE]), 1 + Number.EPSILON, 'no double rounding');
      const max = Number.MAX_VALUE;
      assert.equal(sum([max, max, -max]), max, 'intermediate overflow can cancel');
      assert.equal(sum([max, Number.MIN_VALUE, -max]), Number.MIN_VALUE);
      assert.equal(sum([max, max]), Infinity);
      assert.equal(sum([-Infinity, 42]), -Infinity);
      assert.ok(Number.isNaN(sum([Infinity, -Infinity])));
      assert.ok(Number.isNaN(sum([NaN, 2])));
      assert.throws(() => sum(null), TypeError);
      let closed = false;
      function* invalid() {
        try { yield NaN; yield '2'; } finally { closed = true; }
      }
      assert.throws(() => sum(invalid()), TypeError);
      assert.equal(closed, true, 'invalid elements close the iterator');`,
      { assert },
    );
  });
}

test('both installed PDF.js workers use the shim exercised above', () => {
  assert.equal(workerPrefixes[0], workerPrefixes[1]);
});
