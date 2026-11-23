/* 3D 波形グリッド(2026-11-24。docs/design/music-player.md の R-22、docs/wave-grid-review.md)。
   利用者の試作「3D 波形グリッド」を取り込んだ物。周波数(横)× 時間(奥)の格子を、音の強さで持ち上げた線で描き、発光させる。
   ビジュアライザーの種類「3D グリッド」を選んだ時だけ three.js と発光の部品を読む(three.js は 3D ウォーターフォールと同じ版)。
   試作から変えた所: 線は普通の LineSegments(試作の太線の部品は 1px なので要らない)、色は自前の7色の補間(Lut を使わない)、
   視点はドラッグで回せ(OrbitControls。試作と同じ)、加えて3つの視点のボタン、色温度のスライダーは無し、音は再生中の音の解析(visualAnalyser)を共用、
   時間は再生の時刻で数える(一時停止で止まり、戻すと空にする)。描くのは行が増えた時・視点・大きさが変わった時だけ */
(function (root) {
  'use strict';
  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
  /* 発光の部品。中で 'three' を読むので、music-player.html の importmap で THREE_URL と同じ物にしている */
  const ADDONS_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/';
  const BANDS = 48,
    ROWS = 49,
    WIDTH = 18,
    DEPTH = 15;
  const MIN_HZ = 45,
    MAX_HZ = 15000,
    MIN_DB = -92,
    MAX_DB = -20;
  const SLOT = 0.06; // 秒。1行の間隔(49行で約2.9秒)
  const FLOOR = 0.055; // 両端がこれ以下の線は描かない(平らな底を見せない)
  const SMOOTH = 0.85; // 近くの帯域・行の平均を混ぜる割合(ピークを15%残す)
  const PIXEL_BUDGET = 1000000;
  // 弱い音の青から強い音の赤まで、7つの色を補間する(試作と同じ)
  const PALETTE = [
    [0.0, 0x2352d4],
    [0.15, 0x319cf0],
    [0.3, 0x35d6cf],
    [0.49, 0x52da7b],
    [0.67, 0xf2dc55],
    [0.84, 0xff943f],
    [1.0, 0xff4359],
  ];
  const CAMERAS = [
    { name: '斜め', position: [6, 9.8, 19], target: [0, 0.4, 0] },
    { name: '正面', position: [0, 5.5, 22], target: [0, 0.4, 0] },
    { name: '真上', position: [0, 24, 0.01], target: [0, 0, 0] },
  ];

  let host = null,
    status = null,
    THREE = null,
    loading = null,
    failed = '';
  let renderer = null,
    scene = null,
    camera = null,
    composer = null,
    present = null,
    orbit = null,
    orbiting = 0,
    lines = null,
    positions = null,
    colors = null,
    palette = null;
  let cameraIndex = 0,
    lost = false,
    renders = 0,
    segments = 0,
    resizeObserver = null;
  const peaks = new Float32Array(ROWS * BANDS); // 行ごとの強さ(リングバッファ)
  const averages = new Float32Array(ROWS * BANDS); // 近くの帯域の平均
  const levels = new Float32Array(ROWS * BANDS); // 描く強さ(行0 が最も古い)
  const heights = new Float32Array(ROWS * BANDS);
  const prefix = new Float64Array(BANDS + 1);
  let latest = ROWS - 1,
    filled = 0,
    lastSlot = -Infinity,
    lastTime = -1,
    lastTrack = null;
  let spectrum = null,
    bands = null,
    bandsFor = '';

  function say(text) {
    if (!status) return;
    status.textContent = text;
    status.hidden = !text;
  }

  function load() {
    if (THREE || failed) return Promise.resolve(!!THREE);
    if (!loading) {
      say('3D を読み込んでいます…');
      loading = import(THREE_URL)
        .then(async (module) => {
          THREE = module;
          const [glow, controls] = await Promise.all([loadGlow(), loadOrbit()]);
          return build(glow, controls);
        })
        .catch((e) => {
          console.warn('3D グリッドを準備できませんでした', e);
          failed = failed || '3D を読み込めませんでした(通信を確かめてください)';
          say(failed);
          return false;
        });
    }
    return loading;
  }
  /* 発光の部品。読めない時は発光なしで描く */
  function loadGlow() {
    const file = (name) => import(ADDONS_URL + 'postprocessing/' + name + '.js');
    return Promise.all([
      file('EffectComposer'),
      file('RenderPass'),
      file('UnrealBloomPass'),
      file('OutputPass'),
    ])
      .then(([a, b, c, d]) => ({ ...a, ...b, ...c, ...d }))
      .catch((e) => {
        console.warn('3D グリッド: 発光の部品を読めないので、発光なしで描きます', e);
        return null;
      });
  }

  /* ドラッグで視点を回す部品。読めない時は視点のボタンだけ */
  function loadOrbit() {
    return import(ADDONS_URL + 'controls/OrbitControls.js')
      .then((m) => m.OrbitControls)
      .catch((e) => {
        console.warn('3D グリッド: ドラッグで回す部品を読めないので、視点のボタンだけにします', e);
        return null;
      });
  }

  function build(glow, OrbitControls) {
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch (e) {
      failed = 'この端末・ブラウザでは 3D 表示(WebGL)を使えません';
      say(failed);
      return false;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.className = 'waterfall-canvas';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    host.insertBefore(renderer.domElement, status);
    renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      lost = true;
      say('3D の描画が止まりました。戻るまで待つか、別の表示に切り替えてください');
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      lost = false;
      say('');
      draw();
    });

    scene = new THREE.Scene();
    // 背景は透明(2026-11-24)。3D ウォーターフォールと同じく、枠の色(テーマ)とぼかしたジャケットが透けて見える
    camera = new THREE.OrthographicCamera(-10.5, 10.5, 6, -6, 0.1, 100);

    // 横の線(帯域の間)と奥の線(行の間)。両端の座標と色を毎回詰めて入れ、使う本数だけ描く
    const maxSegments = ROWS * (BANDS - 1) + (ROWS - 1) * BANDS;
    positions = new Float32Array(maxSegments * 6);
    colors = new Float32Array(maxSegments * 6);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute(
      'color',
      new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setDrawRange(0, 0);
    lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true }));
    lines.frustumCulled = false; // 高さが毎回変わる(3D ウォーターフォールと同じ理由)
    scene.add(lines);
    palette = PALETTE.map(([at, hex]) => [at, new THREE.Color(hex)]);

    if (glow) {
      composer = new glow.EffectComposer(renderer);
      composer.addPass(new glow.RenderPass(scene, camera));
      composer.addPass(new glow.UnrealBloomPass(new THREE.Vector2(1, 1), 0.43, 0.25, 0.25));
      composer.addPass(new glow.OutputPass());
      composer.renderToScreen = false;
      present = createPresenter();
    }
    // テーマを変えた時に描き直す(明るいテーマでは発光しない)
    new MutationObserver(render).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    if (OrbitControls) {
      // 試作と同じ: ずらし(パン)は無し、真横より下には回さない、拡大は 0.65〜2.8 倍、止める時に少し滑る
      orbit = new OrbitControls(camera, renderer.domElement);
      orbit.enableDamping = true;
      orbit.enablePan = false;
      orbit.maxPolarAngle = Math.PI * 0.48;
      orbit.minZoom = 0.65;
      orbit.maxZoom = 2.8;
      orbit.addEventListener('change', render);
      // 触っている間と、離した後に滑っている間だけ、毎フレーム update する
      orbit.addEventListener('start', () => {
        orbiting++;
        if (!settling) {
          settling = true;
          requestAnimationFrame(settle);
        }
      });
      orbit.addEventListener('end', () => {
        orbiting = Math.max(0, orbiting - 1);
      });
    }
    setCamera(cameraIndex);
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();
    say('');
    return true;
  }

  // 触っている間と、離した後に滑っている間は update を続ける。止まってから2フレーム見て終える
  let quietFrames = 0,
    settling = false;
  function settle() {
    const moved = orbit && orbit.update();
    if (orbiting || moved) quietFrames = 0;
    else quietFrames++;
    if (quietFrames <= 2) requestAnimationFrame(settle);
    else {
      quietFrames = 0;
      settling = false;
    }
  }

  function setCamera(index) {
    cameraIndex = index;
    if (!camera) return;
    camera.position.set(...CAMERAS[index].position);
    camera.zoom = 1;
    camera.lookAt(...CAMERAS[index].target);
    camera.updateProjectionMatrix();
    if (orbit) {
      orbit.target.set(...CAMERAS[index].target);
      orbit.update();
    }
  }

  /* 線は作り直さず、今の格子を描くだけ(視点を動かした時) */
  /* 発光の結果を、透明な背景の上に出す。UnrealBloomPass は透明な背景に対応していない(背景が黒くなる)ので、
     最後に色の明るさを不透明度にする: 線は不透明、光のにじみは明るさの分だけ、何も無い所は透明。
     色は不透明度を掛けた形(premultiplied)で出すので、にじみは背景に足されるように見える */
  function createPresenter() {
    const material = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      vertexShader:
        'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: [
        'uniform sampler2D tDiffuse; varying vec2 vUv;',
        'void main() {',
        '  vec3 c = texture2D(tDiffuse, vUv).rgb;',
        '  gl_FragColor = vec4(c, clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0));',
        '}',
      ].join('\n'),
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const quadScene = new THREE.Scene();
    quadScene.add(quad);
    const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    return () => {
      material.uniforms.tDiffuse.value = composer.readBuffer.texture;
      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCamera);
    };
  }
  // 明るいテーマでは、白い地で光がにじむと線が見えにくいので、発光しない
  const isLightTheme = () => document.documentElement.dataset.theme === 'light';

  function render() {
    if (!renderer || lost || !host || host.hidden) return;
    if (composer && !isLightTheme()) {
      composer.render();
      present();
    } else renderer.render(scene, camera);
    renders++;
  }

  function resize() {
    if (!renderer || !host) return;
    const width = renderer.domElement.clientWidth,
      height = renderer.domElement.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(
      root.devicePixelRatio || 1,
      2,
      Math.sqrt(PIXEL_BUDGET / (width * height)),
    );
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    if (composer) {
      composer.setPixelRatio(ratio);
      composer.setSize(width, height);
    }
    // 格子(幅 18)が横に収まる高さ。正方形に近い枠でも、横長でも切れない
    const aspect = width / height,
      half = Math.max(6, 10.6 / Math.max(aspect, 0.1));
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.top = half;
    camera.bottom = -half;
    camera.updateProjectionMatrix();
    draw();
  }

  // 45Hz〜15kHz を対数で48帯域に分ける。狭い低音で FFT の点が入らない帯域は、いちばん近い点を使う
  function prepareBands(analyser) {
    const key = analyser.frequencyBinCount + '@' + analyser.context.sampleRate;
    if (key === bandsFor) return;
    bandsFor = key;
    spectrum = new Float32Array(analyser.frequencyBinCount);
    const hzPerBin = analyser.context.sampleRate / 2 / spectrum.length;
    const maxHz = Math.min(MAX_HZ, analyser.context.sampleRate / 2);
    const end = Math.min(spectrum.length, Math.floor(maxHz / hzPerBin) + 1);
    const first = Math.ceil(MIN_HZ / hzPerBin);
    const binAt = (step) => (MIN_HZ * Math.pow(maxHz / MIN_HZ, step / BANDS)) / hzPerBin;
    const edges = Array.from({ length: BANDS + 1 }, (_, i) =>
      i === BANDS ? end : Math.min(end, Math.ceil(binAt(i))),
    );
    bands = Array.from({ length: BANDS }, (_, b) => {
      if (edges[b] < edges[b + 1]) return [edges[b], edges[b + 1]];
      const nearest = Math.max(first, Math.min(end - 1, Math.round(binAt(b + 0.5))));
      return [nearest, nearest + 1];
    });
  }
  const average = (b, radius) => {
    const from = Math.max(0, b - radius),
      to = Math.min(BANDS, b + radius + 1);
    return (prefix[to] - prefix[from]) / (to - from);
  };

  function reset() {
    latest = ROWS - 1;
    filled = 0;
    lastSlot = -Infinity;
  }

  // 1行足す。帯域ごとに一番強い点を dB で 0〜1 にし、近くの帯域の平均も覚える
  function capture(analyser) {
    prepareBands(analyser);
    analyser.getFloatFrequencyData(spectrum);
    latest = (latest + 1) % ROWS;
    filled = Math.min(ROWS, filled + 1);
    const offset = latest * BANDS;
    for (let b = 0; b < BANDS; b++) {
      let peak = -Infinity;
      for (let k = bands[b][0]; k < bands[b][1]; k++) peak = Math.max(peak, spectrum[k]);
      const level = Math.min(1, Math.max(0, (peak - MIN_DB) / (MAX_DB - MIN_DB)));
      peaks[offset + b] = level;
      prefix[b + 1] = prefix[b] + level;
    }
    for (let b = 0; b < BANDS; b++) averages[offset + b] = (average(b, 1) + average(b, 3)) / 2;
  }

  // 古い順(奥)から並べ直し、前後の行の平均を混ぜる。返り値は最初の行(まだ埋まっていない行は描かない)
  function smooth() {
    const firstRow = ROWS - filled;
    for (let row = firstRow; row < ROWS; row++) {
      const at = (latest + row + 1) % ROWS;
      const older = row === firstRow ? at : (at + ROWS - 1) % ROWS;
      const newer = row === ROWS - 1 ? at : (at + 1) % ROWS;
      for (let b = 0; b < BANDS; b++) {
        const raw = peaks[at * BANDS + b];
        const mean =
          (3 * averages[at * BANDS + b] +
            averages[older * BANDS + b] +
            averages[newer * BANDS + b]) /
          5;
        levels[row * BANDS + b] = raw + SMOOTH * (mean - raw);
      }
    }
    return firstRow;
  }

  function colorInto(level, target, offset) {
    let i = 1;
    while (i < palette.length - 1 && level > palette[i][0]) i++;
    const [a, from] = palette[i - 1],
      [b, to] = palette[i];
    const t = Math.min(1, Math.max(0, (level - a) / (b - a)));
    target[offset] = from.r + (to.r - from.r) * t;
    target[offset + 1] = from.g + (to.g - from.g) * t;
    target[offset + 2] = from.b + (to.b - from.b) * t;
  }

  function draw() {
    if (!renderer || lost || !host || host.hidden) return;
    const firstRow = smooth();
    let count = 0;
    const xOf = (b) => (b / (BANDS - 1) - 0.5) * WIDTH,
      zOf = (row) => (row / (ROWS - 1) - 0.5) * DEPTH;
    for (let i = firstRow * BANDS; i < ROWS * BANDS; i++)
      heights[i] = 3.8 * Math.pow(levels[i], 1.6) - 0.6;
    const edge = (from, to, rowFrom, bandFrom, rowTo, bandTo) => {
      if (Math.max(levels[from], levels[to]) <= FLOOR) return;
      const o = count * 6;
      positions[o] = xOf(bandFrom);
      positions[o + 1] = heights[from];
      positions[o + 2] = zOf(rowFrom);
      positions[o + 3] = xOf(bandTo);
      positions[o + 4] = heights[to];
      positions[o + 5] = zOf(rowTo);
      colorInto(levels[from], colors, o);
      colorInto(levels[to], colors, o + 3);
      count++;
    };
    for (let row = firstRow; row < ROWS; row++)
      for (let b = 0; b < BANDS; b++) {
        const i = row * BANDS + b;
        if (b > 0) edge(i - 1, i, row, b - 1, row, b);
        if (row > firstRow) edge(i - BANDS, i, row - 1, b, row, b);
      }
    segments = count;
    const geometry = lines.geometry;
    geometry.setDrawRange(0, count * 2);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
    lines.visible = count > 0;
    render();
  }

  root.MusicWaveGrid = {
    label: '3D グリッド',
    cameraNames: CAMERAS.map((c) => c.name),
    show(element) {
      host = element;
      status = host.querySelector('.waterfall-status');
      host.hidden = false;
      if (failed) {
        say(failed);
        return Promise.resolve(false);
      }
      return load().then((ok) => {
        if (ok) resize();
        return ok;
      });
    },
    hide() {
      if (host) host.hidden = true;
    },
    // 再生中のフレームごとに呼ぶ。行が増えた時だけ描く。曲が替わった・時刻が戻った・飛んだ時は空にする
    frame(analyser, time, track) {
      if (!renderer || !analyser) return;
      if (track !== lastTrack || time < lastTime - 0.05 || time > lastTime + ROWS * SLOT) reset();
      lastTrack = track;
      lastTime = time;
      const slot = Math.floor(time / SLOT);
      if (slot <= lastSlot) return;
      lastSlot = slot;
      capture(analyser);
      draw();
    },
    message(text) {
      say(text);
    },
    nextCamera() {
      setCamera((cameraIndex + 1) % CAMERAS.length);
      draw();
      return CAMERAS[cameraIndex].name;
    },
    get cameraName() {
      return CAMERAS[cameraIndex].name;
    },
    get ready() {
      return !!renderer;
    },
    get renders() {
      return renders;
    },
    get rows() {
      return filled;
    },
    get segments() {
      return segments;
    },
    get glow() {
      return !!composer && !isLightTheme();
    },
    get orbit() {
      return !!orbit;
    },
    dispose() {
      resizeObserver?.disconnect();
      orbit?.dispose();
      renderer?.dispose();
    },
  };
  root.addEventListener('pagehide', () => root.MusicWaveGrid.dispose());
})(window);
