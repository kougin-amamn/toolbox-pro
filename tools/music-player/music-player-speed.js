'use strict';
/* 再生の速さ(倍速)。2026-11-28、docs/design/music-player.md の R-28。設定の欄(歯車)の中で選ぶ。
   0.5〜2 倍から選ぶ。標準では音程を保つ(速くしても声が高くならない)。「音程も変える」でテープの速回しのような音。
   選んだ速さと音程の扱いは、次の曲にも、開き直した時にも残す(localStorage)。
   速さはローカルと URL の両方の再生部品(localAudio・remoteAudio)に付ける。曲を替えても戻らないよう、defaultPlaybackRate にも入れる */
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const SPEED_KEY = 'music-player-speed';
let playbackSpeed = 1,
  keepPitch = true;
try {
  const saved = JSON.parse(localStorage.getItem(SPEED_KEY) || 'null');
  if (saved && SPEEDS.includes(saved.rate)) playbackSpeed = saved.rate;
  if (saved && typeof saved.keepPitch === 'boolean') keepPitch = saved.keepPitch;
} catch (e) {}

/* 1 → "1×"、0.75 → "0.75×" */
const speedLabel = (rate) => rate + '×';

function applySpeed() {
  for (const element of [localAudio, remoteAudio]) {
    element.defaultPlaybackRate = playbackSpeed;
    element.playbackRate = playbackSpeed;
    element.preservesPitch = keepPitch;
    element.webkitPreservesPitch = keepPitch; // 古い Safari
  }
  // A-B リピート中はボタンに「A-B」も出す(music-player-seek-tools.js)
  for (const option of $('speedOptions').children)
    option.setAttribute('aria-checked', String(Number(option.dataset.rate) === playbackSpeed));
  $('keepPitch').setAttribute('aria-checked', String(!keepPitch));
  refreshSettingsBadge();
  if (typeof updateMediaSession === 'function') updateMediaSession();
}
function saveSpeed() {
  try {
    localStorage.setItem(SPEED_KEY, JSON.stringify({ rate: playbackSpeed, keepPitch }));
  } catch (e) {}
}
function setSpeed(rate) {
  playbackSpeed = rate;
  saveSpeed();
  applySpeed();
}

$('speedOptions').replaceChildren(
  ...SPEEDS.map((rate) => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'btn speed-option';
    option.dataset.rate = rate;
    option.setAttribute('role', 'radio');
    option.textContent = speedLabel(rate);
    option.onclick = () => setSpeed(rate);
    return option;
  }),
);
$('keepPitch').onclick = () => {
  keepPitch = !keepPitch;
  saveSpeed();
  applySpeed();
};
// 曲を読み込むと速さが defaultPlaybackRate に戻るので、念のため読み込みの時にも付け直す
for (const element of [localAudio, remoteAudio])
  element.addEventListener('loadedmetadata', () => {
    if (element.playbackRate !== playbackSpeed) applySpeed();
  });
applySpeed();
