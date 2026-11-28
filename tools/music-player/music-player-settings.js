'use strict';
/* 設定の欄(2026-11-28、docs/design/music-player.md の R-31)。再生中の画面の右上の歯車から開く。
   標準ではない再生の操作(速さ・10秒戻る/進む・A-B リピート・逆再生)は全部この欄の中に置く。
   中身の動きはそれぞれのファイル(music-player-speed.js・music-player-seek-tools.js・music-player-reverse.js)。
   どれかが標準と違う時(1倍以外・A-B リピート中・逆再生中)は、歯車に印を付けて、欄を閉じていても分かるようにする */

function closeSettings() {
  $('settings').hidden = true;
  $('settingsToggle').setAttribute('aria-expanded', 'false');
}

/* 歯車の印と説明。後から読むファイルの状態は、まだ無い時があるので typeof で見る */
function refreshSettingsBadge() {
  const states = [];
  if (typeof playbackSpeed !== 'undefined' && playbackSpeed !== 1)
    states.push(playbackSpeed + '倍');
  if (typeof reverseOn !== 'undefined' && reverseOn) states.push('逆再生');
  if (typeof abActive === 'function' && abActive()) states.push('A-B リピート');
  const button = $('settingsToggle');
  button.classList.toggle('has-state', states.length > 0);
  button.setAttribute(
    'aria-label',
    '設定を開く' + (states.length ? '(' + states.join('・') + ')' : ''),
  );
  button.title = states.length ? '設定:' + states.join('・') : '設定';
}

$('settingsToggle').onclick = () => {
  closeEq();
  closeVolume();
  const panel = $('settings');
  panel.hidden = !panel.hidden;
  $('settingsToggle').setAttribute('aria-expanded', String(!panel.hidden));
};
$('settingsDone').onclick = () => {
  closeSettings();
  $('settingsToggle').focus();
};
// 音量・イコライザを開いた時は、設定の欄を閉じる
$('volumeToggle').addEventListener('click', closeSettings);
$('eqToggle').addEventListener('click', closeSettings);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('settings').hidden) {
    closeSettings();
    $('settingsToggle').focus();
  }
});
document.addEventListener('pointerdown', (e) => {
  if (
    !$('settings').hidden &&
    !$('settings').querySelector('.settings-popup').contains(e.target) &&
    !$('settingsToggle').contains(e.target)
  )
    closeSettings();
});
