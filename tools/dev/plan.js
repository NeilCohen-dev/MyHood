/** Development only: a numbered plan of the map at the scale of an aerial photo, to compare the two side by side. `await import('/tools/dev/plan.js')`, then `plan(x, z, pixelsPerMetre)`. */
import { loadMap } from '/src/map/loadMap.ts';

const map = await loadMap(new AbortController().signal);
const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;z-index:99';
document.body.append(canvas);
const ROOF = { tiled: '#d98872', flat: '#f1efe8', metal: '#a9b3bb', eaves: '#e8c0a8', slate: '#6f7c88' };
const AREA = { parking: '#777', plaza: '#cdb7a0', lawn: '#8fc060', park: '#a9cf85', playground: '#c98a5a', island: '#9a8', pitch: '#4f9a63', dirt: '#c2a273', orchard: '#c9cf9a' };

window.plan = (cx, cz, k = 4.47) => {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const c = canvas.getContext('2d');
  c.fillStyle = '#d9d3b8';
  c.fillRect(0, 0, canvas.width, canvas.height);
  const at = ([x, z]) => [canvas.width / 2 + (x - cx) * k, canvas.height / 2 + (z - cz) * k];
  const trace = (ring) => { c.beginPath(); for (const p of ring) c.lineTo(...at(p)); };
  for (const a of map.areas) { trace(a.polygon); c.fillStyle = AREA[a.kind]; c.fill(); }
  c.lineCap = c.lineJoin = 'round';
  for (const r of map.roads) { trace(r.points); c.lineWidth = { main: 8.4, street: 7.4, lane: 5.2, service: 4, path: 2.2 }[r.kind] * k; c.strokeStyle = r.kind === 'path' ? '#c9a58f' : '#8b8b8b'; c.stroke(); }
  for (const { from, to, kind } of map.barriers) { trace([from, to]); c.lineWidth = 1.5; c.strokeStyle = kind === 'hedge' ? '#2c6b2c' : '#6b5a3a'; c.stroke(); }
  c.textAlign = 'center';
  map.buildings.forEach((b, i) => {
    trace([...b.footprint, b.footprint[0]]);
    c.fillStyle = ROOF[b.roof]; c.fill();
    c.lineWidth = b.style === 'block' ? 3 : 1; c.strokeStyle = '#222'; c.stroke();
    const n = b.footprint.length;
    const [x, y] = at([b.footprint.reduce((s, p) => s + p[0], 0) / n, b.footprint.reduce((s, p) => s + p[1], 0) / n]);
    c.fillStyle = '#000'; c.font = 'bold 12px Arial';
    c.fillText(`${i}`, x, y + (b.base ? 11 : -1)); c.font = '10px Arial';
    if (!b.base) c.fillText(`${b.floors}f`, x, y + 21);
  });
  c.fillStyle = '#1d5f2688';
  for (const t of map.trees) { const [x, y] = at(t.at); c.beginPath(); c.arc(x, y, t.height * 0.28 * k, 0, 7); c.fill(); }
  trace([...map.boundary, map.boundary[0]]); c.lineWidth = 4; c.strokeStyle = '#00f'; c.stroke();
  c.fillStyle = '#003'; c.font = 'bold 13px Arial';
  for (const r of map.roads) if (r.name) { const [x, y] = at(r.points[Math.floor(r.points.length / 2)]); c.fillText(r.name, x, y); }
};
