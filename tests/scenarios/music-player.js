/* 音楽プレイヤーの通し試験(docs/music-player-review.md の A-1・A-2・B-1〜B-5)。
   作った WAV を2曲読み込み、1曲だけ保存して読み込み直す。保存した曲は再生でき、保存していない曲は
   「再選択待ち」で残り、ファイルを選び直すと同じ曲(重複しない)に戻ることを確かめる。
   後半は、別のページで4曲を読み込み、イコライザの帯域の形と音量の下げ方、ミュート、シャッフル・リピートを確かめる。
   最後に、3D ウォーターフォールを three.js の代わり(tests/stubs/fake-three.js)で確かめる(描いた回数・行・失敗の時の案内)。
   使い方: node tests/scenarios/music-player.js */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch, report, splitErrors } = require('../lib/harness');

/* 2 秒のモノラルの WAV(周波数で中身を変える) */
function makeWav(frequency, seconds = 2) {
  const rate = 8000,
    n = rate * seconds,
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

/* いくつもの音と雑音を混ぜた 6 秒の WAV(ビジュアライザーの柱や塗り潰しが広く出るように) */
function makeRichWav(seconds = 6) {
  const rate = 22050,
    n = rate * seconds,
    out = Buffer.alloc(44 + n * 2);
  makeWav(0, 0).copy(out, 0, 0, 44);
  out.writeUInt32LE(36 + n * 2, 4);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt32LE(n * 2, 40);
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.6;
  const tones = [
    [60, 1],
    [120, 0.8],
    [250, 0.6],
    [500, 0.5],
    [1000, 0.4],
    [2000, 0.3],
    [4000, 0.25],
    [8000, 0.15],
  ];
  for (let i = 0; i < n; i++) {
    let v = noise();
    for (const [f, a] of tones) v += a * Math.sin((2 * Math.PI * f * i) / rate);
    out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v / 4)) * 30000), 44 + i * 2);
  }
  return out;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'music-player-'));
  const savedFile = path.join(dir, 'saved-song.wav');
  const unsavedFile = path.join(dir, 'unsaved-song.wav');
  const otherFile = path.join(dir, 'other-song.wav');
  fs.writeFileSync(savedFile, makeWav(440));
  fs.writeFileSync(unsavedFile, makeWav(550));
  fs.writeFileSync(otherFile, makeWav(660));
  fs.writeFileSync(path.join(dir, 'fourth.wav'), makeWav(770));
  const richFile = path.join(dir, 'rich.wav');
  fs.writeFileSync(richFile, makeRichWav());
  const longFile = path.join(dir, 'long.wav');
  fs.writeFileSync(longFile, makeWav(330, 6));
  // 中身が同じで、名前と更新日時が違うコピー(ハッシュ値で同じファイルと分かる)
  const renamedUnsaved = path.join(dir, 'renamed-copy.wav');
  const renamedSaved = path.join(dir, 'saved-copy.wav');
  fs.copyFileSync(unsavedFile, renamedUnsaved);
  fs.copyFileSync(savedFile, renamedSaved);
  fs.utimesSync(renamedUnsaved, new Date('2020-01-01'), new Date('2020-01-01'));
  fs.utimesSync(renamedSaved, new Date('2020-01-01'), new Date('2020-01-01'));

  const problems = [];
  const site = await launch(['--autoplay-policy=no-user-gesture-required']);
  try {
    const { page, logs } = await site.open('tools/music-player/music-player.html', { wait: 600 });
    const dialogs = [];
    let answer = true;
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      return answer ? d.accept() : d.dismiss();
    });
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

    // アイコンの線の太さは CSS の .icon の1か所だけで決め、再生中の画面の操作の列は同じ大きさにそろえる(2026-11-22)
    const icons = await page.evaluate(async () => {
      view('now');
      const svg = await (await fetch('./music-player-icons.svg')).text();
      const shown = [
        ...document.querySelectorAll('#now .controls svg.icon, #now .art-toolbar svg.icon'),
      ].filter((e) => e.getBoundingClientRect().width > 0);
      const playButton = document.getElementById('play');
      return {
        ownWidths: (svg.match(/stroke-width=/g) || []).length,
        strokes: [...new Set(shown.map((e) => getComputedStyle(e).strokeWidth))],
        rowSizes: [
          ...new Set(
            shown
              .filter((e) => e.closest('.controls') && !playButton.contains(e))
              .map((e) => Math.round(e.getBoundingClientRect().width)),
          ),
        ],
      };
    });
    if (icons.ownWidths || icons.strokes.join() !== '2px' || icons.rowSizes.length !== 1)
      problems.push('アイコンの線・大きさがそろっていない: ' + JSON.stringify(icons));
    await page.evaluate(() => view('library'));

    // A-1: ミニプレイヤーを押すと再生中の画面になる(読み込み時のエラーで付かなかった)
    await page.evaluate(() => document.getElementById('miniOpen').click());
    if (await page.evaluate(() => document.getElementById('now').hidden))
      problems.push('A-1 ミニプレイヤーで再生中の画面が開かない');
    await page.evaluate(() => view('library'));

    // 曲情報にハッシュ値(SHA-256)が入る
    const hashes = await page.evaluate(() => MusicStore.list().then((l) => l.map((t) => t.hash)));
    if (hashes.length !== 2 || !hashes.every((h) => /^[0-9a-f]{64}$/.test(h)))
      problems.push('ハッシュ値が保存されていない: ' + hashes.join());

    // 中身の違うファイルを選ぶと、ハッシュ値が違うと確かめる。断ると割り当てない
    const choose = async (file) => {
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser', { timeout: 3000 }),
        page.evaluate(() =>
          document
            .querySelector('[data-action="playtrack"][aria-label$="のファイルを選び直す"]')
            .click(),
        ),
      ]);
      await chooser.setFiles(file);
      await page.waitForTimeout(600);
    };
    answer = false;
    dialogs.length = 0;
    await choose(otherFile);
    answer = true;
    const refused = await page.evaluate(
      () => !!tracks.find((t) => t.name === 'unsaved-song')?.file,
    );
    if (!dialogs.some((m) => m.includes('ハッシュ値が一致しません')) || refused)
      problems.push('中身の違うファイルの確認: ' + JSON.stringify({ dialogs, refused }));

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

    // 「＋ 追加」で、名前と更新日時の違うコピーを選んでも、中身で同じと分かる(確認を出さない)。
    // 再選択待ちの曲のコピーは元の曲に戻し、保存した曲のコピーは重複としてスキップする
    await page.reload();
    await page.waitForTimeout(1200);
    dialogs.length = 0;
    await page.setInputFiles('#files', [renamedUnsaved, renamedSaved, otherFile]);
    await page.waitForTimeout(800);
    const added = await names();
    if (added.join() !== 'other-song,saved-song,unsaved-song')
      problems.push('コピーの追加で重複した: ' + added.join());
    const relinkedCopy = await page.evaluate(
      () => tracks.find((t) => t.name === 'unsaved-song')?.filename,
    );
    if (relinkedCopy !== 'renamed-copy.wav')
      problems.push('コピーが元の曲に戻らない: ' + relinkedCopy);
    if (dialogs.length) problems.push('同じ中身なのに確認が出た: ' + dialogs.join());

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

    // 後半: 別のページ(DB も別)で4曲を読み込む
    const second = await site.open('tools/music-player/music-player.html', { wait: 600 });
    const p2 = second.page;
    await p2.setInputFiles('#files', [
      savedFile,
      unsavedFile,
      otherFile,
      path.join(dir, 'fourth.wav'),
    ]);
    await p2.waitForTimeout(600);
    const order = await p2.evaluate(() => tracks.map((t) => t.name));

    // B-1: 端の帯域だけが shelf、間は peaking
    const types = await p2.evaluate(() => {
      initEq();
      return eqFilters.map((f) => f.type);
    });
    const expected = ['lowshelf', ...Array(8).fill('peaking'), 'highshelf'];
    if (types.join() !== expected.join())
      problems.push('B-1 イコライザの帯域の形: ' + types.join());

    // B-2: 上げた分だけ全体の音量を下げる(+9dB → 約 0.355 倍)。切ると 1 に戻る
    const preamp = await p2.evaluate(() => {
      document.getElementById('eqEnabled').click();
      const select = document.getElementById('eqPresets');
      select.value = 'Deep Bass';
      select.onchange();
      const on = eqPreampNode.gain.value;
      document.getElementById('eqEnabled').click();
      return [on, eqPreampNode.gain.value];
    });
    if (Math.abs(preamp[0] - Math.pow(10, -9 / 20)) > 0.001 || preamp[1] !== 1)
      problems.push('B-2 プリアンプ: ' + preamp.join(' / '));

    // R-02 ミュート: 音量の値を残して音だけ止める。曲を替えても続き、スライダーを動かすと解ける
    const mute = await p2.evaluate(() => {
      const volume = document.getElementById('volume');
      volume.value = '0.4';
      volume.oninput();
      document.getElementById('muteToggle').click();
      const on = {
        local: localAudio.muted,
        remote: remoteAudio.muted,
        volume: localAudio.volume,
        text: document.getElementById('volumeValue').textContent,
        pressed: document.getElementById('muteToggle').getAttribute('aria-pressed'),
        icon: document.querySelector('#volumeToggle use').getAttribute('href'),
      };
      next(true);
      const afterNext = audio.muted;
      volume.value = '0.5';
      volume.oninput();
      return {
        on,
        afterNext,
        off: audio.muted,
        text: document.getElementById('volumeValue').textContent,
      };
    });
    if (
      !mute.on.local ||
      !mute.on.remote ||
      mute.on.volume !== 0.4 ||
      mute.on.text !== 'ミュート' ||
      mute.on.pressed !== 'true' ||
      !mute.on.icon.endsWith('#mutedIcon')
    )
      problems.push('R-02 ミュートの状態: ' + JSON.stringify(mute.on));
    if (!mute.afterNext) problems.push('R-02 曲を替えるとミュートが解ける');
    if (mute.off || mute.text !== '50%')
      problems.push('R-02 スライダーでミュートが解けない: ' + JSON.stringify(mute));

    // B-3: シャッフルで曲を押すと、ほかの3曲が混ざってキューに入る(乱数を固定)
    const shuffled = await p2.evaluate(() => {
      Math.random = () => 0;
      document.getElementById('playMode').click();
      document.querySelector('[data-action="playtrack"]').click();
      return { current: current.name, queue: queue.map((t) => t.name) };
    });
    const others = order.filter((n) => n !== shuffled.current);
    if (
      shuffled.queue.length !== 3 ||
      [...shuffled.queue].sort().join() !== [...others].sort().join()
    )
      problems.push('B-3 シャッフルのキューの曲が違う: ' + shuffled.queue.join());
    if (shuffled.queue.join() === others.join())
      problems.push('B-3 シャッフルなのに順番どおり: ' + shuffled.queue.join());

    // 全曲リピート: キューが空になると、今の曲の次から全曲を入れ直す
    const repeatAll = await p2.evaluate(() => {
      document.getElementById('playMode').click(); // シャッフル → 全曲リピート
      const label = document.getElementById('playMode').getAttribute('aria-label');
      queue.length = 0;
      const before = current.name;
      next(false);
      return { label, before, after: current.name, queue: queue.length };
    });
    if (!repeatAll.label.includes('全曲リピート'))
      problems.push('再生モードの切り替え: ' + repeatAll.label);
    else if (repeatAll.after === repeatAll.before || repeatAll.queue !== 3)
      problems.push('全曲リピートで次の曲に進まない: ' + JSON.stringify(repeatAll));

    // 1曲リピート: 曲の終わりで同じ曲のまま。手で「次」を押すと進む
    const repeatOne = await p2.evaluate(() => {
      document.getElementById('playMode').click();
      const label = document.getElementById('playMode').getAttribute('aria-label');
      const before = current.name;
      next(false);
      const same = current.name;
      next(true);
      return { label, before, same, after: current.name };
    });
    if (
      !repeatOne.label.includes('1曲リピート') ||
      repeatOne.same !== repeatOne.before ||
      repeatOne.after === repeatOne.before
    )
      problems.push('1曲リピート: ' + JSON.stringify(repeatOne));

    // 通常: キューが空なら止まる
    const normal = await p2.evaluate(() => {
      document.getElementById('playMode').click();
      const label = document.getElementById('playMode').getAttribute('aria-label');
      queue.length = 0;
      const before = current.name;
      next(false);
      return { label, before, after: current.name, paused: audio.paused };
    });
    if (!normal.label.includes('通常再生') || normal.after !== normal.before || !normal.paused)
      problems.push('通常再生でキューが空の時: ' + JSON.stringify(normal));

    problems.push(...splitErrors(second.logs).real);

    // 3D ウォーターフォール: 選ぶと three.js を読み、再生中だけ描き、止めると描かない
    const third = await site.open('tools/music-player/music-player.html', {
      wait: 600,
      stubs: { 'three@0.170.0': 'fake-three.js' },
    });
    const p3 = third.page;
    await p3.setInputFiles('#files', [richFile]);
    await p3.waitForTimeout(500);
    const choose3d = () =>
      p3.evaluate(async () => {
        view('now');
        for (
          let i = 0;
          i < 20 &&
          !{
            click: () => visualTapTarget().click(),
            getAttribute: (n) => visualTapTarget().getAttribute(n),
          }
            .getAttribute('aria-label')
            .includes('3D');
          i++
        )
          ({
            click: () => visualTapTarget().click(),
            getAttribute: (n) => visualTapTarget().getAttribute(n),
          }).click();
        await new Promise((r) => setTimeout(r, 300));
        return {
          label: {
            click: () => visualTapTarget().click(),
            getAttribute: (n) => visualTapTarget().getAttribute(n),
          }.getAttribute('aria-label'),
          canvas: !!document.querySelector('#waterfall canvas'),
          flatHidden: document.getElementById('visualizerCanvas').hidden,
          palette: document.getElementById('visualPaletteRow').hidden,
          camera: !!document.getElementById('waterfallCamera'), // 視点のボタンは無い(R-33)
          status: document.querySelector('.waterfall-status').textContent,
        };
      });
    // R-15 ミラーバー: 棒形式の次。線(上から6割)の上に柱、下に薄い映り込み(60%以下)
    await p3.evaluate(() => audio.play());
    await p3.waitForTimeout(400);
    const mirror = await p3.evaluate(async () => {
      view('now');
      const labels = [];
      const toggle = {
        click: () => visualTapTarget().click(),
        getAttribute: (n) => visualTapTarget().getAttribute(n),
      };
      for (let i = 0; i < 20 && !toggle.getAttribute('aria-label').includes('ミラーバー'); i++) {
        toggle.click();
        labels.push(toggle.getAttribute('aria-label').replace(/^表示：|。タップで次へ$/g, ''));
      }
      await new Promise((r) => setTimeout(r, 500));
      const canvas = document.getElementById('visualizerCanvas');
      const ctx = canvas.getContext('2d');
      const { width, height } = canvas;
      const line = Math.round(height * 0.6);
      const alphaIn = (y0, y1) => {
        const data = ctx.getImageData(0, y0, width, y1 - y0).data;
        let max = 0;
        for (let i = 3; i < data.length; i += 4) max = Math.max(max, data[i]);
        return max;
      };
      return {
        before: labels.slice(-2, -1)[0],
        label: toggle.getAttribute('aria-label'),
        above: alphaIn(Math.round(height * 0.1), line - 2),
        below: alphaIn(line + 3, height),
      };
    });
    if (mirror.before !== '棒形式' || !mirror.label.includes('ミラーバー'))
      problems.push('ミラーバーの並び: ' + JSON.stringify(mirror));
    if (mirror.above < 200 || mirror.below < 1 || mirror.below > 0.6 * 255 + 2)
      problems.push('ミラーバーの柱と映り込み: ' + JSON.stringify(mirror));
    // 上下対称の3つ(バー・折れ線・塗り潰し)は無くした(2026-11-24)
    const visualLabels = await p3.evaluate(() => MusicVisualizer.labels);
    if (visualLabels.some((l) => l.includes('上下対称')))
      problems.push('上下対称が残っている: ' + visualLabels.join());
    // 中が空の折れ線形式・ミラー折れ線は無くした(2026-11-24)
    if (visualLabels.some((l) => ['折れ線形式', 'ミラー折れ線'].includes(l)))
      problems.push('中が空の折れ線が残っている: ' + visualLabels.join());
    // R-18 塗り潰し: ミラーバーの次に、塗り潰し折れ線・ミラー塗り潰し。線の下を約60%で塗り、頂上の線は描かない(2026-11-25)
    const fills = await p3.evaluate(async () => {
      const toggle = {
        click: () => visualTapTarget().click(),
        getAttribute: (n) => visualTapTarget().getAttribute(n),
      };
      const canvas = document.getElementById('visualizerCanvas');
      const ctx = canvas.getContext('2d');
      const result = {};
      for (const name of ['塗り潰し折れ線', 'ミラー塗り潰し']) {
        toggle.click();
        await new Promise((r) => setTimeout(r, 500));
        const { width, height } = canvas;
        const data = ctx.getImageData(0, 0, width, height).data;
        let solid = 0,
          soft = 0,
          belowLine = 0;
        const line = Math.round(height * 0.6);
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const a = data[(y * width + x) * 4 + 3];
            if (a >= 135 && a <= 170) soft++;
            if (a > 200) solid++;
            if (y > line + 3 && a > 0) belowLine++;
          }
        result[name] = {
          label: toggle.getAttribute('aria-label').replace(/^表示：|。タップで次へ$/g, ''),
          softShare: +(soft / (width * height)).toFixed(3),
          solid,
          belowShare: +(belowLine / (width * height)).toFixed(3),
        };
      }
      return result;
    });
    for (const [name, r] of Object.entries(fills)) {
      if (r.label !== name) problems.push('塗り潰しの並び: ' + name + ' → ' + r.label);
      else if (r.softShare < 0.05)
        problems.push(name + ': 約60%で塗った所が少ない ' + JSON.stringify(r));
      else if (r.solid > 0)
        problems.push(name + ': 頂上の線(不透明)が残っている ' + JSON.stringify(r));
    }
    if (fills['ミラー塗り潰し'] && fills['ミラー塗り潰し'].belowShare < 0.05)
      problems.push(
        'ミラー塗り潰し: 映り込みが塗られていない ' + JSON.stringify(fills['ミラー塗り潰し']),
      );
    // R-21 円形折れ線: 円形棒の次。R-37 中央の円と折れ線の間は塗り、円の中は空洞(2026-12-04)
    const ringFill = await p3.evaluate(async () => {
      const toggle = {
        click: () => visualTapTarget().click(),
        getAttribute: (n) => visualTapTarget().getAttribute(n),
      };
      const canvas = document.getElementById('visualizerCanvas');
      const ctx = canvas.getContext('2d');
      const name = () => toggle.getAttribute('aria-label').replace(/^表示：|。タップで次へ$/g, '');
      const labels = [];
      for (let i = 0; i < 3; i++) {
        toggle.click();
        labels.push(name());
      }
      await new Promise((r) => setTimeout(r, 500));
      const { width, height } = canvas;
      const data = ctx.getImageData(0, 0, width, height).data;
      const alpha = (x, y) => data[(Math.round(y) * width + Math.round(x)) * 4 + 3];
      let lit = 0;
      for (let k = 3; k < data.length; k += 4) if (data[k] > 0) lit++;
      // R-36 中央の円(円形バー・円形棒と同じ半径 = 短い辺の 0.23)が、どの向きでも描かれている
      const base = Math.min(width, height) * 0.23;
      let onCircle = 0;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2 + 0.1;
        if (alpha(width / 2 + Math.cos(a) * base, height / 2 + Math.sin(a) * base) > 0) onCircle++;
      }
      // 円のすぐ外(折れ線との間)は、どの向きでも塗られている
      let between = 0;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2 + 0.1,
          rr = base + Math.max(4, base * 0.06);
        if (alpha(width / 2 + Math.cos(a) * rr, height / 2 + Math.sin(a) * rr) > 0) between++;
      }
      return {
        labels,
        onCircle,
        between,
        center: alpha(width / 2, height / 2),
        litShare: +(lit / (width * height)).toFixed(3),
      };
    });
    if (
      ringFill.labels.join() !== '円形バー,円形棒,円形折れ線' ||
      ringFill.center !== 0 ||
      ringFill.onCircle !== 16 ||
      ringFill.between !== 16 ||
      ringFill.litShare < 0.005
    )
      problems.push('円形折れ線(円と線の間を塗り、円の中は空洞): ' + JSON.stringify(ringFill));
    // R-24 周波数の本数は24(柱・線・円で同じ)
    const pillarCount = await p3.evaluate(async () => {
      const toggle = {
        click: () => visualTapTarget().click(),
        getAttribute: (n) => visualTapTarget().getAttribute(n),
      };
      const canvas = document.getElementById('visualizerCanvas');
      for (
        let i = 0;
        i < 30 && toggle.getAttribute('aria-label') !== '表示：棒形式。タップで次へ';
        i++
      )
        toggle.click();
      await new Promise((r) => setTimeout(r, 500));
      const { width, height } = canvas;
      const row = canvas
        .getContext('2d')
        .getImageData(0, Math.round(height * 0.915), width, 1).data;
      let runs = 0,
        inside = false;
      for (let x = 0; x < width; x++) {
        const lit = row[x * 4 + 3] > 40;
        if (lit && !inside) runs++;
        inside = lit;
      }
      return {
        label: toggle.getAttribute('aria-label'),
        runs,
        count: MusicVisualizer.count,
      };
    });
    // 本数は MusicVisualizer.count で見る(柱も線も円も同じ)。絵では、音の無い高音の柱は描かれないので、24本以下で、空きで区切られている事だけを見る
    if (
      !pillarCount.label.includes('棒形式') ||
      pillarCount.count !== 24 ||
      pillarCount.runs < 12 ||
      pillarCount.runs > 24
    )
      problems.push('柱の本数(24本): ' + JSON.stringify(pillarCount));
    await p3.evaluate(() => audio.pause());
    await p3.waitForTimeout(200);
    const chosen = await choose3d();
    // 床(格子と土台の板)は描かない。まとめた柱は 3D と、途中で通った 3D バーの2つだけ
    const floor = await p3.evaluate(() => window.__threeObjects);
    if (floor.grid || floor.instanced !== 2)
      problems.push('3D の床が残っている: ' + JSON.stringify(floor));
    if (
      !chosen.label.includes('3D') ||
      !chosen.canvas ||
      !chosen.flatHidden ||
      !chosen.palette ||
      chosen.camera
    )
      problems.push('3D の切り替え: ' + JSON.stringify(chosen));
    // 柱をまとめた物は、最初の描画の位置で大きさを覚えられる。まだ行が無い時も、柱を遠くへ置かない(実機で柱が出なかった原因)
    const farthest = await p3.evaluate(() => window.__farthestBar);
    if (!(farthest <= 12)) problems.push('3D: 柱を遠くに置いた: ' + farthest);
    const idle0 = await p3.evaluate(() => window.__threeRenders);
    await p3.waitForTimeout(500);
    const idle = (await p3.evaluate(() => window.__threeRenders)) - idle0;
    if (idle > 0) problems.push('3D: 止まっている時に描いた: ' + idle);
    await p3.evaluate(() => audio.play());
    await p3.waitForTimeout(1500);
    const playing = await p3.evaluate(() => ({
      renders: window.__threeRenders,
      rows: MusicWaterfall.rows,
      time: audio.currentTime,
    }));
    if (playing.renders < 30 || playing.rows < 10)
      problems.push('3D: 再生中に描かない・行が増えない: ' + JSON.stringify(playing));
    await p3.evaluate(() => audio.pause());
    await p3.waitForTimeout(200);
    const paused0 = await p3.evaluate(() => window.__threeRenders);
    await p3.waitForTimeout(500);
    if ((await p3.evaluate(() => window.__threeRenders)) !== paused0)
      problems.push('3D: 一時停止の後も描いている');
    // R-33 視点はドラッグで回す: 回すと1回だけ描く。指の動きはスクロールに取られない
    const view3d = await p3.evaluate(() => {
      const canvas = document.querySelector('#waterfall canvas');
      const before = window.__threeRenders;
      canvas.__orbit.emit('start');
      canvas.__orbit.emit('change');
      canvas.__orbit.emit('end');
      return {
        orbit: MusicWaterfall.orbit,
        drew: window.__threeRenders - before,
        touch: getComputedStyle(canvas).touchAction,
      };
    });
    if (!view3d.orbit || view3d.drew !== 1 || view3d.touch !== 'none')
      problems.push('3D のドラッグ: ' + JSON.stringify(view3d));
    // R-25 3D バー: 3D の次。24本、柱の中の高さの色(3D と同じシェーダー)、背景は透明、再生中は毎フレーム描く、止まると描かない
    const bars3d = await p3.evaluate(async () => {
      const toggle = {
        click: () => visualTapTarget().click(),
        getAttribute: (n) => visualTapTarget().getAttribute(n),
      };
      toggle.click();
      await new Promise((r) => setTimeout(r, 400));
      const result = {
        label: toggle.getAttribute('aria-label'),
        shown: !document.getElementById('bars3d').hidden,
        others:
          !document.getElementById('waterfall').hidden ||
          !document.getElementById('waveGrid').hidden,
        canvas: !!document.querySelector('#bars3d canvas'),
        orbit: MusicBars3D.orbit,
        count: MusicBars3D.count,
        transparent:
          window.__renderers.at(-1).options.alpha && window.__renderers.at(-1).clearAlpha === 0,
      };
      audio.currentTime = 0; // 前の確認で曲の終わり近くまで進んでいるので、頭から
      if (audio.paused) await audio.play();
      const r0 = MusicBars3D.renders;
      await new Promise((r) => setTimeout(r, 1000));
      result.renders = MusicBars3D.renders - r0;
      result.visibleBars = MusicBars3D.visibleBars;
      audio.pause();
      await new Promise((r) => setTimeout(r, 200));
      const r1 = MusicBars3D.renders;
      await new Promise((r) => setTimeout(r, 400));
      result.idle = MusicBars3D.renders - r1;
      const r2 = MusicBars3D.renders;
      document.querySelector('#bars3d canvas').__orbit.emit('change');
      result.dragDrew = MusicBars3D.renders - r2;
      return result;
    });
    if (
      !bars3d.label.includes('3D バー') ||
      !bars3d.shown ||
      bars3d.others ||
      !bars3d.canvas ||
      !bars3d.orbit ||
      bars3d.count !== 24 ||
      !bars3d.transparent ||
      bars3d.renders < 20 ||
      bars3d.visibleBars !== 24 ||
      bars3d.idle > 0 ||
      bars3d.dragDrew !== 1
    )
      problems.push('3D バー: ' + JSON.stringify(bars3d));
    // R-22 3D グリッド: 3D バーの次。発光の部品を読み、再生中は行が増えた時だけ描く。視点は斜めから。次は 3D 波動水面
    const grid = await p3.evaluate(async () => {
      const toggle = {
        click: () => visualTapTarget().click(),
        getAttribute: (n) => visualTapTarget().getAttribute(n),
      };
      toggle.click();
      await new Promise((r) => setTimeout(r, 400));
      const label = toggle.getAttribute('aria-label');
      const shown = {
        grid: !document.getElementById('waveGrid').hidden,
        waterfall: !document.getElementById('waterfall').hidden,
        canvas: !!document.querySelector('#waveGrid canvas'),
        button: !!document.getElementById('waterfallCamera'),
        palette: document.getElementById('visualPaletteRow').hidden,
      };
      audio.currentTime = 0; // 前の確認で曲の終わり近くまで進んでいるので、頭から
      if (audio.paused) await audio.play();
      const r0 = window.__threeRenders;
      await new Promise((r) => setTimeout(r, 1500));
      const playing = {
        renders: window.__threeRenders - r0,
        rows: MusicWaveGrid.rows,
        segments: window.__gridSegments,
        glow: MusicWaveGrid.glow,
        lines: window.__threeObjects.lines,
      };
      audio.pause();
      await new Promise((r) => setTimeout(r, 200));
      const r1 = window.__threeRenders;
      await new Promise((r) => setTimeout(r, 400));
      const idle = window.__threeRenders - r1;
      // 背景は透明。発光は透明な地に出し直す。明るいテーマでは発光せずに描く
      const gridRenderer = window.__renderers[window.__renderers.length - 1];
      const c0 = window.__composerRenders || 0,
        r3 = window.__threeRenders;
      document.documentElement.dataset.theme = 'light';
      await new Promise((r) => setTimeout(r, 50));
      const background = {
        alpha: gridRenderer.options.alpha,
        clear: gridRenderer.clearAlpha,
        lightGlow: MusicWaveGrid.glow,
        lightDrew: window.__threeRenders - r3,
        lightComposer: (window.__composerRenders || 0) - c0,
      };
      document.documentElement.dataset.theme = 'dark';
      await new Promise((r) => setTimeout(r, 50));
      background.darkGlow = MusicWaveGrid.glow;
      background.darkComposer = (window.__composerRenders || 0) - c0;
      // ドラッグで回すと、線を作り直さずに描く
      const r2 = window.__threeRenders;
      const gridOrbit = document.querySelector('#waveGrid canvas').__orbit;
      gridOrbit.emit('start');
      gridOrbit.emit('change');
      gridOrbit.emit('end');
      const dragged = {
        orbit: MusicWaveGrid.orbit,
        drew: window.__threeRenders - r2,
        touch: getComputedStyle(document.querySelector('#waveGrid canvas')).touchAction,
      };
      // 3D グリッドの次は 3D 波動水面(2026-11-26〜)、その次でアルバムアートに戻る
      toggle.click();
      const surface = {
        label: toggle.getAttribute('aria-label'),
        shown: !document.getElementById('waveSurface').hidden,
        grid: !document.getElementById('waveGrid').hidden,
      };
      // 波動水面も、ドラッグで角度が変わる(WebGL 2.0 が使える時だけ確かめる)
      const sc = document.querySelector('#waveSurface canvas');
      if (MusicWaveSurface.ready && sc) {
        const v0 = MusicWaveSurface.view,
          box = sc.getBoundingClientRect(),
          x = box.left + box.width / 2,
          y = box.top + box.height / 2,
          at = (type, dx, dy) =>
            sc.dispatchEvent(
              new PointerEvent(type, {
                pointerId: 7,
                clientX: x + dx,
                clientY: y + dy,
                bubbles: true,
              }),
            );
        at('pointerdown', 0, 0);
        at('pointermove', 40, 30);
        at('pointerup', 40, 30);
        const v1 = MusicWaveSurface.view;
        surface.dragged = v1.yaw !== v0.yaw && v1.pitch !== v0.pitch;
        surface.touch = getComputedStyle(sc).touchAction;
      }
      toggle.click();
      const back = {
        visualizer: document.getElementById('visualizer').hidden,
        grid: document.getElementById('waveGrid').hidden,
        surface: document.getElementById('waveSurface').hidden,
        surfaceBefore: surface,
      };
      return { label, shown, playing, idle, background, dragged, back };
    });
    if (
      !grid.label.includes('3D グリッド') ||
      !grid.shown.grid ||
      grid.shown.waterfall ||
      !grid.shown.canvas ||
      grid.shown.button ||
      !grid.shown.palette
    )
      problems.push('3D グリッドの切り替え: ' + JSON.stringify(grid));
    // 1.5 秒で 60ms ごとの行は約25。描くのは行が増えた時だけ(毎フレームではない)
    if (
      grid.playing.rows < 10 ||
      grid.playing.renders < 10 ||
      grid.playing.renders > 40 ||
      !(grid.playing.segments > 0) ||
      !grid.playing.glow ||
      grid.playing.lines !== 1
    )
      problems.push('3D グリッドの再生中: ' + JSON.stringify(grid.playing));
    if (grid.idle > 0) problems.push('3D グリッド: 止まっている時に描いた: ' + grid.idle);
    if (
      !grid.background.alpha ||
      grid.background.clear !== 0 ||
      grid.background.lightGlow ||
      grid.background.lightDrew !== 1 ||
      grid.background.lightComposer !== 0 ||
      !grid.background.darkGlow ||
      grid.background.darkComposer !== 1
    )
      problems.push('3D グリッドの背景(透明)とテーマ: ' + JSON.stringify(grid.background));
    if (!grid.dragged.orbit || grid.dragged.drew !== 1 || grid.dragged.touch !== 'none')
      problems.push('3D グリッドのドラッグ: ' + JSON.stringify(grid.dragged));
    if (
      'dragged' in grid.back.surfaceBefore &&
      (!grid.back.surfaceBefore.dragged || grid.back.surfaceBefore.touch !== 'none')
    )
      problems.push('3D 波動水面のドラッグ: ' + JSON.stringify(grid.back.surfaceBefore));
    if (
      !grid.back.surfaceBefore.label.includes('3D 波動水面') ||
      !grid.back.surfaceBefore.shown ||
      grid.back.surfaceBefore.grid ||
      !grid.back.visualizer ||
      !grid.back.grid ||
      !grid.back.surface
    )
      problems.push(
        '3D グリッドの次は 3D 波動水面、その次はアルバムアート: ' + JSON.stringify(grid.back),
      );
    problems.push(...splitErrors(third.logs).real);

    // シェーダーを組み立てられない端末では、柱1本ずつの色に切り替えて描き続ける。?debug で状態を出す
    const fifth = await site.open('tools/music-player/music-player.html?debug', {
      wait: 400,
      stubs: { 'three@0.170.0': 'fake-three.js' },
    });
    await fifth.page.addInitScript(() => {
      window.__shaderError = true;
    });
    await fifth.page.reload();
    await fifth.page.waitForTimeout(400);
    await fifth.page.setInputFiles('#files', [longFile]);
    await fifth.page.waitForTimeout(300);
    await fifth.page.evaluate(() => {
      view('now');
      for (
        let i = 0;
        i < 20 &&
        !{
          click: () => visualTapTarget().click(),
          getAttribute: (n) => visualTapTarget().getAttribute(n),
        }
          .getAttribute('aria-label')
          .includes('3D');
        i++
      )
        ({
          click: () => visualTapTarget().click(),
          getAttribute: (n) => visualTapTarget().getAttribute(n),
        }).click();
    });
    await fifth.page.waitForTimeout(400);
    await fifth.page.evaluate(() => audio.play());
    await fifth.page.waitForTimeout(1500);
    const fallback = await fifth.page.evaluate(() => ({
      failed: MusicWaterfall.shaderFailed,
      bars: MusicWaterfall.activeBars,
      debug: document.querySelector('.waterfall-status').textContent,
    }));
    if (
      !fallback.failed ||
      fallback.bars < 1 ||
      !/描画 \d+ 回.*シェーダー 失敗/.test(fallback.debug)
    )
      problems.push('3D シェーダーの失敗の時: ' + JSON.stringify(fallback));
    // 3D バーも、シェーダーを組み立てられない時は柱1本ずつ1色で塗って描き続ける
    const barsFallback = await fifth.page.evaluate(async () => {
      ({
        click: () => visualTapTarget().click(),
        getAttribute: (n) => visualTapTarget().getAttribute(n),
      }).click();
      await new Promise((r) => setTimeout(r, 400));
      audio.currentTime = 0;
      if (audio.paused) await audio.play();
      await new Promise((r) => setTimeout(r, 600));
      return {
        label: {
          click: () => visualTapTarget().click(),
          getAttribute: (n) => visualTapTarget().getAttribute(n),
        }.getAttribute('aria-label'),
        failed: MusicBars3D.shaderFailed,
        bars: MusicBars3D.visibleBars,
      };
    });
    if (!barsFallback.label.includes('3D バー') || !barsFallback.failed || barsFallback.bars !== 24)
      problems.push('3D バーのシェーダーの失敗の時: ' + JSON.stringify(barsFallback));
    problems.push(...splitErrors(fifth.logs).real);

    // 再生の速さ(R-28、2026-11-28): 選んだ速さが今の曲と次の曲に付き、覚えておかれる。音程の扱いを切り替えられる
    const speedPage = await site.open('tools/music-player/music-player.html', { wait: 500 });
    await speedPage.page.setInputFiles('#files', [savedFile, otherFile]);
    await speedPage.page.waitForFunction(
      () => document.querySelectorAll('#tracks .song').length === 2,
    );
    const speed = await speedPage.page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const out = {};
      document.querySelector('#tracks .song').click();
      view('now');
      // 速さは設定の欄(歯車)の中。1倍以外の時は歯車に印
      const gear = document.getElementById('settingsToggle');
      out.mainButtons = ['speedToggle', 'back10', 'forward10'].filter((id) =>
        document.querySelector('#now .controls #' + id),
      );
      out.start = [gear.classList.contains('has-state'), audio.playbackRate];
      gear.click();
      out.opened = !document.getElementById('settings').hidden;
      out.options = [...document.querySelectorAll('#speedOptions button')]
        .map((b) => b.textContent)
        .join();
      document.querySelector('#speedOptions [data-rate="1.5"]').click();
      out.chosen = [
        gear.classList.contains('has-state'),
        gear.getAttribute('aria-label'),
        audio.playbackRate,
        audio.preservesPitch,
        document.querySelector('#speedOptions [data-rate="1.5"]').getAttribute('aria-checked'),
      ];
      document.getElementById('keepPitch').click();
      out.pitch = [
        audio.preservesPitch,
        document.getElementById('keepPitch').getAttribute('aria-checked'),
      ];
      out.saved = localStorage.getItem('music-player-speed');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      out.closed = document.getElementById('settings').hidden;
      document.getElementById('next').click();
      await wait(400);
      out.nextTrack = [audio.playbackRate, audio.preservesPitch];
      return out;
    });
    if (
      speed.mainButtons.length ||
      speed.start.join() !== 'false,1' ||
      !speed.opened ||
      speed.options !== '0.5×,0.75×,1×,1.25×,1.5×,2×' ||
      speed.chosen.join() !== 'true,設定を開く(1.5倍),1.5,true,true' ||
      speed.pitch.join() !== 'false,true' ||
      speed.saved !== '{"rate":1.5,"keepPitch":false}' ||
      !speed.closed ||
      speed.nextTrack.join() !== '1.5,false'
    )
      problems.push('再生の速さ: ' + JSON.stringify(speed));
    // 開き直しても速さが残る(同じ端末の保存から読む)
    await speedPage.page.reload();
    await speedPage.page.waitForTimeout(500);
    const reloaded = await speedPage.page.evaluate(() => [
      document.getElementById('settingsToggle').classList.contains('has-state'),
      audio.defaultPlaybackRate,
    ]);
    if (reloaded[0] !== true || reloaded[1] !== 1.5)
      problems.push('再生の速さ(開き直し): ' + JSON.stringify(reloaded));
    // 10秒戻る・進む(R-29)と A-B リピート(R-30)。6秒の曲で、速さは 1 倍に戻して見る
    await speedPage.page.setInputFiles('#files', [longFile]);
    await speedPage.page.waitForTimeout(400);
    const seekTools = await speedPage.page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const out = {};
      document.querySelector('#speedOptions [data-rate="1"]').click();
      const row = [...document.querySelectorAll('#tracks .song')].find((r) =>
        r.getAttribute('aria-label').includes('long'),
      );
      row.click();
      view('now');
      await wait(300);
      audio.pause();
      audio.currentTime = 3;
      document.getElementById('back10').click();
      out.back = audio.currentTime;
      audio.currentTime = 2;
      document.getElementById('forward10').click();
      out.forward = Math.round(audio.currentTime * 10) / 10;
      out.duration = Math.round(audio.duration * 10) / 10;
      // A-B: 1秒で A、0.2秒では B にできない、2秒で B
      audio.currentTime = 1;
      document.getElementById('abSetA').click();
      audio.currentTime = 1.2;
      document.getElementById('abSetB').click();
      out.tooClose = document.getElementById('abStatus').textContent;
      audio.currentTime = 2;
      document.getElementById('abSetB').click();
      out.status = document.getElementById('abStatus').textContent;
      out.band = !document.getElementById('abBand').hidden;
      out.button = document.getElementById('settingsToggle').getAttribute('aria-label');
      audio.currentTime = 1.6;
      await audio.play();
      let max = 0,
        looped = false,
        last = audio.currentTime;
      const until = performance.now() + 1500;
      while (performance.now() < until) {
        await wait(30);
        max = Math.max(max, audio.currentTime);
        if (audio.currentTime < last - 0.3) looped = true;
        last = audio.currentTime;
      }
      audio.pause();
      out.max = Math.round(max * 100) / 100;
      out.looped = looped;
      document.getElementById('abClear').click();
      out.cleared = [
        document.getElementById('abStatus').textContent,
        document.getElementById('abBand').hidden,
      ];
      return out;
    });
    if (
      seekTools.back !== 0 ||
      seekTools.forward !== seekTools.duration ||
      !seekTools.tooClose.startsWith('A 0:01 → B を決めてください') ||
      seekTools.status !== 'A 0:01 → B 0:02' ||
      !seekTools.band ||
      seekTools.button !== '設定を開く(A-B リピート)' ||
      !seekTools.looped ||
      seekTools.max > 2.2 ||
      seekTools.cleared.join() !== '未設定,true'
    )
      problems.push('10秒戻る・進む、A-B リピート: ' + JSON.stringify(seekTools));
    // 設定(R-31)と逆再生(R-32): 設定で入れた時だけ速さの欄に出る。今の位置から始まりへ向かい、切ると同じ位置から戻る
    const reverse = await speedPage.page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const until = async (test, ms = 5000) => {
        const end = performance.now() + ms;
        while (!test() && performance.now() < end) await wait(30);
        return test();
      };
      const out = {};
      // 逆再生は設定の欄の切り替えを入れるとすぐ逆になる
      document.getElementById('settingsToggle').click();
      out.settingsOpen = !document.getElementById('settings').hidden;
      audio.pause();
      const duration = audio.duration;
      audio.currentTime = 2;
      document.getElementById('reverseToggle').click();
      out.reversed = await until(
        () => document.body.classList.contains('reverse-play') && audio.readyState >= 1,
      );
      await wait(100);
      out.position = Math.round(audio.currentTime * 10) / 10;
      out.expected = Math.round((duration - 2) * 10) / 10;
      out.sameLength = Math.abs(audio.duration - duration) < 0.05;
      out.elapsed = document.getElementById('elapsed').textContent;
      out.button = document.getElementById('settingsToggle').getAttribute('aria-label');
      out.checked = document.getElementById('reverseToggle').getAttribute('aria-checked');
      out.flipped = getComputedStyle(document.getElementById('seek')).transform;
      document.getElementById('reverseToggle').click();
      out.back = await until(() => !document.body.classList.contains('reverse-play'));
      await wait(300);
      out.positionAfter = Math.round(audio.currentTime * 10) / 10;
      out.buttonAfter = document.getElementById('settingsToggle').getAttribute('aria-label');
      // 中身が逆に並ぶ: 0 から上がる坂(4410点)を逆にすると、先頭が高く、最後が 0 に近い
      const n = 4410,
        wav = new DataView(new ArrayBuffer(44 + n * 2));
      const tag = (at, text) =>
        [...text].forEach((ch, i) => wav.setUint8(at + i, ch.charCodeAt(0)));
      tag(0, 'RIFF');
      wav.setUint32(4, 36 + n * 2, true);
      tag(8, 'WAVEfmt ');
      wav.setUint32(16, 16, true);
      wav.setUint16(20, 1, true);
      wav.setUint16(22, 1, true);
      wav.setUint32(24, 44100, true);
      wav.setUint32(28, 88200, true);
      wav.setUint16(32, 2, true);
      wav.setUint16(34, 16, true);
      tag(36, 'data');
      wav.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) wav.setInt16(44 + i * 2, Math.round((i / n) * 20000), true);
      const reversedRamp = new DataView(
        await (await reversedWavOf(new Blob([wav.buffer]))).arrayBuffer(),
      );
      out.ramp = [
        reversedRamp.getInt16(44, true) > 19000,
        Math.abs(reversedRamp.getInt16(44 + (n - 1) * 2, true)) < 200,
      ];
      document.getElementById('settingsDone').click();
      out.settingsClosed = document.getElementById('settings').hidden;
      return out;
    });
    if (
      !reverse.settingsOpen ||
      !reverse.settingsClosed ||
      !reverse.reversed ||
      reverse.checked !== 'true' ||
      Math.abs(reverse.position - reverse.expected) > 0.15 ||
      !reverse.sameLength ||
      reverse.elapsed !== '0:02' ||
      reverse.button !== '設定を開く(逆再生)' ||
      !reverse.flipped.startsWith('matrix(-1') ||
      !reverse.back ||
      Math.abs(reverse.positionAfter - 2) > 0.15 ||
      reverse.buttonAfter !== '設定を開く' ||
      reverse.ramp.join() !== 'true,true'
    )
      problems.push('設定と逆再生: ' + JSON.stringify(reverse));

    // R-35 ビジュアライザーの設定は設定の欄へ。アルバムアートの所をタップすると次の表示。3D のドラッグでは変わらない
    const visualTap = await speedPage.page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      view('now');
      const out = {
        toolbar: ['visualizerToggle', 'visualizerPalette'].filter((id) =>
          document.getElementById(id),
        ),
        options: document.getElementById('visualStyle').options.length,
        paletteHiddenOnArt: document.getElementById('visualPaletteRow').hidden,
        expectOptions: MusicVisualizer.labels.length + 5,
        expectChecked: MusicVisualizer.paletteNames[2],
        expectNext: visualLabels[MusicVisualizer.labels.indexOf('棒形式') + 1],
      };
      document.getElementById('settingsToggle').click();
      const select = document.getElementById('visualStyle');
      select.value = String(MusicVisualizer.labels.indexOf('棒形式'));
      select.dispatchEvent(new Event('change'));
      out.chosen = visualTapTarget().getAttribute('aria-label');
      out.paletteShown = !document.getElementById('visualPaletteRow').hidden;
      document.querySelectorAll('#paletteOptions .palette-option')[2].click();
      out.palette = [visualPalette, localStorage.getItem('music-player-visual-palette')];
      out.checked = document.querySelector('#paletteOptions [aria-checked="true"]').textContent;
      document.getElementById('settingsDone').click();
      await wait(50);
      return out;
    });
    // 本物のタップ(マウスの押して離す)
    const tapAt = async (dx) => {
      const box = await speedPage.page.locator('#visualizer').boundingBox();
      const x = box.x + box.width / 2,
        y = box.y + box.height / 2;
      await speedPage.page.mouse.move(x, y);
      await speedPage.page.mouse.down();
      await speedPage.page.mouse.move(x + dx, y, { steps: 3 });
      await speedPage.page.mouse.up();
      await speedPage.page.waitForTimeout(80);
      return speedPage.page.evaluate(() => visualTapTarget().getAttribute('aria-label'));
    };
    visualTap.tapped = await tapAt(0);
    visualTap.dragged = await tapAt(60);
    visualTap.select = await speedPage.page.evaluate(
      () => document.getElementById('visualStyle').selectedOptions[0].textContent,
    );
    const toArt = await speedPage.page.evaluate(() => {
      showVisual(visualLabels.length - 1);
      visualTapTarget().click();
      return [visualTapTarget().id, document.getElementById('visualizer').hidden];
    });
    visualTap.toArt = toArt.join();
    if (
      visualTap.toolbar.length ||
      visualTap.options !== visualTap.expectOptions ||
      !visualTap.paletteHiddenOnArt ||
      visualTap.chosen !== '表示：棒形式。タップで次へ' ||
      !visualTap.paletteShown ||
      visualTap.palette.join() !== '2,2' ||
      visualTap.checked !== visualTap.expectChecked ||
      visualTap.tapped !== '表示：' + visualTap.expectNext + '。タップで次へ' ||
      visualTap.dragged !== visualTap.tapped ||
      visualTap.select !== visualTap.tapped.replace(/^表示：|。タップで次へ$/g, '') ||
      visualTap.toArt !== 'nowArt,true'
    )
      problems.push('ビジュアライザーの設定とタップ: ' + JSON.stringify(visualTap));

    // R-38 保存容量の解析: 設定の欄を開くと、サイトの使用量・曲情報・保存した音源(大きい順)を出す
    const storageView = await speedPage.page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      await MusicStore.remember({
        id: 'storage-test',
        name: '容量の試験曲' + '(とても長い曲名のリミックス版)'.repeat(3),
        artist: '試験',
      });
      await MusicStore.saveAudio({
        id: 'storage-test',
        file: new Blob([new Uint8Array(3 * 1024 * 1024)]),
      });
      if (!document.getElementById('settings').hidden)
        document.getElementById('settingsDone').click();
      document.getElementById('settingsToggle').click();
      for (
        let i = 0;
        i < 40 && document.getElementById('storageReport').hasAttribute('aria-busy');
        i++
      )
        await wait(50);
      await wait(100);
      const box = document.getElementById('storageReport');
      const out = {
        text: box.textContent,
        top: box.querySelector('.storage-top li')?.textContent || '',
        meter: !!box.querySelector('.storage-meter'),
        // 長い曲名でも、どの行も欄の幅に収まる(2026-12-05 にはみ出していた)
        overflow: [...box.querySelectorAll('.storage-row')].filter(
          (row) => row.getBoundingClientRect().right > box.getBoundingClientRect().right + 0.5,
        ).length,
      };
      await MusicStore.removeTrack('storage-test');
      document.getElementById('storageRefresh').click();
      await wait(300);
      out.after = box.textContent;
      document.getElementById('settingsDone').click();
      return out;
    });
    if (
      !storageView.meter ||
      !storageView.text.includes('サイト全体') ||
      storageView.overflow ||
      !/保存した音源\d+曲 · [\d.]+ MB/.test(storageView.text) ||
      !storageView.top.startsWith('容量の試験曲') ||
      !storageView.top.endsWith('3.0 MB') ||
      storageView.after.includes('容量の試験曲')
    )
      problems.push('保存容量の解析: ' + JSON.stringify(storageView));
    await speedPage.context.close();

    // 曲を選ぶ前と後で、アルバムアートの大きさが同じで、正方形(2026-11-28)
    for (const [width, height] of [
      [390, 844],
      [756, 1100],
      [1200, 800],
    ]) {
      const artPage = await site.open('tools/music-player/music-player.html', { wait: 400, width });
      await artPage.page.setViewportSize({ width, height });
      const measure = () =>
        artPage.page.evaluate(() => {
          view('now');
          const r = document.getElementById('nowArt').getBoundingClientRect();
          return [Math.round(r.width), Math.round(r.height)];
        });
      const before = await measure();
      await artPage.page.setInputFiles('#files', [savedFile]);
      await artPage.page.waitForTimeout(400);
      await artPage.page.evaluate(() => {
        document.querySelector('#tracks .song').click();
        audio.pause();
      });
      await artPage.page.waitForTimeout(200);
      const after = await measure();
      if (before.join() !== after.join() || after[0] !== after[1])
        problems.push(
          'アルバムアートの大きさ(' + width + 'x' + height + '): 前 ' + before + ' / 後 ' + after,
        );
      await artPage.context.close();
    }

    // ローカルとオンラインのタブ(R-19)と、操作の後の動き(R-20)(2026-11-23)
    const tabsPage = await site.open('tools/music-player/music-player.html', { wait: 500 });
    tabsPage.page.on('dialog', (d) => d.accept());
    await tabsPage.page.setInputFiles('#files', [savedFile, unsavedFile, otherFile]);
    await tabsPage.page.waitForFunction(
      () => document.querySelectorAll('#tracks .song').length === 3,
    );
    const tabsResult = await tabsPage.page.evaluate(async (base) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const out = {};
      out.tabs = [...document.querySelectorAll('.tabs [data-view]')].map((b) =>
        b.textContent.trim().replace(/\d+$/, ''),
      );
      out.addUrlButton = !!document.getElementById('addUrl');
      view('online');
      out.formShown =
        !document.getElementById('urlAddForm').hidden &&
        document.getElementById('urlAddForm').offsetParent !== null;
      out.libraryHidden = document.getElementById('library').hidden;
      for (const name of ['first', 'second']) {
        document.getElementById('audioUrl').value = base + '/missing-' + name + '.mp3';
        document.querySelector('#urlAddForm button[type=submit]').click();
      }
      out.onlineRows = document.querySelectorAll('#onlineTracks .song').length;
      out.addedFlash = document
        .querySelector('#onlineTracks .song:last-child')
        .classList.contains('flash-added');
      out.localRows = document.querySelectorAll('#tracks .song').length;
      out.counts = [
        document.getElementById('count').textContent,
        document.getElementById('onlineCount').textContent,
      ];
      // ローカルの1曲目を押すと、ローカルの残りだけがキューに入る
      view('library');
      document.querySelector('#tracks .song').click();
      out.playedFlash = document.querySelector('#tracks .song').classList.contains('flash-played');
      out.localQueue = queue.map((t) => (t.url ? 'url' : 'local'));
      out.badge = document.getElementById('queueBadge').textContent;
      // ＋ は一瞬 ✓ になり、件数が増える(アイコンは use の参照先で見る)
      const iconOf = (button) =>
        button.querySelector('use')?.getAttribute('href').split('#')[1] || button.textContent;
      const plus = () =>
        document.querySelectorAll('#tracks .song')[2].querySelector('[data-action=enqueue]');
      plus().click();
      out.queuedNow = [
        iconOf(plus()),
        plus().classList.contains('flash-queued'),
        document.getElementById('queueBadge').textContent,
      ];
      await wait(900);
      out.queuedLater = iconOf(plus());
      // 並べ替え(R-23): ローカルの一覧と、押した時の続きのキューが同じ順になる。選んだ順は覚える
      const rowNames = () =>
        [...document.querySelectorAll('#tracks .song')].map((row) =>
          row.getAttribute('aria-label').replace(/を再生$/, ''),
        );
      const sorter = document.getElementById('sortOrder');
      out.sortOptions = [...sorter.options].map((o) => o.textContent).join();
      out.addedOrder = rowNames().join();
      sorter.value = 'name';
      sorter.dispatchEvent(new Event('change'));
      out.nameOrder = rowNames().join();
      out.savedSort = localStorage.getItem('music-player-sort');
      sorter.value = 'newest';
      sorter.dispatchEvent(new Event('change'));
      out.newestOrder = rowNames().join();
      document.querySelector('#tracks .song').click();
      out.sortedQueue = queue.map((t) => t.name).join();
      sorter.value = 'added';
      sorter.dispatchEvent(new Event('change'));
      // オンラインの1曲目を押すと、オンラインの残りだけがキューに入る
      view('online');
      document.querySelector('#onlineTracks .song').click();
      out.onlineQueue = queue.map((t) => (t.url ? 'url' : 'local'));
      // 削除: 行が薄くなってから消える
      const row = document.querySelector('#onlineTracks .song:last-child');
      row.querySelector('[data-action=delete]').click();
      await wait(60);
      out.fading = row.isConnected && row.getAnimations().some((a) => a.playState !== 'finished');
      await wait(500);
      out.onlineAfterDelete = document.querySelectorAll('#onlineTracks .song').length;
      return out;
    }, site.base);
    if (
      tabsResult.tabs.join(',') !== '再生中,ローカル,オンライン,アルバム,プレイリスト,再生キュー' ||
      tabsResult.addUrlButton ||
      !tabsResult.formShown ||
      !tabsResult.libraryHidden ||
      tabsResult.onlineRows !== 2 ||
      tabsResult.localRows !== 3 ||
      tabsResult.counts.join() !== '3 曲,2 曲' ||
      tabsResult.localQueue.join() !== 'local,local' ||
      tabsResult.onlineQueue.join() !== 'url' ||
      tabsResult.badge !== '2' ||
      tabsResult.onlineAfterDelete !== 1
    )
      problems.push('ローカルとオンラインのタブ: ' + JSON.stringify(tabsResult));
    if (
      tabsResult.sortOptions !==
        '追加した順,新しく追加した順,曲名順,アーティスト順,アルバム順,年の新しい順' ||
      tabsResult.addedOrder !== 'saved-song,unsaved-song,other-song' ||
      tabsResult.nameOrder !== 'other-song,saved-song,unsaved-song' ||
      tabsResult.savedSort !== 'name' ||
      tabsResult.newestOrder !== 'other-song,unsaved-song,saved-song' ||
      tabsResult.sortedQueue !== 'unsaved-song,saved-song'
    )
      problems.push('並べ替え: ' + JSON.stringify(tabsResult));
    if (
      !tabsResult.addedFlash ||
      !tabsResult.playedFlash ||
      tabsResult.queuedNow.join() !== 'checkIcon,true,3' ||
      tabsResult.queuedLater !== 'addIcon' ||
      !tabsResult.fading
    )
      problems.push('操作の後の動き: ' + JSON.stringify(tabsResult));
    // 動きを減らす設定: ✓ には変わるが、動かない。削除はすぐ消える
    await tabsPage.page.emulateMedia({ reducedMotion: 'reduce' });
    const calm = await tabsPage.page.evaluate(async () => {
      view('library');
      const plus = () =>
        document.querySelectorAll('#tracks .song')[1].querySelector('[data-action=enqueue]');
      plus().click();
      const result = {
        text: plus().querySelector('use')?.getAttribute('href').split('#')[1],
        animation: getComputedStyle(plus()).animationName,
      };
      document.querySelector('#tracks .song:last-child [data-action=delete]').click();
      await new Promise((r) => setTimeout(r, 60));
      result.rows = document.querySelectorAll('#tracks .song').length;
      return result;
    });
    if (calm.text !== 'checkIcon' || calm.animation !== 'none' || calm.rows !== 2)
      problems.push('動きを減らす設定の時: ' + JSON.stringify(calm));

    // 曲を選ぶ前の狭い画面(360px)の並び(2026-11-23): ライブラリの見出しの下に3つのボタンが同じ幅で1行、
    // 件数は1つだけ、再生キューの選んでいるボタンは地と文字の色が違う
    const narrow = await site.open('tools/music-player/music-player.html', {
      wait: 400,
      width: 360,
    });
    const layout = await narrow.page.evaluate(() => {
      view('library');
      const title = document.querySelector('#library h2').getBoundingClientRect();
      const buttons = [...document.querySelectorAll('#library .library-add .btn')].map((b) =>
        b.getBoundingClientRect(),
      );
      const counts = [
        document.getElementById('count'),
        document.getElementById('searchCount'),
      ].filter((e) => e.offsetParent && e.textContent.trim()).length;
      view('queue');
      const active = getComputedStyle(document.querySelector('.subtabs .btn.active'));
      return {
        oneRow: new Set(buttons.map((r) => Math.round(r.top))).size === 1,
        belowTitle: buttons.every((r) => r.top >= title.bottom),
        sameWidth:
          Math.max(...buttons.map((r) => r.width)) - Math.min(...buttons.map((r) => r.width)) < 2,
        counts,
        activeColors: [active.color, active.backgroundColor],
      };
    });
    if (
      !layout.oneRow ||
      !layout.belowTitle ||
      !layout.sameWidth ||
      layout.counts !== 1 ||
      layout.activeColors[0] === layout.activeColors[1] ||
      layout.activeColors[1].startsWith('rgba(34, 32, 37')
    )
      problems.push('曲を選ぶ前の狭い画面の並び: ' + JSON.stringify(layout));
    problems.push(...splitErrors(narrow.logs).real);

    // 縦長のタブレット(756x1100)で曲を選ぶ前: 右上のボタンはジャケットの右上にあり、全体は上下の中央(2026-11-23)
    const tablet = await site.open('tools/music-player/music-player.html', {
      wait: 400,
      width: 756,
    });
    await tablet.page.setViewportSize({ width: 756, height: 1100 });
    const stack = await tablet.page.evaluate(async () => {
      view('now');
      await new Promise((r) => setTimeout(r, 300));
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const now = box('#now'),
        toolbar = box('#now>.art-toolbar'),
        art = box('#now .art.large'),
        controls = box('#now .controls');
      return {
        rightEdges: Math.abs(toolbar.right - art.right),
        gapAboveArt: Math.round(art.top - toolbar.bottom),
        spaceAbove: Math.round(toolbar.top - now.top),
        spaceBelow: Math.round(now.bottom - controls.bottom),
      };
    });
    if (
      stack.rightEdges > 2 ||
      stack.gapAboveArt > 16 ||
      Math.abs(stack.spaceAbove - stack.spaceBelow) > 40
    )
      problems.push('タブレットの再生中の画面の並び: ' + JSON.stringify(stack));
    problems.push(...splitErrors(tablet.logs).real);

    // WebGL が使えない時と、three.js を読めない時は、案内を出す(ほかの操作は続けられる)
    for (const [name, opts, expected] of [
      ['WebGL なし', { stubs: { 'three@0.170.0': 'fake-three.js' } }, 'WebGL'],
      ['読み込めない', {}, '読み込めませんでした'],
    ]) {
      const fourth = await site.open('tools/music-player/music-player.html', {
        wait: 400,
        ...opts,
      });
      if (expected === 'WebGL') {
        await fourth.page.addInitScript(() => {
          window.__noWebGL = true;
        });
        await fourth.page.reload();
        await fourth.page.waitForTimeout(400);
      }
      await fourth.page.setInputFiles('#files', [longFile]);
      await fourth.page.waitForTimeout(300);
      await fourth.page.evaluate(() => {
        view('now');
        for (
          let i = 0;
          i < 20 &&
          !{
            click: () => visualTapTarget().click(),
            getAttribute: (n) => visualTapTarget().getAttribute(n),
          }
            .getAttribute('aria-label')
            .includes('3D');
          i++
        )
          ({
            click: () => visualTapTarget().click(),
            getAttribute: (n) => visualTapTarget().getAttribute(n),
          }).click();
      });
      await fourth.page.waitForTimeout(500);
      const text = await fourth.page.evaluate(
        () => document.querySelector('.waterfall-status').textContent,
      );
      if (!text.includes(expected)) problems.push('3D ' + name + 'の案内: ' + text);
      problems.push(
        ...splitErrors(fourth.logs).real.filter((l) => !/3D を準備できませんでした/.test(l)),
      );
    }

    // 3D グリッドで発光の部品を読めない時は、発光なしで描き続ける(R-22)
    const noGlow = await site.open('tools/music-player/music-player.html', {
      wait: 400,
      stubs: { 'three@0.170.0': 'fake-three.js' },
      block: /examples\/jsm/,
    });
    await noGlow.page.setInputFiles('#files', [longFile]);
    await noGlow.page.waitForTimeout(300);
    const plain = await noGlow.page.evaluate(async () => {
      view('now');
      const toggle = {
        click: () => visualTapTarget().click(),
        getAttribute: (n) => visualTapTarget().getAttribute(n),
      };
      for (let i = 0; i < 20 && !toggle.getAttribute('aria-label').includes('3D グリッド'); i++)
        toggle.click();
      await new Promise((r) => setTimeout(r, 400));
      document.querySelector('#tracks .song')?.click();
      await audio.play();
      await new Promise((r) => setTimeout(r, 800));
      return {
        ready: MusicWaveGrid.ready,
        glow: MusicWaveGrid.glow,
        rows: MusicWaveGrid.rows,
        renders: MusicWaveGrid.renders,
        status: document.querySelector('#waveGrid .waterfall-status').textContent,
      };
    });
    if (!plain.ready || plain.glow || plain.rows < 3 || plain.renders < 3 || plain.status)
      problems.push('3D グリッドの発光なし: ' + JSON.stringify(plain));
  } catch (e) {
    problems.push(e.message);
  }
  await site.close();
  process.exit(report('music-player', problems) ? 0 : 1);
})();
