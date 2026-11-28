'use strict';
// Suppress the browser context menu in the player (mouse and long-press).
document.addEventListener('contextmenu', (event) => {
  if (event.target.closest('input, textarea, [contenteditable], [role="textbox"]')) return;
  event.preventDefault();
});
const $ = (id) => document.getElementById(id);
let audio = new Audio();
const tracks = [],
  queue = [],
  history = [];
let editingTags = false;
let playlists = [];
try {
  const v = JSON.parse(localStorage.getItem('music-playlists-v1') || '[]');
  if (Array.isArray(v))
    playlists = v.filter((p) => p && typeof p.name === 'string' && Array.isArray(p.ids));
} catch (e) {}
function savePlaylists() {
  try {
    localStorage.setItem('music-playlists-v1', JSON.stringify(playlists));
  } catch (e) {
    msg('保存に失敗しました');
  }
}
let current = null,
  playMode = 0,
  shuffle = false,
  repeat = 0,
  qtab = 'upcoming',
  objectUrl = null;
const savedAudioIds = new Set();
const safe = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const artUrls = new Map();
function artHtml(t) {
  const url = t && artUrls.get(t.id);
  return url
    ? '<img src="' + url + '" alt="">'
    : '<svg class="icon"><use href="./music-player-icons.svg?v=20261128-2#disc"/></svg>';
}
function readTags(t) {
  if (!t?.file || !window.jsmediatags) return;
  window.jsmediatags.read(t.file, {
    onSuccess: ({ tags }) => {
      const extracted = {
        name: tags.title,
        artist: tags.artist,
        album: tags.album,
        albumArtist: tags.albumartist,
        year: tags.year,
        genre: tags.genre,
        track: tags.track,
        disc: tags.disk?.no || tags.disc,
        composer: tags.composer,
        lyricist: tags.lyricist,
        conductor: tags.conductor,
        publisher: tags.publisher,
        bpm: tags.bpm,
        isrc: tags.isrc,
        copyright: tags.copyright,
        comment: tags.comment?.text || tags.comment,
      };
      for (const [key, value] of Object.entries(extracted)) {
        if (value !== undefined && value !== null && value !== '' && !t.editedFields?.includes(key))
          t[key] = String(value);
      }
      if (tags.picture?.data?.length && !artUrls.has(t.id)) {
        const p = tags.picture;
        const url = URL.createObjectURL(new Blob([new Uint8Array(p.data)], { type: p.format }));
        artUrls.set(t.id, url);
      }
      MusicStore.remember(t).catch(() => {});
      render();
      if (typeof updateMediaSession === 'function' && current?.id === t.id) updateMediaSession();
    },
    onError: () => {},
  });
}
async function analyzeAudio(t) {
  if (!t?.file || !window.MusicAudioAnalysis) return;
  try {
    const result = await MusicAudioAnalysis.inspect(t.file);
    if (result) {
      t.audioInfo = result;
      if (current?.id === t.id) render();
    }
  } catch (e) {
    console.warn('Audio header analysis unavailable', e);
  }
}
async function readArt(t) {
  if (!t?.file || artUrls.has(t.id)) return;
  try {
    const blob = await MusicArtwork.extract(t.file);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    artUrls.set(t.id, url);
    render();
  } catch (e) {
    console.warn('Cover art unavailable', e);
  }
}
let eqEnabled = false;
const eqFrequencies = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000],
  eqLabels = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
const eqPresets = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [6, 5, 4, 2, 1, 0, 0, 0, 0, 0],
  'Deep Bass': [9, 8, 6, 3, 0, -1, -2, -2, -1, 0],
  'Treble Boost': [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  Vocal: [-2, -1, 0, 1, 3, 4, 3, 1, 0, -1],
  Pop: [2, 3, 2, 0, -1, 1, 3, 4, 3, 2],
  Rock: [5, 4, 2, 0, -2, -1, 2, 4, 5, 4],
  Jazz: [3, 2, 1, 2, 3, 2, 1, 2, 3, 3],
  Classical: [3, 2, 1, 0, 0, 0, 1, 2, 3, 4],
  Dance: [6, 5, 3, 0, -2, 0, 2, 4, 5, 5],
  Electronic: [5, 4, 2, 0, -1, 1, 3, 5, 5, 4],
  'Hip-Hop': [7, 6, 4, 1, 0, 1, 3, 2, 1, 0],
  Acoustic: [0, 1, 2, 3, 3, 2, 2, 1, 0, 0],
  Speech: [-8, -6, -3, 0, 3, 5, 4, 1, -3, -6],
  Cinema: [7, 6, 3, 0, 1, 2, 3, 4, 4, 3],
  Loudness: [5, 4, 2, 0, -2, -2, 0, 2, 4, 5],
  'V-Shape': [5, 4, 2, 0, -2, -2, 0, 2, 4, 5],
  Warm: [4, 3, 2, 1, 0, -1, -2, -2, -3, -3],
  Bright: [-3, -2, -1, 0, 1, 2, 3, 4, 5, 5],
  Night: [-2, -1, 0, 1, 2, 2, 1, 0, -2, -3],
};
let audioContext = null,
  eqFilters = [],
  eqSource = null,
  eqPreampNode = null,
  visualAnalyser = null;
