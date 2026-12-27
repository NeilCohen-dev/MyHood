import * as THREE from 'three';

export function canvasTexture(size: number, paint: (c: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Plastic roller-shutter slats. */
export const slatTexture = () => canvasTexture(128, (c) => {
  for (let y = 0; y < 128; y += 8) {
    const shade = c.createLinearGradient(0, y, 0, y + 8);
    shade.addColorStop(0, '#fff');
    shade.addColorStop(0.75, '#d8d8d8');
    shade.addColorStop(1, '#8a8a8a');
    c.fillStyle = shade;
    c.fillRect(0, y, 128, 8);
  }
});
