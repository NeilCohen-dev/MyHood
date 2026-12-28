import { AUDIO, SHOT_SOUNDS } from '../config/sounds.ts';
import { GUNS } from '../config/weapons.ts';
import { Music } from './music.ts';
import type { HurtCause } from '../sim/health.ts';
import type { SimEvent } from '../sim/simulation.ts';

interface Ear { x: number; y: number; z: number; yaw: number }

/** Every sound is made here from noise and tones, so there are no files to load and nobody's recordings are used. */
export class Sound {
  private context: AudioContext | null = null;
  private out!: AudioNode;
  private echo!: AudioNode;
  private noise!: AudioBuffer;
  private score: Music | null = null;
  musicOn = true;

  /** Browsers allow sound only after a click, so this is called from one. A browser without sound plays on in silence. */
  start(): void {
    if (this.context) return void this.context.resume().catch(() => {});
    try {
      const c = this.context = new AudioContext();
      const limiter = new DynamicsCompressorNode(c, { threshold: -12, ratio: 8, attack: 0.002, release: 0.16 });
      const volume = new GainNode(c, { gain: AUDIO.volume });
      volume.connect(limiter).connect(c.destination);
      this.out = volume;
      this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const room = new ConvolverNode(c, { buffer: this.street(c) });
      room.connect(new GainNode(c, { gain: 0.5 })).connect(volume);
      this.echo = room;
    } catch (cause) {
      console.warn('No sound', cause);
      this.context = null;
    }
  }

  dispose(): void {
    void this.context?.close().catch(() => {});
    this.context = null;
  }

  /** Keeps the music in step with the danger, 0 to 1. Called every frame of a match. */
  music(tension: number, dt: number): void {
    if (!this.context || this.context.state === 'closed') return;
    if (!this.musicOn) return this.stopMusic();
    this.score ??= new Music(this.context, this.noise, this.out);
    this.score.follow(tension, dt);
  }

  stopMusic(): void {
    this.score?.dispose();
    this.score = null;
  }

  /** Paused games are silent. */
  pause(): void {
    void this.context?.suspend().catch(() => {});
  }

