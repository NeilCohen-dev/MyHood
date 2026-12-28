import { MUSIC } from '../config/music.ts';

const share = (level: number, [from, full]: readonly [number, number]) => Math.min(1, Math.max(0, (level - from) / (full - from)));

/** A low drone, a heartbeat, ticking and shrill strings, which join one after the other as it gets worse. Made from tones and noise only. */
export class Music {
  private readonly c: AudioContext;
  private readonly noise: AudioBuffer;
  private readonly out: GainNode;
  private readonly drone: GainNode;
  private readonly dark: BiquadFilterNode;
  private readonly strings: GainNode;
  private readonly waves: OscillatorNode[] = [];
  private level = 0;
  private nextBeat = 0;
  private count = 0;

  constructor(c: AudioContext, noise: AudioBuffer, to: AudioNode) {
    this.c = c;
    this.noise = noise;
    this.out = new GainNode(c, { gain: MUSIC.volume });
    this.out.connect(to);
    this.dark = new BiquadFilterNode(c, { type: 'lowpass', frequency: 160, Q: 3 });
    this.drone = new GainNode(c, { gain: 0 });
    this.dark.connect(this.drone).connect(this.out);
    for (const [pitch, level] of [[MUSIC.root, 0.5], [MUSIC.root * 1.006, 0.5], [MUSIC.root / 2, 0.7], [MUSIC.root * 1.0595, 0.16]] as const) this.wave('sawtooth', pitch, level, this.dark);
    this.strings = new GainNode(c, { gain: 0 });
    const thin = new BiquadFilterNode(c, { type: 'bandpass', frequency: 1500, Q: 0.6 });
    thin.connect(this.strings).connect(this.out);
    MUSIC.high.forEach((pitch, i) => {
      const bow = new GainNode(c, { gain: 0.3 });
      bow.connect(thin);
      this.wave('sawtooth', pitch, 1, bow);
      // Trembling bows, each at its own pace.
      this.wave('sine', 6.1 + i * 1.3, 0.16, bow.gain);
    });
  }

  private wave(type: OscillatorType, frequency: number, level: number, to: AudioNode | AudioParam): void {
    const wave = new OscillatorNode(this.c, { type, frequency });
    const gain = new GainNode(this.c, { gain: level });
    wave.connect(gain);
    if (to instanceof AudioNode) gain.connect(to);
    else gain.connect(to);
    wave.start();
    this.waves.push(wave);
  }

  /** Called every frame with the tension of the moment, 0 to 1. */
  follow(tension: number, dt: number): void {
    const { c } = this;
    const now = c.currentTime;
    this.level += (tension - this.level) * Math.min(1, dt / (tension > this.level ? MUSIC.rise : MUSIC.fall));
    const { level } = this;
    this.drone.gain.setTargetAtTime(0.24 * share(level, MUSIC.drone), now, 0.2);
    this.dark.frequency.setTargetAtTime(130 + 620 * level ** 2, now, 0.2);
    this.strings.gain.setTargetAtTime(0.085 * share(level, MUSIC.strings), now, 0.3);
    if (this.nextBeat < now) this.nextBeat = now + 0.05;
    // Beats are booked a little ahead, so a slow frame does not make them stumble.
    while (this.nextBeat < now + 0.12) {
      const beat = MUSIC.beat[0] + (MUSIC.beat[1] - MUSIC.beat[0]) * level;
      const heart = share(level, MUSIC.heart);
      if (heart > 0) {
        this.thump(this.nextBeat, 0.85 * heart);
        this.thump(this.nextBeat + Math.min(0.24, beat * 0.32), 0.5 * heart);
      }
      const ticks = share(level, MUSIC.ticks);
      if (ticks > 0) for (let i = 0; i < 4; i++) this.tick(this.nextBeat + (beat * i) / 4, (i === 2 ? 0.17 : 0.08) * ticks);
      // A low blow at the start of every four beats once it is really bad.
      if (level > 0.7 && this.count % 4 === 0) this.thump(this.nextBeat, 1.1, 2.4);
      this.count++;
      this.nextBeat += beat;
    }
  }

  private thump(t: number, level: number, long = 1): void {
    const wave = new OscillatorNode(this.c, { frequency: 72 });
    const gain = new GainNode(this.c, { gain: 0 });
    wave.frequency.setValueAtTime(72, t);
    wave.frequency.exponentialRampToValueAtTime(34, t + 0.16 * long);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(level, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.24 * long);
    wave.connect(gain).connect(this.out);
    wave.start(t);
    wave.stop(t + 0.26 * long);
  }

  private tick(t: number, level: number): void {
    const source = new AudioBufferSourceNode(this.c, { buffer: this.noise });
    const gain = new GainNode(this.c, { gain: 0 });
    gain.gain.setValueAtTime(level, t);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.05);
    source.connect(new BiquadFilterNode(this.c, { type: 'highpass', frequency: 7200 })).connect(gain).connect(this.out);
    source.start(t, Math.random(), 0.06);
  }

  dispose(): void {
    for (const wave of this.waves) wave.stop();
    this.out.disconnect();
  }
}
