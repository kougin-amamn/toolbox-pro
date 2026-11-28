/* 3D のビジュアライザーで共通の決まり(2026-11-24)。window.Music3D
   3D(ウォーターフォール)と 3D バーが使う。three.js の版、描く細かさの上限、光、柱の色(高さのヒート)をここで1つにする。
   柱の色: 柱の中の高さで決まる7色(藍・青・水色・緑・黄・橙・赤)。全部の柱で同じ高さに同じ色(2D のヒートと同じ考え方) */
(function (root) {
  'use strict';
  /* three.js の版。music-player.html の importmap も同じ URL(3D グリッドの部品が同じ物を読む) */
  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';
  const ADDONS_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/';
  const PIXEL_BUDGET = 1000000; // 描く画素の上限(約100万)。スマホで重くしすぎない
  const HEAT_STOPS = [
    [0.055, 0.075, 0.58],
    [0.035, 0.29, 0.98],
    [0.04, 0.78, 0.98],
    [0.12, 0.84, 0.44],
    [0.98, 0.88, 0.2],
    [1.0, 0.43, 0.065],
    [0.99, 0.065, 0.065],
  ];

  /* 枠の大きさから、画面の細かさ(devicePixelRatio)を決める。2倍まで、かつ画素の上限まで */
  function pixelRatioFor(width, height) {
    return Math.min(root.devicePixelRatio || 1, 2, Math.sqrt(PIXEL_BUDGET / (width * height)));
  }

  /* 光: 空と地面の色の光と、左上からの光 */
  function addLights(THREE, scene) {
    scene.add(new THREE.HemisphereLight(0x99bde8, 0x172133, 2.2));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(-10, 24, 14);
    scene.add(light);
  }

  /* 柱の材料(色は付けない)。シェーダーを組み立てられない時は、これに柱1本ずつ heatColor を付ける */
  function plainMaterial(THREE) {
    return new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.38, metalness: 0.13 });
  }

  /* 柱の中の高さで色を決める材料。箱は高さ1・中心が原点の形で、柱ごとに縦に伸ばす(InstancedMesh の縦の倍率 = 高さ)。
     maxHeight の高さで赤になる */
  function heatMaterial(THREE, maxHeight) {
    const material = plainMaterial(THREE);
    const vec = (c) => 'vec3(' + c.join(', ') + ')';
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
            '  float x = clamp(y / ' + maxHeight.toFixed(1) + ', 0.0, 1.0);',
            '  vec3 ' + HEAT_STOPS.map((c, i) => 'c' + i + ' = ' + vec(c)).join(', ') + ';',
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
    return material;
  }

  /* 高さ → 色(シェーダーと同じ7色)を target(THREE.Color)に入れて返す。柱1本を1色で塗る時に使う */
  function heatColor(THREE, height, maxHeight, target) {
    const segment = Math.min(5.9999, Math.max(0, Math.min(1, height / maxHeight)) * 6),
      i = Math.floor(segment);
    const t = segment - i,
      f = t * t * (3 - 2 * t),
      a = HEAT_STOPS[i],
      b = HEAT_STOPS[i + 1];
    return target.setRGB(
      a[0] + (b[0] - a[0]) * f,
      a[1] + (b[1] - a[1]) * f,
      a[2] + (b[2] - a[2]) * f,
      THREE.SRGBColorSpace,
    );
  }

  /* ドラッグで視点を回す部品(OrbitControls)を読む。読めない時は null(最初の視点のまま描く) */
  function loadOrbit(name) {
    return import(ADDONS_URL + 'controls/OrbitControls.js')
      .then((m) => m.OrbitControls)
      .catch((e) => {
        console.warn(name + ': ドラッグで回す部品を読めないので、最初の視点のままにします', e);
        return null;
      });
  }

  /* 3D の全部で同じ回し方(2026-11-28、R-33): ずらし(パン)は無し、真横より下には回さない、
     拡大・縮小は正射影で 0.65〜2.8 倍・透視で距離 0.55〜1.6 倍、離した時に少し滑る。
     触っている間と滑っている間だけ毎フレーム update し、止まってから2フレーム見て終える */
  function attachOrbit(OrbitControls, camera, element, target, render) {
    if (!OrbitControls) return null;
    const orbit = new OrbitControls(camera, element);
    orbit.enableDamping = true;
    orbit.enablePan = false;
    orbit.maxPolarAngle = Math.PI * 0.48;
    orbit.minZoom = 0.65;
    orbit.maxZoom = 2.8;
    orbit.target.set(...target);
    const distance = camera.position.distanceTo ? camera.position.distanceTo(orbit.target) : 0;
    if (distance) {
      orbit.minDistance = distance * 0.55;
      orbit.maxDistance = distance * 1.6;
    }
    orbit.update();
    let touching = 0,
      settling = false,
      quiet = 0;
    function settle() {
      const moved = orbit.update();
      if (touching || moved) quiet = 0;
      else quiet++;
      if (quiet <= 2) requestAnimationFrame(settle);
      else {
        quiet = 0;
        settling = false;
      }
    }
    orbit.addEventListener('change', render);
    orbit.addEventListener('start', () => {
      touching++;
      if (!settling) {
        settling = true;
        requestAnimationFrame(settle);
      }
    });
    orbit.addEventListener('end', () => {
      touching = Math.max(0, touching - 1);
    });
    return orbit;
  }

  /* three.js を使わない 3D(波動水面)用: ドラッグで左右(yaw)と上下(pitch)の角度を変える。
     onChange(yaw, pitch) を呼ぶ。pitch は minPitch〜maxPitch(ラジアン)に収める */
  function dragAngles(element, view, onChange) {
    let last = null;
    element.style.touchAction = 'none';
    element.addEventListener('pointerdown', (e) => {
      last = { x: e.clientX, y: e.clientY, id: e.pointerId };
      try {
        element.setPointerCapture(e.pointerId); // 枠の外へ出ても回し続ける
      } catch (err) {}
    });
    element.addEventListener('pointermove', (e) => {
      if (!last || e.pointerId !== last.id) return;
      const size = Math.max(1, Math.min(element.clientWidth, element.clientHeight));
      view.yaw += ((e.clientX - last.x) / size) * Math.PI;
      view.pitch = Math.min(
        view.maxPitch,
        Math.max(view.minPitch, view.pitch + ((e.clientY - last.y) / size) * Math.PI),
      );
      last.x = e.clientX;
      last.y = e.clientY;
      onChange(view.yaw, view.pitch);
    });
    const stop = (e) => {
      if (last && e.pointerId === last.id) last = null;
    };
    element.addEventListener('pointerup', stop);
    element.addEventListener('pointercancel', stop);
  }

  root.Music3D = Object.freeze({
    THREE_URL,
    ADDONS_URL,
    loadOrbit,
    attachOrbit,
    dragAngles,
    PIXEL_BUDGET,
    pixelRatioFor,
    addLights,
    plainMaterial,
    heatMaterial,
    heatColor,
  });
})(window);