function initEq() {
  if (current?.url && !current.file) return;
  if (audioContext) return;
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return;
  audioContext = new Context();
  eqSource = audioContext.createMediaElementSource(audio);
  eqFilters = eqFrequencies.map((freq, i) => {
    const filter = audioContext.createBiquadFilter();
    filter.type = i === 0 ? 'lowshelf' : i === eqFrequencies.length - 1 ? 'highshelf' : 'peaking';
    filter.frequency.value = freq;
    if (i > 0 && i < 9) filter.Q.value = 1;
    return filter;
  });
  let node = eqSource;
  for (const filter of eqFilters) {
    node.connect(filter);
    node = filter;
  }
  eqPreampNode = audioContext.createGain();
  node.connect(eqPreampNode);
  visualAnalyser = audioContext.createAnalyser();
  visualAnalyser.fftSize = 2048;
  visualAnalyser.smoothingTimeConstant = 0.78;
  eqPreampNode.connect(visualAnalyser);
  visualAnalyser.connect(audioContext.destination);
  updateEq();
}
let visualStyle = 0,
  visualFrame = 0,
  visualPalette = 0;
try {
  visualPalette = Math.max(
    0,
    Math.min(7, Number(localStorage.getItem('music-player-visual-palette')) || 0),
  );
} catch (e) {}
/* 3D の種類は、2D の種類の後ろに置く(3D: music-player-waterfall.js、3D バー: music-player-bars3d.js、
   3D グリッド: music-player-wave-grid.js)。どれも show・hide・frame・message・nextCamera・cameraName・ready を持つ */
const THREE_D = [
  { module: MusicWaterfall, host: 'waterfall' },
  { module: MusicBars3D, host: 'bars3d' },
  { module: MusicWaveGrid, host: 'waveGrid' },
  { module: MusicWaveSurface, host: 'waveSurface' },
];
const FIRST_3D = MusicVisualizer.labels.length,
  visualLabels = [...MusicVisualizer.labels, ...THREE_D.map((d) => d.module.label)];
const shown3d = () =>
  $('visualizer').hidden ? null : THREE_D[visualStyle - FIRST_3D]?.module || null;
const showingWaterfall = () => !!shown3d();
function syncPaletteButton() {
  const b = $('visualizerPalette');
  b.hidden = $('visualizer').hidden || (showingWaterfall() && !shown3d()?.supportsPalette);
  const name = MusicVisualizer.paletteNames[visualPalette];
  b.setAttribute('aria-label', '配色：' + name + '。タップで次の色へ');
  b.title = '配色：' + name;
  b.querySelector('.palette-dot').style.background =
    visualPalette === 0
      ? 'linear-gradient(135deg,#0000ff,#00ffff,#00ff00,#ffff00,#ff0000)'
      : MusicVisualizer.paletteColors[visualPalette];
}
$('visualizerPalette').onclick = () => {
  visualPalette = (visualPalette + 1) % MusicVisualizer.paletteNames.length;
  try {
    localStorage.setItem('music-player-visual-palette', String(visualPalette));
  } catch (e) {}
  shown3d()?.setPalette?.(visualPalette);
  syncPaletteButton();
};
function drawVisualizer() {
  if ($('visualizer').hidden || !visualAnalyser || !current || audio.paused) {
    visualFrame = 0;
    return;
  }
  if (shown3d()) shown3d().frame(visualAnalyser, audio.currentTime, current);
  else MusicVisualizer.render($('visualizerCanvas'), visualAnalyser, visualStyle, visualPalette);
  visualFrame = requestAnimationFrame(drawVisualizer);
}
function syncVisualizer() {
  const active = !$('visualizer').hidden && current && !audio.paused;
  if (active) {
    if (current?.url && !current.file) {
      if (visualFrame) cancelAnimationFrame(visualFrame);
      visualFrame = 0;
      if (shown3d()) shown3d().message('URL の音源は、保存すると 3D で表示できます');
      return;
    }
    if (shown3d()?.ready) shown3d().message('');
    initEq();
    audioContext?.resume().catch(() => {});
    if (!visualFrame && visualAnalyser) visualFrame = requestAnimationFrame(drawVisualizer);
  } else {
    if (visualFrame) cancelAnimationFrame(visualFrame);
    visualFrame = 0;
    if (audio.paused) shown3d()?.decay?.();
  }
}
// Cycle through artwork and the available visualizer modes using the top-right icon.
$('visualizerToggle').onclick = () => {
  const showingArt = $('visualizer').hidden;
  if (showingArt) {
    visualStyle = 0;
  } else {
    visualStyle = (visualStyle + 1) % (visualLabels.length + 1);
  }
  const active = showingArt || visualStyle !== visualLabels.length;
  $('visualizer').hidden = !active;
  $('now').classList.toggle('visualizing', active);
  $('visualizerToggle').setAttribute('aria-pressed', String(active));
  const label = active
    ? '表示：' + visualLabels[visualStyle] + '。タップで次へ'
    : '表示：アルバムアート。タップでスペクトラムへ';
  $('visualizerToggle').setAttribute('aria-label', label);
  $('visualizerToggle').title = label;
  $('visualizerToggle')
    .querySelector('use')
    .setAttribute(
      'href',
      active
        ? './music-player-icons.svg?v=20261128-2#artModeIcon'
        : './music-player-icons.svg?v=20261128-2#visualizerModeIcon',
    );
  const chosen3d = active ? THREE_D[visualStyle - FIRST_3D] : null;
  $('visualizerCanvas').hidden = !!chosen3d;
  $('waterfallCamera').hidden = !chosen3d;
  for (const d of THREE_D) if (d !== chosen3d) d.module.hide();
  if (chosen3d) {
    chosen3d.module.setPalette?.(visualPalette);
    setCameraLabel(chosen3d.module.cameraName);
    chosen3d.module.show($(chosen3d.host)).then(() => syncVisualizer());
  }
  syncPaletteButton();
  syncVisualizer();
};
function setCameraLabel(name) {
  const label = '視点：' + name + '。タップで次の視点へ';
  $('waterfallCamera').setAttribute('aria-label', label);
  $('waterfallCamera').title = '視点：' + name;
}
$('waterfallCamera').onclick = () => {
  const d3 = shown3d();
  if (d3) setCameraLabel(d3.nextCamera());
};

