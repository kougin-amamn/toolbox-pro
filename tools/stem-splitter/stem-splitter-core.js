/* 音源分離の計算(画面に依存しない。Node と書き出しのワーカーでも使う)。window.StemSplitterCore / self.StemSplitterCore
   パートの名前と順番、手順の名前、WAV と 16bit PCM への変換、波形の山、進み具合と時間の文字 */
(function (root) {
  'use strict';
  var SAMPLE_RATE = 44100;

  /* 画面に出す順番と名前。キーはモデルの出力の名前 */
  var STEMS = [
    { key: 'vocals', name: '歌声' },
    { key: 'drums', name: 'ドラム' },
    { key: 'bass', name: 'ベース' },
    { key: 'other', name: 'その他' },
  ];
  /* 進み具合のバーの上に並べる手順 */
  var STEPS = ['読み込み', '準備', '分離', '書き出し'];
  /* 分析範囲の選択肢の値(秒。0 は曲全体)の名前 */
  function rangeNameOf(seconds) {
    return seconds ? '冒頭' + seconds + '秒' : '曲全体';
  }

  function nameOf(key) {
    for (var i = 0; i < STEMS.length; i++) if (STEMS[i].key === key) return STEMS[i].name;
    return key;
  }

  /* -1〜1 の値を 16bit の整数に */
  function sampleToInt16(x) {
    var v = Math.max(-1, Math.min(1, x));
    return Math.round(v * (v < 0 ? 32768 : 32767));
  }
  /* 1チャンネルの [start, end) を Int16Array に(MP3 の書き出しで使う) */
  function toPcm16(input, start, end) {
    var pcm = new Int16Array(end - start);
    for (var i = start; i < end; i++) pcm[i - start] = sampleToInt16(input[i]);
    return pcm;
  }
  /* ステレオの {left, right} を 44.1kHz・16bit の WAV に */
  function toWav(part) {
    var left = part.left,
      right = part.right,
      n = left.length;
    var buffer = new ArrayBuffer(44 + n * 4),
      view = new DataView(buffer);
    function tag(at, text) {
      for (var i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
    }
    tag(0, 'RIFF');
    view.setUint32(4, buffer.byteLength - 8, true);
    tag(8, 'WAVE');
    tag(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); /* PCM */
    view.setUint16(22, 2, true); /* 2ch */
    view.setUint32(24, SAMPLE_RATE, true);
    view.setUint32(28, SAMPLE_RATE * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);
    tag(36, 'data');
    view.setUint32(40, n * 4, true);
    for (var i = 0; i < n; i++) {
      view.setInt16(44 + 4 * i, sampleToInt16(left[i]), true);
      view.setInt16(46 + 4 * i, sampleToInt16(right[i]), true);
    }
    return buffer;
  }

  /* 波形の1列 [start, end) の山(全チャンネルの最小と最大) */
  function peakOf(channels, start, end) {
    var min = 0,
      max = 0;
    for (var c = 0; c < channels.length; c++) {
      var ch = channels[c];
      for (var i = start; i < end; i++) {
        var v = ch[i];
        if (v < min) min = v;
        else if (v > max) max = v;
      }
    }
    return { min: min, max: max };
  }
  /* 列 col(全 columns 列)が受け持つサンプルの範囲 */
  function columnRangeOf(col, columns, length) {
    var start = Math.floor((col * length) / columns);
    var end = Math.min(length, Math.max(start + 1, Math.floor(((col + 1) * length) / columns)));
    return { start: start, end: end };
  }

  /* 分離の進み具合(0〜1)。終わった区間に、今の区間の経過を平均の時間で見積もって足す(最大 95% まで)。
     まだ1区間も終わっていない時は平均が分からないので、終わった区間だけで数える */
  function separationFractionOf(done, total, msInSegment, averageMs) {
    if (!total) return 0;
    var part = averageMs > 0 ? Math.min(0.95, Math.max(0, msInSegment) / averageMs) : 0;
    return Math.min(1, (Math.min(done, total) + (done < total ? part : 0)) / total);
  }

  /* 残り時間などの文字: 45秒 / 1分05秒 */
  function formatDuration(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    return s < 60 ? s + '秒' : Math.floor(s / 60) + '分' + String(s % 60).padStart(2, '0') + '秒';
  }
  /* 処理時間の表の文字: 12.3 ms / 1.23 秒 */
  function formatElapsed(ms) {
    return ms < 1000 ? ms.toFixed(1) + ' ms' : (ms / 1000).toFixed(2) + ' 秒';
  }
  /* 大きさ: 850KB / 1.2MB / 172MB */
  function formatBytes(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + 'KB';
    var mb = bytes / 1048576;
    return (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + 'MB';
  }
  /* 進み具合の割合の文字: 0〜100% */
  function formatPercent(fraction) {
    return Math.floor(Math.max(0, Math.min(1, fraction)) * 100) + '%';
  }

  var api = {
    SAMPLE_RATE: SAMPLE_RATE,
    STEMS: STEMS,
    STEPS: STEPS,
    nameOf: nameOf,
    rangeNameOf: rangeNameOf,
    toPcm16: toPcm16,
    toWav: toWav,
    peakOf: peakOf,
    columnRangeOf: columnRangeOf,
    separationFractionOf: separationFractionOf,
    formatDuration: formatDuration,
    formatElapsed: formatElapsed,
    formatBytes: formatBytes,
    formatPercent: formatPercent,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StemSplitterCore = api;
})(typeof self !== 'undefined' ? self : this);
