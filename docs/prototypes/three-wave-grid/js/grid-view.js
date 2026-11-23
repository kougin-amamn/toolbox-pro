import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { Lut } from 'three/addons/math/Lut.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { FREQUENCY_BANDS, TIME_ROWS } from './spectrum.js';

const GRID_WIDTH = 18;
const GRID_DEPTH = 15;
const FLOOR_THRESHOLD = 0.055;
const COMPONENTS_PER_VERTEX = 3;
const COMPONENTS_PER_SEGMENT = 2 * COMPONENTS_PER_VERTEX;

// 弱い音の青から強い音の赤まで、七つの基準色を補間する。
const PALETTE = [
  [0.00, 0x2352d4], // 青
  [0.15, 0x319cf0], // 水色
  [0.30, 0x35d6cf], // 青緑
  [0.49, 0x52da7b], // 緑
  [0.67, 0xf2dc55], // 黄
  [0.84, 0xff943f], // 橙
  [1.00, 0xff4359]  // 赤
];

export function createGridView(stage) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#060e26');

  const camera = new THREE.OrthographicCamera(-10.5, 10.5, 6, -6, 0.1, 100);
  camera.position.set(6, 9.8, 19);

  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.enablePan = false;
  orbit.maxPolarAngle = Math.PI * 0.48;
  orbit.minZoom = 0.65;
  orbit.maxZoom = 2.8;
  orbit.update();

  const composer = new EffectComposer(renderer);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.43, 0.25, 0.25);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const vertices = new Float32Array(TIME_ROWS * FREQUENCY_BANDS * COMPONENTS_PER_VERTEX);
  const vertexColors = new Float32Array(vertices.length);
  const horizontalEdges = TIME_ROWS * (FREQUENCY_BANDS - 1);
  const depthEdges = (TIME_ROWS - 1) * FREQUENCY_BANDS;
  const linePositions = new Float32Array((horizontalEdges + depthEdges) * COMPONENTS_PER_SEGMENT);
  const lineColors = new Float32Array(linePositions.length);

  const geometry = new LineSegmentsGeometry();
  geometry.setPositions(linePositions);
  geometry.setColors(lineColors);
  geometry.instanceCount = 0;
  const positionBuffer = geometry.attributes.instanceStart.data;
  const colorBuffer = geometry.attributes.instanceColorStart.data;
  positionBuffer.setUsage(THREE.DynamicDrawUsage);
  colorBuffer.setUsage(THREE.DynamicDrawUsage);

  const material = new LineMaterial({ linewidth: 1, vertexColors: true, alphaToCoverage: true });
  const grid = new LineSegments2(geometry, material);
  grid.frustumCulled = false;
  grid.visible = false;
  scene.add(grid);

  const colors = new Lut('rainbow', 256);
  colors.addColorMap('wave-grid', PALETTE);
  colors.setColorMap('wave-grid', 256);

  // 初期化時に横・奥行きの座標を決め、再生中は高さと色を更新する。
  for (let row = 0; row < TIME_ROWS; row++) {
    for (let band = 0; band < FREQUENCY_BANDS; band++) {
      const offset = (row * FREQUENCY_BANDS + band) * COMPONENTS_PER_VERTEX;
      vertices[offset] = (band / (FREQUENCY_BANDS - 1) - 0.5) * GRID_WIDTH;
      vertices[offset + 2] = (row / (TIME_ROWS - 1) - 0.5) * GRID_DEPTH;
    }
  }

  let needsRender = true;

  function clear() {
    geometry.instanceCount = 0;
    grid.visible = false;
    needsRender = true;
  }

  function update(levels, firstRow, temperature) {
    const colorExponent = 2 ** (-temperature / 50);
    let segmentCount = 0;

    function appendEdge(from, to) {
      // 両端が無音に近い区間を省き、平らな底面が見えないようにする。
      if (Math.max(levels[from], levels[to]) <= FLOOR_THRESHOLD) return;
      const segmentOffset = segmentCount * COMPONENTS_PER_SEGMENT;
      const fromOffset = from * COMPONENTS_PER_VERTEX;
      const toOffset = to * COMPONENTS_PER_VERTEX;

      for (let axis = 0; axis < COMPONENTS_PER_VERTEX; axis++) {
        linePositions[segmentOffset + axis] = vertices[fromOffset + axis];
        linePositions[segmentOffset + COMPONENTS_PER_VERTEX + axis] = vertices[toOffset + axis];
        lineColors[segmentOffset + axis] = vertexColors[fromOffset + axis];
        lineColors[segmentOffset + COMPONENTS_PER_VERTEX + axis] = vertexColors[toOffset + axis];
      }
      segmentCount++;
    }

    for (let row = firstRow; row < TIME_ROWS; row++) {
      for (let band = 0; band < FREQUENCY_BANDS; band++) {
        const vertex = row * FREQUENCY_BANDS + band;
        const offset = vertex * COMPONENTS_PER_VERTEX;
        const level = levels[vertex];
        vertices[offset + 1] = 3.8 * level ** 1.6 - 0.6;
        colors.getColor(level ** colorExponent).toArray(vertexColors, offset);

        if (band > 0) appendEdge(vertex - 1, vertex);
        if (row > firstRow) appendEdge(vertex - FREQUENCY_BANDS, vertex);
      }
    }

    geometry.instanceCount = segmentCount;
    grid.visible = segmentCount > 0;
    if (grid.visible) {
      for (const buffer of [positionBuffer, colorBuffer]) {
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0, segmentCount * COMPONENTS_PER_SEGMENT);
        buffer.needsUpdate = true;
      }
    }
    needsRender = true;
  }

  function resize() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    const aspect = width / Math.max(height, 1);
    const halfHeight = Math.max(6, 10.6 / Math.max(aspect, 0.1));

    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    composer.setSize(width, height);
    needsRender = true;
  }

  new ResizeObserver(resize).observe(stage);

  function animate(onFrame) {
    renderer.setAnimationLoop((now) => {
      onFrame(now);
      if (orbit.update() || needsRender) {
        composer.render();
        needsRender = false;
      }
    });
  }

  return { animate, clear, update };
}