  play(event: SimEvent, ear: Ear): void {
    if (!this.context || this.context.state === 'closed') return;
    const now = this.context.currentTime;
    if (event.type === 'shot') {
      this.shot(event.gun, now);
      const best = event.flesh.find((f) => f.killed) ?? event.flesh.find((f) => !f.corpse) ?? event.flesh[0];
      if (best) this.wound(best, ear, now);
      if (event.flesh.some((f) => f.part === 'head')) this.headshot(now);
    }
    else if (event.type === 'reload') this.reload(GUNS[event.gun], now);
    else if (event.type === 'dry') this.click(now, 2600, 0.16);
    else if (event.type === 'equip') { this.rustle(now, 0.16, 0.12); this.click(now + 0.12, 1700, 0.12); }
    else if (event.type === 'pickup') { this.rustle(now, 0.2, 0.18); this.click(now + 0.06, 1500, 0.2); this.click(now + 0.17, 2300, 0.18); }
    else if (event.type === 'throw') this.rustle(now, 0.28, 0.24, 900);
    else if (event.type === 'bounce') this.at(event.at, ear, 5, (to, near) => this.clink(now, Math.min(1, event.speed / 8) * near, to));
    else if (event.type === 'explosion') {
      this.explosion(event.at, ear, event.of === 'bomber' ? 0.45 : event.of === 'car' ? 1.25 : 1);
      if (event.of === 'bomber') this.at(event.at, ear, 14, (to, near) => { this.burst(now, 0.35, 900, 'lowpass', 1.6 * near, to, 2.5); this.tone(now, 260, 45, 0.3, 0.9 * near, to); });
    }
    else if (event.type === 'melee') this.rustle(now, 0.16, 0.34, 1700);
    else if (event.type === 'stab') { this.wound(event.wound, ear, now); this.click(now + 0.02, 3800, 0.12); this.burst(now, 0.08, 520, 'lowpass', 1, this.out, 1.4); }
    else if (event.type === 'bought') [1568, 2093, 2637].forEach((pitch, i) => { this.tone(now + i * 0.07, pitch, pitch * 0.997, 0.35, 0.16, this.out); this.click(now + i * 0.07, 5200, 0.06); });
    else if (event.type === 'supply') [330, 495, 660, 990].forEach((pitch, i) => this.tone(now + i * 0.06, pitch, pitch, event.kind === 'medkit' ? 0.3 : 0.9, 0.17, this.out));
    else if (event.type === 'hiss') this.at(event.at, ear, 8, (to, near) => { this.burst(now, 0.75, 4200, 'highpass', 0.5 * near, to, 0.8); this.growl(now, 0.72, 170, 0.9 * near, to, 1.9); });
    else if (event.type === 'roar') this.at(event.at, ear, 26, (to, near) => { this.growl(now, 1.7, 58, 1.7 * near, to, 0.8); this.growl(now + 0.05, 1.5, 87, 1.1 * near, to, 0.7); });
    else if (event.type === 'boss') { this.horn(now); this.growl(now + 0.6, 2.6, 44, 1.6, this.bus(0.9), 0.8); }
    else if (event.type === 'carFire') this.burst(now, 1.1, 700, 'lowpass', 0.8, this.out, 0.6);
    else if (event.type === 'crash') this.crash(event.speed, now);
    else if (event.type === 'hurt') this.hurt(event.amount, event.cause, now);
    else if (event.type === 'death') this.death(now);
    else if (event.type === 'groan') this.at(event.at, ear, AUDIO.groanHalf, (to, near) => this.groan(now, near, to));
    else if (event.type === 'swing') this.at(event.at, ear, 5, (to, near) => { this.growl(now, 0.5, 125 + Math.random() * 40, 0.9 * near, to); });
    else if (event.type === 'runOver') this.thud(event.speed, now);
    else if (event.type === 'thump') this.at(event.at, ear, 7, (to, near) => {
      const force = Math.min(1, event.speed / 7) * near;
      this.tone(now, 95, 38, 0.14, 0.9 * force, to);
      this.burst(now, 0.1, 380, 'lowpass', 1.1 * force, to, 0.8);
    });
    else if (event.type === 'wave') this.horn(now);
    else if (event.type === 'cleared') this.relief(now);
  }

  private shot(gun: keyof typeof SHOT_SOUNDS, t: number): void {
    const { level, crack, thump, body, tail, action } = SHOT_SOUNDS[gun];
    const pitch = 0.95 + Math.random() * 0.1; // no two shots sound the same
    const mix = this.bus(level);
    this.burst(t, 0.028, crack * pitch, 'highpass', 0.95, mix, 0.7);
    this.burst(t, body, 900 * pitch, 'lowpass', 1.3, mix, 0.9);
    this.burst(t + 0.004, body * 0.7, crack * 0.45 * pitch, 'bandpass', 0.75, mix, 0.8);
    this.tone(t, thump * pitch, 42, body * 1.3, 1, mix);
    this.burst(t + 0.03, tail, 620, 'lowpass', 0.28, mix, 0.6);
    if (action === undefined) return this.click(t + 0.045, 3100, 0.05 * level);
    this.click(t + action, 1300, 0.26);
    this.rustle(t + action, 0.1, 0.16, 1500);
    this.click(t + action + 0.24, 1750, 0.3);
  }

