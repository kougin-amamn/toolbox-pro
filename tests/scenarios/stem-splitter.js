/* 音源分離の通し試験(設計: docs/design/stem-splitter.md の 4.2)。ONNX Runtime と lamejs は偽物に、モデルは小さな中身に差し替える。
   作った 20 秒の WAV を読み、曲全体を WAV で分ける(進み具合の手順と割合・ログ・4パート)→ MP3 でもう一度(モデルを取り直さない)→
   中止 → 実行エンジンが読めない時の案内、ログにファイル名が無い事、幅 360px で横にはみ出さない事を確かめる。
   使い方: node tests/scenarios/stem-splitter.js */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch, report, splitErrors } = require('../lib/harness');

/* 44.1kHz・2ch の WAV(左 220Hz、右 330Hz) */
function makeWav(seconds) {
  const rate = 44100,
    n = rate * seconds,
    buffer = Buffer.alloc(44 + n * 4);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + n * 4, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buffer.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 12000), 44 + i * 4);
    buffer.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 330 * i) / rate) * 12000), 46 + i * 4);
  }
  return buffer;
}

const PAGE = 'tools/stem-splitter/stem-splitter.html';
const STUBS = {
  'onnxruntime-web': 'fake-ort.js',
  lamejs: 'fake-lame.js',
  'htdemucs_embedded.onnx':
    'fake-lame.js' /* モデルの中身は何でもよい(偽の実行エンジンは読まない) */,
};

