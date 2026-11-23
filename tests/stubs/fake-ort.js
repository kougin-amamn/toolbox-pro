/* ONNX Runtime Web の代わり(音源分離の試験用。ES モジュール)。モデルは読まず、入力の波形を 4 パートに 1/4 ずつ配る。
   1区間ごとに self.__fakeOrtDelay ミリ秒(初期 150)待つので、進み具合と中止を確かめられる */
export const env = { wasm: {} };
export class Tensor {
  constructor(type, data, dims) {
    this.type = type;
    this.data = data;
    this.dims = dims;
  }
}
export const InferenceSession = {
  async create(bytes, options) {
    if (!bytes || !bytes.byteLength) throw new Error('モデルが空です');
    return {
      inputNames: ['mix', 'spec'],
      outputNames: ['time'],
      async run(feeds) {
        const wave = feeds.mix.data;
        const n = wave.length / 2;
        const out = new Float32Array(4 * 2 * n);
        for (let t = 0; t < 4; t++)
          for (let ch = 0; ch < 2; ch++) {
            const from = wave.subarray(ch * n, (ch + 1) * n);
            const at = (t * 2 + ch) * n;
            for (let i = 0; i < n; i++) out[at + i] = from[i] * 0.25;
          }
        await new Promise((ok) => setTimeout(ok, self.__fakeOrtDelay ?? 150));
        return { time: { dims: [1, 4, 2, n], data: out } };
      },
    };
  },
};
