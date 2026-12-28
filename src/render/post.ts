import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { VIEW } from '../config/gameConfig.ts';
import { NIGHT } from '../config/times.ts';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const DEPTH = `
  uniform sampler2D tDepth; uniform mat4 uUnproject; uniform vec2 uPixel; varying vec2 vUv;
  vec3 seen(vec2 uv) { vec4 p = uUnproject * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }`;

/** Darkens corners and gaps from the depth of the picture alone, so nothing has to be drawn twice. */
const OCCLUSION = `${DEPTH}
  uniform float uReach;
  void main() {
    // The weapon in hand is squeezed into the front of the depth range (viewModel.ts), where distances mean nothing.
    if (texture2D(tDepth, vUv).r < 0.02) { gl_FragColor = vec4(1.0); return; }
    vec3 at = seen(vUv);
    if (-at.z > 90.0) { gl_FragColor = vec4(1.0); return; }
    // The side with the smaller step stays on the same surface at an edge.
    vec3 r = seen(vUv + vec2(uPixel.x * 2.0, 0.0)) - at, l = at - seen(vUv - vec2(uPixel.x * 2.0, 0.0));
    vec3 u = seen(vUv + vec2(0.0, uPixel.y * 2.0)) - at, d = at - seen(vUv - vec2(0.0, uPixel.y * 2.0));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    float radius = clamp(uReach / -at.z, 4.0 * uPixel.y, 0.3);
    float spin = 6.2832 * fract(52.9829 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711, 0.00584))));
    float dark = 0.0;
    for (int i = 0; i < 9; i++) {
      float k = (float(i) + 0.5) / 9.0;
      float a = spin + float(i) * 2.39996;
      vec2 uv = vUv + vec2(cos(a) * uPixel.x / uPixel.y, sin(a)) * radius * k;
      if (uv != clamp(uv, 0.0, 1.0)) continue; // nothing is known past the edge of the picture
      vec3 v = seen(uv) - at;
      float far = length(v);
      dark += max(0.0, dot(v / max(far, 1e-4), n) - 0.09 - 0.0015 * -at.z) * (1.0 - smoothstep(0.5, 1.7, far));
    }
    float light = clamp(1.0 - dark * 2.1 / 9.0, 0.0, 1.0);
    gl_FragColor = vec4(vec3(mix(light * light, 1.0, smoothstep(45.0, 90.0, -at.z))), 1.0);
  }`;

/** Blurs the occlusion, adds thin clouds to the clear sky and develops the picture like a phone camera would. */
const DEVELOP = `${DEPTH}
  uniform sampler2D tColor, tDark; uniform mat3 uTurn; uniform vec2 uDarkPixel; uniform float uOcclusion, uSaturation, uContrast, uNight;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float clouds(vec2 p) {
    float sum = 0.0, part = 0.5;
    for (int i = 0; i < 6; i++) { sum += noise(p) * part; p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.7; part *= 0.5; }
    return sum;
  }
  void main() {
    vec3 color = texture2D(tColor, vUv).rgb;
    float depth = texture2D(tDepth, vUv).r;
    if (depth > 0.999999) {
      vec3 ray = normalize(uTurn * seen(vUv));
      vec2 p = ray.xz / (max(ray.y, 0.0) + 0.16) * 0.9;
      vec2 bend = vec2(clouds(p * 0.7 + 9.0), clouds(p * 0.7 + 31.0));
      float veil = clouds(p * vec2(0.8, 1.5) + bend * 1.9);
      float cover = smoothstep(0.42, 0.78, veil) * smoothstep(0.0, 0.22, ray.y);
      float sky = max(color.b, 0.25);
      vec3 cloud = mix(vec3(sky * 2.6) * vec3(1.0, 0.99, 0.97), vec3(0.03, 0.034, 0.046), uNight);
      color = mix(color, cloud, cover * 0.75);
    } else {
      float here = -seen(vUv).z, sum = 0.0, weight = 1e-4;
      for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
        vec2 uv = vUv + vec2(x, y) * uDarkPixel;
        float w = 1.0 - smoothstep(0.02, 0.06, abs(-seen(uv).z - here) / here);
        sum += texture2D(tDark, uv).r * w; weight += w;
      }
      float dark = weight < 0.01 ? 1.0 : sum / weight;
      color *= mix(vec3(1.0), mix(vec3(0.1, 0.09, 0.09), vec3(1.0), dark), uOcclusion);
    }
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    vec3 c = clamp(gl_FragColor.rgb, 0.0, 1.0);
    c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSaturation);
    c = pow(c, vec3(uContrast)) * mix(1.0, 1.12, smoothstep(0.02, 0.4, c.g));
    vec2 edge = vUv - 0.5;
    c *= 1.0 - dot(edge, edge) * 0.28;
    gl_FragColor = vec4(c + (hash(gl_FragCoord.xy) - 0.5) * 0.008, 1.0);
    #include <colorspace_fragment>
  }`;

