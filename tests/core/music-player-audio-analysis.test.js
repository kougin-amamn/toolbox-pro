/* 音楽プレイヤーの音声情報の解析(docs/music-player-review.md の B-6)。
   MPEG-1 と MPEG-2 の Layer III(MP3)の、作ったフレームの並びから、サンプルレートとビットレートが読めること */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../../tools/music-player/music-player-audio-analysis.js'),
  'utf8',
);
const context = { window: {}, DataView, Uint8Array, BigInt };
vm.runInNewContext(source, context);
const analysis = context.window.MusicAudioAnalysis;

/* 同じヘッダのフレームを count 個並べた、ファイルの代わり(slice と arrayBuffer だけ) */
function frames(header, length, count) {
  const bytes = new Uint8Array(length * count);
  for (let i = 0; i < count; i++) bytes.set(header, i * length);
  return {
    size: bytes.length,
    slice: (start, end) => ({ arrayBuffer: async () => bytes.slice(start, end).buffer }),
  };
}

(async () => {
  // MPEG-1 Layer III・128kbps・44100Hz・モノラル: 1フレーム 417 バイト
  const mpeg1 = await analysis.inspect(frames([0xff, 0xfb, 0x90, 0xc0], 417, 40));
  assert.equal(mpeg1.format, 'MP3');
  assert.equal(mpeg1.sampleRate, 44100);
  assert.equal(mpeg1.bitrate, 128);
  assert.equal(mpeg1.channels, 'Mono');

  // MPEG-2 Layer III・64kbps・22050Hz・モノラル: 1フレーム 208 バイト(直す前は「不明」になった)
  const mpeg2 = await analysis.inspect(frames([0xff, 0xf3, 0x80, 0xc0], 208, 40));
  assert.ok(mpeg2, 'MPEG-2 の MP3 が見つからない');
  assert.equal(mpeg2.sampleRate, 22050);
  assert.equal(mpeg2.bitrate, 64);

  // MP3 でない物は null
  assert.equal(await analysis.inspect(frames([1, 2, 3, 4], 64, 8)), null);
  console.log('OK music-player-audio-analysis.test.js');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
