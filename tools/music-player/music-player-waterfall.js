/* 3D ウォーターフォール(2026-11-22。docs/design/music-player.md の 2.3「3D」、docs/waterfall-prototype-review.md の案 A)。
   ビジュアライザーの種類「3D」を選んだ時だけ three.js を読み込む。柱の高さは再生中の音(visualAnalyser)から取り、
   一定の速さで奥へ流す(拍の同期は無し)。描くのは再生中の各フレームと、視点を変えた時・大きさが変わった時だけ。 */
(function (root) {
  'use strict';
  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
  const BANDS = 24,
    ROWS = 24,
    WIDTH = 18,
    DEPTH = 18;
  const MIN_HZ = 40,
    MAX_HZ = 16000;
  const BASE_H = 0.1,
    SILENCE = 0.025,
    PIXEL_BUDGET = 1000000,
    MAX_H = 5; // 柱の最大の高さ。2026-11-22 に 8.4 → 5(低くした分カメラを寄せ、スマホで柱を大きく見せる)。色の目盛りもこの高さで赤
  const HISTORY = 2; // 秒。手前から奥まで流れる時間
  const SLOT = HISTORY / (ROWS - 1);
  const CAMERAS = [
    // 正方形に近い枠(縦横比 1.05)で、高さ 3.6 までの柱の範囲が枠の約97%に収まる距離(いちばん高い 5 でもほぼ枠の中)
    { name: '斜め', position: [19.9, 14.5, 22.9], target: [0, 0.5, 0] },
    { name: '正面', position: [0, 9.4, 30.7], target: [0, 0.5, 0] },
    { name: '真上', position: [0, 26.9, 0.01], target: [0, 4, 0] },
  ];

  let host = null,
    status = null;
  let THREE = null,
    loading = null,
    failed = '';
  let renderer = null,
    scene = null,
    camera = null,
    mesh = null,
    dummy = null;
  let cameraIndex = 0,
    lost = false,
    renders = 0,
    resizeObserver = null;
  let shaderFailed = false,
    activeBars = 0,
    debugTimer = 0,
    gpu = '',
    flatColor = null;
  const DEBUG = new URLSearchParams(root.location.search).has('debug');
  const values = new Float32Array(BANDS * ROWS); // 行0 が最新
  const times = new Float64Array(ROWS).fill(-1e6);
  const spectrum = new Float32Array(BANDS);
  const lowBins = new Uint16Array(BANDS),
    highBins = new Uint16Array(BANDS);
  let binsFor = '',
    frequency = null,
    lastSlot = -Infinity,
    lastTime = -1,
    lastTrack = null;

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
        .then((module) => {
          THREE = module;
          return build();
        })
        .catch((e) => {
          console.warn('3D を準備できませんでした', e);
          failed = failed || '3D を読み込めませんでした(通信を確かめてください)';
          say(failed);
          return false;
        });
    }
    return loading;
  }

  function build() {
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
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.className = 'waterfall-canvas';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    host.insertBefore(renderer.domElement, status);
    // 柱の色のシェーダーを組み立てられない端末では、普通の材料にして、柱1本ずつ高さの色を付ける
    // (2026-11-22。Android の実機で、土台と格子は出るのに柱が出なかった)
    renderer.debug.onShaderError = (gl, program, vertexShader, fragmentShader) => {
      console.warn(
        '3D: シェーダーを組み立てられませんでした',
        gl.getProgramInfoLog(program),
        gl.getShaderInfoLog(vertexShader),
        gl.getShaderInfoLog(fragmentShader),
      );
      useFlatColors();
    };
    try {
      const gl = renderer.getContext(),
        info = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    } catch (e) {
      gpu = '不明';
    }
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
    camera = new THREE.PerspectiveCamera(45, 1, 0.1, 300);
    scene.add(new THREE.HemisphereLight(0x99bde8, 0x172133, 2.2));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(-10, 24, 14);
    scene.add(light);

    const cube = new THREE.BoxGeometry(0.66, 1, 0.66); // 柱の間隔 0.78 に対して太め(2026-11-22 に 0.52 から。スマホで細く見えた)
    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.13,
    });
    // 柱の中の高さで色を決める(全部の柱で同じ目盛り)。藍・青・水色・緑・黄・橙・赤
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vBarHeight;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvBarHeight = max(0.0, (position.y + 0.5) * instanceMatrix[1][1]);',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'varying float vBarHeight;',
            'vec3 temperatureAtHeight(float y) {',
            '  float x = clamp(y / ' + MAX_H.toFixed(1) + ', 0.0, 1.0);',
            '  vec3 c0 = vec3(0.055, 0.075, 0.58), c1 = vec3(0.035, 0.29, 0.98), c2 = vec3(0.04, 0.78, 0.98),',
            '       c3 = vec3(0.12, 0.84, 0.44), c4 = vec3(0.98, 0.88, 0.20), c5 = vec3(1.0, 0.43, 0.065), c6 = vec3(0.99, 0.065, 0.065);',
            '  float segment = min(5.9999, x * 6.0);',
            '  float f = smoothstep(0.0, 1.0, fract(segment));',
            '  if (segment < 1.0) return mix(c0, c1, f);',
            '  if (segment < 2.0) return mix(c1, c2, f);',
            '  if (segment < 3.0) return mix(c2, c3, f);',
            '  if (segment < 4.0) return mix(c3, c4, f);',
            '  if (segment < 5.0) return mix(c4, c5, f);',
            '  return mix(c5, c6, f);',
            '}',
          ].join('\n'),
        )
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb *= temperatureAtHeight(vBarHeight);',
        );
    };
    mesh = new THREE.InstancedMesh(cube, material, BANDS * ROWS);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // three.js は、まとめた柱全体の大きさ(boundingSphere)を最初の描画で一度だけ計算して覚え、視界の外なら描かない。
    // 柱の高さと位置は毎回変わるので、この判定をさせない(2026-11-22。実機で柱がまったく出なかった原因)
    mesh.frustumCulled = false;
    scene.add(mesh);

    // 音が無い所でも見える、動かない土台
    dummy = new THREE.Object3D();
    const baseline = new THREE.InstancedMesh(
      cube,
      new THREE.MeshStandardMaterial({ color: 0x24415e, roughness: 0.65, metalness: 0.06 }),
      BANDS * ROWS,
    );
    for (let r = 0; r < ROWS; r++)
      for (let b = 0; b < BANDS; b++) {
        dummy.position.set(
          (b / (BANDS - 1) - 0.5) * WIDTH,
          BASE_H / 2,
          DEPTH / 2 - (r * DEPTH) / (ROWS - 1),
        );
        dummy.scale.set(1, BASE_H, 1);
        dummy.updateMatrix();
        baseline.setMatrixAt(r * BANDS + b, dummy.matrix);
      }
    baseline.instanceMatrix.needsUpdate = true;
    scene.add(baseline);
    const grid = new THREE.GridHelper(20, 10, 0x2a4968, 0x1c2a3d); // 柱の範囲(18)より少しだけ広く
    grid.position.y = -0.05;
    scene.add(grid);

    setCamera(cameraIndex);
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();
    say('');
    return true;
  }

  // 高さ → 色(シェーダーと同じ7色)。シェーダーが使えない時の、柱1本ずつの色
  const STOPS = [
    [0.055, 0.075, 0.58],
    [0.035, 0.29, 0.98],
    [0.04, 0.78, 0.98],
    [0.12, 0.84, 0.44],
    [0.98, 0.88, 0.2],
    [1.0, 0.43, 0.065],
    [0.99, 0.065, 0.065],
  ];
  function colorAt(height) {
    const segment = Math.min(5.9999, Math.max(0, Math.min(1, height / MAX_H)) * 6),
      i = Math.floor(segment);
    const t = segment - i,
      f = t * t * (3 - 2 * t),
      a = STOPS[i],
      b = STOPS[i + 1];
    return flatColor.setRGB(
      a[0] + (b[0] - a[0]) * f,
      a[1] + (b[1] - a[1]) * f,
      a[2] + (b[2] - a[2]) * f,
      THREE.SRGBColorSpace,
    );
  }
  function useFlatColors() {
    if (shaderFailed) return;
    shaderFailed = true;
    flatColor = new THREE.Color();
    mesh.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.38,
      metalness: 0.13,
    });
  }

  // ?debug を付けて開いた時だけ、描いた回数などを出す(実機で原因を探すため)
  function showDebug(analyser) {
    if (!DEBUG || performance.now() - debugTimer < 500) return;
    debugTimer = performance.now();
    let loudest = 0;
    if (frequency)
      for (let i = 0; i < frequency.length; i++) loudest = Math.max(loudest, frequency[i]);
    say(
      '描画 ' +
        renders +
        ' 回・行 ' +
        root.MusicWaterfall.rows +
        '・柱 ' +
        activeBars +
        '・音 ' +
        loudest +
        '/255・' +
        (analyser ? analyser.context.state : '解析なし') +
        '・シェーダー ' +
        (shaderFailed ? '失敗→1本ずつの色' : 'OK') +
        '・GPU ' +
        gpu,
    );
  }

  function setCamera(index) {
    cameraIndex = index;
    if (!camera) return;
    camera.position.set(...CAMERAS[index].position);
    camera.lookAt(...CAMERAS[index].target);
  }

  function resize() {
    if (!renderer || !host) return;
    const width = renderer.domElement.clientWidth,
      height = renderer.domElement.clientHeight;
    if (!width || !height) return;
    // 描く細かさ: 画面の細かさに合わせ、最大 2 倍、かつ約 100 万画素まで(2026-11-22。一律 1.25 倍ではスマホで粗かった)
    renderer.setPixelRatio(
      Math.min(root.devicePixelRatio || 1, 2, Math.sqrt(PIXEL_BUDGET / (width * height))),
    );
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    draw();
  }

  // 40Hz〜16kHz を対数で24帯域に分ける
  function prepareBins(analyser) {
    const key = analyser.frequencyBinCount + '@' + analyser.context.sampleRate;
    if (key === binsFor) return;
    binsFor = key;
    frequency = new Uint8Array(analyser.frequencyBinCount);
    const hzPerBin = analyser.context.sampleRate / 2 / frequency.length;
    for (let b = 0; b < BANDS; b++) {
      const lo = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, b / BANDS);
      const hi = MIN_HZ * Math.pow(MAX_HZ / MIN_HZ, (b + 1) / BANDS);
      lowBins[b] = Math.min(frequency.length - 1, Math.floor(lo / hzPerBin));
      highBins[b] = Math.min(frequency.length, Math.max(lowBins[b] + 1, Math.ceil(hi / hzPerBin)));
    }
  }

  function reset() {
    values.fill(0);
    times.fill(-1e6);
    lastSlot = -Infinity;
  }

  // 今の時刻までの行を足す。こま落ちで飛んだ行も、今の音で埋める(最大24行)
  function capture(analyser, time) {
    const slot = Math.floor(time / SLOT);
    if (slot <= lastSlot) return;
    prepareBins(analyser);
    analyser.getByteFrequencyData(frequency);
    for (let b = 0; b < BANDS; b++) {
      let sum = 0;
      for (let k = lowBins[b]; k < highBins[b]; k++) sum += frequency[k];
      spectrum[b] = Math.min(1, Math.pow(sum / (highBins[b] - lowBins[b]) / 255, 1.45));
    }
    for (let i = Math.max(lastSlot + 1, slot - ROWS + 1); i <= slot; i++) {
      values.copyWithin(BANDS, 0, BANDS * (ROWS - 1));
      times.copyWithin(1, 0, ROWS - 1);
      values.set(spectrum, 0);
      times[0] = i * SLOT;
    }
    lastSlot = slot;
  }

  function draw() {
    if (!renderer || lost || !host || host.hidden) return;
    let index = 0,
      bars = 0;
    for (let row = 0; row < ROWS; row++) {
      const age = lastTime - times[row];
      const visible = age >= 0 && age <= HISTORY;
      // 見えない行は、遠くへ飛ばさず手前に置く(まだ行が無い時の age は約100万秒で、z が約900万になっていた)
      const z = visible ? DEPTH / 2 - (age / HISTORY) * DEPTH : DEPTH / 2;
      for (let band = 0; band < BANDS; band++) {
        const value = values[row * BANDS + band],
          active = visible && value > SILENCE;
        const h = active ? Math.max(BASE_H, value * MAX_H) : 0;
        dummy.position.set((band / (BANDS - 1) - 0.5) * WIDTH, h / 2, z);
        dummy.scale.set(active ? 1 : 0, h, active ? 1 : 0);
        dummy.updateMatrix();
        if (shaderFailed) mesh.setColorAt(index, colorAt(h));
        mesh.setMatrixAt(index++, dummy.matrix);
        if (active) bars++;
      }
    }
    activeBars = bars;
    mesh.instanceMatrix.needsUpdate = true;
    if (shaderFailed && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    renderer.render(scene, camera);
    renders++;
  }

  root.MusicWaterfall = {
    label: '3D',
    cameraNames: CAMERAS.map((c) => c.name),
    // 3D の表示を始める。読み込みが終わると、止まっている時も一度描く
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
    // 再生中のフレームごとに呼ぶ。曲が替わった・時刻が戻った・飛んだ時は空にする
    frame(analyser, time, track) {
      if (!renderer || !analyser) return;
      if (track !== lastTrack || time < lastTime - 0.05 || time > lastTime + HISTORY) reset();
      lastTrack = track;
      capture(analyser, time);
      lastTime = time;
      draw();
      showDebug(analyser);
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
    get shaderFailed() {
      return shaderFailed;
    },
    get activeBars() {
      return activeBars;
    },
    get rows() {
      return [...times].filter((t) => lastTime - t >= 0 && lastTime - t <= HISTORY).length;
    },
    dispose() {
      resizeObserver?.disconnect();
      renderer?.dispose();
    },
  };
  root.addEventListener('pagehide', () => root.MusicWaterfall.dispose());
})(window);
