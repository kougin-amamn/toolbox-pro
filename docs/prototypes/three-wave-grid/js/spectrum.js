export const FREQUENCY_BANDS = 48;
export const TIME_ROWS = 49;

const FFT_SIZE = 4096;
const MIN_FREQUENCY_HZ = 45;
const MAX_FREQUENCY_HZ = 15000;
const MIN_LEVEL_DB = -92;
const MAX_LEVEL_DB = -20;
// 49行の間隔は48区間。60 msずつで約2.9秒の履歴になる。
const SAMPLE_INTERVAL_MS = 60;
// 旧スライダーの100%設定。ピークを残すため元の値を15%混ぜる。
const SMOOTHING_BLEND = 0.85;

function createFrequencyBands(sampleRate) {
  const binWidthHz = sampleRate / FFT_SIZE;
  const maxHz = Math.min(MAX_FREQUENCY_HZ, sampleRate / 2);
  const frequencyRatio = maxHz / MIN_FREQUENCY_HZ;
  const firstBin = Math.ceil(MIN_FREQUENCY_HZ / binWidthHz);
  const endBin = Math.min(FFT_SIZE / 2, Math.floor(maxHz / binWidthHz) + 1);
  const logBin = (step) => MIN_FREQUENCY_HZ * frequencyRatio ** (step / FREQUENCY_BANDS) / binWidthHz;

  const boundaries = Array.from({ length: FREQUENCY_BANDS + 1 }, (_, i) => {
    if (i === FREQUENCY_BANDS) return endBin;
    return Math.min(endBin, Math.ceil(logBin(i)));
  });

  return Array.from({ length: FREQUENCY_BANDS }, (_, band) => {
    const start = boundaries[band];
    const end = boundaries[band + 1];
    if (start < end) return { start, end };

    // 狭い低音域にFFT点が入らない場合は、最も近い点を使う。
    const nearestBin = Math.max(firstBin, Math.min(endBin - 1, Math.round(logBin(band + 0.5))));
    return { start: nearestBin, end: nearestBin + 1 };
  });
}

function normalizedPeak(spectrum, { start, end }) {
  let peakDb = -Infinity;
  for (let bin = start; bin < end; bin++) {
    peakDb = Math.max(peakDb, spectrum[bin]);
  }
  const level = (peakDb - MIN_LEVEL_DB) / (MAX_LEVEL_DB - MIN_LEVEL_DB);
  return Math.min(1, Math.max(0, level));
}

function averageNearBand(prefixSum, band, radius) {
  const start = Math.max(0, band - radius);
  const end = Math.min(FREQUENCY_BANDS, band + radius + 1);
  return (prefixSum[end] - prefixSum[start]) / (end - start);
}

export function createSpectrumHistory(audio) {
  const peakHistory = new Float32Array(TIME_ROWS * FREQUENCY_BANDS);
  const frequencyAverages = new Float32Array(peakHistory.length);
  const prefixSum = new Float64Array(FREQUENCY_BANDS + 1);

  let audioContext;
  let analyser;
  let spectrum;
  let frequencyBands;
  let latestRow = TIME_ROWS - 1;
  let populatedRows = 0;
  let nextSampleAt = 0;

  async function resume() {
    if (!audioContext) {
      audioContext = new AudioContext();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.smoothingTimeConstant = 0;

      const source = audioContext.createMediaElementSource(audio);
      source.connect(analyser);
      analyser.connect(audioContext.destination);

      spectrum = new Float32Array(analyser.frequencyBinCount);
      frequencyBands = createFrequencyBands(audioContext.sampleRate);
    }
    await audioContext.resume();
  }

  function reset() {
    latestRow = TIME_ROWS - 1;
    populatedRows = 0;
    nextSampleAt = 0;
  }

  function sample(now) {
    const canSample = audioContext?.state === 'running' && !audio.paused && !audio.seeking;
    if (!canSample || now < nextSampleAt) return false;

    nextSampleAt = now + SAMPLE_INTERVAL_MS;
    analyser.getFloatFrequencyData(spectrum);
    latestRow = (latestRow + 1) % TIME_ROWS;
    populatedRows = Math.min(TIME_ROWS, populatedRows + 1);
    const offset = latestRow * FREQUENCY_BANDS;

    for (let band = 0; band < FREQUENCY_BANDS; band++) {
      const level = normalizedPeak(spectrum, frequencyBands[band]);
      peakHistory[offset + band] = level;
      prefixSum[band + 1] = prefixSum[band] + level;
    }

    for (let band = 0; band < FREQUENCY_BANDS; band++) {
      const near = averageNearBand(prefixSum, band, 1);
      const wide = averageNearBand(prefixSum, band, 3);
      frequencyAverages[offset + band] = (near + wide) / 2;
    }
    return true;
  }

  // リングバッファを古い順に読み出し、最新の行を描画領域の手前に置く。
  function writeDisplayLevels(output) {
    const firstRow = TIME_ROWS - populatedRows;
    for (let row = firstRow; row < TIME_ROWS; row++) {
      const historyRow = (latestRow + row + 1) % TIME_ROWS;
      const olderRow = row === firstRow ? historyRow : (historyRow + TIME_ROWS - 1) % TIME_ROWS;
      const newerRow = row === TIME_ROWS - 1 ? historyRow : (historyRow + 1) % TIME_ROWS;

      for (let band = 0; band < FREQUENCY_BANDS; band++) {
        const rawIndex = historyRow * FREQUENCY_BANDS + band;
        const raw = peakHistory[rawIndex];
        const center = frequencyAverages[rawIndex];
        const older = frequencyAverages[olderRow * FREQUENCY_BANDS + band];
        const newer = frequencyAverages[newerRow * FREQUENCY_BANDS + band];
        const average = (3 * center + older + newer) / 5;
        output[row * FREQUENCY_BANDS + band] = raw + SMOOTHING_BLEND * (average - raw);
      }
    }
    return firstRow;
  }

  return { resume, reset, sample, writeDisplayLevels };
}
