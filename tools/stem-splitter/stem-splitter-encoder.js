/* 書き出しのワーカー(普通のスクリプト)。1パートずつ受け取り、WAV か MP3(lamejs)にして返す。
   受け取る物: {key, part:{left,right}, format:'wav'|'mp3'}
   返す物: {type:'codec', event:'start'|'end'}(MP3 の部品を初めて読む時)/ {type:'done', key, blob} / {type:'error', key, message} */
importScripts('./stem-splitter-core.js');
var C = self.StemSplitterCore;
var LAME_URL = 'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js';
var MP3_KBPS = 192;
var MP3_FRAME = 1152; /* MP3 の1フレームのサンプル数 */

function toMp3(part) {
  if (!self.lamejs) {
    postMessage({ type: 'codec', event: 'start' });
    importScripts(LAME_URL);
    postMessage({ type: 'codec', event: 'end' });
  }
  var encoder = new lamejs.Mp3Encoder(2, C.SAMPLE_RATE, MP3_KBPS),
    blocks = [];
  for (var i = 0; i < part.left.length; i += MP3_FRAME) {
    var end = Math.min(i + MP3_FRAME, part.left.length);
    var data = encoder.encodeBuffer(C.toPcm16(part.left, i, end), C.toPcm16(part.right, i, end));
    if (data.length) blocks.push(data);
  }
  blocks.push(encoder.flush());
  return new Blob(blocks, { type: 'audio/mpeg' });
}

self.onmessage = function (event) {
  var data = event.data;
  try {
    var blob =
      data.format === 'wav'
        ? new Blob([C.toWav(data.part)], { type: 'audio/wav' })
        : toMp3(data.part);
    postMessage({ type: 'done', key: data.key, blob: blob });
  } catch (e) {
    postMessage({ type: 'error', key: data.key, message: (e && e.message) || String(e) });
  }
};
