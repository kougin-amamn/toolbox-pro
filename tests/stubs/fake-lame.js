/* lamejs の代わり(音源分離の試験用)。MP3 にはせず、入力の長さに合わせた小さなバイト列を返す */
self.lamejs = {
  Mp3Encoder: function () {
    this.encodeBuffer = function (left) {
      return new Int8Array(left.length ? 16 : 0);
    };
    this.flush = function () {
      return new Int8Array(8);
    };
  },
};
