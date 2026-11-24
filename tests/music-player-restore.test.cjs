// Isolated restoration regression tests; no user browser data is accessed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(
  path.join(__dirname, '../tools/music-player/music-player-playback.js'),
  'utf8',
);
// 整形した形(docs/format.md)で探す: 起動時の復元は MusicStore.list() から、次の行頭の render(); の前まで
const start = source.indexOf('MusicStore.list()');
const end = source.indexOf('\nrender();', start);
assert.ok(start >= 0 && end > start, 'restore startup code must be found');
const restore = source.slice(start, end);
async function run(saved, blobs = {}, errors = []) {
  const tracks = [],
    savedAudioIds = new Set(),
    deleted = [],
    reads = [],
    art = [],
    analyses = [];
  let renders = 0;
  const MusicStore = {
    list: async () => saved,
    getAudio: async (id) => blobs[id] || null,
    removeTrack: async (id) => {
      deleted.push(id);
    },
  };
  const ctx = {
    MusicStore,
    tracks,
    savedAudioIds,
    readTags: (t) => reads.push(t.id),
    readArt: (t) => art.push(t.id),
    analyzeAudio: (t) => analyses.push(t.id),
    render: () => renders++,
    msg: (s) => errors.push(s),
    console,
  };
  vm.runInNewContext(restore, ctx);
  await new Promise((resolve) => setImmediate(resolve));
  return { tracks, savedAudioIds, deleted, reads, art, analyses, errors, renders };
}
test('saved local audio blob is restored', async () => {
  const r = await run([{ id: 'saved', name: 'saved.mp3' }], { saved: { size: 123 } });
  assert.equal(r.tracks.length, 1);
  assert.equal(r.tracks[0].file.size, 123);
  assert.ok(r.savedAudioIds.has('saved'));
  assert.deepEqual(r.deleted, []);
  assert.deepEqual(r.reads, ['saved']);
});
test('URL-only track is restored without downloading', async () => {
  const r = await run([{ id: 'url', name: 'radio', url: 'https://example.com/radio.mp3' }]);
  assert.equal(r.tracks.length, 1);
  assert.equal(r.tracks[0].file, null);
  assert.deepEqual(r.deleted, []);
});
test('unpersisted local track metadata must survive reload for relinking', async () => {
  const r = await run([{ id: 'unsaved', name: 'unsaved.mp3', filename: 'unsaved.mp3', size: 42 }]);
  assert.deepEqual(r.deleted, [], 'never silently delete metadata when audio blob is missing');
  assert.equal(r.tracks.length, 1, 'retain track as unavailable, for user re-selection');
  assert.equal(r.tracks[0].file, null);
});
test('missing saved blob must not erase metadata', async () => {
  const r = await run([{ id: 'lost', name: 'lost.mp3' }]);
  assert.deepEqual(r.deleted, []);
  assert.equal(r.tracks.length, 1);
});
