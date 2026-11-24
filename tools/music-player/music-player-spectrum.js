/* 柱の高さの共通の基準(2026-11-25、docs/design/music-player.md の R-27)。window.MusicSpectrum
   2D・3D・3D バー・3D グリッドの全部が、ここで周波数を本数に分けて 0〜1 の強さにする。表示ごとに違うのは本数と最大の高さだけ。
   - 周波数: 40Hz〜16kHz を対数で均等に分ける。40Hz より低い音は曲にほとんど無く、スマホでは鳴らない。
     16kHz より高い音は MP3 などで削られていることが多い。どちらも、いつも空の柱になるので使わない
   - 1本の値: 帯域の中で一番強い点(平均だと、強い音が周りの弱い音で薄まる)。狭い低音の帯域で点が無い時は、いちばん近い点
   - 音の大きさの目盛り: 解析の標準(-100〜-30dB を 0〜255)
   - 高さの曲がり方: 1.2 乗。小さい音を少しだけ抑え、強い音を目立たせる(そのままと、3D の 1.45 乗の間) */
(function (root) {
  'use strict';
  const MIN_HZ = 40;
  const MAX_HZ = 16000;
  const CURVE = 1.2;

  const cache = new Map(); // 本数・解析の大きさごとの、帯域の範囲と作業用の配列

  /* count 本の帯域が受け持つ点の範囲 [first, end)。binCount は解析の点の数、sampleRate は音の速さ */
  function bandsOf(count, binCount, sampleRate) {
    const hzPerBin = sampleRate / 2 / binCount;
    const maxHz = Math.min(MAX_HZ, sampleRate / 2);
    const binAt = (step) => (MIN_HZ * Math.pow(maxHz / MIN_HZ, step / count)) / hzPerBin;
    return Array.from({ length: count }, (_, i) => {
      const first = Math.min(binCount - 1, Math.ceil(binAt(i)));
      const end = Math.min(binCount, Math.ceil(binAt(i + 1)));
      if (first < end) return [first, end];
      const nearest = Math.min(binCount - 1, Math.round(binAt(i + 0.5)));
      return [nearest, nearest + 1];
    });
  }

  /* 0〜255 の強さを、高さの割合 0〜1 に */
  const levelOf = (byte) => Math.pow(byte / 255, CURVE);

  /* 今の音を count 本の 0〜1 にする。返す配列は使い回すので、残したい時は写す */
  function levels(analyser, count) {
    const key = count + ':' + analyser.frequencyBinCount + '@' + analyser.context.sampleRate;
    let entry = cache.get(key);
    if (!entry) {
      entry = {
        bands: bandsOf(count, analyser.frequencyBinCount, analyser.context.sampleRate),
        data: new Uint8Array(analyser.frequencyBinCount),
        out: new Float32Array(count),
      };
      cache.set(key, entry);
    }
    analyser.getByteFrequencyData(entry.data);
    for (let i = 0; i < count; i++) {
      const [first, end] = entry.bands[i];
      let peak = 0;
      for (let k = first; k < end; k++) if (entry.data[k] > peak) peak = entry.data[k];
      entry.out[i] = levelOf(peak);
    }
    return entry.out;
  }

  const api = { MIN_HZ, MAX_HZ, CURVE, bandsOf, levelOf, levels };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MusicSpectrum = api;
})(typeof window !== 'undefined' ? window : globalThis);
