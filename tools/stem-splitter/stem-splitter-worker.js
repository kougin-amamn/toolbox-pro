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
    throw new Error('実行エンジンを読み込めません(通信を確かめてください)');
  }
  return { ort, gpu };
}

/* モデルのバイト列。保存済みなら通信しない。取得した時は読みながら保存する */
async function loadModelBytes() {
  const startedAt = performance.now();
  const cache = self.caches ? await caches.open(MODEL_CACHE).catch(() => null) : null;
  const hit = cache && (await cache.match(MODEL_URL).catch(() => null));
  if (hit) {
    send({ type: 'status', text: '保存済みのモデルを読み込み中…' });
    const bytes = await hit.arrayBuffer();
    send({
      type: 'model',
      source: 'cache',
      bytes: bytes.byteLength,
      ms: performance.now() - startedAt,
    });
    return bytes;
  }
  const response = await fetch(MODEL_URL);
  if (!response.ok) throw new Error('モデルを取得できません(HTTP ' + response.status + ')');
  const total = Number(response.headers.get('Content-Length')) || 0;
  let body = response.body;
  let saving = null;
  if (cache) {
    const [forCache, forRead] = body.tee();
    body = forRead;
    saving = cache
      .put(
        MODEL_URL,
        new Response(forCache, { headers: { 'Content-Type': 'application/octet-stream' } }),
      )
      .then(() => true)
      .catch(() => false);
  }
  const reader = body.getReader();
  const chunks = [];
  let loaded = 0;
  let lastSent = 0;
  send({ type: 'download', loaded: 0, total });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    const now = performance.now();
    if (now - lastSent > DOWNLOAD_INTERVAL_MS) {
      lastSent = now;
      send({ type: 'download', loaded, total });
    }
  }
  send({ type: 'download', loaded, total: total || loaded });
  const bytes = new Uint8Array(loaded);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  chunks.length = 0;
  const saved = saving ? await saving : false;
  if (!saved)
    send({
      type: 'warn',
      text: 'モデルを端末に保存できませんでした(空き容量など)。次回も取得します',
    });
  send({
    type: 'model',
    source: 'network',
    bytes: loaded,
    ms: performance.now() - startedAt,
    saved,
  });
  return bytes.buffer;
}

/* エンジンとモデルを並行して読み、分離の本体を作る。1つのワーカーで1度だけ */
let ready = null;
function prepare(mode) {
  if (ready) return ready;
  ready = (async () => {
    const [engine, bytes] = await Promise.all([
      timed('エンジン読込・演算選択', () => loadEngine(mode)),
      timed('モデル読込', loadModelBytes),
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
    await timed('モデル初期化', () => processor.loadModel(bytes));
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
self.onmessage = async ({ data: { left, right, mode } }) => {
  try {
    const processor = await prepare(mode);
    send({ type: 'progress', current: 0, total: segmentCountOf(left.length) });
    const parts = await timed('分離全体', () => processor.separate(left, right));
    const buffers = Object.values(parts).flatMap((p) => [p.left.buffer, p.right.buffer]);
    send({ type: 'parts', parts }, buffers);
  } catch (e) {
    send({ type: 'error', message: (e && e.message) || String(e) });
  }
};
