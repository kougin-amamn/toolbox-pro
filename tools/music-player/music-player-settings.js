'use strict';
/* 設定(2026-11-28、docs/design/music-player.md の R-31)。再生中の画面の歯車から開く。
   標準ではない機能(今は逆再生)を、使う人だけが入れられるようにする。設定は localStorage `music-player-settings` に残す */
const SETTINGS_KEY = 'music-player-settings';
const playerSettings = { reverse: false };
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
  if (saved && typeof saved.reverse === 'boolean') playerSettings.reverse = saved.reverse;
} catch (e) {}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(playerSettings));
  } catch (e) {}
}
/* 設定が変わった時に呼ぶ物(逆再生の欄の出し入れなど) */
const settingsListeners = [];
function onSettingsChange(listener) {
  settingsListeners.push(listener);
  listener(playerSettings);
}
function renderSettings() {
  $('settingReverse').setAttribute('aria-checked', String(playerSettings.reverse));
  for (const listener of settingsListeners) listener(playerSettings);
}

function closeSettings() {
  $('settings').hidden = true;
  $('settingsToggle').setAttribute('aria-expanded', 'false');
}
$('settingsToggle').onclick = () => {
  closeEq();
  closeVolume();
  closeSpeed();
  const panel = $('settings');
  panel.hidden = !panel.hidden;
  $('settingsToggle').setAttribute('aria-expanded', String(!panel.hidden));
};
$('settingsDone').onclick = () => {
  closeSettings();
  $('settingsToggle').focus();
};
$('settingReverse').onclick = () => {
  playerSettings.reverse = !playerSettings.reverse;
  saveSettings();
  renderSettings();
};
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
renderSettings();
