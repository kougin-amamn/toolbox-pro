/* 音源分離の計算(docs/design/stem-splitter.md の 4.2) */
const C = require('../../tools/stem-splitter/stem-splitter-core.js');
const a = require('assert');

/* パートの順番と名前 */
a.deepEqual(
  C.STEMS.map((s) => s.key),
  ['vocals', 'drums', 'bass', 'other'],
);
a.equal(C.nameOf('bass'), 'ベース');
a.equal(C.rangeNameOf(5), '冒頭5秒');
a.equal(C.rangeNameOf(0), '曲全体');

/* 16bit: 端は -32768 と 32767、はみ出した値は切る */
a.deepEqual(
  Array.from(C.toPcm16(new Float32Array([-2, -1, 0, 0.5, 1, 3]), 1, 5)),
  [-32768, 0, 16384, 32767],
);

/* WAV の見出しと中身 */
const wav = new DataView(
  C.toWav({ left: new Float32Array([0.5, -0.5]), right: new Float32Array([1, 0]) }),
);
const text = (at) => String.fromCharCode(...[0, 1, 2, 3].map((i) => wav.getUint8(at + i)));
a.equal(wav.byteLength, 44 + 2 * 4);
a.equal(text(0) + text(8) + text(36), 'RIFFWAVEdata');
a.equal(wav.getUint32(24, true), 44100);
a.equal(wav.getUint16(22, true), 2);
a.deepEqual(
  [0, 1, 2, 3].map((i) => wav.getInt16(44 + i * 2, true)),
  [16384, 32767, -16384, 0],
);

/* 波形の山と列の範囲(全サンプルを1回ずつ受け持つ) */
a.deepEqual(
  C.peakOf([new Float32Array([0.125, -0.375, 0.25]), new Float32Array([0.625, 0, 0])], 0, 3),
  { min: -0.375, max: 0.625 },
);
let covered = 0;
for (let col = 0; col < 7; col++) {
  const r = C.columnRangeOf(col, 7, 100);
  a.equal(r.start, covered);
  covered = r.end;
}
a.equal(covered, 100);
a.deepEqual(C.columnRangeOf(9, 10, 3), {
  start: 2,
  end: 3,
}); /* 列がサンプルより多くても空にしない */

/* 分離の進み具合: 平均が分かるまでは終わった区間だけ、途中は 95% で止める、最後は 1 */
a.equal(C.separationFractionOf(0, 4, 5000, 0), 0);
a.equal(C.separationFractionOf(1, 4, 500, 1000), 1.5 / 4);
a.equal(C.separationFractionOf(1, 4, 9999, 1000), 1.95 / 4);
a.equal(C.separationFractionOf(4, 4, 9999, 1000), 1);
a.equal(C.separationFractionOf(0, 0, 0, 0), 0);

/* 文字 */
a.equal(C.formatDuration(44600), '45秒');
a.equal(C.formatDuration(65000), '1分05秒');
a.equal(C.formatDuration(-5), '0秒');
a.equal(C.formatElapsed(12.34), '12.3 ms');
a.equal(C.formatElapsed(1234), '1.23 秒');
a.equal(C.formatBytes(500), '1KB');
a.equal(C.formatBytes(1.25 * 1048576), '1.3MB');
a.equal(C.formatBytes(172 * 1048576), '172MB');
a.equal(C.formatPercent(0.999), '99%');
a.equal(C.formatPercent(2), '100%');
