// PDF.js's generic build expects these APIs even on WebViews that lack them.
// Keep the inline copies in patches/pdfjs-dist@6.4.299.patch in sync. A real
// worker has its own globals; the same module also runs as a fake worker.
export function installLegacyBuiltins() {
  function defineMissing(owner: object, methods: Record<string, unknown>) {
    for (const [name, value] of Object.entries(methods)) {
      if (typeof Reflect.get(owner, name) !== 'function') {
        Object.defineProperty(owner, name, { value, writable: true, configurable: true });
      }
    }
  }

  function capability<T>(Ctor: PromiseConstructor) {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Ctor<T>((res, rej) => {
      if (resolve !== undefined || reject !== undefined) throw new TypeError('Promise executor already called');
      resolve = res;
      reject = rej;
    });
    if (typeof resolve !== 'function' || typeof reject !== 'function') {
      throw new TypeError('Expected Promise resolving functions');
    }
    return { promise, resolve, reject };
  }

  defineMissing(Promise, {
    withResolvers<T>(this: PromiseConstructor) {
      return capability<T>(this);
    },
    try<T, Args extends unknown[]>(this: PromiseConstructor, callback: (...args: Args) => T, ...args: Args) {
      const { promise, resolve, reject } = capability<T>(this);
      let result;
      try {
        // Unlike .then(), Promise.try invokes the callback immediately.
        result = callback(...args);
      } catch (error) {
        reject(error);
        return promise;
      }
      resolve(result);
      return promise;
    },
  });

  const { has, get, set } = Map.prototype;
  defineMissing(Map.prototype, {
    getOrInsert<K, V>(this: Map<K, V>, key: K, value: V) {
      if (has.call(this, key)) return get.call(this, key);
      set.call(this, key, value);
      return value;
    },
    getOrInsertComputed<K, V>(this: Map<K, V>, key: K, callback: (key: K) => V) {
      const exists = has.call(this, key);
      if (typeof callback !== 'function') throw new TypeError('Expected a Map insertion callback');
      if (exists) return get.call(this, key);
      const value = callback(key === 0 ? (0 as K) : key);
      set.call(this, key, value);
      return value;
    },
  });

  defineMissing(Math, {
    sumPrecise(numbers: Iterable<number>) {
      let whole = 0;
      let exact = 0n;
      let nonFinite = 0;
      let negativeZero = true;
      let bits: DataView | undefined;
      const implicitBit = 1n << 52n;
      for (const value of numbers) {
        if (typeof value !== 'number') throw new TypeError('Math.sumPrecise expects numbers');
        if (Object.is(value, -0)) continue;
        negativeZero = false;
        if (!Number.isFinite(value)) {
          nonFinite += value;
          continue;
        }
        // PDF.js often sums byte lengths. Stay on the number fast path while
        // the accumulated integers are exactly representable.
        const next = whole + value;
        if (Number.isSafeInteger(value) && Number.isSafeInteger(next)) {
          whole = next;
          continue;
        }
        // Accumulate in units of the least positive double (2^-1074), so
        // cancellation and intermediate overflow cannot discard bits.
        bits ??= new DataView(new ArrayBuffer(8));
        bits.setFloat64(0, value);
        const word = bits.getBigUint64(0);
        const exponent = (word >> 52n) & 0x7ffn;
        const fraction = word & (implicitBit - 1n);
        const units = exponent === 0n ? fraction : (implicitBit | fraction) << (exponent - 1n);
        exact += value < 0 ? -units : units;
      }
      if (nonFinite !== 0) return nonFinite;
      if (negativeZero) return -0;
      if (!bits) return whole;
      exact += BigInt(whole) << 1074n;
      const negative = exact < 0n;
      const units = negative ? -exact : exact;
      // Round the exact sum once (nearest, ties to even), then scale it back.
      const drop = Math.max(0, units.toString(2).length - 53);
      let mantissa = units >> BigInt(drop);
      if (drop > 0) {
        const remainder = units - (mantissa << BigInt(drop));
        const half = 1n << BigInt(drop - 1);
        if (remainder > half || (remainder === half && (mantissa & 1n) !== 0n)) mantissa++;
      }
      return (negative ? -1 : 1) * Number(mantissa) * 2 ** (drop - 1074);
    },
  });
}
