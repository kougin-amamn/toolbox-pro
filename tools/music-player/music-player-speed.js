'use strict';
/* 再生の速さ(倍速)。2026-11-28、docs/design/music-player.md の R-28。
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
  // 逆再生中は「逆」も出す(music-player-reverse.js。後から読むので、まだ無い時は typeof で見る)
  const repeating = typeof abActive === 'function' && abActive();
  const reversing = typeof reverseOn !== 'undefined' && reverseOn;
  const button = $('speedToggle');
  button.textContent =
    (reversing ? '逆 ' : '') + speedLabel(playbackSpeed) + (repeating ? ' A-B' : '');
  button.classList.toggle('changed', playbackSpeed !== 1 || repeating || reversing);
  button.setAttribute(
    'aria-label',
    '再生の速さ：' +
      playbackSpeed +
      '倍' +
      (reversing ? '、逆再生中' : '') +
      (repeating ? '、A-B リピート中' : ''),
  );
  for (const option of $('speedOptions').children)
    option.setAttribute('aria-checked', String(Number(option.dataset.rate) === playbackSpeed));
  $('keepPitch').setAttribute('aria-checked', String(!keepPitch));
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

function closeSpeed() {
  $('speedPopover').hidden = true;
  $('speedToggle').setAttribute('aria-expanded', 'false');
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
$('speedToggle').onclick = () => {
  closeEq();
  closeVolume();
  const p = $('speedPopover');
  p.hidden = !p.hidden;
  $('speedToggle').setAttribute('aria-expanded', String(!p.hidden));
};
// 音量・イコライザを開いた時は、速さの欄を閉じる
$('volumeToggle').addEventListener('click', closeSpeed);
$('eqToggle').addEventListener('click', closeSpeed);
$('keepPitch').onclick = () => {
  keepPitch = !keepPitch;
  saveSpeed();
  applySpeed();
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('speedPopover').hidden) {
    closeSpeed();
    $('speedToggle').focus();
  }
});
document.addEventListener('pointerdown', (e) => {
  if (
    !$('speedPopover').hidden &&
    !$('speedPopover').contains(e.target) &&
    !$('speedToggle').contains(e.target)
  )
    closeSpeed();
});
// 曲を読み込むと速さが defaultPlaybackRate に戻るので、念のため読み込みの時にも付け直す
for (const element of [localAudio, remoteAudio])
  element.addEventListener('loadedmetadata', () => {
    if (element.playbackRate !== playbackSpeed) applySpeed();
  });
applySpeed();