/** Draws the scene off screen and finishes it. Owned by the renderer; sizes follow the canvas. */
export class Post {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) });
  private readonly dark = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly occlusion: THREE.ShaderMaterial;
  private readonly develop: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private readonly size = new THREE.Vector2();
  occlude = true;

  constructor() {
    const depth = { tDepth: { value: this.target.depthTexture }, uUnproject: { value: new THREE.Matrix4() }, uPixel: { value: new THREE.Vector2() } };
    const plain = { depthTest: false, depthWrite: false, vertexShader: VERTEX };
    this.occlusion = new THREE.ShaderMaterial({ ...plain, fragmentShader: OCCLUSION, toneMapped: false, uniforms: { ...depth, uReach: { value: 1 } } });
    this.develop = new THREE.ShaderMaterial({ ...plain, fragmentShader: DEVELOP, uniforms: {
      ...depth, tColor: { value: this.target.texture }, tDark: { value: this.dark.texture }, uTurn: { value: new THREE.Matrix3() },
      uDarkPixel: { value: new THREE.Vector2() }, uOcclusion: { value: 1 }, uSaturation: { value: VIEW.saturation }, uContrast: { value: VIEW.contrast }, uNight: { value: 0 },
    } });
  }

  /** Develops the picture for day or night. */
  set night(night: boolean) {
    const { uSaturation, uContrast, uNight } = this.develop.uniforms;
    uSaturation!.value = night ? NIGHT.saturation : VIEW.saturation;
    uContrast!.value = night ? NIGHT.contrast : VIEW.contrast;
    uNight!.value = night ? 1 : 0;
  }

  render(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const { x, y } = gl.getDrawingBufferSize(this.size);
    if (x !== this.target.width || y !== this.target.height) {
      this.target.setSize(x, y);
      this.dark.setSize(Math.ceil(x / 2), Math.ceil(y / 2));
      this.develop.uniforms.uPixel!.value.set(1 / x, 1 / y);
      this.develop.uniforms.uDarkPixel!.value.set(2 / x, 2 / y);
    }
    gl.setRenderTarget(this.target);
    gl.render(scene, camera);
    this.develop.uniforms.uUnproject!.value.copy(camera.projectionMatrixInverse);
    this.develop.uniforms.uTurn!.value.setFromMatrix4(camera.matrixWorld);
    this.develop.uniforms.uOcclusion!.value = this.occlude ? 1 : 0;
    // Reach of the dark gaps in the world, as a share of the picture height at one metre.
    this.occlusion.uniforms.uReach!.value = 0.55 * camera.projectionMatrix.elements[5]!;
    if (this.occlude) {
      gl.setRenderTarget(this.dark);
      this.quad.material = this.occlusion;
      this.quad.render(gl);
    }
    gl.setRenderTarget(null);
    this.quad.material = this.develop;
    this.quad.render(gl);
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    for (const part of [this.target, this.dark, this.occlusion, this.develop, this.quad]) part.dispose();
  }
}