  private reload({ reload, oneByOne }: { reload: number; oneByOne?: boolean }, t: number): void {
    if (oneByOne) {
      this.rustle(t + reload * 0.2, 0.08, 0.1);
      this.click(t + reload * 0.55, 1500, 0.22);
      return;
    }
    this.click(t + reload * 0.14, 1900, 0.22); // magazine out
    this.rustle(t + reload * 0.2, 0.18, 0.1);
    this.rustle(t + reload * 0.5, 0.16, 0.1);
    this.click(t + reload * 0.71, 1200, 0.32); // magazine in
    this.click(t + reload * 0.82, 2100, 0.24);
    this.click(t + reload * 0.9, 1500, 0.34); // bolt home
  }

  private explosion(at: readonly [number, number, number], ear: Ear, level: number): void {
    const far = Math.hypot(at[0] - ear.x, at[1] - ear.y, at[2] - ear.z);
    const t = this.context!.currentTime + far / AUDIO.speed;
    this.at(at, ear, AUDIO.blastHalf, (to, near) => {
      const mix = this.bus(1.5 * near * level, to);
      const clear = 700 + 5200 * near; // air swallows the high part
      this.burst(t, 0.07, clear, 'lowpass', 1.6, mix, 0.7);
      this.burst(t, 0.9, 420 + 500 * near, 'lowpass', 1.5, mix, 0.7);
      this.tone(t, 95, 24, 0.85, 1.5, mix);
      this.burst(t + 0.12, 2.4, 240, 'lowpass', 0.8, mix, 0.5);
      for (let i = 0; i < 9; i++) this.click(t + 0.45 + Math.random() * 1.3, 900 + Math.random() * 2500, 0.05 * near, to);
    });
  }

  /** Sheet metal, glass and the thud behind it. */
  private crash(speed: number, t: number): void {
    const force = Math.min(1, speed / 14);
    const mix = this.bus(0.35 + force);
    this.tone(t, 120, 34, 0.28, 1.1, mix);
    this.burst(t, 0.2 + 0.25 * force, 700, 'lowpass', 1.2, mix, 0.7);
    this.burst(t + 0.01, 0.35 * force + 0.08, 2100, 'bandpass', 0.6, mix, 1.2);
    for (let i = 0; i < 4 + force * 14; i++) this.click(t + 0.05 + Math.random() * 0.7 * force, 2500 + Math.random() * 4500, 0.07 * force, mix);
  }

  private hurt(amount: number, cause: HurtCause, t: number): void {
    const force = Math.min(1, 0.35 + amount / 60);
    this.tone(t, 150, 55, 0.16, force, this.out);
    this.burst(t, 0.09, 500, 'lowpass', force, this.out, 0.8);
    if (cause !== 'blast' || amount < 15) return;
    // Ringing ears.
    this.tone(t + 0.1, 3900, 3800, 2.4, 0.06 * force, this.out);
  }

  /** A bullet in a body, and a tick in the ear that tells it counted. */
  private wound({ at, part, killed, corpse }: { at: readonly [number, number, number]; part: string; killed: boolean; corpse: boolean }, ear: Ear, t: number): void {
    this.at(at, ear, 18, (to, near) => {
      this.burst(t + 0.02, 0.09, part === 'head' ? 1500 : 620, 'lowpass', 1.1 * near, to, 1.5);
      if (killed) this.growl(t + 0.05, 0.7, 105, 0.7 * near, to, 0.45);
    });
    // A body that was dead already does not count, so there is no tick.
    if (!corpse) this.click(t + 0.03, killed ? 1250 : 2500, killed ? 0.2 : 0.12);
  }

  /** A crack and a bright bell above the noise of the shot. */
  private headshot(t: number): void {
    this.burst(t + 0.03, 0.07, 2600, 'bandpass', 1.1, this.out, 1.2);
    this.tone(t + 0.03, 240, 70, 0.12, 0.8, this.out);
    for (const [pitch, level, seconds] of [[1318, 0.34, 0.7], [1976, 0.24, 0.55], [3520, 0.1, 0.3]] as const) this.tone(t + 0.06, pitch, pitch * 0.995, seconds, level, this.out);
  }

