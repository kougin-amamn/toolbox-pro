const localAudio = audio,
  remoteAudio = new Audio();
async function saveRemoteAudio(t) {
  if (!t?.url) throw Error('URLがありません');
  const response = await fetch(t.url, { mode: 'cors' });
  if (!response.ok) throw Error('HTTP ' + response.status);
  const size = Number(response.headers.get('content-length') || 0);
  if (size > 150 * 1024 * 1024) throw Error('音源が150MBを超えています');
  const blob = await response.blob();
  if (blob.size > 150 * 1024 * 1024) throw Error('音源が150MBを超えています');
  const file = new File([blob], t.filename || 'remote.mp3', { type: blob.type || 'audio/mpeg' });
  await MusicStore.saveAudio({ ...t, file });
  t.file = file;
  t.remoteChecked = true;
  t.remoteAnalysisStatus = 'ready';
  savedAudioIds.add(t.id);
  readTags(t);
  readArt(t);
  analyzeAudio(t);
  render();
  return t;
}
function load(t, autoplay = true, recordHistory = true) {
  if (!t) return false;
  if (!t.file && !t.url) {
    msg('「' + t.name + '」は音源の再選択が必要です。一覧で曲を押してファイルを選んでください');
    return false;
  }
  if (current && current !== t && recordHistory) history.unshift(current);
  audio.pause();
  audio = t.url && !t.file ? remoteAudio : localAudio;
  bindAudioEvents(audio);
  syncVolume();
  current = t;
  editingTags = false;
  $('trackInfo').hidden = true;
  $('tagForm').hidden = true;
  $('trackInfoFields').hidden = false;
  readArt(t);
  analyzeAudio(t);
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = t.file ? URL.createObjectURL(t.file) : null;
  if (t.url && !t.file) audio.removeAttribute('crossorigin');
  audio.src = objectUrl || t.url;
  audio.load();
  render();
  updateMediaSession();
  if (autoplay) {
    if (!t.url || t.file) {
      initEq();
      audioContext?.resume().catch(() => {});
    }
    audio.play().catch((e) => {
      if (e.name !== 'AbortError')
        msg(
          '再生を開始できません：' +
            (e.name === 'NotAllowedError'
              ? '再生操作がブラウザに制限されました'
              : e.name === 'NotSupportedError'
                ? '音声形式がサポートされていません'
                : e.message || e.name),
        );
    });
  }
  return true;
}
function next(manual = false) {
  if (repeat === 1 && !manual && current) {
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }
  if (!queue.length && repeat === 2 && tracks.length) {
    const index = tracks.indexOf(current);
    queue.push(...tracks.slice(index + 1), ...tracks.slice(0, index + 1));
  }
  if (!queue.length) {
    audio.pause();
    render();
    return;
  }
  while (queue.length) {
    const upcoming = queue.shift();
    if (load(upcoming)) return;
  }
  render();
}
function toggle() {
  if (!current?.url || current.file) {
    initEq();
    audioContext?.resume().catch(() => {});
  }
  if (!current) {
    if (tracks.length) load(tracks[0]);
    else msg('先に音楽ファイルを追加してください');
    return;
  }
  if (audio.paused) audio.play().catch(() => msg('再生できませんでした'));
  else audio.pause();
}
$('files').addEventListener('change', async (e) => {
  const files = [...e.target.files].filter(
    (f) => f.type.startsWith('audio/') || /\.(mp3|m4a|flac|wav|ogg)$/i.test(f.name),
  );
  e.target.value = '';
  if (relinkTarget) {
    const target = relinkTarget;
    relinkTarget = null;
    if (files[0]) await relink(target, files[0], true);
    return;
  }
  if (files.length) msg('ファイルを確認しています…');
  let added = 0,
    skipped = 0,
    relinked = 0;
  for (const file of files) {
    const hash = await hashOf(file);
    if (tracks.some((t) => t.file && sameFile(t, file, hash))) {
      skipped++;
      continue;
    }
    const missing = tracks.find((t) => !t.file && !t.url && sameFile(t, file, hash));
    if (missing) {
      await relink(missing, file, false, hash);
      relinked++;
      continue;
    }
    const t = {
      id: crypto.randomUUID(),
      name: file.name.replace(/\.[^.]+$/, ''),
      file,
      size: file.size,
      filename: file.name,
      lastModified: file.lastModified,
      hash,
    };
    tracks.push(t);
    added++;
    startFlash('added', t.id);
    readTags(t);
    readArt(t);
    analyzeAudio(t);
    MusicStore.remember(t).catch(() => msg('曲情報の保存に失敗しました'));
  }
  if (!current) {
    const first = tracks.find((t) => t.file || t.url);
    if (first) load(first, false);
  }
  render();
  if (files.length) {
    view('library');
    msg(
      added +
        '曲を追加しました' +
        (relinked ? '（' + relinked + '曲は再選択待ちの曲に戻しました）' : '') +
        (skipped ? '（重複' + skipped + '曲はスキップ）' : ''),
    );
  }
});
$('add').onclick = () => {
  relinkTarget = null;
  $('files').click();
};
$('files').addEventListener('cancel', () => {
  relinkTarget = null;
});
$('urlAddForm').onsubmit = (e) => {
  e.preventDefault();
  const raw = $('audioUrl').value.trim();
  let url;
  try {
    url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol)) throw Error('protocol');
  } catch (e) {
    msg('http または https の音源URLを入力してください');
    return;
  }
  if (tracks.some((t) => t.url === url.href)) {
    msg('このURLは登録済みです');
    return;
  }
  const filename =
    decodeURIComponent(url.pathname.split('/').pop() || '').replace(/\\.[^.]+$/, '') ||
    url.hostname;
  const t = {
    id: crypto.randomUUID(),
    name: filename,
    url: url.href,
    filename: url.pathname.split('/').pop() || '',
    size: 0,
  };
  tracks.push(t);
  startFlash('added', t.id);
  MusicStore.remember(t).catch(() => msg('URL情報を保存できませんでした'));
  $('audioUrl').value = '';
  render();
  msg('URL音源を登録しました。再生できるか選択して確認してください');
};
function setTagEdit(active) {
  if (active && current?.url) {
    msg('URL音源のタグは編集できません');
    return;
  }
  editingTags = active;
  $('editTags').hidden = active;
  $('tagCancel').hidden = !active;
  $('tagSave').hidden = !active;
  $('infoDone').hidden = active;
  $('tagEditNote').hidden = !active;
  if (active) {
    for (const row of $('trackInfoFields').querySelectorAll('[data-key]')) {
      const key = row.dataset.key,
        input = document.createElement(key === 'comment' ? 'textarea' : 'input');
      if (key !== 'comment') input.type = 'text';
      input.name = key;
      input.value = current[key] || '';
      input.maxLength = key === 'comment' ? 500 : 200;
      input.className = 'info-input';
      input.setAttribute('aria-label', row.querySelector('.info-label').textContent);
      if (key === 'name') input.required = true;
      row.querySelector('.info-value').replaceWith(input);
    }
    $('trackInfoFields').querySelector('.info-input')?.focus();
  } else render();
}
$('trackDetails').onclick = () => {
  if (!current) return;
  if (editingTags) setTagEdit(false);
  const dialog = $('trackInfo');
  dialog.hidden = !dialog.hidden;
  if (!dialog.hidden) {
    closeEq();
    closeVolume();
    $('infoDone').focus();
  } else $('trackDetails').focus();
  render();
};
$('infoDone').onclick = () => {
  $('trackInfo').hidden = true;
  if (editingTags) setTagEdit(false);
  $('trackDetails').focus();
  render();
};
$('trackInfo').addEventListener('click', (e) => {
  if (e.target === $('trackInfo') && !editingTags) $('infoDone').click();
});
$('editTags').onclick = () => setTagEdit(true);
$('tagCancel').onclick = () => setTagEdit(false);
$('tagSave').onclick = () => {
  if (!current || current.url) return;
  const form = $('tagForm');
  if (!form.reportValidity()) return;
  const edited = new Set(current.editedFields || []);
  for (const [key] of [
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
  ]) {
    const input = form.elements.namedItem(key);
    if (!input) continue;
    const value = input.value.trim();
    if (value !== (current[key] || '')) {
      current[key] = value;
      edited.add(key);
    }
  }
  current.editedFields = [...edited];
  MusicStore.remember(current).catch(() => msg('タグ情報を保存できませんでした'));
  setTagEdit(false);
  msg('ライブラリ内のタグ情報を保存しました');
};
$('search').oninput = render;
for (const id of ['artistFilter', 'genreFilter']) $(id).onchange = render;
document.querySelectorAll('[data-view]').forEach((b) => (b.onclick = () => view(b.dataset.view)));
document.querySelectorAll('[data-qtab]').forEach(
  (b) =>
    (b.onclick = () => {
      qtab = b.dataset.qtab;
      render();
    }),
);
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const id = b.dataset.id,
    i = Number(b.dataset.index),
    a = b.dataset.action;
  if (a === 'albumQueue') {
    queue.push(
      ...tracks.filter(
        (t) => (t.album?.trim() ? 'album:' + t.album : 'unknown:' + t.id) === b.dataset.albumKey,
      ),
    );
    view('queue');
    return;
  }
  if (a === 'playlistQueue') {
    queue.push(
      ...(playlists[i]?.ids || []).map((id) => tracks.find((t) => t.id === id)).filter(Boolean),
    );
    view('queue');
    return;
  }
  if (a === 'playlistDelete') {
    if (playlists[i] && confirm('プレイリストを削除しますか？')) {
      playlists.splice(i, 1);
      savePlaylists();
      render();
    }
    return;
  }
  if (a === 'playtrack') {
    if (e.target.closest('button[data-action]') && e.target.closest('button[data-action]') !== b)
      return;
    const t = tracks.find((t) => t.id === id);
    if (t && !t.file && !t.url) {
      startRelink(t);
      return;
    }
    if (t && (t.file || t.url) && load(t)) {
      fillQueueAfter(t);
      startFlash('played', t.id);
    }
  }
  if (a === 'enqueue') {
    const t = tracks.find((t) => t.id === id);
    if (t) {
      queue.push(t);
      startFlash('queued', t.id);
    }
  }
  if (a === 'delete') {
    const t = tracks.find((t) => t.id === id);
    if (
      t &&
      confirm(
        '「' +
          t.name +
          '」をライブラリから削除しますか？ ブラウザに保存した音源も削除します（端末の元ファイルは残ります）。',
      )
    ) {
      collapseRow(b.closest('.song'))
        .then(() => removeTracks([t]))
        .then(() => msg('曲を削除しました'))
        .catch(() => msg('削除できませんでした'));
    }
    return;
  }
  if (a === 'save') {
    const t = tracks.find((t) => t.id === id);
    if (!t) return;
    if (savedAudioIds.has(t.id)) {
      msg('保存済みの音源です');
      return;
    }
    if (!t.file && !t.url) {
      msg('先に音源を再選択してください');
      return;
    }
    if (
      !confirm(
        'この音源をブラウザ内に保存しますか？ URL音源はダウンロードしてID3タグを読み取ります。ストレージ容量を使用します。',
      )
    )
      return;
    (async () => {
      try {
        if (t.url && !t.file) await saveRemoteAudio(t);
        else {
          await MusicStore.saveAudio(t);
          savedAudioIds.add(t.id);
        }
        startFlash('saved', t.id);
        render();
        msg('音源を保存しました');
      } catch (e) {
        msg('音源を保存できませんでした。配信元のCORS制限・通信・空き容量を確認してください');
      }
    })();
    return;
  }
  if (a === 'up' && i > 0) [queue[i - 1], queue[i]] = [queue[i], queue[i - 1]];
  if (a === 'down' && i < queue.length - 1) [queue[i + 1], queue[i]] = [queue[i], queue[i + 1]];
  if (a === 'remove') {
    collapseRow(b.closest('.song')).then(() => {
      queue.splice(i, 1);
      render();
    });
    return;
  }
  if (a === 'historyAdd' && history[i]) queue.push(history[i]);
  render();
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.song-clickable')) {
    e.preventDefault();
    e.target.click();
  }
});
async function removeTracks(items) {
  for (const t of items) {
    await MusicStore.removeTrack(t.id);
    savedAudioIds.delete(t.id);
    const index = tracks.indexOf(t);
    if (index >= 0) tracks.splice(index, 1);
    for (const list of [queue, history]) {
      for (let i = list.length - 1; i >= 0; i--) if (list[i].id === t.id) list.splice(i, 1);
    }
    if (current?.id === t.id) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      current = null;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    }
    for (const p of playlists) p.ids = p.ids.filter((x) => x !== t.id);
    const art = artUrls.get(t.id);
    if (art) {
      URL.revokeObjectURL(art);
      artUrls.delete(t.id);
    }
  }
  savePlaylists();
  render();
}
/* 音源をまとめて保存する。ローカルとオンラインのタブで、それぞれの曲だけ */
async function saveAllOf(items) {
  if (!items.length) {
    msg('保存できる音源がありません。先に曲を追加してください');
    return;
  }
  if (!confirm(items.length + '曲の音源をブラウザ内に保存しますか？ 空き容量を使用します。'))
    return;
  let saved = 0;
  for (const t of items) {
    try {
      if (t.url && !t.file) await saveRemoteAudio(t);
      else {
        await MusicStore.saveAudio(t);
        savedAudioIds.add(t.id);
      }
      saved++;
      startFlash('saved', t.id);
    } catch (e) {
      break;
    }
  }
  render();
  msg(
    saved === items.length
      ? saved + '曲の音源を保存しました。再読み込み後も再生できます'
      : saved + '曲を保存しました。残りは容量不足などで保存できませんでした',
  );
}
$('saveAll').onclick = () =>
  saveAllOf(tracks.filter((t) => t.file && !t.url && !savedAudioIds.has(t.id)));
