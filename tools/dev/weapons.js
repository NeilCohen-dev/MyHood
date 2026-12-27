/** Development only: shows every weapon from the side (barrel to the left) with a 10 cm grid; the red dot is the grip, the green one the muzzle. */
import * as THREE from 'three';
import { loadWeapons } from '/src/render/weaponModels.ts';
import { WEAPON_MODELS } from '/src/config/weaponModels.ts';
const all = await loadWeapons();
const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.domElement.style.cssText = 'position:fixed;inset:0;z-index:99';
document.body.append(gl.domElement);
window.weapons = { all, sizes: {}, show(id, view = 'side', half = 0.6, cx = 0, cy = 0.02, cell = [0, 0, 1, 1]) {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.position.set(-2, 3, 1);
  scene.background = new THREE.Color(0x9aa4ad);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 3), sun);
  for (const m of all[id]) scene.add(new THREE.Mesh(m.geometry, m.material));
  const box = new THREE.Box3().setFromObject(scene);
  const grid = new THREE.GridHelper(2, 20, 0x335577, 0x7b8790).rotateZ(Math.PI / 2);
  grid.position.x = 0.3;
  if (view === 'side') scene.add(grid);
  for (const [at, color] of [[[0, 0, 0], 'red'], [WEAPON_MODELS[id].muzzle, 'lime']]) {
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.006), new THREE.MeshBasicMaterial({ color, depthTest: false }));
    dot.position.set(...at); dot.renderOrder = 9; scene.add(dot);
  }
  const w = innerWidth * cell[2], h = innerHeight * cell[3];
  if (cell[2] === 1) gl.setSize(w, h);
  gl.setViewport(cell[0] * innerWidth, cell[1] * innerHeight, w, h);
  gl.setScissor(cell[0] * innerWidth, cell[1] * innerHeight, w, h);
  gl.setScissorTest(true);
  const cam = new THREE.OrthographicCamera(-half, half, half * h / w, -half * h / w, 0.01, 10);
  if (view === 'side') { cam.position.set(-3, cy, cx); cam.lookAt(0, cy, cx); }
  if (view === 'top') { cam.position.set(cx, 3, cy); cam.up.set(0, 0, -1); cam.lookAt(cx, 0, cy); }
  if (view === 'back') { cam.position.set(cx, cy, 3); cam.lookAt(cx, cy, 0); }
  gl.render(scene, cam);
  const r = (v) => v.toArray().map((n) => +n.toFixed(3));
  return { min: r(box.min), max: r(box.max), parts: all[id].map((m) => `${m.part}:${m.geometry.index.count / 3}`) };
},
/** Eight views at once: `list` holds the arguments of show. */
sheet(list) {
  gl.setSize(innerWidth, innerHeight);
  return JSON.stringify(list.map((a, i) => this.show(a[0], a[1] ?? 'side', a[2] ?? 0.6, a[3] ?? 0, a[4] ?? 0.02, [(i % 2) / 2, 0.75 - Math.floor(i / 2) / 4, 0.5, 0.25])));
} };
