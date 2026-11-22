/* 音楽プレイヤーの保存と再選択の通し試験(docs/music-player-review.md の A-1・A-2・B-4・B-5)。
   作った WAV を2曲読み込み、1曲だけ保存して読み込み直す。保存した曲は再生でき、保存していない曲は
   「再選択待ち」で残り、ファイルを選び直すと同じ曲(重複しない)に戻ることを確かめる。
   使い方: node tests/scenarios/music-player.js */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch, report, splitErrors } = require('../lib/harness');

/* 2 秒のモノラルの WAV(周波数で中身を変える) */
function makeWav(frequency) {
  const rate = 8000,
    n = rate * 2,
    buffer = Buffer.alloc(44 + n * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + n * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++)
    buffer.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * frequency * i) / rate) * 8000),
      44 + i * 2,
    );
  return buffer;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'music-player-'));
  const savedFile = path.join(dir, 'saved-song.wav');
  const unsavedFile = path.join(dir, 'unsaved-song.wav');
  const otherFile = path.join(dir, 'other-song.wav');
  fs.writeFileSync(savedFile, makeWav(440));
  fs.writeFileSync(unsavedFile, makeWav(550));
  fs.writeFileSync(otherFile, makeWav(660));

  const problems = [];
  const site = await launch();
  try {
    const { page, logs } = await site.open('tools/music-player/music-player.html', { wait: 600 });
    page.on('dialog', (d) => d.accept());
    const names = () => page.evaluate(() => tracks.map((t) => t.name).sort());
    const stored = () =>
      page.evaluate(() => MusicStore.list().then((l) => l.map((t) => t.name).sort()));

    // 2曲を読み込み、1曲だけ保存する。プレイリストも作る
    await page.setInputFiles('#files', [savedFile, unsavedFile]);
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('[data-action="save"]')].find((b) =>
        b.getAttribute('aria-label').startsWith('saved-song'),
      );
      row.click();
    });
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      view('playlists');
      document.getElementById('playlistName').value = 'P1';
      document.getElementById('createPlaylist').click();
    });

    // A-1・A-2: 読み込み直しても、2曲とも一覧と DB に残る
    await page.reload();
    await page.waitForTimeout(1200);
    const afterReload = await names();
    if (afterReload.join() !== 'saved-song,unsaved-song')
      problems.push('A-1/A-2 読み込み直した後の一覧が違う: ' + afterReload.join());
    const db = await stored();
    if (db.length !== 2) problems.push('A-2 DB の曲情報が減った: ' + db.join());
    const state = await page.evaluate(() =>
      Object.fromEntries(
        tracks.map((t) => [t.name, { file: !!t.file, saved: savedAudioIds.has(t.id) }]),
      ),
    );
    if (!state['saved-song']?.file || !state['saved-song']?.saved)
      problems.push('A-1 保存した曲の音源が戻らない');
    if (state['unsaved-song']?.file) problems.push('A-2 保存していない曲に音源がある');
    const waiting = await page.evaluate(() =>
      document.getElementById('tracks').textContent.includes('音源の再選択が必要'),
    );
    if (!waiting) problems.push('A-2 再選択待ちの表示が無い');

    // A-1: ミニプレイヤーを押すと再生中の画面になる(読み込み時のエラーで付かなかった)
    await page.evaluate(() => document.getElementById('miniOpen').click());
    if (await page.evaluate(() => document.getElementById('now').hidden))
      problems.push('A-1 ミニプレイヤーで再生中の画面が開かない');
    await page.evaluate(() => view('library'));

    // 再選択待ちの曲を押すとファイルを選ぶ画面が開き、同じファイルを選ぶと元の曲に戻る(重複しない)
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser', { timeout: 3000 }),
      page.evaluate(() =>
        document
          .querySelector('[data-action="playtrack"][aria-label$="のファイルを選び直す"]')
          .click(),
      ),
    ]);
    await chooser.setFiles(unsavedFile);
    await page.waitForTimeout(600);
    const relinked = await page.evaluate(() => ({
      count: tracks.length,
      file: !!tracks.find((t) => t.name === 'unsaved-song')?.file,
      current: current?.name,
    }));
    if (relinked.count !== 2 || !relinked.file)
      problems.push('再選択で元の曲に戻らない: ' + JSON.stringify(relinked));
    if (relinked.current !== 'unsaved-song')
      problems.push('再選択した曲が選ばれていない: ' + relinked.current);

    // 「＋ 追加」で同じファイルを選んでも、再選択待ちの曲に戻す(重複しない)
    await page.reload();
    await page.waitForTimeout(1200);
    await page.setInputFiles('#files', [unsavedFile, otherFile]);
    await page.waitForTimeout(600);
    const added = await names();
    if (added.join() !== 'other-song,saved-song,unsaved-song')
      problems.push('追加で重複した: ' + added.join());

    // B-4: 曲を消すと、プレイリストからも消える
    await page.evaluate(() =>
      document.querySelector('[data-action="delete"][aria-label^="other-song"]').click(),
    );
    await page.waitForTimeout(400);
    const playlist = await page.evaluate(
      () => playlists[0].ids.filter((id) => !tracks.some((t) => t.id === id)).length,
    );
    if (playlist) problems.push('B-4 プレイリストに消した曲が残る');

    // B-5: まとめて保存すると、一覧の印が保存済みになる
    await page.evaluate(() => document.getElementById('saveAll').click());
    await page.waitForTimeout(600);
    const marks = await page.evaluate(
      () => document.querySelectorAll('.save-status.is-saved').length,
    );
    if (marks !== 2) problems.push('B-5 保存済みの印の数: ' + marks);

    const { real } = splitErrors(logs);
    problems.push(...real);
  } catch (e) {
    problems.push(e.message);
  }
  await site.close();
  process.exit(report('music-player', problems) ? 0 : 1);
})();
