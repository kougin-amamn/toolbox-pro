/* three.js の代わり(試験用)。3D グリッドが読む発光の部品(examples/jsm の EffectComposer など)も、このファイルが代わりをする。
   描かずに、描いた回数(window.__threeRenders)を数える。
   window.__noWebGL を true にすると、WebGL が使えない端末のように WebGLRenderer が失敗する。
   window.__shaderError を true にすると、最初の描画で renderer.debug.onShaderError を呼ぶ(シェーダーを組み立てられない端末) */
class Vec {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.z = 0;
  }
  set(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
}
/* 作られた物の数(床が無い事を確かめる) */
const count = (name) => {
  window.__threeObjects = window.__threeObjects || {};
  window.__threeObjects[name] = (window.__threeObjects[name] || 0) + 1;
};
export const SRGBColorSpace = 'srgb';
export const DynamicDrawUsage = 35048;
export class Scene {
  constructor() {
    this.children = [];
  }
  add(o) {
    this.children.push(o);
  }
}
export class PerspectiveCamera {
  constructor() {
    this.position = new Vec();
    this.aspect = 1;
  }
  lookAt() {}
  updateProjectionMatrix() {}
}
export class WebGLRenderer {
  constructor(options) {
    if (window.__noWebGL) throw new Error('WebGL is not available');
    this.options = options || {};
    window.__renderers = (window.__renderers || []).concat([this]);
    this.domElement = document.createElement('canvas');
    this.debug = {};
    window.__threeRenders = 0;
  }
  getContext() {
    return { RENDERER: 7937, getExtension: () => null, getParameter: () => 'Fake GPU' };
  }
  setPixelRatio() {}
  setClearColor(color, alpha) {
    this.clearAlpha = alpha;
  }
  setRenderTarget() {}
  setSize(w, h) {
    this.size = [w, h];
  }
  render() {
    if (window.__shaderError && !this.shaderErrorSent && this.debug.onShaderError) {
      this.shaderErrorSent = true;
      const log = () => 'fake shader error';
      this.debug.onShaderError({ getProgramInfoLog: log, getShaderInfoLog: log }, {}, {}, {});
    }
    window.__threeRenders++;
  }
  dispose() {}
}
export class HemisphereLight {}
export class DirectionalLight {
  constructor() {
    this.position = new Vec();
  }
}
export class BoxGeometry {}
export class MeshStandardMaterial {}
export class InstancedMesh {
  constructor() {
    count('instanced');
    this.instanceMatrix = { setUsage() {}, needsUpdate: false };
  }
  setMatrixAt() {}
  setColorAt() {
    this.instanceColor = this.instanceColor || { needsUpdate: false };
  }
}
export class Object3D {
  constructor() {
    this.position = new Vec();
    this.scale = new Vec();
    this.matrix = {};
  }
  updateMatrix() {
    window.__farthestBar = Math.max(
      window.__farthestBar || 0,
      Math.abs(this.position.x),
      Math.abs(this.position.z),
    );
  }
}
export class GridHelper {
  constructor() {
    count('grid');
    this.position = new Vec();
  }
}
export class Color {
  constructor(hex) {
    if (hex != null)
      this.setRGB(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
  }
  setRGB(r, g, b) {
    this.r = r;
    this.g = g;
    this.b = b;
    return this;
  }
}

/* 3D グリッド(music-player-wave-grid.js)が使う物。描いた線の本数を window.__gridSegments に残す */
export const ACESFilmicToneMapping = 4;
export class Vector2 {
  constructor(x, y) {
    this.x = x;
    this.y = y;
  }
}
export class OrthographicCamera {
  constructor() {
    this.position = new Vec();
    this.zoom = 1;
  }
  lookAt() {}
  updateProjectionMatrix() {}
}
export class BufferAttribute {
  constructor(array, size) {
    this.array = array;
    this.itemSize = size;
    this.needsUpdate = false;
  }
  setUsage() {
    return this;
  }
}
export class BufferGeometry {
  constructor() {
    this.attributes = {};
    this.drawRange = { start: 0, count: 0 };
  }
  setAttribute(name, attribute) {
    this.attributes[name] = attribute;
    return this;
  }
  setDrawRange(start, count) {
    this.drawRange = { start, count };
    window.__gridSegments = count / 2;
  }
}
export class LineBasicMaterial {}
export class LineSegments {
  constructor(geometry) {
    count('lines');
    this.geometry = geometry;
    this.visible = true;
  }
}
/* 発光の部品(examples/jsm/postprocessing) */
export class EffectComposer {
  constructor(renderer) {
    this.renderer = renderer;
    this.passes = [];
    this.renderToScreen = true;
    this.readBuffer = { texture: {} };
    window.__glowComposer = true;
  }
  addPass(pass) {
    this.passes.push(pass);
  }
  setPixelRatio() {}
  setSize() {}
  render() {
    window.__composerRenders = (window.__composerRenders || 0) + 1;
  }
}
export class RenderPass {}
export class UnrealBloomPass {}
export class OutputPass {}
/* ドラッグで回す部品(examples/jsm/controls/OrbitControls.js)。window.__orbit.emit('change') で動かしたことにする */
export class OrbitControls {
  constructor(camera, element) {
    this.camera = camera;
    this.element = element;
    this.target = new Vec();
    this.listeners = {};
    window.__orbit = this; // 最後に作られた物
    if (element) element.__orbit = this; // 描く場所ごと(3D はどれも回せる)
  }
  addEventListener(name, fn) {
    (this.listeners[name] = this.listeners[name] || []).push(fn);
  }
  emit(name) {
    for (const fn of this.listeners[name] || []) fn();
  }
  update() {
    return false;
  }
  dispose() {}
}
export class ShaderMaterial {
  constructor(options) {
    this.uniforms = options.uniforms;
  }
}
export class PlaneGeometry {}
export class Mesh {
  constructor(geometry, material) {
    this.geometry = geometry;
    this.material = material;
  }
}
