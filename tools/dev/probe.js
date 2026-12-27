/** Development only: draws the map from any viewpoint. In the console: `await import('/tools/dev/probe.js')`, then `probe.draw(x, z, yaw)`. */
import { loadMap } from '/src/map/loadMap.ts';
import { Renderer } from '/src/render/renderer.ts';

const { signal } = new AbortController();
const map = await loadMap(signal);
const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:9';
document.body.append(canvas);
const renderer = new Renderer(canvas);
await renderer.showMap(map, signal);
window.probe = {
  map,
  renderer,
  /** Set to { weapon: 'm16', aim: 0, state: 'ready', progress: 0, speed: 0, running: false } to hold something. */
  hands: undefined,
  /** Things on the ground, from a Simulation. */
  pickups: undefined,
  draw(x, z, yaw, pitch = 0, y = 0) {
    renderer.draw({ x, y, z, yaw, pitch, hands: this.hands, pickups: this.pickups });
  },
  /** Average milliseconds per frame, waiting for the graphics card each time. */
  time(x, z, yaw, frames = 40) {
    const gl = canvas.getContext('webgl2');
    const pixel = new Uint8Array(4);
    this.draw(x, z, yaw);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const start = performance.now();
    for (let i = 0; i < frames; i++) {
      this.draw(x, z, yaw + i * 0.001);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    }
    return { ms: (performance.now() - start) / frames, triangles: renderer.gl.info.render.triangles };
  },
};
