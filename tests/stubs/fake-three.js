/* three.js の代わり(試験用)。描かずに、描いた回数(window.__threeRenders)を数える。
   window.__noWebGL を true にすると、WebGL が使えない端末のように WebGLRenderer が失敗する */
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
    window.__threeRenders = 0;
  }
  setPixelRatio() {}
  setClearColor() {}
  setSize(w, h) {
    this.size = [w, h];
  }
  render() {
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
    this.instanceMatrix = { setUsage() {}, needsUpdate: false };
  }
  setMatrixAt() {}
}
export class Object3D {
  constructor() {
    this.position = new Vec();
    this.scale = new Vec();
    this.matrix = {};
  }
  updateMatrix() {}
}
export class GridHelper {
  constructor() {
    this.position = new Vec();
  }
}
