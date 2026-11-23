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
          !document.getElementById('visualizerToggle').getAttribute('aria-label').includes('3D');
          i++
        )
          document.getElementById('visualizerToggle').click();
        await new Promise((r) => setTimeout(r, 300));
        return {
          label: document.getElementById('visualizerToggle').getAttribute('aria-label'),
          canvas: !!document.querySelector('#waterfall canvas'),
          flatHidden: document.getElementById('visualizerCanvas').hidden,
          palette: document.getElementById('visualizerPalette').hidden,
          camera: document.getElementById('waterfallCamera').hidden,
          status: document.querySelector('.waterfall-status').textContent,
        };
      });
    // R-15 ミラーバー: 棒形式の次。線(上から6割)の上に柱、下に薄い映り込み(60%以下)
    await p3.evaluate(() => audio.play());
    await p3.waitForTimeout(400);
    const mirror = await p3.evaluate(async () => {
      view('now');
      const labels = [];
      const toggle = document.getElementById('visualizerToggle');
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
    // R-16 上下対称バー: ミラーバーの次。中央の線から上下に、同じ長さ・同じ濃さで伸びる
    const symmetric = await p3.evaluate(async () => {
      const toggle = document.getElementById('visualizerToggle');
      toggle.click();
      await new Promise((r) => setTimeout(r, 500));
      const canvas = document.getElementById('visualizerCanvas');
      const ctx = canvas.getContext('2d');
      const { width, height } = canvas;
      const middle = Math.round(height / 2);
      // 列ごとに、上と下の色の付いた長さを数える
      const column = (x) => {
        const data = ctx.getImageData(x, 0, 1, height).data;
        let up = 0,
          down = 0;
        for (let y = 0; y < height; y++)
          if (data[y * 4 + 3] > 200) y < middle - 2 ? up++ : y > middle + 2 && down++;
        return [up, down];
      };
      let pairs = [];
      for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 60))) pairs.push(column(x));
      pairs = pairs.filter(([up, down]) => up > 3 || down > 3);
      return {
        label: toggle.getAttribute('aria-label'),
        columns: pairs.length,
        mismatched: pairs.filter(([up, down]) => Math.abs(up - down) > 3).length,
      };
    });
    if (
      !symmetric.label.includes('上下対称バー') ||
      symmetric.columns < 1 ||
      symmetric.mismatched > 0
    )
      problems.push('上下対称バー: ' + JSON.stringify(symmetric));
    // R-17 ミラー折れ線・上下対称折れ線: 折れ線形式の次に、この順で並ぶ
    const lines = await p3.evaluate(async () => {
      const toggle = document.getElementById('visualizerToggle');
      const canvas = document.getElementById('visualizerCanvas');
      const ctx = canvas.getContext('2d');
      const name = () => toggle.getAttribute('aria-label').replace(/^表示：|。タップで次へ$/g, '');
      const pixels = async () => {
        await new Promise((r) => setTimeout(r, 500));
        const { width, height } = canvas;
        const data = ctx.getImageData(0, 0, width, height).data;
        return { width, height, alpha: (x, y) => data[(y * width + x) * 4 + 3] };
      };
      const labels = [];
      toggle.click();
      labels.push(name());
      toggle.click();
      labels.push(name());
      // ミラー折れ線: 6割の線の上に濃い線、下に 60% 以下の映り込み
      let { width, height, alpha } = await pixels();
      const line = Math.round(height * 0.6);
      let above = 0,
        below = 0;
      for (let x = 0; x < width; x++) {
        for (let y = 0; y < line - 3; y++) above = Math.max(above, alpha(x, y));
        for (let y = line + 3; y < height; y++) below = Math.max(below, alpha(x, y));
      }
      toggle.click();
      labels.push(name());
      // 上下対称折れ線: 列ごとに、中央から上の線と下の線までの距離が同じ
      ({ width, height, alpha } = await pixels());
      const middle = Math.round(height / 2);
      let measured = 0,
        mismatched = 0;
      for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 60))) {
        let top = -1,
          bottom = -1;
        for (let y = 0; y < middle - 2 && top < 0; y++) if (alpha(x, y) > 150) top = y;
        for (let y = height - 1; y > middle + 2 && bottom < 0; y--)
          if (alpha(x, y) > 150) bottom = y;
        if (top < 0 && bottom < 0) continue;
        // 中央のすぐそば(線の太さの内)では上下の線が重なるので、測らない
        if ((top < 0 || top > middle - 8) && (bottom < 0 || bottom < middle + 8)) continue;
        measured++;
        if (top < 0 || bottom < 0 || Math.abs(middle - top - (bottom - middle)) > 4) mismatched++;
      }
      return { labels, above, below, measured, mismatched };
    });
    if (lines.labels.join() !== '折れ線形式,ミラー折れ線,上下対称折れ線')
      problems.push('折れ線の並び: ' + lines.labels.join());
    if (lines.above < 200 || lines.below < 1 || lines.below > 0.6 * 255 + 2)
      problems.push('ミラー折れ線: ' + JSON.stringify(lines));
    if (lines.measured < 1 || lines.mismatched > 0)
      problems.push('上下対称折れ線: ' + JSON.stringify(lines));
    // R-18 塗り潰し: 上下対称折れ線の次に、塗り潰し折れ線・ミラー塗り潰し・上下対称塗り潰し。線の下を約35%で塗る
    const fills = await p3.evaluate(async () => {
      const toggle = document.getElementById('visualizerToggle');
      const canvas = document.getElementById('visualizerCanvas');
      const ctx = canvas.getContext('2d');
      const result = {};
      for (const name of ['塗り潰し折れ線', 'ミラー塗り潰し', '上下対称塗り潰し']) {
        toggle.click();
        await new Promise((r) => setTimeout(r, 500));
        const { width, height } = canvas;
        const data = ctx.getImageData(0, 0, width, height).data;
        let soft = 0,
          belowLine = 0;
        const line = Math.round(height * 0.6);
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const a = data[(y * width + x) * 4 + 3];
            if (a >= 70 && a <= 110) soft++;
            if (y > line + 3 && a > 0) belowLine++;
          }
        result[name] = {
          label: toggle.getAttribute('aria-label').replace(/^表示：|。タップで次へ$/g, ''),
          softShare: +(soft / (width * height)).toFixed(3),
          belowShare: +(belowLine / (width * height)).toFixed(3),
        };
      }
      return result;
    });
    for (const [name, r] of Object.entries(fills)) {
      if (r.label !== name) problems.push('塗り潰しの並び: ' + name + ' → ' + r.label);
      else if (r.softShare < 0.05)
        problems.push(name + ': 約35%で塗った所が少ない ' + JSON.stringify(r));
    }
    if (fills['ミラー塗り潰し'] && fills['ミラー塗り潰し'].belowShare < 0.05)
      problems.push(
        'ミラー塗り潰し: 映り込みが塗られていない ' + JSON.stringify(fills['ミラー塗り潰し']),
      );
    await p3.evaluate(() => audio.pause());
    await p3.waitForTimeout(200);
    const chosen = await choose3d();
    // 床(格子と土台の板)は描かない
    const floor = await p3.evaluate(() => window.__threeObjects);
    if (floor.grid || floor.instanced !== 1)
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
    const view3d = await p3.evaluate(() => {
      const before = window.__threeRenders;
      document.getElementById('waterfallCamera').click();
      return {
        label: document.getElementById('waterfallCamera').getAttribute('aria-label'),
        drew: window.__threeRenders - before,
      };
    });
    if (!view3d.label.startsWith('視点：正面') || view3d.drew !== 1)
      problems.push('3D の視点: ' + JSON.stringify(view3d));
    const back = await p3.evaluate(() => {
      document.getElementById('visualizerToggle').click();
      return {
        visualizer: document.getElementById('visualizer').hidden,
        waterfall: document.getElementById('waterfall').hidden,
      };
    });
    if (!back.visualizer || !back.waterfall)
      problems.push('3D の次はアルバムアートに戻る: ' + JSON.stringify(back));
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
        !document.getElementById('visualizerToggle').getAttribute('aria-label').includes('3D');
        i++
      )
        document.getElementById('visualizerToggle').click();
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
    problems.push(...splitErrors(fifth.logs).real);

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
        b.textContent.replace(/\d+$/, ''),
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
      // ＋ は一瞬 ✓ になり、件数が増える
      const plus = () =>
        document.querySelectorAll('#tracks .song')[2].querySelector('[data-action=enqueue]');
      plus().click();
      out.queuedNow = [
        plus().textContent,
        plus().classList.contains('flash-queued'),
        document.getElementById('queueBadge').textContent,
      ];
      await wait(900);
      out.queuedLater = plus().textContent;
      // オンラインの1曲目を押すと、オンラインの残りだけがキューに入る
      view('online');
      document.querySelector('#onlineTracks .song').click();
      out.onlineQueue = queue.map((t) => (t.url ? 'url' : 'local'));
      // 削除: 行が薄くなってから消える
      const row = document.querySelector('#onlineTracks .song:last-child');
      row.querySelector('[data-action=delete]').click();
      await wait(120);
      out.fading = Number(getComputedStyle(row).opacity) < 1 && row.isConnected;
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
      !tabsResult.addedFlash ||
      !tabsResult.playedFlash ||
      tabsResult.queuedNow.join() !== '✓,true,3' ||
      tabsResult.queuedLater !== '＋' ||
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
        text: plus().textContent,
        animation: getComputedStyle(plus()).animationName,
      };
      document.querySelector('#tracks .song:last-child [data-action=delete]').click();
      await new Promise((r) => setTimeout(r, 60));
      result.rows = document.querySelectorAll('#tracks .song').length;
      return result;
    });
    if (calm.text !== '✓' || calm.animation !== 'none' || calm.rows !== 2)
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
          !document.getElementById('visualizerToggle').getAttribute('aria-label').includes('3D');
          i++
        )
          document.getElementById('visualizerToggle').click();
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
  } catch (e) {
    problems.push(e.message);
  }
  await site.close();
  process.exit(report('music-player', problems) ? 0 : 1);
})();