  private groan(t: number, near: number, to: AudioNode): void {
    this.growl(t, 1 + Math.random() * 1.1, 62 + Math.random() * 45, 0.8 * near, to);
  }

  /** A throat: a rough low tone through two resonances that slide while the mouth moves. `fall` is where the pitch ends. */
  private growl(t: number, seconds: number, pitch: number, level: number, to: AudioNode, fall = 0.75): void {
    const c = this.context!;
    const voice = new OscillatorNode(c, { type: 'sawtooth', frequency: pitch });
    voice.frequency.setValueAtTime(pitch * 0.8, t);
    voice.frequency.linearRampToValueAtTime(pitch * 1.12, t + seconds * 0.3);
    voice.frequency.exponentialRampToValueAtTime(pitch * fall, t + seconds);
    const rattle = new OscillatorNode(c, { type: 'triangle', frequency: 19 + Math.random() * 12 });
    const shake = new GainNode(c, { gain: 0.45 });
    const throat = new GainNode(c, { gain: 0.55 });
    rattle.connect(shake).connect(throat.gain);
    const breath = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true });
    breath.connect(new GainNode(c, { gain: 0.25 })).connect(throat);
    voice.connect(throat);
    const gain = new GainNode(c, { gain: 0 });
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(level, t + seconds * 0.25);
    gain.gain.linearRampToValueAtTime(level * 0.6, t + seconds * 0.6);
    gain.gain.linearRampToValueAtTime(0.0001, t + seconds);
    const open = 420 + Math.random() * 260;
    for (const [from, until, q, loud] of [[open * 0.7, open, 5, 1.4], [1050, 1350 + Math.random() * 300, 7, 0.7]] as const) {
      const mouth = new BiquadFilterNode(c, { type: 'bandpass', frequency: from, Q: q });
      mouth.frequency.setValueAtTime(from, t);
      mouth.frequency.linearRampToValueAtTime(until, t + seconds * 0.4);
      mouth.frequency.linearRampToValueAtTime(from * 0.85, t + seconds);
      throat.connect(mouth).connect(new GainNode(c, { gain: loud })).connect(gain);
    }
    gain.connect(to);
    for (const source of [voice, rattle, breath]) {
      source.start(t);
      source.stop(t + seconds + 0.02);
    }
  }

  private thud(speed: number, t: number): void {
    const force = Math.min(1, speed / 12);
    this.tone(t, 130, 40, 0.2, 0.9 * force, this.out);
    this.burst(t, 0.13, 420, 'lowpass', 1.3 * force, this.out, 0.9);
  }

  /** A new wave: a low swell. */
  private horn(t: number): void {
    const mix = this.bus(0.4);
    for (const [pitch, late] of [[55, 0], [82.4, 0.12], [58.3, 0.5]] as const) this.growl(t + late, 2.3, pitch, 0.8, mix, 0.94);
    this.tone(t, 70, 32, 1.6, 0.9, mix);
  }

  private relief(t: number): void {
    const mix = this.bus(0.16);
    [220, 277.2, 329.6, 440].forEach((pitch, i) => this.tone(t + i * 0.13, pitch, pitch * 0.998, 1.4, 0.8, mix));
  }

  private death(t: number): void {
    this.tone(t + 0.1, 92, 30, 1.8, 0.7, this.out);
    for (const at of [0.35, 1.05, 1.95]) {
      this.tone(t + at, 62, 40, 0.16, 0.8, this.out);
      this.tone(t + at + 0.2, 55, 38, 0.14, 0.5, this.out);
    }
  }

  private clink(t: number, level: number, to: AudioNode): void {
    this.click(t, 2500 + Math.random() * 700, 0.34 * level, to);
    this.tone(t, 1900, 1750, 0.09, 0.09 * level, to);
  }

  /** Sends a sound from its direction; `near` falls with the distance and is 1 beside the ear. */
  private at([x, , z]: readonly [number, number, number], ear: Ear, half: number, make: (to: AudioNode, near: number) => void): void {
    const [dx, dz] = [x - ear.x, z - ear.z];
    const far = Math.hypot(dx, dz);
    const side = far < 0.5 ? 0 : (dx * Math.cos(ear.yaw) - dz * Math.sin(ear.yaw)) / far;
    const pan = new StereoPannerNode(this.context!, { pan: side * 0.8 });
    pan.connect(this.out);
    pan.connect(this.echo);
    make(pan, 1 / (1 + far / half));
  }

  private bus(level: number, to?: AudioNode): AudioNode {
    const gain = new GainNode(this.context!, { gain: level });
    if (to) gain.connect(to);
    else {
      gain.connect(this.out);
      gain.connect(this.echo);
    }
    return gain;
  }

  private burst(t: number, seconds: number, frequency: number, type: BiquadFilterType, level: number, to: AudioNode, q: number): void {
    const c = this.context!;
    const source = new AudioBufferSourceNode(c, { buffer: this.noise });
    const gain = new GainNode(c, { gain: 0 });
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + seconds);
    source.connect(new BiquadFilterNode(c, { type, frequency, Q: q })).connect(gain).connect(to);
    source.start(t, Math.random() * 1.2, seconds + 0.02);
  }

  private tone(t: number, from: number, to: number, seconds: number, level: number, out: AudioNode): void {
    const c = this.context!;
    const wave = new OscillatorNode(c, { frequency: from });
    const gain = new GainNode(c, { gain: 0 });
    wave.frequency.setValueAtTime(from, t);
    wave.frequency.exponentialRampToValueAtTime(to, t + seconds);
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + seconds);
    wave.connect(gain).connect(out);
    wave.start(t);
    wave.stop(t + seconds + 0.02);
  }

  /** Metal on metal. */
  private click(t: number, frequency: number, level: number, to: AudioNode = this.out): void {
    if (level <= 0) return;
    this.burst(t, 0.03, frequency, 'bandpass', level * 2.4, to, 3);
    this.burst(t + 0.012, 0.05, frequency * 1.7, 'bandpass', level, to, 8);
    this.tone(t, frequency * 0.5, frequency * 0.42, 0.03, level * 0.3, to);
  }

  /** Cloth and hands. */
  private rustle(t: number, seconds: number, level: number, frequency = 2400): void {
    const c = this.context!;
    const source = new AudioBufferSourceNode(c, { buffer: this.noise });
    const gain = new GainNode(c, { gain: 0 });
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(level, t + seconds * 0.4);
    gain.gain.linearRampToValueAtTime(0.0001, t + seconds);
    source.connect(new BiquadFilterNode(c, { type: 'bandpass', frequency, Q: 0.8 })).connect(gain).connect(this.out);
    source.start(t, Math.random(), seconds + 0.02);
  }

  /** The answer of a street with houses on both sides: a few hard echoes and a soft fading rest. */
  private street(c: AudioContext): AudioBuffer {
    const seconds = 1.5;
    const buffer = c.createBuffer(2, seconds * c.sampleRate, c.sampleRate);
    for (let ear = 0; ear < 2; ear++) {
      const data = buffer.getChannelData(ear);
      let soft = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / c.sampleRate;
        soft += (Math.random() * 2 - 1 - soft) * (0.35 - 0.2 * (t / seconds)); // echoes grow duller
        data[i] = t < 0.03 ? 0 : soft * 0.32 * Math.exp(-t * 4.2);
      }
      for (const [at, level] of [[0.052 + ear * 0.011, 0.4], [0.097 - ear * 0.014, 0.28], [0.171 + ear * 0.02, 0.17]] as const) {
        const start = Math.floor(at * c.sampleRate);
        for (let i = 0; i < 260; i++) data[start + i]! += (Math.random() * 2 - 1) * level * (1 - i / 260) * 0.4;
      }
    }
    return buffer;
  }
}