function updateEq() {
  const values = [...document.querySelectorAll('[data-eq]')].map((el) => Number(el.value));
  const selected = Object.keys(eqPresets).find((name) =>
    eqPresets[name].every((v, i) => v === values[i]),
  );
  if ($('eqPresets')) $('eqPresets').value = selected || 'custom';
  const enabled = eqEnabled;
  document.querySelectorAll('[data-eq]').forEach((el, i) => {
    const gain = Number(el.value);
    el.nextElementSibling.value = (gain > 0 ? '+' : '') + gain + ' dB';
    if (eqFilters[i]) eqFilters[i].gain.value = enabled ? gain : 0;
  });
  if (eqPreampNode) {
    const boost = enabled ? Math.max(0, ...values) : 0;
    eqPreampNode.gain.value = Math.pow(10, -boost / 20);
  }
}
function setTheme(light) {
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  $('themeToggle').setAttribute('aria-pressed', String(light));
  $('themeToggle').setAttribute(
    'aria-label',
    light ? 'ダークテーマに切り替え' : 'ライトテーマに切り替え',
  );
  icon($('themeToggle'), light ? 'moonIcon' : 'sunIcon');
  try {
    localStorage.setItem('music-player-theme', light ? 'light' : 'dark');
  } catch (e) {}
}
const time = (s) =>
  Number.isFinite(s)
    ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
    : '0:00';
let noticeTimer;
function clearNotice() {
  clearTimeout(noticeTimer);
  $('notice').textContent = '';
  $('notice').className = '';
  $('notice').hidden = true;
}
function msg(s) {
  clearTimeout(noticeTimer);
  $('notice').hidden = false;
  $('notice').textContent = s;
  $('notice').className = 'notice';
  noticeTimer = setTimeout(clearNotice, 4000);
}
function view(v) {
  clearNotice();
  document.body.classList.toggle('view-now', v === 'now');
  document.body.classList.toggle('view-library', v === 'library');
  document.body.classList.toggle('view-online', v === 'online');
  if (v !== 'now') closeEq();
  document.querySelectorAll('main > section').forEach((s) => (s.hidden = s.id !== v));
  document
    .querySelectorAll('[data-view]')
    .forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  render();
}
function closeEq() {
  $('equalizer').hidden = true;
  $('eqToggle').setAttribute('aria-expanded', 'false');
}
function closeVolume() {
  $('volumePopover').hidden = true;
  $('volumeToggle').setAttribute('aria-expanded', 'false');
}
function icon(btn, id) {
  btn.querySelector('use').setAttribute('href', './music-player-icons.svg?v=20261128-2#' + id);
}
/* ジャケット(またはビジュアライザー)の幅を --art-size に入れる。右上のボタンの行を同じ幅にして、ジャケットの右上に置くため(2026-11-23) */
(function syncArtSize() {
  const now = $('now'),
    targets = [document.querySelector('#now .art.large'), $('visualizer')].filter(Boolean);
  const update = () => {
    const width = Math.max(...targets.map((e) => e.getBoundingClientRect().width));
    if (width > 0) now.style.setProperty('--art-size', Math.round(width) + 'px');
  };
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(update);
    targets.forEach((e) => observer.observe(e));
  }
  addEventListener('resize', update);
  update();
})();
