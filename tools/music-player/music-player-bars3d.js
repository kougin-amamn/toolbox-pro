/* 3D バー(2026-11-24。docs/design/music-player.md の R-25)。window.MusicBars3D
   利用者の試作「3D オーディオバー」を元にした物。左が低音・右が高音の柱を1列に並べ、今の音の強さで伸ばす。
   試作から変えた所(既存の決まりに合わせた): 本数は 2D と同じ24本、色は柱の中の高さのヒート(3D と同じ7色)、
   背景は透明、光と描く細かさは 3D と同じ(music-player-3d-common.js)、音は再生中の音の解析(visualAnalyser)を共用、
   視点は 斜め・正面・真上 の切り替え。描くのは再生中の各フレームと、視点・大きさが変わった時だけ */
(function (root) {
  'use strict';
  const { THREE_URL } = root.Music3D;
  const COUNT = 24; // 2D と同じ本数(R-24)
  const SPACING = 2; // 柱の間隔。試作(48本・間隔1)と同じ幅に並べる
  const MAX_H = 8; // 柱の最大の高さ。色の目盛りもこの高さで赤
  const MIN_HZ = 45,
    MAX_HZ = 15000;
  const CAMERAS = [
    { name: '斜め', position: [13, 13, 41], target: [0, 3.2, 0] },
    { name: '正面', position: [0, 4, 41], target: [0, 3.2, 0] },
    { name: '真上', position: [0, 45, 0.01], target: [0, 0, 0] },
  ];

  let host = null,
    status = null,
    THREE = null,
    loading = null,
    failed = '';
  let renderer = null,
    scene = null,
    camera = null,
    mesh = null,
    dummy = null,
    flatColor = null,
    shaderFailed = false,
    lost = false,
    resizeObserver = null;
  let cameraIndex = 0,
    renders = 0,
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
        .then((module) => {
          THREE = module;
          return build();
        })
        .catch((e) => {
          console.warn('3D バーを準備できませんでした', e);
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
    // 高さの色のシェーダーを組み立てられない端末では、柱1本ずつ1色で塗る(3D と同じ)
    renderer.debug.onShaderError = () => {
      if (shaderFailed) return;
      shaderFailed = true;
      flatColor = new THREE.Color();
      mesh.material = root.Music3D.plainMaterial(THREE);
    };
    renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      lost = true;
      say('3D の描画が止まりました。戻るまで待つか、別の表示に切り替えてください');
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      lost = false;
      say('');
      render();
    });

    scene = new THREE.Scene(); // 背景は透明(枠の色とぼかしたジャケットが透ける)
    camera = new THREE.OrthographicCamera(-26, 26, 10, -10, 0.1, 150);
    root.Music3D.addLights(THREE, scene);
    // 24本で形と材料を共有し、柱ごとの高さだけを変える。箱は高さ1・中心が原点(色のシェーダーの決まり)
    mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.76 * SPACING, 1, 1.4 * SPACING),
      root.Music3D.heatMaterial(THREE, MAX_H),
      COUNT,
    );
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; // 高さが毎回変わる(3D と同じ理由)
    mesh.visible = false;
    scene.add(mesh);
    dummy = new THREE.Object3D();

    setCamera(cameraIndex);
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();
    say('');
    return true;
  }

  function setCamera(index) {
    cameraIndex = index;
    if (!camera) return;
    camera.position.set(...CAMERAS[index].position);
    camera.lookAt(...CAMERAS[index].target);
  }

  /* 正射影の大きさ: 柱の並び(幅 約48)が横に収まるように(試作と同じ) */
  function resize() {
    if (!renderer || !host) return;
    const width = renderer.domElement.clientWidth,
      height = renderer.domElement.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(root.Music3D.pixelRatioFor(width, height));
    renderer.setSize(width, height, false);
    const aspect = width / height,
      half = Math.max(6.8, 25.5 / aspect);
    camera.left = -aspect * half;
    camera.right = aspect * half;
    camera.top = half;
    camera.bottom = -half;
    camera.updateProjectionMatrix();
    render();
  }

  function render() {
    if (!renderer || lost || !host || host.hidden) return;
    renderer.render(scene, camera);
    renders++;
  }

  // 45Hz〜15kHz を対数で24本に分ける。狭い低音で FFT の点が入らない柱は、いちばん近い点を使う(3D グリッドと同じ)
  function prepareBands(analyser) {
    const key = analyser.frequencyBinCount + '@' + analyser.context.sampleRate;
    if (key === bandsFor) return;
    bandsFor = key;
    spectrum = new Uint8Array(analyser.frequencyBinCount);
    const hzPerBin = analyser.context.sampleRate / 2 / spectrum.length;
    const maxHz = Math.min(MAX_HZ, analyser.context.sampleRate / 2);
    const binAt = (step) => (MIN_HZ * Math.pow(maxHz / MIN_HZ, step / COUNT)) / hzPerBin;
    bands = Array.from({ length: COUNT }, (_, i) => {
      const first = Math.min(spectrum.length - 1, Math.ceil(binAt(i)));
      const end = Math.min(spectrum.length, Math.ceil(binAt(i + 1)));
      if (first < end) return [first, end];
      const nearest = Math.min(spectrum.length - 1, Math.round(binAt(i + 0.5)));
      return [nearest, nearest + 1];
    });
  }

  /* 柱の高さを今の音にする。音が無い時は柱を隠す */
  function update(analyser) {
    prepareBands(analyser);
    analyser.getByteFrequencyData(spectrum);
    let signal = false;
    for (let i = 0; i < COUNT; i++) {
      let peak = 0;
      for (let k = bands[i][0]; k < bands[i][1]; k++) peak = Math.max(peak, spectrum[k]);
      signal ||= peak > 0;
      const height = Math.max(0.001, (MAX_H * peak) / 255);
      dummy.position.set((i - (COUNT - 1) / 2) * SPACING, height / 2, 0);
      dummy.scale.set(1, height, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (shaderFailed) mesh.setColorAt(i, root.Music3D.heatColor(THREE, height, MAX_H, flatColor));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (shaderFailed && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.visible = signal;
  }

  root.MusicBars3D = {
    label: '3D バー',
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
    // 再生中のフレームごとに呼ぶ。曲が替わった時は、前の曲の柱を消してから描く
    frame(analyser, time, track) {
      if (!renderer || !analyser) return;
      if (track !== lastTrack) {
        lastTrack = track;
        mesh.visible = false;
      }
      update(analyser);
      render();
    },
    message(text) {
      say(text);
    },
    nextCamera() {
      setCamera((cameraIndex + 1) % CAMERAS.length);
      render();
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
    get count() {
      return COUNT;
    },
    get visibleBars() {
      return mesh && mesh.visible ? COUNT : 0;
    },
    get shaderFailed() {
      return shaderFailed;
    },
    dispose() {
      resizeObserver?.disconnect();
      renderer?.dispose();
    },
  };
  root.addEventListener('pagehide', () => root.MusicBars3D.dispose());
})(window);