$('onlineSaveAll').onclick = () =>
  saveAllOf(tracks.filter((t) => t.url && !savedAudioIds.has(t.id)));
$('createPlaylist').onclick = () => {
  const name = $('playlistName').value.trim();
  if (!name) return msg('名前を入力してください');
  if (playlists.some((p) => p.name === name)) return msg('同名のプレイリストがあります');
  playlists.push({ name, ids: tracks.map((t) => t.id) });
  $('playlistName').value = '';
  savePlaylists();
  render();
  msg('全曲を登録しました');
};
$('allToQueue').onclick = () => {
  queue.push(...tracks);
  view('queue');
};
$('clear').onclick = () => {
  if (confirm('次の曲をすべて削除しますか？')) {
    queue.length = 0;
    render();
  }
};
$('play').onclick = $('miniPlay').onclick = toggle;
$('next').onclick = () => next(true);
$('prev').onclick = () => {
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  if (history.length) {
    const previous = history[0],
      old = current;
    if (load(previous, true, false)) {
      history.shift();
      if (old) queue.unshift(old);
    }
  } else audio.currentTime = 0;
};
$('playMode').onclick = () => {
  playMode = (playMode + 1) % 4;
  shuffle = playMode === 1;
  repeat = playMode === 2 ? 2 : playMode === 3 ? 1 : 0;
  if (shuffle) shuffleInPlace(queue);
  render();
};
$('equalizer').querySelector('.eq-scale').innerHTML = Array.from({ length: 25 }, (_, i) => {
  const db = 12 - i;
  return (
    '<span class="eq-tick ' +
    (db % 3 === 0 ? 'major' : 'minor') +
    (db === 0 ? ' zero' : '') +
    '" data-db="' +
    db +
    '"><span>' +
    (db % 3 === 0 ? (db > 0 ? '+' : '') + db : '') +
    '</span></span>'
  );
}).join('');
$('eqBands').innerHTML = eqFrequencies
  .map(
    (freq, i) =>
      '<div class="eq-band"><label for="eq' +
      i +
      '">' +
      eqLabels[i] +
      ' Hz</label><input id="eq' +
      i +
      '" data-eq="' +
      i +
      '" type="range" min="-12" max="12" step="1" value="0" aria-label="' +
      eqLabels[i] +
      ' Hz のゲイン"><output>0 dB</output></div>',
  )
  .join('');
