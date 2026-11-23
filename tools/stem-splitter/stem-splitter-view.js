/* 音源分離の画面の部品。window.StemSplitterView
   進み具合(手順と割合のバー)・ログの表示・処理時間の表・波形。流れは持たず、stem-splitter.js から呼ばれるだけ */
(function () {
  'use strict';
  var C = window.StemSplitterCore;

  /* 進み具合: 手順の並び(済み・今)と、割合のバー。fraction が null の時は割合が分からない動き */
  function createProgress(root) {
    var steps = root.querySelector('.steps');
    var bar = root.querySelector('progress');
    var percent = root.querySelector('.percent');
    var status = root.querySelector('.status');
    steps.replaceChildren.apply(
      steps,
      C.STEPS.map(function (name) {
        var li = document.createElement('li');
        li.textContent = name;
        return li;
      }),
    );
    function step(index) {
      Array.prototype.forEach.call(steps.children, function (li, i) {
        li.classList.toggle('done', i < index);
        li.classList.toggle('now', i === index);
        if (i === index) li.setAttribute('aria-current', 'step');
        else li.removeAttribute('aria-current');
      });
      root.dataset.step = String(index);
    }
    function set(fraction, text) {
      if (fraction == null) {
        bar.removeAttribute('value');
        percent.textContent = '';
      } else {
        bar.value = Math.max(0, Math.min(1, fraction));
        percent.textContent = C.formatPercent(fraction);
      }
      if (text != null) status.textContent = text;
    }
    /* 全部の手順が済んだ(complete)か、途中で止まった(state: 'error' / 'stopped')か */
    function end(text, state) {
      root.dataset.state = state || 'complete';
      if (!state) {
        step(C.STEPS.length);
        set(1, text);
      } else {
        bar.value = Number(bar.value) || 0;
        status.textContent = text;
      }
    }
    function begin() {
      delete root.dataset.state;
    }
    return { step: step, set: set, end: end, begin: begin, status: status };
  }

  /* ログの表示。行は共通のログ(コンソール)にも同じ文で出す。ファイル名や曲名は書かない(docs/logging.md) */
  function createLogPanel(root) {
    var list = root.querySelector('.log-list');
    var count = root.querySelector('.log-count');
    var MAX_LINES = 300;
    function clock() {
      var d = new Date();
      var two = function (n) {
        return String(n).padStart(2, '0');
      };
      return (
        two(d.getHours()) +
        ':' +
        two(d.getMinutes()) +
        ':' +
        two(d.getSeconds()) +
        '.' +
        String(d.getMilliseconds()).padStart(3, '0').slice(0, 1)
      );
    }
    function add(level, text, error) {
      var shared = window.log;
      if (shared) {
        if (level === 'error') shared.error(text, error);
        else if (level === 'warn') shared.warn(text, error);
        else shared(text);
      }
      var li = document.createElement('li');
      li.className = 'log-' + level;
      var time = document.createElement('time');
      time.textContent = clock();
      li.append(
        time,
        document.createTextNode(
          text + (error ? '(' + ((error && error.message) || error) + ')' : ''),
        ),
      );
      var atBottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 4;
      list.append(li);
      while (list.children.length > MAX_LINES) list.firstChild.remove();
      if (atBottom) list.scrollTop = list.scrollHeight;
      count.textContent = String(list.children.length);
    }
    function textOf() {
      return Array.prototype.map
        .call(list.children, function (li) {
          return li.querySelector('time').textContent + ' ' + li.lastChild.textContent;
        })
        .join('\n');
    }
    function clear() {
      list.replaceChildren();
      count.textContent = '0';
    }
    return {
      info: function (text) {
        add('info', text);
      },
      warn: function (text, error) {
        add('warn', text, error);
      },
      error: function (text, error) {
        add('error', text, error);
      },
      textOf: textOf,
      clear: clear,
    };
  }

  /* 処理時間の表。工程ごとに経過を足し上げる(同じ名前を何度も start/end してよい) */
  function createTimings(tbody) {
    var clocks = new Map();
    function render() {
      clocks.forEach(function (c) {
        var running = c.since !== null;
        var ms = c.sum + (running ? performance.now() - c.since : 0);
        c.cell.textContent = C.formatElapsed(ms) + (running ? ' · 実行中' : '');
      });
    }
    function mark(name, event) {
      var c = clocks.get(name);
      if (!c) {
        var row = tbody.insertRow();
        row.insertCell().textContent = name;
        c = { sum: 0, since: null, cell: row.insertCell() };
        clocks.set(name, c);
      }
      var now = performance.now();
      if (event === 'start' && c.since === null) c.since = now;
      if (event === 'end' && c.since !== null) {
        c.sum += now - c.since;
        c.since = null;
      }
      render();
    }
    /* keep に無い工程の行を消す(曲を選び直した時・分離をやり直す時) */
    function reset(keep) {
      clocks.forEach(function (c, name) {
        if (!(keep || []).includes(name)) {
          c.cell.parentElement.remove();
          clocks.delete(name);
        }
      });
    }
    /* 動いている工程を全部止める(中止・エラー・完了) */
    function stopAll() {
      clocks.forEach(function (c, name) {
        if (c.since !== null) mark(name, 'end');
      });
    }
    function msOf(name) {
      var c = clocks.get(name);
      return c ? c.sum : 0;
    }
    return { mark: mark, reset: reset, stopAll: stopAll, render: render, msOf: msOf };
  }

  /* 波形: 先に山の列(peaks)を作り、描く時は画面の幅に合わせて並べる。分析範囲を明るく、外を暗くする */
  var WAVE_COLUMNS = 1024;
  async function peaksOf(audio, isCancelled, onProgress) {
    var channels = [];
    for (var c = 0; c < audio.numberOfChannels; c++) channels.push(audio.getChannelData(c));
    var peaks = new Float32Array(WAVE_COLUMNS * 2);
    for (var col = 0; col < WAVE_COLUMNS; col++) {
      var r = C.columnRangeOf(col, WAVE_COLUMNS, audio.length);
      var p = C.peakOf(channels, r.start, r.end);
      peaks[col * 2] = p.min;
      peaks[col * 2 + 1] = p.max;
      if (col % 64 === 63) {
        onProgress((col + 1) / WAVE_COLUMNS);
        await new Promise(function (ok) {
          setTimeout(ok, 0);
        });
        if (isCancelled()) return null;
      }
    }
    return peaks;
  }
  function drawWave(canvas, peaks, rangeFraction) {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.max(1, Math.round(canvas.clientWidth * dpr)),
      h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    if (!peaks) return;
    var style = getComputedStyle(canvas);
    var inside = style.getPropertyValue('--wave').trim() || '#5cc4b6';
    var outside = style.getPropertyValue('--wave-off').trim() || '#7a7d8a';
    var limit = rangeFraction >= 1 ? w : Math.round(w * rangeFraction);
    for (var x = 0; x < w; x++) {
      var col = Math.min(WAVE_COLUMNS - 1, Math.floor((x / w) * WAVE_COLUMNS));
      var min = peaks[col * 2],
        max = peaks[col * 2 + 1];
      ctx.fillStyle = x < limit ? inside : outside;
      ctx.fillRect(x, (h * (1 - max)) / 2, 1, Math.max(1, (h * (max - min)) / 2));
    }
    if (limit < w) {
      ctx.fillStyle = inside;
      ctx.fillRect(limit, 0, Math.max(1, dpr), h);
    }
  }

  window.StemSplitterView = {
    createProgress: createProgress,
    createLogPanel: createLogPanel,
    createTimings: createTimings,
    peaksOf: peaksOf,
    drawWave: drawWave,
  };
})();
