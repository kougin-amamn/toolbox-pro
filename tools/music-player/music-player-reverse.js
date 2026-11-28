'use strict';
/* 逆再生(2026-11-28、docs/design/music-player.md の R-32)。設定で「逆再生を使う」を入れた時だけ、速さの欄に切り替えが出る。
   作り: 曲全体をデコードして後ろから前へ並べ替え、WAV にして、いつもの再生部品(localAudio)で流す。
   こうすると、再生・一時停止・音量・イコライザ・ビジュアライザー・倍速・曲の終わりで次へ、が今のまま動く。
   - 入れた時は、今の位置から曲の始まりへ向かって流れる。切った時は、その位置から普通に流れる
   - 再生位置のバーは左右を反転し、時間は元の曲の位置で出す(つまみが右から左へ進む)
   - 曲を替えると(曲の始まりまで来て次の曲へ進んだ時も)、逆再生は切れる
   - 使えるのは端末のファイルと保存した URL の曲(t.file がある曲)。A-B リピートは切り替えの時に解除する */
let reverseOn = false,
  reverseUrl = null,
  reverseTrack = null,
  reverseBuilding = false;

/* 曲のファイル → 逆に並べた 16bit の WAV(Blob) */
async function reversedWavOf(file) {
  const bytes = await file.arrayBuffer();
  const Context = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const decoded = await new Context(1, 1, 44100).decodeAudioData(bytes);
  const channels = Math.min(2, decoded.numberOfChannels),
    length = decoded.length,
    rate = decoded.sampleRate;
  const data = Array.from({ length: channels }, (_, c) => decoded.getChannelData(c));
  const buffer = new ArrayBuffer(44 + length * channels * 2),
    view = new DataView(buffer);
  const tag = (at, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  tag(0, 'RIFF');
  view.setUint32(4, buffer.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, length * channels * 2, true);
  let at = 44;
  for (let i = length - 1; i >= 0; i--)
    for (let c = 0; c < channels; c++, at += 2) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      view.setInt16(at, Math.round(v * (v < 0 ? 32768 : 32767)), true);
    }
  return new Blob([buffer], { type: 'audio/wav' });
}

const waitForMetadata = (element) =>
  new Promise((resolve, reject) => {
    element.addEventListener('loadedmetadata', resolve, { once: true });
    element.addEventListener('error', reject, { once: true });
  });

function renderReverse() {
  $('reverseToggle').setAttribute('aria-checked', String(reverseOn));
  $('reverseToggle').disabled = reverseBuilding;
  document.body.classList.toggle('reverse-play', reverseOn);
  $('reverseLabel').textContent = reverseBuilding ? '逆再生(準備中…)' : '逆再生';
  applySpeed(); // 速さのボタンに「逆」を出す
}
function forgetReverse() {
  if (reverseUrl) URL.revokeObjectURL(reverseUrl);
  reverseOn = false;
  reverseUrl = null;
  reverseTrack = null;
  renderReverse();
}

async function setReverse(on) {
  if (reverseBuilding || on === reverseOn) return;
  const t = current;
  if (!t) return msg('曲を再生してから切り替えてください');
  if (on && !t.file) return msg('保存していない URL の曲は逆再生できません。先に保存してください');
  const wasPlaying = !audio.paused,
    duration = audio.duration,
    position = audio.currentTime;
  if (typeof clearAb === 'function') clearAb();
  audio.pause();
  if (on) {
    reverseBuilding = true;
    renderReverse();
    let blob;
    try {
      blob = await reversedWavOf(t.file);
    } catch (e) {
      console.warn('逆再生の準備に失敗', e);
      reverseBuilding = false;
      renderReverse();
      if (wasPlaying) audio.play().catch(() => {});
      return msg('この曲は逆再生できませんでした(メモリが足りない時など)');
    }
    reverseBuilding = false;
    if (current !== t) return renderReverse(); // 準備の間に曲が替わった
    reverseUrl = URL.createObjectURL(blob);
    reverseTrack = t;
    reverseOn = true;
    audio.src = reverseUrl;
  } else {
    const back = Number.isFinite(duration) ? duration - position : 0;
    if (reverseUrl) URL.revokeObjectURL(reverseUrl);
    reverseOn = false;
    reverseUrl = null;
    reverseTrack = null;
    audio.src = objectUrl || t.url;
    await waitForMetadata(audio).catch(() => {});
    audio.currentTime = Math.max(0, Math.min(audio.duration || 0, back));
    renderReverse();
    if (wasPlaying) audio.play().catch(() => {});
    return;
  }
  await waitForMetadata(audio).catch(() => {});
  audio.currentTime = Math.max(0, (audio.duration || 0) - position);
  renderReverse();
  showOriginalTime();
  if (wasPlaying) audio.play().catch(() => {});
}

$('reverseToggle').onclick = () => setReverse(!reverseOn);
onSettingsChange((settings) => {
  $('reverseRow').hidden = !settings.reverse;
  if (!settings.reverse && reverseOn) setReverse(false);
});

// 逆再生中は、時間を元の曲の位置で出す(いつもの表示の後に書き直す。localAudio の ontimeupdate は先に付いている)
function showOriginalTime() {
  if (reverseOn && audio === localAudio && Number.isFinite(audio.duration))
    $('elapsed').textContent = time(Math.max(0, audio.duration - audio.currentTime));
}
localAudio.addEventListener('timeupdate', showOriginalTime);
// 曲が替わったら逆再生を切る
setInterval(() => {
  if (reverseOn && current !== reverseTrack) forgetReverse();
}, 200);
renderReverse();