document.querySelectorAll('[data-eq]').forEach((el) => (el.oninput = updateEq));
const presetSelect = $('eqPresets');
presetSelect.innerHTML =
  '<option value="custom">Custom</option>' +
  Object.keys(eqPresets)
    .map((name) => '<option value="' + name + '">' + name + '</option>')
    .join('');
presetSelect.value = 'Flat';
presetSelect.onchange = () => {
  const values = eqPresets[presetSelect.value];
  if (!values) return;
  document.querySelectorAll('[data-eq]').forEach((el, i) => (el.value = values[i]));
  updateEq();
};
$('eqEnabled').onclick = () => {
  eqEnabled = !eqEnabled;
  $('eqEnabled').setAttribute('aria-checked', String(eqEnabled));
  if (eqEnabled) {
    initEq();
    audioContext?.resume().catch(() => {});
  }
  updateEq();
};
$('eqReset').onclick = () => {
  document.querySelectorAll('[data-eq]').forEach((el) => (el.value = 0));
  updateEq();
};
$('themeToggle').onclick = () => setTheme(document.documentElement.dataset.theme !== 'light');
let savedTheme = 'dark';
try {
  savedTheme = localStorage.getItem('music-player-theme') || 'dark';
} catch (e) {}
setTheme(savedTheme === 'light');
$('eqToggle').onclick = () => {
  const open = $('equalizer').hidden;
  closeVolume();
  $('equalizer').hidden = !open;
  $('eqToggle').setAttribute('aria-expanded', String(open));
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('trackInfo').hidden) {
      if (editingTags) $('tagCancel').click();
      else $('infoDone').click();
    } else if (!$('equalizer').hidden) {
      closeEq();
      $('eqToggle').focus();
    } else if (!$('volumePopover').hidden) {
      closeVolume();
      $('volumeToggle').focus();
    }
  }
});
document.addEventListener('pointerdown', (e) => {
  if (
    !$('equalizer').hidden &&
    !$('equalizer').querySelector('.eq-popup').contains(e.target) &&
    !$('eqToggle').contains(e.target)
  )
    closeEq();
  if (
    !$('volumePopover').hidden &&
    !$('volumePopover').contains(e.target) &&
    !$('volumeToggle').contains(e.target)
  )
    closeVolume();
});
$('volumeToggle').onclick = () => {
  closeEq();
  const p = $('volumePopover');
  p.hidden = !p.hidden;
  $('volumeToggle').setAttribute('aria-expanded', String(!p.hidden));
};
$('volume').oninput = () => {
  muted = false;
  syncVolume();
};
$('muteToggle').onclick = () => {
  muted = !muted;
  syncVolume();
};
$('seek').oninput = (e) => {
  if (Number.isFinite(audio.duration) && audio.duration > 0)
    audio.currentTime = (audio.duration * Number(e.target.value)) / 1000;
};
function bindAudioEvents(element) {
  element.ontimeupdate = () => {
    const ratio =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.currentTime / audio.duration
        : 0;
    $('seek').value = Math.round(ratio * 1000);
    $('miniProgress').value = Math.round(ratio * 1000);
    $('elapsed').textContent = time(audio.currentTime);
    $('duration').textContent = time(audio.duration);
    if (
      'mediaSession' in navigator &&
      navigator.mediaSession.setPositionState &&
      Number.isFinite(audio.duration) &&
      audio.duration > 0
    ) {
      try {
        navigator.mediaSession.setPositionState({
          duration: audio.duration,
          playbackRate: audio.playbackRate || 1,
          position: Math.min(audio.currentTime, audio.duration),
        });
      } catch (e) {}
    }
  };
  element.onplay = element.onpause = () => {
    render();
    updateMediaSession();
  };
  element.onended = () => next(false);
  element.onerror = () => {
    if (element !== audio || !current) return;
    const code = element.error?.code;
    const reason =
      code === 2
        ? '通信エラー（URL・サーバー・接続を確認）'
        : code === 3
          ? '音声データをデコードできません'
          : code === 4
            ? '音源を読み込めません（URL・形式・配信制限を確認）'
            : code === 1
              ? '読み込みが中断されました'
              : '原因を特定できません';
    msg('「' + current.name + '」の再生に失敗：' + reason + '［エラー ' + (code || '?') + '］');
  };
  element.onplaying = () => {
    syncVisualizer();
    updateMediaSession();
  };
  element.onloadedmetadata = () => updateMediaSession();
}
bindAudioEvents(audio);
$('miniOpen').onclick = () => view('now');
$('miniOpen').onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    view('now');
  }
};
window.addEventListener('pagehide', () => {
  audio.pause();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  for (const url of artUrls.values()) URL.revokeObjectURL(url);
});
MusicStore.list()
  .then(async (saved) => {
    for (const t of saved) {
      if (tracks.some((x) => x.id === t.id)) continue;
      let blob = null;
      try {
        blob = await MusicStore.getAudio(t.id);
      } catch (e) {
        console.warn('保存した音源を読めませんでした', e);
      }
      if (!blob) {
        tracks.push({ ...t, file: null });
        continue;
      }
      const restored = { ...t, file: blob };
      tracks.push(restored);
      savedAudioIds.add(t.id);
      readTags(restored);
      readArt(restored);
      analyzeAudio(restored);
      if (!restored.hash)
        hashOf(blob).then((hash) => {
          if (hash) {
            restored.hash = hash;
            MusicStore.remember(restored).catch(() => {});
          }
        });
    }
    render();
  })
  .catch(() => msg('保存済みライブラリを読み込めませんでした'));
