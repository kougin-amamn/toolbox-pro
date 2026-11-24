/* Music Player hybrid storage: metadata persists; audio blobs only by explicit user choice. */
(function (root) {
  'use strict';
  const DB = 'toolbox-pro-music',
    VERSION = 1;
  function open() {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) {
        reject(new Error('IndexedDB非対応'));
        return;
      }
      const r = indexedDB.open(DB, VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('tracks'))
          db.createObjectStore('tracks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('audio'))
          db.createObjectStore('audio', { keyPath: 'id' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function transaction(store, mode, fn) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode),
          r = fn(tx.objectStore(store));
        let value;
        r.onsuccess = () => {
          value = r.result;
        };
        r.onerror = () => reject(r.error);
        tx.oncomplete = () => resolve(value);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }
  const put = (store, value) => transaction(store, 'readwrite', (s) => s.put(value));
  const get = (store, id) => transaction(store, 'readonly', (s) => s.get(id));
  const all = (store) => transaction(store, 'readonly', (s) => s.getAll());
  const remove = (store, id) => transaction(store, 'readwrite', (s) => s.delete(id));
  root.MusicStore = {
    async remember(track) {
      return put('tracks', {
        id: track.id,
        url: track.url || '',
        name: track.name,
        artist: track.artist || '',
        album: track.album || '',
        albumArtist: track.albumArtist || '',
        year: track.year || '',
        genre: track.genre || '',
        track: track.track || '',
        comment: track.comment || '',
        disc: track.disc || '',
        composer: track.composer || '',
        lyricist: track.lyricist || '',
        conductor: track.conductor || '',
        publisher: track.publisher || '',
        bpm: track.bpm || '',
        isrc: track.isrc || '',
        copyright: track.copyright || '',
        editedFields: track.editedFields || [],
        size: track.file?.size ?? track.size ?? 0,
        filename: track.file?.name ?? track.filename ?? '',
        lastModified: track.file?.lastModified ?? track.lastModified ?? 0,
        hash: track.hash || '',
      });
    },
    async list() {
      return all('tracks');
    },
    async saveAudio(track) {
      if (!track.file) throw new Error('保存する音源がありません');
      await put('audio', { id: track.id, blob: track.file });
    },
    async getAudio(id) {
      const result = await get('audio', id);
      return result?.blob || null;
    },
    async removeAudio(id) {
      return remove('audio', id);
    },
    async removeTrack(id) {
      await remove('audio', id);
      await remove('tracks', id);
    },
    async estimate() {
      return navigator.storage?.estimate?.() || null;
    },
  };
})(window);
