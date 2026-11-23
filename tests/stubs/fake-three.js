/* three.js の代わり(試験用)。描かずに、描いた回数(window.__threeRenders)を数える。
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
  constructor() {
    if (window.__noWebGL) throw new Error('WebGL is not available');
    this.domElement = document.createElement('canvas');
    this.debug = {};
    window.__threeRenders = 0;
  }
  getContext() {
    return { RENDERER: 7937, getExtension: () => null, getParameter: () => 'Fake GPU' };
  }
  setPixelRatio() {}
  setClearColor() {}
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
  setRGB(r, g, b) {
    this.r = r;
    this.g = g;
    this.b = b;
    return this;
  }
}
