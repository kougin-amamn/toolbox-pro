/* 曲の並べ替え(2026-11-24、docs/design/music-player.md の R-23)。window.MusicSort
   ローカルのタブの一覧と、曲を押した時の続きのキューに使う。並べ替えても tracks(追加した順)は変えない */
(function (root) {
  'use strict';
  const ORDERS = [
    { key: 'added', label: '追加した順' },
    { key: 'newest', label: '新しく追加した順' },
    { key: 'name', label: '曲名順' },
    { key: 'artist', label: 'アーティスト順' },
    { key: 'album', label: 'アルバム順' },
    { key: 'year', label: '年の新しい順' },
  ];
  const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });
  /* 文字の比べ方。空の値は後ろに回す */
  const text = (a, b) => (!a === !b ? collator.compare(a || '', b || '') : a ? -1 : 1);
  /* "3/12" や "03" を数に。読めない時は後ろ */
  const number = (value) => {
    const n = parseInt(String(value ?? ''), 10);
    return Number.isFinite(n) ? n : Infinity;
  };
  const byNumber = (a, b) => (a === b ? 0 : a < b ? -1 : 1);
  /* アルバムの中の並び(ディスク → 曲の番号 → 曲名)。ディスクの番号が無い曲は1枚目 */
  const discOf = (t) => (number(t.disc) === Infinity ? 1 : number(t.disc));
  const inAlbum = (a, b) =>
    byNumber(discOf(a), discOf(b)) ||
    byNumber(number(a.track), number(b.track)) ||
    text(a.name, b.name);
  /* 年は新しい順。年の無い曲は最後 */
  const newerFirst = (year) => (number(year) === Infinity ? Infinity : -number(year));
  const COMPARE = {
    name: (a, b) => text(a.name, b.name) || text(a.artist, b.artist),
    artist: (a, b) => text(a.artist, b.artist) || text(a.album, b.album) || inAlbum(a, b),
    album: (a, b) =>
      text(a.album, b.album) ||
      text(a.albumArtist || a.artist, b.albumArtist || b.artist) ||
      inAlbum(a, b),
    year: (a, b) =>
      byNumber(newerFirst(a.year), newerFirst(b.year)) ||
      text(a.artist, b.artist) ||
      text(a.album, b.album) ||
      inAlbum(a, b),
  };

  /* 並べ替えた新しい配列を返す。同じ順位の曲は追加した順のまま */
  function sortTracks(list, key) {
    if (key === 'newest') return list.slice().reverse();
    const compare = COMPARE[key];
    if (!compare) return list.slice();
    return list
      .map((t, i) => [t, i])
      .sort((x, y) => compare(x[0], y[0]) || x[1] - y[1])
      .map((pair) => pair[0]);
  }
  const isOrder = (key) => ORDERS.some((o) => o.key === key);

  const api = { ORDERS, sortTracks, isOrder };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MusicSort = api;
})(typeof window !== 'undefined' ? window : globalThis);
