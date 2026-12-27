/** Development only: poses a person in front of a plain background. `await people.show([{...pose}, view], ...)`, up to 8 cells. */
import * as THREE from 'three';
import * as config from '/src/config/people.ts';
import { buildFigure } from '/src/render/figure.ts';
import { Person } from '/src/render/person.ts';
import { loadWeapons } from '/src/render/weaponModels.ts';
const started = performance.now();
const figures = {};
const figure = (name) => (figures[name] ??= buildFigure(name.startsWith('Z') ? config.ZOMBIE_OUTFITS[+name[1]] : config[name]));
figure('PLAYER_OUTFIT');
const built = Math.round(performance.now() - started);
const weapons = await loadWeapons();
const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
gl.domElement.style.cssText = 'position:fixed;inset:0;z-index:99';
gl.toneMapping = THREE.AgXToneMapping;
gl.toneMappingExposure = 1.3;
gl.shadowMap.enabled = true;
document.body.append(gl.domElement);
const base = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, crouch: 0, grounded: true, deadFor: 0 };
const VIEWS = { back: [0.9, 1.9, 3.1], front: [-0.8, 1.6, -3], side: [3.2, 1.2, 0], left: [-3.2, 1.2, 0], face: [-0.2, 1.68, -0.75], nape: [0.4, 1.8, 0.8] };
window.people = {
  built,
  show(...cells) {
    gl.setSize(innerWidth, innerHeight);
    gl.setScissorTest(true);
    const columns = Math.min(4, cells.length), rows = Math.ceil(cells.length / columns);
    let triangles = 0;
    cells.forEach(([pose, view = 'back', outfit = 'PLAYER_OUTFIT', seconds = 1], i) => {
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x8d99a5);
      const sun = new THREE.DirectionalLight(0xfff1dd, 4.5);
      sun.position.set(-2, 4, 2.5);
      sun.castShadow = true;
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x777777 }));
      floor.receiveShadow = true;
      scene.add(new THREE.HemisphereLight(0xdfeaff, 0x77706a, 1.8), sun, floor, new THREE.GridHelper(8, 16, 0x555555, 0x666666));
      const person = new Person(figure(outfit), { weapons });
      const p = { ...base, ...pose, hands: pose.hands && { state: 'ready', progress: 1, aim: 0, speed: 0, running: false, ...pose.hands } };
      for (let t = 0; t < seconds; t += 1 / 60) person.update(p, 1 / 60);
      if (pose.fire) { person.fire(pose.hands.weapon); person.update(p, 1 / 240); }
      scene.add(person.group);
      const w = innerWidth / columns, h = innerHeight / rows;
      const box = [(i % columns) * w, innerHeight - (Math.floor(i / columns) + 1) * h, w, h];
      gl.setViewport(...box);
      gl.setScissor(...box);
      const close = view === 'face' || view === 'nape';
      const camera = new THREE.PerspectiveCamera(close ? 30 : 38, w / h, 0.05, 50);
      camera.position.set(...VIEWS[view]);
      camera.lookAt(0, close ? 1.62 : 0.92, 0);
      gl.render(scene, camera);
      triangles = Math.max(triangles, gl.info.render.triangles);
    });
    return { built, triangles };
  },
};
