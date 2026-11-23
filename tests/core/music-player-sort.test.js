/* 音楽プレイヤーの並べ替え(docs/design/music-player.md の R-23) */
const assert = require('node:assert/strict');
const { sortTracks, isOrder, ORDERS } = require('../../tools/music-player/music-player-sort.js');

const t = (id, fields) => ({ id, name: id, ...fields });
const list = [
  t('b曲', { artist: 'Zed', album: 'Two', track: '2/9', year: '2019' }),
  t('A曲', { artist: 'あいう', album: 'One', track: '10', year: '2024' }),
  t('c曲', { artist: '', album: '', track: '', year: '' }),
  t('a2曲', { artist: 'Zed', album: 'Two', track: '1/9', year: '2019' }),
  t('d曲', { artist: 'Zed', album: 'Two', disc: '2', track: '1', year: '2019' }),
];
const ids = (key) =>
  sortTracks(list, key)
    .map((x) => x.id)
    .join(',');

assert.equal(ids('added'), 'b曲,A曲,c曲,a2曲,d曲');
assert.equal(ids('newest'), 'd曲,a2曲,c曲,A曲,b曲');
// 曲名: 大文字小文字を区別せず、数字は数として並べる
assert.equal(ids('name'), 'a2曲,A曲,b曲,c曲,d曲');
// アーティスト → アルバム → ディスク → 曲の番号。空のアーティストは最後
assert.equal(ids('artist'), 'a2曲,b曲,d曲,A曲,c曲');
assert.equal(ids('album'), 'A曲,a2曲,b曲,d曲,c曲');
// 年の新しい順。年の無い曲は最後
assert.equal(ids('year'), 'A曲,a2曲,b曲,d曲,c曲');
// 元の配列は変えない
assert.equal(list.map((x) => x.id).join(','), 'b曲,A曲,c曲,a2曲,d曲');
assert.equal(ids('unknown'), 'b曲,A曲,c曲,a2曲,d曲');
assert.ok(isOrder('album') && !isOrder('x'));
assert.equal(ORDERS[0].key, 'added');
