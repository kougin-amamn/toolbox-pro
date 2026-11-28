'use strict';
/* 10秒戻る・進むと、A-B リピート(2026-11-28、docs/design/music-player.md の R-29・R-30)。
   - 10秒戻る・進む: 再生中の画面の2段目、速さのボタンの左右
   - A-B リピート: 速さの欄の下で、A(始まり)と B(終わり)を今の位置に決める。B まで来たら A に戻る。
     曲を替えると解除する。決めた範囲は再生位置のバーの上に色の帯で出す */
const SKIP_SECONDS = 10;
const AB_MIN_GAP = 0.5; // A と B の間は 0.5 秒以上
let abA = null,
  abB = null,
  abTrack = null;

/* ---- 10秒戻る・進む ---- */
function skipBy(seconds) {
  if (!current || !Number.isFinite(audio.duration)) return;
  audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + seconds));
}
$('back10').onclick = () => skipBy(-SKIP_SECONDS);
$('forward10').onclick = () => skipBy(SKIP_SECONDS);

/* ---- A-B リピート ---- */
const abActive = () => abA !== null && abB !== null && current === abTrack;

function renderAb() {
  const set = abA !== null && current === abTrack;
  $('abStatus').textContent = !set
    ? '未設定'
    : 'A ' + time(abA) + (abB !== null ? ' → B ' + time(abB) : ' → B を決めてください');
  $('abSetB').disabled = !set;
  $('abClear').disabled = !set;
  // 再生位置のバーの上の帯(A だけの時は細い印)
  const band = $('abBand'),
    duration = audio.duration;
  band.hidden = !set || !Number.isFinite(duration) || duration <= 0;
  if (!band.hidden) {
    const from = (abA / duration) * 100,
      to = abB !== null ? (abB / duration) * 100 : from;
    band.style.setProperty('--ab-from', from + '%');
    band.style.setProperty('--ab-width', Math.max(0.6, to - from) + '%');
    band.classList.toggle('only-a', abB === null);
  }
  applySpeed(); // 速さのボタンに「A-B」を出す
}
function clearAb() {
  abA = abB = abTrack = null;
  renderAb();
}
$('abSetA').onclick = () => {
  if (!current) return msg('曲を再生してから A を決めてください');
  abTrack = current;
  abA = audio.currentTime;
  if (abB !== null && abB < abA + AB_MIN_GAP) abB = null;
  renderAb();
};
$('abSetB').onclick = () => {
  if (abA === null || current !== abTrack) return msg('先に A を決めてください');
  const t = audio.currentTime;
  if (t < abA + AB_MIN_GAP) return msg('B は A より後(0.5秒以上)にしてください');
  abB = t;
  renderAb();
};
$('abClear').onclick = clearAb;

// B まで来たら A に戻る。timeupdate は間隔が粗い(約0.25秒)ので、再生中は細かく見る
setInterval(() => {
  if (abTrack && current !== abTrack) return clearAb(); // 曲を替えた
  if (abActive() && !audio.paused && audio.currentTime >= abB) audio.currentTime = abA;
}, 50);
for (const element of [localAudio, remoteAudio])
  element.addEventListener('loadedmetadata', renderAb);
renderAb();
