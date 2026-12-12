import type { DraftFileAdapter } from '../index.ts';

const OPEN_TIMEOUT_MS = 2_000;
const TRANSACTION_TIMEOUT_MS = 3_000;

// Keep the existing database name so upgrades also clear the previous account's cache.
export const createBrowserResponseCache = (databaseName = 'wish-response-cache') =>
  createBrowserObjectStore(databaseName, 'responses');

export function createBrowserObjectStore(databaseName: string, store: string): DraftFileAdapter {
  let database: Promise<IDBDatabase | null> | undefined;
  function open(): Promise<IDBDatabase | null> {
    if (database) return database;
    const attempt = new Promise<IDBDatabase | null>((resolve) => {
      let settled = false;
      const fail = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(null);
      };
      const timer = setTimeout(fail, OPEN_TIMEOUT_MS);
      try {
        const request = indexedDB.open(databaseName, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(store);
        request.onerror = request.onblocked = fail;
        request.onsuccess = () => {
          const db = request.result;
          if (settled) {
            db.close();
            return;
          }
          settled = true;
          clearTimeout(timer);
          const forget = () => {
            if (database === attempt) database = undefined;
          };
          db.onclose = forget; // Some engines close the handle when reclaiming storage.
          db.onversionchange = () => {
            forget();
            db.close();
          };
          resolve(db);
        };
      } catch {
        fail();
      }
    });
    database = attempt;
    void attempt.then((db) => {
      if (!db && database === attempt) database = undefined;
    });
    return attempt;
  }
  async function transaction(
    mode: IDBTransactionMode,
    request: (store: IDBObjectStore) => IDBRequest,
  ): Promise<unknown> {
    const own = open();
    const db = await own;
    if (!db || own !== database) return undefined;
    let tx: IDBTransaction;
    try {
      tx = db.transaction(store, mode);
    } catch (cause) {
      if ((cause as DOMException)?.name === 'InvalidStateError' && database === own) {
        database = undefined;
        db.close();
      }
      throw cause;
    }
    return new Promise((resolve, reject) => {
      const fail = (reason: unknown) => {
        clearTimeout(timer);
        reject(reason);
      };
      const timer = setTimeout(() => {
        try {
          tx.abort();
        } catch {
          /* already closed */
        }
        fail(new Error('IndexedDB transaction timed out'));
      }, TRANSACTION_TIMEOUT_MS);
      try {
        const result = request(tx.objectStore(store));
        tx.oncomplete = () => {
          clearTimeout(timer);
          resolve(result.result);
        };
        tx.onabort = tx.onerror = () => fail(tx.error ?? new Error('IndexedDB transaction failed'));
      } catch (cause) {
        try {
          tx.abort();
        } catch {
          /* already closed */
        }
        fail(cause);
      }
    });
  }
  return {
    read: (key) => transaction('readonly', (store) => store.get(key)),
    async write(key, value) {
      const saved = await transaction('readwrite', (store) => store.put(value, key));
      if (saved !== key) throw new Error('Local storage unavailable');
    },
    async remove(key) {
      await transaction('readwrite', (store) => store.delete(key));
    },
    async clear() {
      await transaction('readwrite', (store) => store.clear());
    },
  };
}
