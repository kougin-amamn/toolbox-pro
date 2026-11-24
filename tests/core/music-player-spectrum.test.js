/* 柱の高さの共通の基準(docs/design/music-player.md の R-27) */
const assert = require('node:assert/strict');
const S = require('../../tools/music-player/music-player-spectrum.js');

// 偽の解析: 点の数 1024(fftSize 2048)、44.1kHz。fill(i) で点 i の強さを決める
const analyserOf = (fill, sampleRate = 44100, binCount = 1024) => ({
  frequencyBinCount: binCount,
  context: { sampleRate },
  getByteFrequencyData(out) {
    for (let i = 0; i < out.length; i++) out[i] = fill(i);
  },
});

// 帯域: 40Hz〜16kHz を隙間なく、低い順に、どれも空でなく分ける
for (const [count, rate] of [
  [24, 44100],
  [48, 44100],
  [24, 48000],
]) {
  const bands = S.bandsOf(count, 1024, rate);
  const hzPerBin = rate / 2 / 1024;
  assert.equal(bands.length, count);
  assert.equal(bands[0][0], Math.ceil(40 / hzPerBin), '最初は 40Hz から');
  assert.ok(Math.abs(bands[count - 1][1] * hzPerBin - 16000) < hzPerBin * 1.5, '最後は 16kHz まで');
  for (const [first, end] of bands) assert.ok(first < end, '空の帯域が無い');
  for (let i = 1; i < count; i++) assert.ok(bands[i][0] >= bands[i - 1][0], '低い順');
}

// 1本の値は帯域で一番強い点。曲がり方は 1.2 乗
assert.equal(S.levelOf(0), 0);
assert.equal(S.levelOf(255), 1);
assert.ok(Math.abs(S.levelOf(128) - Math.pow(128 / 255, 1.2)) < 1e-12);
const bands = S.bandsOf(24, 1024, 44100);
const [first, end] = bands[20]; // 幅のある高音の帯域
const spike = analyserOf((i) => (i === end - 1 ? 200 : i === first ? 50 : 0));
assert.ok(Math.abs(S.levels(spike, 24)[20] - S.levelOf(200)) < 1e-6, '平均ではなく一番強い点');

// 無音は全部 0、最大は全部 1
assert.ok(
  S.levels(
    analyserOf(() => 0),
    24,
  ).every((v) => v === 0),
);
assert.ok(
  S.levels(
    analyserOf(() => 255),
    48,
  ).every((v) => v === 1),
);