render();

/* 音源の再選択(2026-11-22、docs/music-player-review.md の A-2)。保存していない曲は起動時に消さず、ファイルを選び直すと元の曲(タグの編集・プレイリスト)に戻す */
let relinkTarget = null;
/* 同じファイルかの判断(2026-11-22)。両方にハッシュ値(ファイル全体の SHA-256)があれば中身で決める。
   ハッシュ値の無い古い曲情報と、計算できなかった時は、ファイル名・サイズ・更新日時がすべて同じかで決める */
function sameFile(t, file, hash) {
  if (t.hash && hash) return t.hash === hash;
  return (
    t.filename === file.name &&
    Number(t.size) === file.size &&
    Number(t.lastModified) === file.lastModified
  );
}
async function hashOf(file) {
  try {
    if (!crypto.subtle) return '';
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    console.warn('ハッシュ値を計算できませんでした', e);
    return '';
  }
}
function startRelink(t) {
  relinkTarget = t;
  msg('「' + t.name + '」のファイルを選んでください');
  $('files').click();
}
async function relink(t, file, play, hash) {
  if (hash === undefined) hash = await hashOf(file);
  if (!sameFile(t, file, hash)) {
    const reason =
      t.hash && hash
        ? 'と中身が違います（ハッシュ値が一致しません）'
        : 'と名前・サイズ・更新日時のどれかが違います';
    if (
      !confirm(
        '選んだファイル「' +
          file.name +
          '」は、「' +
          t.name +
          '」の元のファイル（' +
          (t.filename || '不明') +
          '）' +
          reason +
          '。この曲に割り当てますか？',
      )
    )
      return false;
  }
  t.file = file;
  t.size = file.size;
  t.filename = file.name;
  t.lastModified = file.lastModified;
  if (hash) t.hash = hash;
  readTags(t);
  readArt(t);
  analyzeAudio(t);
  MusicStore.remember(t).catch(() => msg('曲情報の保存に失敗しました'));
  if (play) {
    if (load(t)) fillQueueAfter(t);
    msg('「' + t.name + '」を再生できるようにしました');
  } else render();
  return true;
}

