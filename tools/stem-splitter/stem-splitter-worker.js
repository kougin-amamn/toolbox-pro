/* 推論のワーカー(ES モジュール)。実行エンジン(ONNX Runtime Web)とモデルを1度だけ準備し、届いた音を4パートに分ける。
   画面とのやり取りは type 付きのメッセージ(docs/design/stem-splitter.md の 3.2)。
   演算を変えた時と中止した時は、画面側がこのワーカーを止めて作り直す */
import { DemucsProcessor, segmentCountOf } from './stem-splitter-demucs.js';

/* 版を固定する(変える時は docs/design/stem-splitter.md も直す) */
const ENGINE_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const MODEL_URL =
  'https://huggingface.co/timcsy/demucs-web-onnx/resolve/92e33df61cfc9eb820272aaa62d2ef6dcf4d950d/htdemucs_embedded.onnx';
/* モデルは Cache Storage に残す(HTTP のキャッシュは大きなファイルを残さないことがあるため) */
const MODEL_CACHE = 'htdemucs-model-v1';
const DOWNLOAD_INTERVAL_MS = 250;

const send = (message, transfer) => postMessage(message, transfer || []);
const stage = (name, event) => send({ type: 'stage', name, event });
async function timed(name, work) {
  stage(name, 'start');
  try {
    return await work();
  } finally {
    stage(name, 'end');
  }
}

/* 演算を選んで実行エンジンを読む。自動なら WebGPU が使える時だけ GPU 版 */
async function loadEngine(mode) {
  const gpu = mode === 'auto' && !!(await navigator.gpu?.requestAdapter().catch(() => null));
  const file = gpu ? 'ort.webgpu.bundle.min.mjs' : 'ort.wasm.bundle.min.mjs';
  let ort;
  try {
    ort = await import(ENGINE_BASE + file);
  } catch (e) {
    throw new Error('実行エンジンを読み込めません（cdn.jsdelivr.net への接続を確認してください）');
  }
  return { ort, gpu };
}

/* モデルのバイト列。保存済みなら通信しない。取得した時は読みながら保存する */
const MODEL_SIZE = 180534758;
const MODEL_SHA256 = 'e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077';

async function downloadModel(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const buffer = new Uint8Array(MODEL_SIZE);
  const reader = response.body.getReader();
  let loaded = 0, lastSent = 0;
  send({ type: 'download', loaded, total: MODEL_SIZE });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (loaded + value.length > MODEL_SIZE) throw new Error('モデルのサイズが違います');
      buffer.set(value, loaded);
      loaded += value.length;
      if (performance.now() - lastSent >= DOWNLOAD_INTERVAL_MS) {
        send({ type: 'download', loaded, total: MODEL_SIZE });
        lastSent = performance.now();
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (loaded !== MODEL_SIZE) throw new Error('ダウンロードが途中で終了しました');
  send({ type: 'download', loaded, total: MODEL_SIZE });
  return buffer.buffer;
}

async function verifyModel(bytes) {
  if (bytes.byteLength !== MODEL_SIZE) throw new Error('モデルのサイズが違います');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== MODEL_SHA256) throw new Error('モデルの内容が一致しません');
}

async function loadModelBytes(modelFile) {
  const startedAt = performance.now();
  const cache = self.caches ? await caches.open(MODEL_CACHE).catch(() => null) : null;
  const report = (source, bytes, saved) => send({
    type: 'model', source, bytes: bytes.byteLength, ms: performance.now() - startedAt, saved
  });
  const hit = !modelFile && cache && await cache.match(MODEL_URL).catch(() => null);
  if (hit) {
    try {
      const bytes = await hit.arrayBuffer();
      await verifyModel(bytes);
      report('cache', bytes, true);
      return bytes;
    } catch {
      await cache.delete(MODEL_URL).catch(() => {});
    }
  }
  let bytes;
  if (modelFile) {
    if (modelFile.size !== MODEL_SIZE) throw new Error('選択したモデルのサイズが違います');
    bytes = await modelFile.arrayBuffer();
    await verifyModel(bytes);
  } else {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const url = attempt ? MODEL_URL + '?download=true&retry=' + Date.now() : MODEL_URL;
        bytes = await downloadModel(url);
        await verifyModel(bytes);
        break;
      } catch (error) {
        if (attempt) throw new Error('モデル取得（Hugging Face）: ' + error.message +
          '。「モデルを手動で読み込む」からファイルを選択できます');
        send({ type: 'status', text: 'モデルを再取得中…' });
      }
    }
  }
  const saved = cache && await cache.put(MODEL_URL, new Response(bytes)).then(() => true, () => false);
  report(modelFile ? 'file' : 'network', bytes, saved);
  return bytes;
}

/* エンジンとモデルを並行して読み、分離の本体を作る。1つのワーカーで1度だけ */
let ready = null;
function prepare(mode, modelFile) {
  if (ready) return ready;
  ready = (async () => {
    const [engine, bytes] = await Promise.all([
      timed('エンジン読込・演算選択', () => loadEngine(mode)),
      timed('モデル読込', () => loadModelBytes(modelFile)),
    ]);
    /* 複数スレッドは、ページが cross-origin isolated(COOP/COEP の見出し)の時だけ使える */
    const threads =
      !engine.gpu && self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    engine.ort.env.wasm.numThreads = threads;
    engine.ort.env.wasm.wasmPaths = ENGINE_BASE;
    const processor = new DemucsProcessor({
      ort: engine.ort,
      sessionOptions: { executionProviders: engine.gpu ? ['webgpu', 'wasm'] : ['wasm'] },
      onStage: stage,
      onProgress: (p) =>
        send({ type: 'progress', current: p.currentSegment, total: p.totalSegments }),
    });
    try {
      await timed('モデル初期化', () => processor.loadModel(bytes));
    } catch (error) {
      throw new Error('モデル初期化（ONNX Runtime・jsDelivr）: ' + error.message);
    }
    send({
      type: 'engine',
      gpu: engine.gpu,
      threads,
      label: engine.gpu ? 'WebGPU' : 'CPU(WASM・' + threads + ' スレッド)',
    });
    return processor;
  })();
  ready.catch(() => {
    ready = null;
  });
  return ready;
}

/* 受け取る物: {left, right, mode}。返す物: {type:'parts', parts:{vocals:{left,right}, …}} */
self.onmessage = async ({ data: { left, right, mode, modelFile } }) => {
  try {
    const processor = await prepare(mode, modelFile);
    send({ type: 'progress', current: 0, total: segmentCountOf(left.length) });
    const parts = await timed('分離全体', () => processor.separate(left, right));
    const buffers = Object.values(parts).flatMap((p) => [p.left.buffer, p.right.buffer]);
    send({ type: 'parts', parts }, buffers);
  } catch (e) {
    send({ type: 'error', message: (e && e.message) || String(e) });
  }
};
