// Run: node --test tests/music-player-v1.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const base = path.resolve(__dirname, '../tools/music-player');
const read = (name) => fs.readFileSync(path.join(base, name), 'utf8');
test('all player scripts parse as JavaScript', () => {
  for (const file of fs.readdirSync(base).filter((x) => /^music-player-.*\.js$/.test(x)))
    assert.doesNotThrow(() => new vm.Script(read(file), { filename: file }), file);
});
test('HTML references every local script in a valid order', () => {
  const html = read('music-player.html');
  const scripts = [
    ...html.matchAll(/<script\s+src="\.\/(music-player-[^"?]+\.js)(?:\?[^"]*)?"\s*><\/script>/g),
  ].map((x) => x[1]);
  for (const file of scripts) assert.ok(fs.existsSync(path.join(base, file)), file);
  assert.ok(scripts.indexOf('music-player-core.js') < scripts.indexOf('music-player-playback.js'));
  assert.ok(
    scripts.indexOf('music-player-playback.js') < scripts.indexOf('music-player-media-session.js'),
  );
});
test('URL registration does not trigger an automatic download', () => {
  const src = read('music-player-playback.js');
  const registration = src.match(
    /\$\('urlAddForm'\)\.onsubmit = [\s\S]*?(?=\nfunction setTagEdit)/,
  )?.[0];
  assert.ok(registration);
  assert.doesNotMatch(registration, /enrichRemote\(|saveRemoteAudio\(/);
});
test('URL save is explicit and remains CORS-limited', () => {
  const src = read('music-player-playback.js');
  assert.match(src, /if \(a === 'save'\)/);
  assert.match(src, /await saveRemoteAudio\(t\)/);
  assert.match(src, /fetch\(t\.url, \{ mode: 'cors' \}\)/);
});
test('Media Session registers playback controls', () => {
  const handlers = {};
  const navigator = {
    mediaSession: {
      setActionHandler: (name, fn) => {
        handlers[name] = fn;
      },
    },
  };
  const ctx = {
    navigator,
    MediaMetadata: class {},
    audio: { play: () => Promise.resolve(), pause: () => {}, currentTime: 0, duration: 100 },
    current: null,
    artUrls: new Map(),
    next: () => {},
    $: () => ({ click: () => {} }),
    console,
  };
  vm.runInNewContext(read('music-player-media-session.js'), ctx);
  for (const action of [
    'play',
    'pause',
    'previoustrack',
    'nexttrack',
    'seekto',
    'seekbackward',
    'seekforward',
  ])
    assert.equal(typeof handlers[action], 'function');
  handlers.seekto({ seekTime: 40 });
  assert.equal(ctx.audio.currentTime, 40);
  handlers.seekbackward({ seekOffset: 10 });
  assert.equal(ctx.audio.currentTime, 30);
});