/* キューを作る(2026-11-22、docs/music-player-review.md の B-3)。通常は押した曲の後ろの曲を順に、シャッフルの時はほかの全曲を混ぜて並べる */
function shuffleInPlace(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
/* 押した曲のタブ(ローカル / オンライン)の曲だけで、続きのキューを作る(2026-11-23) */
/* ローカルのタブは、一覧と同じ並べ替えの順で続きを入れる(2026-11-24、R-23)。絞り込みは見ない(タブの全曲) */
function fillQueueAfter(t) {
  const tab = tracks.filter((x) => !!x.url === !!t.url);
  const pool = t.url ? tab : MusicSort.sortTracks(tab, sortOrder);
  const index = pool.indexOf(t);
  const rest = shuffle ? shuffleInPlace(pool.filter((x) => x !== t)) : pool.slice(index + 1);
  queue.splice(0, queue.length, ...rest);
}

/* 音量とミュート(2026-11-22、docs/design/music-player.md の R-02)。ミュートは音量の値を残したまま音だけを止め、曲を替えても続く。
   ファイル用と URL 用の2つの audio にそろえる。次に開いた時は覚えていない(音量と同じ) */
let muted = false;
function syncVolume() {
  const value = Number($('volume').value),
    silent = muted || value === 0;
  for (const element of [localAudio, remoteAudio]) {
    element.volume = value;
    element.muted = muted;
  }
  $('volumeValue').textContent = muted ? 'ミュート' : Math.round(value * 100) + '%';
  const button = $('muteToggle');
  button.setAttribute('aria-pressed', String(muted));
  button.classList.toggle('selected', muted);
  icon(button, muted ? 'mutedIcon' : 'volumeIcon');
  icon($('volumeToggle'), silent ? 'mutedIcon' : 'volumeIcon');
  $('volumeToggle').setAttribute(
    'aria-label',
    muted ? '音量を調整（ミュート中）' : value === 0 ? '音量を調整（0%）' : '音量を調整',
  );
}

/* 並べ替え(2026-11-24、docs/design/music-player.md の R-23)。ローカルのタブの一覧と、曲を押した時の続きのキューに効く。選んだ順は覚えておく */
$('sortOrder').replaceChildren(...MusicSort.ORDERS.map((o) => new Option(o.label, o.key)));
$('sortOrder').value = sortOrder;
$('sortOrder').onchange = () => {
  sortOrder = $('sortOrder').value;
  try {
    localStorage.setItem('music-player-sort', sortOrder);
  } catch (e) {}
  render();
};
