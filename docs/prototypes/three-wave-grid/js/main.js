import { createSpectrumHistory, FREQUENCY_BANDS, TIME_ROWS } from './spectrum.js';

const byId = (id) => document.getElementById(id);
const status = byId('status');

try {
  const { createGridView } = await import('./grid-view.js');
  start(createGridView(byId('stage')));
} catch (error) {
  status.textContent = '3D描画を開始できませんでした。インターネット接続とブラウザのWebGL 2設定を確認してください。';
  console.error(error);
}

function start(view) {
  const audio = byId('audio');
  const fileInput = byId('file');
  const motionButton = byId('motion');
  const temperatureInput = byId('temperature');

  const history = createSpectrumHistory(audio);
  const displayLevels = new Float32Array(TIME_ROWS * FREQUENCY_BANDS);
  let sourceUrl;
  let frozen = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function resetGrid() {
    history.reset();
    view.clear();
  }

  function refreshGrid() {
    const firstRow = history.writeDisplayLevels(displayLevels);
    if (firstRow < TIME_ROWS) {
      view.update(displayLevels, firstRow, Number(temperatureInput.value));
    }
  }

  function showMotionState() {
    motionButton.textContent = frozen ? '描画を再開' : '描画を停止';
    motionButton.setAttribute('aria-pressed', String(frozen));
  }

  function updateTemperature() {
    const temperature = Number(temperatureInput.value);
    let label = '標準';
    if (temperature < 0) label = '寒色 ' + Math.abs(temperature) + '%';
    if (temperature > 0) label = '暖色 ' + temperature + '%';

    byId('temperature-value').value = label;
    temperatureInput.setAttribute('aria-valuetext', label);
    refreshGrid();
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files[0];
    if (!file) return;

    fileInput.value = '';
    audio.pause();
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    sourceUrl = URL.createObjectURL(file);
    audio.src = sourceUrl;
    audio.hidden = false;

    motionButton.disabled = false;
    byId('mode').textContent = '音声スペクトル';
    status.textContent = file.name + ' を選択しました。再生ボタンを押してください。';
    resetGrid();
  });

  audio.addEventListener('play', async () => {
    const playingUrl = sourceUrl;
    try {
      await history.resume();
      if (sourceUrl === playingUrl) status.textContent = '';
    } catch (error) {
      if (sourceUrl === playingUrl) status.textContent = '音声解析を開始できませんでした。';
      console.error(error);
    }
  });

  audio.addEventListener('error', () => {
    if (!sourceUrl) return;
    resetGrid();
    motionButton.disabled = true;
    status.textContent = 'この音源を読み込めません。別のファイルを選んでください。';
  });

  audio.addEventListener('seeking', resetGrid);
  motionButton.addEventListener('click', () => {
    frozen = !frozen;
    showMotionState();
  });

  temperatureInput.addEventListener('input', updateTemperature);

  showMotionState();
  updateTemperature();
  status.textContent = '';

  view.animate((now) => {
    if (!frozen && sourceUrl && history.sample(now)) refreshGrid();
  });
}