/* 状態の文字と手順を、変わるたびに集める */
async function watchProgress(page) {
  await page.evaluate(() => {
    window.__seen = [];
    const root = document.getElementById('progress');
    const note = () =>
      window.__seen.push({
        step: root.dataset.step,
        state: root.dataset.state || '',
        text: root.querySelector('.status').textContent,
        value: root.querySelector('progress').hasAttribute('value')
          ? root.querySelector('progress').value
          : null,
      });
    new MutationObserver(note).observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
}
const logLines = (page) =>
  page.$$eval('.log-list li', (lis) => lis.map((li) => li.className + ' ' + li.textContent));

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stem-splitter-'));
  const song = path.join(dir, 'secret-song-name.wav');
  fs.writeFileSync(song, makeWav(20));
  const site = await launch();
  const problems = [];
  try {
    /* 1. 読み込み */
    const { page, logs, context } = await site.open(PAGE, { stubs: STUBS, width: 390 });
    await page.setInputFiles('#file', song);
    await page.waitForFunction(() => !document.getElementById('startBtn').disabled, null, {
      timeout: 15000,
    });
    const loaded = await page.evaluate(() => {
      const c = document.getElementById('wave');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lit = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) lit++;
      return {
        step: document.getElementById('progress').dataset.step,
        status: document.getElementById('status').textContent,
        length: document.getElementById('length').textContent,
        lit,
        done: [...document.querySelectorAll('.steps li.done')].map((li) => li.textContent),
      };
    });
    if (loaded.step !== '1' || !/分離できます/.test(loaded.status))
      problems.push('読み込み後の手順と案内: ' + JSON.stringify(loaded));
    if (loaded.lit < 200) problems.push('波形が描かれていない(' + loaded.lit + ' 点)');
    if (!/20秒/.test(loaded.length)) problems.push('長さの表示: ' + loaded.length);

    /* 2. 曲全体を WAV で分ける */
    await page.selectOption('#range', '0');
    await page.selectOption('#format', 'wav');
    await watchProgress(page);
    await page.click('#startBtn');
    await page.waitForSelector('#progress[data-state="complete"]', { timeout: 30000 });
    const seen = await page.evaluate(() => window.__seen);
    const texts = seen.map((s) => s.text);
    if (!texts.some((t) => /モデルを取得中/.test(t)))
      problems.push('モデル取得の進み具合が出ていない');
    if (!texts.some((t) => /^分離 1 \/ 4 区間/.test(t)))
      problems.push('分離の区間の進み具合が出ていない: ' + [...new Set(texts)].join(' | '));
    if (!texts.some((t) => /^書き出し中 \d \/ 4/.test(t)))
      problems.push('書き出しの進み具合が出ていない');
    const steps = [...new Set(seen.map((s) => s.step))].join(',');
    if (steps !== '1,2,3,4') problems.push('手順の進み方: ' + steps);
    const values = seen.map((s) => s.value).filter((v) => v != null && v > 0);
    for (let i = 1; i < values.length; i++)
      if (values[i] < values[i - 1] - 1e-9 && values[i] !== 0) {
        /* 手順が変わると 0 から数え直すので、0 以外で減っていない事だけを見る */
        if (
          seen.find((s) => s.value === values[i]).step ===
          seen.find((s) => s.value === values[i - 1]).step
        ) {
          problems.push('進み具合が手順の中で戻った: ' + values[i - 1] + ' → ' + values[i]);
          break;
        }
      }
    const after = await page.evaluate(() => ({
      bar: document.querySelector('#progress progress').value,
      percent: document.querySelector('#progress .percent').textContent,
      stems: [...document.querySelectorAll('.stem')].map((s) => s.dataset.stem),
      links: [...document.querySelectorAll('.stem a')].map((a) => a.download + ' ' + a.textContent),
      stopHidden: document.getElementById('stopBtn').hidden,
    }));
    if (after.bar !== 1 || after.percent !== '100%')
      problems.push('完了の時の割合: ' + after.bar + ' ' + after.percent);
    if (after.stems.join(',') !== 'vocals,drums,bass,other')
      problems.push('パートの並び: ' + after.stems);
    if (!after.links.every((l) => /-(vocals|drums|bass|other)\.wav WAV 保存 · 3\.4MB$/.test(l)))
      problems.push('保存のリンク: ' + after.links.join(' | '));
    if (!after.stopHidden) problems.push('完了後も中止ボタンが出ている');
    /* WAV の中身: 20 秒 × 44.1kHz、分けた音は元の 1/4 */
    const wav = await page.evaluate(async () => {
      const a = document.querySelector('.stem[data-stem="vocals"] a');
      const bytes = await (await fetch(a.href)).arrayBuffer();
      const v = new DataView(bytes);
      let peak = 0;
      for (let i = 44; i < bytes.byteLength; i += 4)
        peak = Math.max(peak, Math.abs(v.getInt16(i, true)));
      return { size: bytes.byteLength, peak };
    });
    if (wav.size !== 44 + 20 * 44100 * 4) problems.push('WAV の大きさ: ' + wav.size);
    if (Math.abs(wav.peak - 3000) > 60)
      problems.push('分けた音の大きさ(元の 1/4 = 3000 のはず): ' + wav.peak);
    let lines = await logLines(page);
    for (const want of [
      /音源を選びました\(3\.4MB \/ audio\/wav\)/,
      /音源を読み込みました\(20秒 \/ 2ch/,
      /分離を開始しました\(曲全体 \/ 自動\(GPU を優先\) \/ WAV\)/,
      /モデルを取得しました\(.* \/ 端末に保存\)/,
      /演算を準備しました\(CPU\(WASM・1 スレッド\)\)/,
      /分離を始めました\(4区間\)/,
      /区間 4 \/ 4 を分離しました/,
      /ドラムを書き出しました\(WAV \/ 3\.4MB/,
      /4パートの分離と書き出しが終わりました/,
    ])
      if (!lines.some((l) => want.test(l))) problems.push('ログに無い: ' + want);
    const timingRows = await page.$$eval('#timings tr', (rows) =>
      rows.map((r) => r.cells[0].textContent),
    );
    for (const want of [
      'ファイル読込',
      'モデル読込',
      'モデル推論',
      '分離全体',
      'ベース 書き出し',
      '分離開始から完了まで',
    ])
      if (!timingRows.includes(want)) problems.push('処理時間の表に無い: ' + want);

    /* 3. MP3 でもう一度: モデルは取り直さない(同じワーカーを使う) */
    await page.selectOption('#range', '5');
    await page.selectOption('#format', 'mp3');
    await page.click('#startBtn');
    await page.waitForSelector('#progress[data-state="complete"]', { timeout: 30000 });
    lines = await logLines(page);
    if (lines.filter((l) => /モデルを取得しました/.test(l)).length !== 1)
      problems.push('2回目にモデルを取り直した');
    if (!lines.some((l) => /分離を始めました\(1区間\)/.test(l)))
      problems.push('冒頭5秒が1区間になっていない');
    if (!lines.some((l) => /歌声を書き出しました\(MP3/.test(l)))
      problems.push('MP3 の書き出しのログが無い');
    const mp3 = await page.$$eval('.stem a', (as) => as.map((a) => a.download.split('.').pop()));
    if (mp3.join(',') !== 'mp3,mp3,mp3,mp3') problems.push('MP3 の保存のリンク: ' + mp3);

    /* 4. 中止 */
    await page.selectOption('#mode', 'wasm'); /* 演算を変えたので、ワーカーを作り直す */
    await page.selectOption('#range', '0');
    await page.click('#startBtn');
    await page.waitForFunction(
      () => /^分離 /.test(document.getElementById('status').textContent),
      null,
      { timeout: 15000 },
    );
    await page.click('#stopBtn');
    const stopped = await page.evaluate(() => ({
      state: document.getElementById('progress').dataset.state,
      status: document.getElementById('status').textContent,
      start: document.getElementById('startBtn').disabled,
      stems: document.querySelectorAll('.stem').length,
    }));
    if (
      stopped.state !== 'stopped' ||
      stopped.status !== '中止しました。' ||
      stopped.start ||
      stopped.stems
    )
      problems.push('中止の後: ' + JSON.stringify(stopped));
    await page.waitForTimeout(800); /* 止めたワーカーの結果が後から出てこない */
    if ((await page.$$('.stem')).length) problems.push('中止した後にパートが出た');
    lines = await logLines(page);
    if (!lines.some((l) => /^log-warn .*処理を中止しました/.test(l)))
      problems.push('中止のログが無い');
    if (
      lines.filter((l) => /モデルを取得しました|保存済みのモデルを読み込みました/.test(l))
        .length !== 2
    )
      problems.push('演算を変えた時にモデルを読み直していない');
    if (!lines.some((l) => /保存済みのモデルを読み込みました/.test(l)))
      problems.push('2つ目のワーカーが保存済みのモデルを使っていない');

    /* ファイル名がログ(画面とコンソール)に無い */
    const all = lines.join('\n') + '\n' + logs.join('\n');
    if (/secret-song-name/.test(all)) problems.push('ログにファイル名が出た');
    const { real } = splitErrors(logs);
    if (real.length) problems.push('エラー: ' + real.join(' / '));

    /* 狭い画面で横にはみ出さない */
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(200);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (overflow > 0) problems.push('幅 360px で横にはみ出す(' + overflow + 'px)');
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
    await context.close();

    /* 5. 実行エンジンが読めない時 */
    const failing = await site.open(PAGE, { stubs: { htdemucs_embedded: 'fake-lame.js' } });
    await failing.page.setInputFiles('#file', song);
    await failing.page.waitForFunction(() => !document.getElementById('startBtn').disabled, null, {
      timeout: 15000,
    });
    await failing.page.click('#startBtn');
    await failing.page.waitForSelector('#progress[data-state="error"]', { timeout: 15000 });
    const failed = await failing.page.evaluate(() => ({
      status: document.getElementById('status').textContent,
      start: document.getElementById('startBtn').disabled,
      log: [...document.querySelectorAll('.log-list .log-error')]
        .map((li) => li.textContent)
        .join(' | '),
    }));
    if (
      !/分離エラー: 実行エンジンを読み込めません/.test(failed.status) ||
      failed.start ||
      !/分離でエラーが発生しました/.test(failed.log)
    )
      problems.push('実行エンジンが読めない時: ' + JSON.stringify(failed));
    await failing.context.close();
  } catch (e) {
    problems.push('途中で止まった: ' + (e && e.stack));
  }
  await site.close();
  report('音源分離', problems);
  process.exitCode = problems.length ? 1 : 0;
})();
