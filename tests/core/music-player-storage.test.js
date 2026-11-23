const assert = require('node:assert/strict');
const fs = require('node:fs'),
  vm = require('node:vm'),
  path = require('node:path');
const source = fs.readFileSync(
  path.join(__dirname, '../../tools/music-player/music-player-storage.js'),
  'utf8',
);
const tables = { tracks: new Map(), audio: new Map() };
const db = {
  objectStoreNames: { contains: (name) => name in tables },
  createObjectStore(name) {
    tables[name] = new Map();
  },
  close() {},
  transaction(name) {
    const tx = { oncomplete: null, onerror: null, onabort: null };
    tx.objectStore = () =>
      Object.fromEntries(
        ['put', 'get', 'getAll', 'delete'].map((method) => [
          method,
          (arg) => {
            const req = { onsuccess: null, onerror: null, result: undefined, error: null };
            queueMicrotask(() => {
              try {
                if (method === 'put') {
                  tables[name].set(arg.id, arg);
                  req.result = arg.id;
                }
                if (method === 'get') req.result = tables[name].get(arg);
                if (method === 'getAll') req.result = [...tables[name].values()];
                if (method === 'delete') tables[name].delete(arg);
                req.onsuccess?.({ target: req });
                queueMicrotask(() => tx.oncomplete?.());
              } catch (e) {
                req.error = e;
                req.onerror?.();
                tx.onerror?.();
              }
            });
            return req;
          },
        ]),
      );
    return tx;
  },
};
const indexedDB = {
  open() {
    const req = { result: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => {
      req.result = db;
      req.onsuccess?.();
    });
    return req;
  },
};
const context = {
  window: {
    indexedDB,
    navigator: { storage: { estimate: async () => ({ usage: 10, quota: 100 }) } },
  },
  indexedDB,
  navigator: { storage: { estimate: async () => ({ usage: 10, quota: 100 }) } },
};
vm.runInNewContext(source, context);
(async () => {
  const store = context.window.MusicStore;
  await store.remember({
    id: 'a',
    name: 'Song',
    file: { name: 'song.mp3', size: 123, lastModified: 5 },
  });
  assert.equal((await store.list())[0].name, 'Song');
  assert.equal((await store.list())[0].filename, 'song.mp3');
  assert.equal((await store.list())[0].lastModified, 5);
  assert.equal(await store.getAudio('a'), null);
  await store.saveAudio({ id: 'a', file: { size: 123 } });
  assert.equal((await store.getAudio('a')).size, 123);
  await store.removeAudio('a');
  assert.equal(await store.getAudio('a'), null);
  assert.equal((await store.estimate()).quota, 100);
  await store.removeTrack('a');
  assert.equal((await store.list()).length, 0);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
