/* 音源分離の流れ。曲を読む → 分析範囲を切り出す → 推論のワーカーで4パートに分ける → 書き出しのワーカーで MP3 / WAV にする。
   部品(進み具合・ログ・処理時間・波形)は stem-splitter-view.js、計算は stem-splitter-core.js。共通の log・ToolKit を使う */
(function () {
  'use strict';
  var $ = function (id) {
    return document.getElementById(id);
  };
  var C = window.StemSplitterCore;
  var V = window.StemSplitterView;

  var fileInput = $('file');
  var progress = V.createProgress($('progress'));
  var logPanel = V.createLogPanel($('logCard'));
  var timings = V.createTimings($('timings'));
  var INPUT_STAGES = ['読込全体', 'ファイル読込', '音声デコード', '波形生成・描画'];
  /* 区間の中の工程。表に足すだけで、進み具合の文字は変えない */
  var INNER_STAGES = ['前処理', 'モデル推論', '波形復元・結合', '出力正規化'];
  var ENCODE_LANES = (navigator.hardwareConcurrency || 2) > 1 ? 2 : 1;

  /* 状態 */
  var decoded = null; /* 読み込んだ曲(AudioBuffer) */
  var peaks = null; /* 波形の山 */
  var run = 0; /* 操作の番号。古い操作の結果を捨てるため、操作のたびに増やす */
  var busy = false;
  var inference = null; /* 推論のワーカー(うまく終わった時は次に使うため残す) */
  var inferenceMode = null;
  var encoders = new Set();
  var objectUrls = [];
  var separation = null; /* 分離中の時刻 {startedAt, segmentAt, done, total} */

  /* ---- 画面の状態 ---- */
  function setBusy(value) {
    busy = value;
    $('stopBtn').hidden = !value;
    $('startBtn').disabled = value || !decoded;
    ['range', 'mode', 'format', 'modelFile'].forEach(function (id) {
      $(id).disabled = value;
    });
    fileInput.disabled = value && !!decoded;
  }
  function stopEncoders() {
    encoders.forEach(function (w) {
      w.terminate();
    });
    encoders.clear();
  }
  function dropInference() {
    if (inference) inference.terminate();
    inference = null;
    inferenceMode = null;
  }
  /* 操作を終える。state: 省く=完了 / 'error' / 'stopped'。abort の時は推論のワーカーも止める */
  function finish(text, state, abort) {
    run++;
    separation = null;
    stopEncoders();
    if (abort) dropInference();
    timings.stopAll();
    setBusy(false);
    progress.end(text, state);
  }
  function clearResults() {
    $('results').replaceChildren();
    $('tracks').hidden = true;
    objectUrls.splice(0).forEach(function (url) {
      URL.revokeObjectURL(url);
    });
  }
  function rangeSeconds() {
    return Number($('range').value);
  }
  function redrawWave() {
    var seconds = rangeSeconds();
    var fraction = decoded && seconds ? Math.min(1, seconds / decoded.duration) : 1;
    V.drawWave($('wave'), peaks, fraction);
  }
  new ResizeObserver(redrawWave).observe($('wave'));
  $('modelFile').addEventListener('change', dropInference);
  $('range').addEventListener('change', redrawWave);

  /* 中止 */
  $('stopBtn').onclick = function () {
    if (!decoded) fileInput.value = '';
    logPanel.warn('処理を中止しました');
    finish('中止しました。', 'stopped', true);
  };

  /* ---- 1. 曲を読む ---- */
  fileInput.onchange = async function () {
    if (busy) finish('', 'stopped', true);
    var id = ++run;
    var source = fileInput.files[0];
    decoded = null;
    peaks = null;
    clearResults();
    timings.reset();
    redrawWave();
    $('length').hidden = true;
    progress.begin();
    progress.step(0);
    if (!source) {
      setBusy(false);
      progress.set(0, '音源を選んでください。');
      return;
    }
    setBusy(true);
    logPanel.info(
      '音源を選びました(' + C.formatBytes(source.size) + ' / ' + (source.type || '種類不明') + ')',
    );
    try {
      timings.mark('読込全体', 'start');
      timings.mark('ファイル読込', 'start');
      progress.set(null, '音源を読み込み中…');
      var bytes = await source.arrayBuffer();
      if (id !== run) return;
      timings.mark('ファイル読込', 'end');
      timings.mark('音声デコード', 'start');
      progress.set(null, '音声をデコード中…');
      var audio = await new OfflineAudioContext(2, 1, C.SAMPLE_RATE).decodeAudioData(bytes);
      if (id !== run) return;
      timings.mark('音声デコード', 'end');
      timings.mark('波形生成・描画', 'start');
      peaks = await V.peaksOf(
        audio,
        function () {
          return id !== run;
        },
        function (fraction) {
          progress.set(fraction, '波形を描画中…');
        },
      );
      if (id !== run) return;
      decoded = audio;
      redrawWave();
      $('length').textContent = '原曲 ' + C.formatDuration(audio.duration * 1000);
      $('length').hidden = false;
      timings.mark('波形生成・描画', 'end');
      timings.mark('読込全体', 'end');
      logPanel.info(
        '音源を読み込みました(' +
          C.formatDuration(audio.duration * 1000) +
          ' / ' +
          audio.numberOfChannels +
          'ch / ' +
          C.formatElapsed(timings.msOf('読込全体')) +
          ')',
      );
      setBusy(false);
      progress.step(1);
      progress.set(0, '分離できます。範囲と演算を選んで「分離する」を押してください。');
    } catch (e) {
      if (id !== run) return;
      fileInput.value = '';
      logPanel.error('音源の読み込みでエラーが発生しました', e);
      finish('音源を読み込めません: ' + ((e && e.message) || e), 'error');
    }
  };

  /* ---- 2. 分ける ---- */
  function makeInferenceWorker() {
    timings.mark('推論ワーカー起動', 'start');
    var worker = new Worker('./stem-splitter-worker.js', { type: 'module' });
    inferenceMode = $('mode').value;
    return worker;
  }

  /* 分析範囲を 44.1kHz・2ch で切り出す(モノラルは両方に同じ音が入る) */
  async function clipOf(audio, seconds) {
    var length = seconds ? Math.min(audio.length, seconds * C.SAMPLE_RATE) : audio.length;
    var context = new OfflineAudioContext(2, length, C.SAMPLE_RATE);
    var node = context.createBufferSource();
    node.buffer = audio;
    node.connect(context.destination);
    node.start();
    var clip = await context.startRendering();
    return { left: clip.getChannelData(0).slice(), right: clip.getChannelData(1).slice() };
  }

  /* 分離中は、区間の途中の進み具合を平均の時間から見積もって、バーを少しずつ進める */
  setInterval(function () {
    if (!busy) return;
    timings.render();
    if (!separation || !separation.total) return;
    var now = performance.now();
    var done = separation.done;
    var average = done ? (separation.segmentAt - separation.startedAt) / done : 0;
    var fraction = C.separationFractionOf(
      done,
      separation.total,
      now - separation.segmentAt,
      average,
    );
    var text = '分離 ' + done + ' / ' + separation.total + ' 区間';
    if (!done) text += '(1区間目を処理中)';
    else if (done < separation.total)
      text +=
        ' · 残り約' +
        C.formatDuration(average * (separation.total - done) - (now - separation.segmentAt));
    progress.set(fraction, text);
  }, 200);

  function onInferenceMessage(id, format, data) {
    if (id !== run) return;
    switch (data.type) {
      case 'stage':
        timings.mark(data.name, data.event);
        if (data.event === 'start' && !INNER_STAGES.includes(data.name) && data.name !== '分離全体')
          progress.set(null, data.name + '…');
        return;
      case 'status':
        progress.set(null, data.text);
        return;
      case 'download':
        progress.set(
          data.total ? data.loaded / data.total : null,
          'モデルを取得中 ' +
            C.formatBytes(data.loaded) +
            (data.total ? ' / ' + C.formatBytes(data.total) : '') +
            '(初回のみ)',
        );
        return;
      case 'model':
        if (data.source === 'file') logPanel.info('選択したモデルを読み込みました');
        else if (data.source === 'cache')
          logPanel.info(
            '保存済みのモデルを読み込みました(' +
              C.formatBytes(data.bytes) +
              ' / ' +
              C.formatElapsed(data.ms) +
              ')',
          );
        else
          logPanel.info(
            'モデルを取得しました(' +
              C.formatBytes(data.bytes) +
              ' / ' +
              C.formatElapsed(data.ms) +
              (data.saved ? ' / 端末に保存' : '') +
              ')',
          );
        return;
      case 'engine':
        $('engine').textContent = '使用中の演算: ' + data.label;
        logPanel.info('演算を準備しました(' + data.label + ')');
        return;
      case 'warn':
        logPanel.warn(data.text);
        $('engine').textContent = data.text;
        return;
      case 'progress':
        onSegment(data.current, data.total);
        return;
      case 'parts':
        separation = null;
        logPanel.info('分離が終わりました(' + C.formatElapsed(timings.msOf('分離全体')) + ')');
        try {
          encode(data.parts, format, id);
        } catch (e) {
          logPanel.error('書き出しでエラーが発生しました', e);
          finish('書き出しエラー: ' + e.message, 'error');
        }
        return;
      case 'error':
        logPanel.error('分離でエラーが発生しました', data.message);
        finish('分離エラー: ' + data.message, 'error', true);
        return;
    }
  }
  function onSegment(current, total) {
    var now = performance.now();
    if (current === 0) {
      separation = { startedAt: now, segmentAt: now, done: 0, total: total };
      progress.step(2);
      progress.set(0, '分離 0 / ' + total + ' 区間(1区間目を処理中)');
      logPanel.info('分離を始めました(' + total + '区間)');
      return;
    }
    if (!separation) return;
    logPanel.info(
      '区間 ' +
        current +
        ' / ' +
        total +
        ' を分離しました(' +
        C.formatElapsed(now - separation.segmentAt) +
        ')',
    );
    separation.done = current;
    separation.segmentAt = now;
  }

  $('startBtn').onclick = async function () {
    if (!decoded || busy) return;
    var id = ++run;
    var seconds = rangeSeconds();
    var format = $('format').value;
    var mode = $('mode').value;
    timings.reset(INPUT_STAGES);
    clearResults();
    setBusy(true);
    progress.begin();
    progress.step(1);
    progress.set(null, '分析区間を準備中…');
    logPanel.info(
      '分離を開始しました(' +
        C.rangeNameOf(seconds) +
        ' / ' +
        $('mode').selectedOptions[0].textContent +
        ' / ' +
        format.toUpperCase() +
        ')',
    );
    timings.mark('分離開始から完了まで', 'start');
    try {
      timings.mark('分析区間の準備', 'start');
      var clip = await clipOf(decoded, seconds);
      if (id !== run) return;
      timings.mark('分析区間の準備', 'end');
      if (inferenceMode !== mode) dropInference();
      var first = !inference;
      if (first) inference = makeInferenceWorker();
      var worker = inference;
      worker.onerror = function (e) {
        if (id !== run) return;
        logPanel.error(
          '推論の準備でエラーが発生しました',
          (e && e.message) || '実行エンジンを読み込めません',
        );
        finish(
          '推論エラー: 実行エンジンを読み込めませんでした。通信を確かめて、もう一度試してください。',
          'error',
          true,
        );
      };
      worker.onmessage = function (event) {
        if (first) {
          timings.mark('推論ワーカー起動', 'end');
          first = false;
        }
        onInferenceMessage(id, format, event.data);
      };
      worker.postMessage({ left: clip.left, right: clip.right, mode: mode, modelFile: $('modelFile').files[0] }, [
        clip.left.buffer,
        clip.right.buffer,
      ]);
    } catch (e) {
      if (id !== run) return;
      logPanel.error('分析区間の準備でエラーが発生しました', e);
      finish('処理エラー: ' + e.message, 'error', true);
    }
  };

  /* ---- 3. 書き出す ---- */
  function addTrack(key, blob, format) {
    var url = URL.createObjectURL(blob);
    objectUrls.push(url);
    var name = C.nameOf(key);
    var item = document.createElement('article');
    item.className = 'stem';
    item.dataset.stem = key;
    item.dataset.logGroup = name;
    var title = document.createElement('strong');
    title.textContent = name;
    var save = document.createElement('a');
    save.href = url;
    var base = (fileInput.files[0] ? fileInput.files[0].name : 'audio').replace(/\.[^.]+$/, '');
    save.download = base + '-' + key + '.' + format;
    save.textContent = format.toUpperCase() + ' 保存 · ' + C.formatBytes(blob.size);
    save.dataset.log = '保存';
    var player = document.createElement('audio');
    player.controls = true;
    player.preload = 'metadata';
    player.src = url;
    player.setAttribute('aria-label', name);
    item.append(title, save, player);
    /* 決まった順番(歌声・ドラム・ベース・その他)に差し込む */
    var order = C.STEMS.map(function (s) {
      return s.key;
    });
    var following = Array.prototype.find.call($('results').children, function (card) {
      return order.indexOf(card.dataset.stem) > order.indexOf(key);
    });
    $('results').insertBefore(item, following || null);
    $('tracks').hidden = false;
  }

  function encode(parts, format, id) {
    progress.step(3);
    progress.set(0, '書き出し中 0 / ' + C.STEMS.length);
    timings.mark('書き出し全体', 'start');
    var waiting = C.STEMS.map(function (s) {
      return s.key;
    });
    var completed = 0;
    function lane(number) {
      var worker = new Worker('./stem-splitter-encoder.js');
      encoders.add(worker);
      var startedAt = 0;
      function next() {
        var key = waiting.shift();
        if (!key) {
          worker.terminate();
          encoders.delete(worker);
          return;
        }
        var part = parts[key];
        delete parts[key];
        startedAt = performance.now();
        timings.mark(C.nameOf(key) + ' 書き出し', 'start');
        worker.postMessage({ key: key, part: part, format: format }, [
          part.left.buffer,
          part.right.buffer,
        ]);
      }
      worker.onerror = function (e) {
        if (id !== run) return;
        logPanel.error(
          '書き出しでエラーが発生しました',
          (e && e.message) || 'MP3 の部品を読み込めません',
        );
        finish('書き出しエラー。WAV でも試せます。', 'error');
      };
      worker.onmessage = function (event) {
        var data = event.data;
        if (id !== run) return;
        if (data.type === 'codec') {
          timings.mark('MP3エンジン読込 ' + number, data.event);
          return;
        }
        if (data.type === 'error') {
          logPanel.error(C.nameOf(data.key) + 'の書き出しでエラーが発生しました', data.message);
          finish('書き出しエラー: ' + data.message + '。WAV でも試せます。', 'error');
          return;
        }
        var name = C.nameOf(data.key);
        timings.mark(name + ' 書き出し', 'end');
        addTrack(data.key, data.blob, format);
        completed++;
        logPanel.info(
          name +
            'を書き出しました(' +
            format.toUpperCase() +
            ' / ' +
            C.formatBytes(data.blob.size) +
            ' / ' +
            C.formatElapsed(performance.now() - startedAt) +
            ')',
        );
        progress.set(
          completed / C.STEMS.length,
          '書き出し中 ' + completed + ' / ' + C.STEMS.length,
        );
        if (completed === C.STEMS.length) {
          timings.mark('書き出し全体', 'end');
          timings.mark('分離開始から完了まで', 'end');
          var total = C.formatElapsed(timings.msOf('分離開始から完了まで'));
          logPanel.info('4パートの分離と書き出しが終わりました(' + total + ')');
          finish('4パートの分離と書き出しが終わりました(' + total + ')。');
          return;
        }
        next();
      };
      next();
    }
    for (var i = 1; i <= ENCODE_LANES; i++) lane(i);
  }

  /* ---- ログの操作 ---- */
  $('logCopyBtn').onclick = function () {
    var button = $('logCopyBtn');
    var fail = function (e) {
      logPanel.warn('ログのコピーに失敗しました', e);
    };
    if (!navigator.clipboard || !navigator.clipboard.writeText)
      return fail('クリップボードが使えません');
    navigator.clipboard.writeText(logPanel.textOf()).then(function () {
      button.textContent = 'コピーしました';
      setTimeout(function () {
        button.textContent = 'コピー';
      }, 1500);
    }, fail);
  };
  $('logClearBtn').onclick = function () {
    logPanel.clear();
  };

  progress.step(0);
  progress.set(0, '音源を選んでください。');
  if (!window.Worker || !window.OfflineAudioContext) {
    progress.end(
      'このブラウザは音源分離に対応していません(Web Worker・Web Audio が必要です)。',
      'error',
    );
    fileInput.disabled = true;
  }
})();
