const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const source = fs.readFileSync(
  path.join(__dirname, '../../tools/music-player/music-player-artwork.js'),
  'utf8',
);
const context = { window: {}, Blob, Uint8Array };
vm.runInNewContext(source, context);
const parse = context.window.MusicArtwork.parse;
function syn(n) {
  return [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
}
const image = Uint8Array.from([255, 216, 255, 217]);
for (const version of [3, 4]) {
  const payload = Uint8Array.from([0, ...Buffer.from('image/jpeg'), 0, 3, 0, ...image]);
  const length = payload.length;
  const frame = Uint8Array.from([
    ...Buffer.from('APIC'),
    ...(version === 4
      ? syn(length)
      : [(length >>> 24) & 255, (length >>> 16) & 255, (length >>> 8) & 255, length & 255]),
    0,
    0,
    ...payload,
  ]);
  const tag = Uint8Array.from([
    ...Buffer.from('ID3'),
    version,
    0,
    0,
    ...syn(frame.length),
    ...frame,
  ]);
  const blob = parse(tag);
  assert.ok(blob, 'expected APIC for ID3v2.' + version);
  assert.equal(blob.type, 'image/jpeg');
  assert.equal(blob.size, image.length);
}
assert.equal(parse(Uint8Array.from([1, 2, 3])), null);
console.log('ID3 album artwork parsing OK');
