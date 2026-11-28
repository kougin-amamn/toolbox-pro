/* ローカルのタブの並べ替え(R-23)。選択の部品は music-player-playback.js の最後 */
let sortOrder = 'added';
try {
  const saved = localStorage.getItem('music-player-sort');
  if (MusicSort.isOrder(saved)) sortOrder = saved;
} catch (e) {}
/* 操作の後の短い動き(2026-11-23、docs/design/music-player.md の R-20)。
   render() は行を作り直すので、動きを始めた時刻を覚え、作り直した行では負の animation-delay で続きから再生する。
   動きを減らす設定では CSS で動きを止め、色と ✓ だけにする */
const FLASH_MS = { added: 900, played: 700, queued: 700, saved: 600 };
const flashes = new Map();
function startFlash(kind, id) {
  const key = kind + ':' + id;
  flashes.set(key, performance.now());
  setTimeout(() => {
    if (flashes.get(key) <= performance.now() - FLASH_MS[kind] + 20) {
      flashes.delete(key);
      render();
    }
  }, FLASH_MS[kind]);
}
function isFlashing(kind, id) {
  return flashes.has(kind + ':' + id);
}
/* class 属性の続きに足す文字(閉じる引用符と style まで含む)。動いていない時は空 */
function flashAttrOf(kind, id) {
  const at = flashes.get(kind + ':' + id);
  return at == null
    ? ''
    : ' flash-' + kind + '" style="animation-delay:-' + Math.round(performance.now() - at) + 'ms';
}
function prefersLessMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
/* 行を消す前に、薄くしながら高さを詰める(Web Animations API)。動きを減らす設定ではすぐ終わる */
/* 詰めている間は render() を待たせる(行を作り直すと動きが途中で消えるため)。終わった後に呼ぶ側が描き直す */
let renderHeld = 0;
function collapseRow(row) {
  if (!row || prefersLessMotion() || !row.animate) return Promise.resolve();
  renderHeld++;
  const h = row.offsetHeight;
  row.style.overflow = 'hidden';
  row.style.pointerEvents = 'none';
  return row
    .animate(
      [
        { opacity: 1, height: h + 'px' },
        {
          opacity: 0,
          height: '0px',
          paddingTop: '0px',
          paddingBottom: '0px',
          marginTop: '0px',
          marginBottom: '0px',
          borderWidth: '0px',
        },
      ],
      { duration: 260, easing: 'ease-in', fill: 'forwards' },
    )
    .finished.catch(() => {})
    .finally(() => {
      renderHeld--;
    });
}
let shownQueueLength = 0;
/* 再生キューのタブの件数。増えた時に跳ねる */
function renderQueueBadge() {
  const badge = $('queueBadge');
  badge.hidden = !queue.length;
  badge.textContent = queue.length;
  if (queue.length > shownQueueLength && !prefersLessMotion() && badge.animate)
    badge.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.45)' }, { transform: 'scale(1)' }],
      { duration: 350, easing: 'ease-out' },
    );
  shownQueueLength = queue.length;
}
/* ボタンのアイコン(music-player-icons.svg。形は参考のアイコン集 sample-site/ui-icons に合わせた、2026-11-24) */
function iconHtml(name) {
  return (
    '<svg class="icon" aria-hidden="true"><use href="./music-player-icons.svg?v=20261128-3#' +
    name +
    '" /></svg>'
  );
}
function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch (e) {
    return '';
  }
}
function render() {
  if (renderHeld) return;
  $('now').classList.toggle('no-track', !current);
  $('seek').disabled = !current;
  $('prev').disabled = !current;
  $('next').disabled = !current;
  const ambientUrl = current && artUrls.get(current.id);
  $('ambientArt').style.backgroundImage = ambientUrl ? 'url("' + ambientUrl + '")' : 'none';
  const localTracks = tracks.filter((t) => !t.url),
    onlineTracks = tracks.filter((t) => t.url);
  $('count').textContent = localTracks.length + ' 曲';
  $('onlineCount').textContent = onlineTracks.length + ' 曲';
  // Album navigation groups library tracks by their embedded album tag.
  const groups = new Map();
  for (const t of tracks) {
    const named = !!t.album?.trim();
    const key = named ? 'album:' + t.album : 'unknown:' + t.id;
    if (!groups.has(key)) groups.set(key, { name: named ? t.album : '不明', items: [] });
    groups.get(key).items.push(t);
  }
  $('albumList').innerHTML = groups.size
    ? '<div class="album-grid">' +
      [...groups]
        .map(
          ([key, group]) =>
            '<div class="album-card"><div class="art">' +
            artHtml(group.items.find((t) => artUrls.has(t.id)) || group.items[0]) +
            '</div><strong>' +
            safe(group.name) +
            '</strong><span class="muted small">' +
            group.items.length +
            '曲</span><button class="btn" data-action="albumQueue" data-album-key="' +
            safe(key) +
            '">キューに追加</button></div>',
        )
        .join('') +
      '</div>'
    : '<div class="empty">まだ音楽がありません</div>';
  const q = $('search').value.toLocaleLowerCase();
  for (const [id, key, label] of [
    ['artistFilter', 'artist', 'すべてのアーティスト'],
    ['genreFilter', 'genre', 'すべてのジャンル'],
  ]) {
    const el = $(id),
      previous = el.value,
      values = [...new Set(localTracks.map((t) => t[key] || '').filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'ja'),
      );
    el.replaceChildren(new Option(label, ''), ...values.map((v) => new Option(v, v)));
    el.value = values.includes(previous) ? previous : '';
  }
  const filtered = localTracks.filter(
    (t) =>
      (
        t.name +
        ' ' +
        (t.artist || '') +
        ' ' +
        (t.album || '') +
        ' ' +
        (t.genre || '') +
        ' ' +
        (t.filename || '')
      )
        .toLocaleLowerCase()
        .includes(q) &&
      (!$('artistFilter').value || t.artist === $('artistFilter').value) &&
      (!$('genreFilter').value || t.genre === $('genreFilter').value),
  );
  function songRow(t) {
    return (
      '<div class="song song-clickable' +
      flashAttrOf(
        (flashes.get('added:' + t.id) || 0) > (flashes.get('played:' + t.id) || 0)
          ? 'added'
          : 'played',
        t.id,
      ) +
      '" role="button" tabindex="0" data-action="playtrack" data-id="' +
      safe(t.id) +
      '" aria-label="' +
      safe(t.name) +
      (t.file || t.url ? 'を再生' : 'のファイルを選び直す') +
      '"><div class="art">' +
      artHtml(t) +
      '</div><div class="meta"><strong>' +
      safe(t.name) +
      '</strong><span class="muted small">' +
      safe(
        t.url ? [t.artist, hostOf(t.url)].filter(Boolean).join(' · ') : t.artist || t.album || '',
      ) +
      (t.url || t.file ? '' : ' · 音源の再選択が必要') +
      '</span></div><div class="actions"><button class="btn square ghost' +
      flashAttrOf('queued', t.id) +
      '" data-action="enqueue" data-id="' +
      safe(t.id) +
      '" aria-label="' +
      safe(t.name) +
      'をキューに追加">' +
      iconHtml(isFlashing('queued', t.id) ? 'checkIcon' : 'addIcon') +
      '</button><button class="btn square ghost save-status ' +
      (savedAudioIds.has(t.id) ? 'is-saved' : '') +
      flashAttrOf('saved', t.id) +
      '" data-action="save" data-id="' +
      safe(t.id) +
      '" aria-label="' +
      safe(t.name) +
      (savedAudioIds.has(t.id) ? 'は保存済み' : 'をブラウザに保存') +
      '" title="' +
      (savedAudioIds.has(t.id) ? '保存済み' : '音源を保存') +
      '" ' +
      (savedAudioIds.has(t.id) ? 'disabled' : '') +
      '>' +
      iconHtml(savedAudioIds.has(t.id) ? 'checkIcon' : 'saveIcon') +
      '</button><button class="btn square ghost" data-action="delete" data-id="' +
      safe(t.id) +
      '" aria-label="' +
      safe(t.name) +
      'を削除" title="ライブラリから削除">' +
      iconHtml('deleteIcon') +
      '</button></div></div>'
    );
  }
  $('tracks').innerHTML =
    MusicSort.sortTracks(filtered, sortOrder).map(songRow).join('') ||
    '<div class="empty">該当する曲はありません</div>';
  $('searchCount').textContent = filtered.length + ' 曲';
  $('searchCount').hidden = filtered.length === localTracks.length;
  $('onlineTracks').innerHTML =
    onlineTracks.map(songRow).join('') ||
    '<div class="empty">公開 URL の音源はまだありません。上の欄に URL を入れて登録してください</div>';

  $('playlistList').innerHTML =
    playlists
      .map(
        (p, i) =>
          '<div class="playlist-card"><strong>' +
          safe(p.name) +
          '</strong><span class="muted small">' +
          p.ids.length +
          '曲</span><button class="btn" data-action="playlistQueue" data-index="' +
          i +
          '">キューへ</button><button class="btn ghost" data-action="playlistDelete" data-index="' +
          i +
          '">削除</button></div>',
      )
      .join('') || '<div class="empty">プレイリストはまだありません</div>';
  $('nowTitle').textContent = current?.name || '再生する曲を選択';
  $('nowArtist').textContent = current
    ? current.artist || current.album || (current.url ? 'URL音源' : 'ローカル音源')
    : 'ローカルファイルを追加してください';
  $('trackDetails').disabled = !current;
  $('editTags').disabled = !current || !!current.url;
  $('trackDetails').setAttribute('aria-expanded', String(!$('trackInfo').hidden));
  if (!$('trackInfo').hidden && current && !editingTags) {
    const info = current.audioInfo || {};
    const tagDetails = [
      ['name', 'タイトル'],
      ['artist', 'アーティスト'],
      ['album', 'アルバム'],
      ['albumArtist', 'アルバムアーティスト'],
      ['year', '年'],
      ['genre', 'ジャンル'],
      ['track', 'トラック番号'],
      ['disc', 'ディスク番号'],
      ['composer', '作曲者'],
      ['lyricist', '作詞者'],
      ['conductor', '指揮者'],
      ['publisher', '出版社・レーベル'],
      ['bpm', 'BPM'],
      ['isrc', 'ISRC'],
      ['copyright', '著作権'],
      ['comment', 'コメント'],
    ].map(([key, label]) => ({ key, label, value: current[key], editable: true }));
    const technical = [
      ['再生時間', Number.isFinite(audio.duration) ? time(audio.duration) : ''],
      ['ビットレート', info.bitrate ? info.bitrate + ' kbps' : ''],
      ['ビットレート方式', info.bitrateMode],
      ['サンプルレート', info.sampleRate ? info.sampleRate + ' Hz' : ''],
      [
        'ビット深度',
        info.bitDepth ? info.bitDepth + ' bit' : info.format === 'MP3' ? '対象外' : '',
      ],
      ['エンコーディング', info.encoding],
      ['チャンネル', info.channels],
    ].map(([label, value]) => ({ label, value }));
    const fileDetails = [
      [
        '解析状態',
        current.url
          ? current.remoteAnalysisStatus === 'ready'
            ? '解析可能'
            : current.remoteAnalysisStatus === 'loading'
              ? '取得中'
              : current.remoteAnalysisStatus === 'unavailable'
                ? '外部音源の解析不可（CORS・容量・通信制限）'
                : '未確認'
          : '',
      ],
      ['URL', current.url],
      ['ファイル名', current.filename],
      [
        '形式',
        info.format || current.file?.type || current.filename?.split('.').pop()?.toUpperCase(),
      ],
      ['サイズ', current.file?.size ? (current.file.size / 1024 / 1024).toFixed(2) + ' MB' : ''],
      [
        '最終更新日時',
        current.file?.lastModified
          ? new Date(current.file.lastModified).toLocaleString('ja-JP')
          : '',
      ],
    ].map(([label, value]) => ({ label, value }));
    const rows = (items) =>
      items
        .map(
          (d) =>
            '<div class="info-row"' +
            (d.editable ? ' data-key="' + safe(d.key) + '"' : '') +
            '><span class="info-label">' +
            safe(d.label) +
            '</span><strong class="info-value">' +
            safe(
              String(
                d.value === undefined || d.value === null || d.value === '' ? '不明' : d.value,
              ),
            ) +
            '</strong></div>',
        )
        .join('');
    $('trackInfoFields').innerHTML = [
      ['ID3タグ', tagDetails],
      ['音声情報', technical],
      ['ファイル情報', fileDetails],
    ]
      .map(
        ([heading, items]) =>
          '<section class="info-group" aria-label="' +
          heading +
          '"><h4 class="info-group-title">' +
          heading +
          '</h4><div class="info-group-rows">' +
          rows(items) +
          '</div></section>',
      )
      .join('');
  }
  $('nowArt').innerHTML = artHtml(current);
  $('miniArt').innerHTML = artHtml(current);
  $('miniTitle').textContent = current?.name || '音楽を追加してください';
  $('miniArtist').textContent = current
    ? current.artist || current.album || (current.url ? 'URL音源' : 'ローカル音源')
    : 'Music Player';
  $('queueCurrent').textContent = current?.name || '再生していません';
  icon($('play'), audio.paused ? 'playIcon' : 'pauseIcon');
  icon($('miniPlay'), audio.paused ? 'playIcon' : 'pauseIcon');
  $('play').setAttribute('aria-label', audio.paused ? '再生' : '一時停止');
  $('miniPlay').setAttribute('aria-label', audio.paused ? '再生' : '一時停止');
  const modeLabels = ['通常再生', 'シャッフル再生', '全曲リピート', '1曲リピート'];
  const modeIcons = ['normalModeIcon', 'shuffleIcon', 'repeatIcon', 'repeatOneIcon'];
  $('playMode')
    .querySelector('use')
    .setAttribute('href', './music-player-icons.svg?v=20261128-3#' + modeIcons[playMode]);
  $('playMode').setAttribute(
    'aria-label',
    '再生モード：' + modeLabels[playMode] + '。タップで切り替え',
  );
  $('playMode').title = '再生モード：' + modeLabels[playMode];
  $('playMode').classList.toggle('selected', playMode !== 0);
  document
    .querySelectorAll('[data-qtab]')
    .forEach((b) => b.classList.toggle('active', b.dataset.qtab === qtab));
  $('queueHeading').textContent = qtab === 'upcoming' ? '次に再生' : '最近再生した曲';
  $('clear').hidden = qtab !== 'upcoming';
  renderQueueBadge();
  const arr = qtab === 'upcoming' ? queue : history;
  $('queueList').innerHTML =
    arr
      .map(
        (t, i) =>
          '<div class="song"><div class="art">' +
          artHtml(t) +
          '</div><div class="meta"><strong>' +
          safe(t.name) +
          '</strong><span class="muted small">' +
          (qtab === 'upcoming' ? 'キュー ' + (i + 1) : '再生済み') +
          '</span></div><div class="queue-controls">' +
          (qtab === 'upcoming'
            ? '<button class="btn square ghost" data-action="up" data-index="' +
              i +
              '" aria-label="上に移動" ' +
              (i === 0 ? 'disabled' : '') +
              '>' +
              iconHtml('upIcon') +
              '</button><button class="btn square ghost" data-action="down" data-index="' +
              i +
              '" aria-label="下に移動" ' +
              (i === arr.length - 1 ? 'disabled' : '') +
              '>' +
              iconHtml('downIcon') +
              '</button><button class="btn square ghost" data-action="remove" data-index="' +
              i +
              '" aria-label="キューから削除">' +
              iconHtml('closeIcon') +
              '</button>'
            : '<button class="btn square ghost" data-action="historyAdd" data-index="' +
              i +
              '" aria-label="キューに追加">' +
              iconHtml('addIcon') +
              '</button>') +
          '</div></div>',
      )
      .join('') ||
    '<div class="empty">' +
      (qtab === 'upcoming' ? '次の曲はありません' : '再生履歴はありません') +
      '</div>';
}
