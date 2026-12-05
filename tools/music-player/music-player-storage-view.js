'use strict';
/* 保存容量の解析を設定の欄に出す(2026-12-05、docs/design/music-player.md の R-38)。
   設定の欄を開いた時と「もう一度調べる」で調べ直す。
   - このサイト全体の使用量と上限(navigator.storage.estimate)。Chrome などは IndexedDB・キャッシュの内訳も出る
     (キャッシュは主に音源分離の AI モデル。同じサイトの別のツールも、同じ容量の枠を使う)
   - このプレイヤーの IndexedDB: 曲情報の件数と大きさ、保存した音源の曲数と合計、大きい順の上位 5 曲
   - 消されにくい設定(persisted)か。オフだと、端末の空きが減った時にブラウザが消すことがある */

const STORAGE_TOP = 5;

function formatBytes(n) {
  if (!(n > 0)) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return (i === 0 ? String(n) : n.toFixed(n < 10 ? 1 : 0)) + ' ' + units[i];
}

function storageRow(label, value) {
  const row = document.createElement('div');
  row.className = 'storage-row';
  const name = document.createElement('span');
  name.textContent = label;
  const size = document.createElement('span');
  size.className = 'storage-value';
  size.textContent = value;
  row.append(name, size);
  return row;
}

function storageNote(text) {
  const note = document.createElement('p');
  note.className = 'muted small';
  note.textContent = text;
  return note;
}

let storageRun = 0;
async function renderStorageReport() {
  const box = $('storageReport'),
    run = ++storageRun;
  box.setAttribute('aria-busy', 'true');
  let estimate = null,
    report = null,
    persisted = null,
    failed = '';
  try {
    [estimate, report, persisted] = await Promise.all([
      MusicStore.estimate().catch(() => null),
      MusicStore.analyze(),
      MusicStore.persisted().catch(() => null),
    ]);
  } catch (e) {
    failed = e?.message || String(e);
  }
  if (run !== storageRun) return; // 調べている間にもう一度押された
  const parts = [];
  if (estimate && estimate.quota) {
    const share = Math.min(1, estimate.usage / estimate.quota);
    parts.push(
      storageRow(
        'このサイトの使用量',
        formatBytes(estimate.usage) + ' / ' + formatBytes(estimate.quota),
      ),
    );
    const meter = document.createElement('div');
    meter.className = 'storage-meter';
    meter.setAttribute('role', 'meter');
    meter.setAttribute('aria-label', 'このサイトの使用量');
    meter.setAttribute('aria-valuemin', '0');
    meter.setAttribute('aria-valuemax', '100');
    meter.setAttribute('aria-valuenow', String(Math.round(share * 1000) / 10));
    const fill = document.createElement('span');
    fill.style.width = Math.max(share * 100, share > 0 ? 1 : 0) + '%';
    meter.append(fill);
    parts.push(meter);
    const d = estimate.usageDetails;
    if (d) {
      if (d.indexedDB != null) parts.push(storageRow('うち IndexedDB', formatBytes(d.indexedDB)));
      if (d.caches != null)
        parts.push(storageRow('うちキャッシュ(AI モデルなど)', formatBytes(d.caches)));
    }
  } else {
    parts.push(storageNote('このブラウザでは、サイト全体の使用量を調べられません。'));
  }
  if (report) {
    parts.push(
      storageRow('曲情報', report.tracks + '曲 · ' + formatBytes(report.metaBytes)),
      storageRow('保存した音源', report.saved.length + '曲 · ' + formatBytes(report.audioBytes)),
    );
    if (report.saved.length) {
      const list = document.createElement('ol');
      list.className = 'storage-top';
      list.setAttribute('aria-label', '大きい順');
      for (const a of report.saved.slice(0, STORAGE_TOP)) {
        const item = document.createElement('li');
        item.append(storageRow(a.artist ? a.name + ' — ' + a.artist : a.name, formatBytes(a.size)));
        list.append(item);
      }
      parts.push(list);
    }
    if (report.orphans)
      parts.push(
        storageNote('曲情報の無い音源が ' + report.orphans + '曲分あります(前の版の残りです)。'),
      );
  } else {
    parts.push(
      storageNote(
        'このプレイヤーの保存を調べられませんでした' + (failed ? '(' + failed + ')' : '') + '。',
      ),
    );
  }
  if (persisted !== null)
    parts.push(
      storageNote(
        persisted
          ? '消されにくい設定: オン(空きが減っても、ブラウザが勝手に消しません)'
          : '消されにくい設定: オフ(端末の空きが少なくなると、ブラウザが保存を消すことがあります)',
      ),
    );
  box.replaceChildren(...parts);
  box.removeAttribute('aria-busy');
}

$('storageRefresh').onclick = renderStorageReport;
// 設定の欄を開いた時に調べる(閉じる時は調べない)
$('settingsToggle').addEventListener('click', () => {
  if (!$('settings').hidden) renderStorageReport();
});
