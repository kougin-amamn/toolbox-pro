/* 2D のビジュアライザー。window.MusicVisualizer
   再生中の音の解析(AnalyserNode)から、柱・ミラー・塗り潰し・円・波形の形で描く。
   種類と配色の決まりは docs/design/music-player.md の 2.5 と R-15〜R-24 */
(function (root) {
  'use strict';

  /* ---- 種類と配色 ---- */

  // 種類は名前で区別する(並びを変えても描き方がずれないように)。labels と kinds は同じ並び。
  // 上下対称の3つ(2026-11-24)と、中が空の折れ線形式・ミラー折れ線(2026-11-24)は無くした
  const kinds = [
    'segments',
    'bars',
    'mirror',
    'area',
    'areaMirror',
    'ringSegments',
    'ring',
    'ringLine',
    'wave',
  ];
  const labels = [
    'バー形式',
    '棒形式',
    'ミラーバー',
    '塗り潰し折れ線',
    'ミラー塗り潰し',
    '円形バー',
    '円形棒',
    '円形折れ線',
    '波形',
  ];
  // 0 はヒート(値や高さで青 → 赤)、1 から先は1色
  const paletteNames = [
    'ヒート',
    'サクラ',
    'コーラル',
    'アンバー',
    'セージ',
    'アクア',
    'ラベンダー',
    'ブルー',
  ];
  const paletteColors = [
    '',
    '#e34e91',
    '#ec7256',
    '#e6a42d',
    '#55b66b',
    '#37b7c6',
    '#9571d6',
    '#5687d8',
  ];
  const HEAT_STOPS = [
    [0, '#0000ff'],
    [0.25, '#00ffff'],
    [0.5, '#00ff00'],
    [0.75, '#ffff00'],
    [1, '#ff0000'],
  ];
  // 周波数の本数。柱も線も円も同じ(2026-11-24、R-24。それまでは柱35本)
  const COUNT = 24;
  const LINE_WIDTH = 2.5; // 線の太さ(CSS の px)。波形と円形折れ線で使う
  const FILL_ALPHA = 0.6; // 塗り潰しの濃さ(R-18)。2026-11-25 に頂上の線をやめ、35% → 60%

  /* ---- 色の部品 ---- */

  const heatColor = (t) => 'hsl(' + (240 - 240 * Math.max(0, Math.min(1, t))) + ' 100% 50%)';
  /* 値 v の色。ヒートは値で、1色の配色は値によらず同じ色 */
  const colorOf = (v, palette) =>
    palette === 0
      ? heatColor(v)
      : paletteColors[Math.max(1, Math.min(paletteColors.length - 1, palette))];
  /* (x0, y0) から (x1, y1) へのヒートのグラデーション */
  function heatLinear(ctx, x0, y0, x1, y1) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [at, c] of HEAT_STOPS) g.addColorStop(at, c);
    return g;
  }
  /* 中心からの距離のヒート(円の形) */
  function heatRadial(ctx, cx, cy, from, to) {
    const g = ctx.createRadialGradient(cx, cy, from, cx, cy, to);
    for (const [at, c] of HEAT_STOPS) g.addColorStop(at, c);
    return g;
  }

  /* ---- 描く ---- */

  function render(canvas, analyser, mode, palette = 0) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2),
      w = Math.round(rect.width * dpr),
      h = Math.round(rect.height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    const kind = kinds[mode] || 'bars';
    const view = { ctx, w, h, dpr, palette };
    if (kind === 'wave') return drawWave(view, analyser);
    const values = spectrumOf(analyser);
    if (kind === 'ringLine') return drawRingLine(view, values);
    if (kind === 'ring' || kind === 'ringSegments')
      return drawRing(view, values, kind === 'ringSegments');
    if (kind === 'mirror') return drawMirror(view, values, 'bars');
    if (kind === 'areaMirror') return drawMirror(view, values, 'area');
    if (kind === 'area') {
      ctx.fillStyle = ctx.strokeStyle = heatLinear(ctx, 0, h, 0, 0);
      return drawShape(view, values, h * 0.92, -1, h * 0.8, 'area');
    }
    drawBars(view, values, kind === 'segments');
  }

  /* 周波数を COUNT 本の 0〜1 に(柱の高さの共通の基準 music-player-spectrum.js、R-27) */
  const spectrumOf = (analyser) => root.MusicSpectrum.levels(analyser, COUNT);

  /* 横に並ぶ i 本目の柱の左端と幅(柱の間を約12%空ける) */
  function columnOf(i, w, dpr) {
    const bw = w / COUNT;
    return { x: i * bw + Math.max(0.5 * dpr, bw * 0.06), width: Math.max(1, bw * 0.88) };
  }

  /* 波形: 今の音の形そのもの */
  function drawWave({ ctx, w, h, dpr, palette }, analyser) {
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);
    ctx.strokeStyle = palette === 0 ? heatLinear(ctx, 0, h, 0, 0) : colorOf(0.5, palette);
    ctx.lineWidth = LINE_WIDTH * dpr;
    ctx.beginPath();
    for (let x = 0; x < w; x++) {
      const y = h / 2 + ((data[Math.floor((x * data.length) / w)] - 128) / 128) * h * 0.43;
      x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
  }

  /* バー形式(区切った柱)・棒形式(柱)。下から上へ。ヒートは全部の柱で同じ高さに同じ色 */
  function drawBars({ ctx, h, w, dpr, palette }, values, segmented) {
    const extent = h * 0.9,
      base = h * 0.95;
    values.forEach((v, i) => {
      const top = base - v * extent,
        { x, width } = columnOf(i, w, dpr);
      if (segmented) {
        const step = Math.max(5 * dpr, h / 28),
          gap = Math.max(1 * dpr, step * 0.23);
        for (let y = base - step; y >= top; y -= step) {
          ctx.fillStyle = palette === 0 ? heatColor((base - y) / extent) : colorOf(v, palette);
          ctx.fillRect(x, y, width, step - gap);
        }
      } else {
        ctx.fillStyle =
          palette === 0 ? heatLinear(ctx, 0, base, 0, base - extent) : colorOf(v, palette);
        ctx.fillRect(x, top, width, Math.max(2 * dpr, base - top));
      }
    });
  }

  /* 円の形の大きさ: 中心・内側の円の半径・外へ伸ばせる長さ */
  function ringOf({ w, h }) {
    const size = Math.min(w, h);
    return { cx: w / 2, cy: h / 2, base: size * 0.23, extent: size * 0.22 };
  }

  /* 円形折れ線: 円の外へ伸びる閉じた折れ線(2026-11-24、R-21)。
     円形バー・円形棒と同じ半径(base)の中央の円も線で描き、折れ線はそこから外へ伸びる(2026-12-04、R-36)。
     円と折れ線の間は塗り潰しと同じ濃さ(FILL_ALPHA)で塗る。中央の円の中は空洞のまま(2026-12-04、R-37) */
  function drawRingLine(view, values) {
    const { ctx, dpr, palette } = view,
      { cx, cy, base, extent } = ringOf(view);
    const style =
      palette === 0 ? heatRadial(ctx, cx, cy, base, base + extent) : colorOf(0.5, palette);
    const line = new Path2D();
    values.forEach((v, i) => {
      const a = (i / COUNT) * Math.PI * 2 - Math.PI / 2,
        r = base + v * extent,
        x = cx + Math.cos(a) * r,
        y = cy + Math.sin(a) * r;
      i ? line.lineTo(x, y) : line.moveTo(x, y);
    });
    line.closePath();
    const circle = new Path2D();
    circle.arc(cx, cy, base, 0, Math.PI * 2);
    // 間を塗る: 折れ線の内側から、中央の円の内側を抜く(evenodd)
    const band = new Path2D(line);
    band.addPath(circle);
    ctx.save();
    ctx.fillStyle = style;
    ctx.globalAlpha *= FILL_ALPHA;
    ctx.fill(band, 'evenodd');
    ctx.restore();
    ctx.strokeStyle = style;
    ctx.lineWidth = LINE_WIDTH * dpr;
    ctx.lineJoin = 'round';
    ctx.stroke(circle);
    ctx.stroke(line);
  }

  /* 円形棒(扇形の柱)・円形バー(同心円で区切った扇形)。ヒートは中心からの距離で色が決まる */
  function drawRing(view, values, segmented) {
    const { ctx, dpr, palette } = view,
      { cx, cy, base, extent } = ringOf(view);
    const angleStep = (Math.PI * 2) / COUNT,
      angleGap = Math.min(angleStep * 0.12, 0.018);
    const sector = (inner, outer, start, end) => {
      ctx.beginPath();
      ctx.arc(cx, cy, outer, start, end);
      ctx.arc(cx, cy, inner, end, start, true);
      ctx.closePath();
      ctx.fill();
    };
    const radial = palette === 0 ? heatRadial(ctx, cx, cy, base, base + extent) : null;
    values.forEach((v, i) => {
      const a = i * angleStep - Math.PI / 2,
        start = a - angleStep / 2 + angleGap / 2,
        end = a + angleStep / 2 - angleGap / 2,
        outer = base + v * extent;
      if (!segmented) {
        if (outer <= base) return;
        ctx.fillStyle = radial || colorOf(v, palette);
        sector(base, outer, start, end);
        return;
      }
      const step = Math.max(6 * dpr, extent / 14),
        gap = Math.max(1.5 * dpr, step * 0.2);
      for (let r = base; r < outer; r += step) {
        const to = Math.min(outer, r + step - gap);
        if (to <= r) continue;
        ctx.fillStyle = palette === 0 ? heatColor((r - base) / extent) : colorOf(v, palette);
        sector(r, to, start, end);
      }
    });
  }

  /* 線(y0)から、柱(shape 'bars')か塗り潰し('area')を、dir(-1 は上、1 は下)の向きに v × extent の長さで描く。
     ヒートの色は呼ぶ側が fillStyle・strokeStyle に入れる。1色の配色は、柱は値ごと、塗り潰しは真ん中の色。
     塗り潰しは、折れ線と線(y0)の間を塗るだけ。頂上の線は重ねない(頂点が太く見えるため。2026-11-25、R-18) */
  function drawShape({ ctx, w, dpr, palette }, values, y0, dir, extent, shape) {
    if (shape === 'bars') {
      values.forEach((v, i) => {
        const length = v * extent;
        if (length < 1) return;
        const { x, width } = columnOf(i, w, dpr);
        if (palette !== 0) ctx.fillStyle = colorOf(v, palette);
        ctx.fillRect(x, dir < 0 ? y0 - length : y0, width, length);
      });
      return;
    }
    const bw = w / COUNT;
    if (palette !== 0) ctx.fillStyle = colorOf(0.5, palette);
    const trace = () =>
      values.forEach((v, i) => {
        const x = (i + 0.5) * bw,
          y = y0 + dir * v * extent;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
    ctx.beginPath();
    trace();
    ctx.lineTo((COUNT - 0.5) * bw, y0);
    ctx.lineTo(0.5 * bw, y0);
    ctx.closePath();
    ctx.save();
    ctx.globalAlpha *= FILL_ALPHA;
    ctx.fill();
    ctx.restore();
  }

  /* ミラーバー・ミラー塗り潰し(2026-11-22〜23、R-15・R-18)。線(上から6割)から上へ描き、
     線の下に7割の長さの映り込みを描いて、透明度60%から下へ消していく。ヒートは線からの距離で色が決まる */
  function drawMirror(view, values, shape) {
    const { ctx, w, h, dpr, palette } = view;
    const line = h * 0.6,
      extent = h * 0.55,
      reflect = 0.7;
    const heat = (from, to) => {
      ctx.fillStyle = ctx.strokeStyle = heatLinear(ctx, 0, from, 0, to);
    };
    // 映り込み: 先に描き、線の下だけを、上ほど4割・下ほど全部消す
    ctx.save();
    if (palette === 0) heat(line, line + extent * reflect);
    drawShape(view, values, line + 1 * dpr, 1, extent * reflect, shape);
    ctx.globalCompositeOperation = 'destination-out';
    const fade = ctx.createLinearGradient(0, line, 0, line + extent * reflect);
    fade.addColorStop(0, 'rgba(0,0,0,.4)');
    fade.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, line, w, h - line);
    ctx.restore();
    // 実体
    if (palette === 0) heat(line, line - extent);
    drawShape(view, values, line, -1, extent, shape);
    // 線
    ctx.fillStyle = 'rgba(128,128,128,.35)';
    ctx.fillRect(0, Math.round(line), w, Math.max(1, dpr));
  }

  root.MusicVisualizer = Object.freeze({
    labels,
    paletteNames,
    paletteColors,
    count: COUNT,
    render,
  });
})(window);
