/** Development only: shows the inside of an original car model, each mesh in its own colour. `await import('/tools/dev/interior.js')`, then `inside.look(x, y, z, yaw, pitch)`. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:20';
document.body.append(canvas);
const gl = new THREE.WebGLRenderer({ canvas, antialias: true });
gl.setSize(innerWidth, innerHeight, false);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb4c4);
scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(2, 5, 3);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.02, 50);
camera.rotation.order = 'YXZ';
const root = new THREE.Group();
scene.add(root);

window.inside = {
  scene, camera, root, meshes: [],
  async load(name, match) {
    root.clear();
    const { scene: model } = await new GLTFLoader().loadAsync(`/private/cars/${name}.glb`);
    model.updateMatrixWorld(true);
    this.meshes = [];
    model.traverse((o) => { if (o.isMesh && match.test(o.material.name)) this.meshes.push(o); });
    const list = this.meshes.map((o, i) => {
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      g.computeBoundingBox();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL((i * 0.381) % 1, 0.65, 0.35 + (i % 3) * 0.13), roughness: 0.7, side: 2 }));
      root.add(m);
      return m;
    });
    return list.map((m, i) => { const b = m.geometry.boundingBox; const f = (v) => v.toArray().map((n) => +n.toFixed(2)).join(','); return `${i} ${this.meshes[i].name.slice(-22)} ${this.meshes[i].material.name.slice(-12)} t${(m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3} [${f(b.min)}|${f(b.max)}]`; });
  },
  look(x, y, z, yaw, pitch, fov = 72) {
    camera.fov = fov; camera.updateProjectionMatrix();
    camera.position.set(x, y, z);
    camera.rotation.set(pitch, yaw, 0);
    gl.render(scene, camera);
  },
};
