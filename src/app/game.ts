import { Sound } from '../audio/sound.ts';
import { MENU_FILM } from '../config/menu.ts';
import { DIFFICULTIES, type Mode } from '../config/modes.ts';
import { TIMES, type TimeOfDay } from '../config/times.ts';
import { QUALITY, QUALITY_NAMES, type QualityName } from '../config/quality.ts';
import { StateMachine } from '../core/fsm.ts';
import { KeyboardMouse } from '../input/keyboardMouse.ts';
import { loadMap } from '../map/loadMap.ts';
import type { GameMap } from '../map/types.ts';
import { Renderer } from '../render/renderer.ts';
import { CAR_CREDITS } from '../config/carModels.ts';
import { WEAPON_CREDITS } from '../config/weaponModels.ts';
import type { HurtCause } from '../sim/health.ts';
import { showMenu } from '../ui/menu.ts';
import { showScreen } from '../ui/screens.ts';
import { MenuFilm } from './menuFilm.ts';
import { GameSession } from './session.ts';
import { addRun, loadRecords, saveRecords, type Best } from './records.ts';
import { loadDifficulty, loadMusic, loadQuality, loadTime, saveDifficulty, saveMusic, saveQuality, saveTime } from './settings.ts';

export type GameState = 'MENU' | 'LOADING' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

const DEATH_LINES: Readonly<Record<HurtCause, string>> = {
  bullet: 'You were shot.',
  blast: 'A grenade went off next to you.',
  burst: 'An exploding zombie got too close.',
  fire: 'The car blew up.',
  crash: 'You crashed the car too fast.',
  maul: 'The zombies got you.',
};

const pause = (seconds: number) => new Promise<void>((done) => { setTimeout(done, seconds * 1000); });

/** Wires the domains together and decides what exists in each state. */
export class Game {
  private readonly fsm: StateMachine<GameState>;
  private readonly renderer: Renderer;
  private readonly ui: HTMLElement;
  private readonly input: KeyboardMouse;
  private readonly sound = new Sound();
  private session: GameSession | null = null;
  private map: GameMap | null = null;
  private mode: Mode = { kind: 'zombies', difficulty: loadDifficulty() };
  private error: string | null = null;
  private killedBy: HurtCause = 'crash';
  private quality: QualityName = loadQuality();
  private time: TimeOfDay = loadTime();
  private records = loadRecords();

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.renderer = new Renderer(canvas);
    this.ui = ui;
    this.input = new KeyboardMouse(canvas);
    this.sound.musicOn = loadMusic();
    this.fsm = new StateMachine<GameState>(
      {
        MENU: { to: ['LOADING'], enter: () => this.enterMenu() },
        LOADING: { to: ['PLAYING', 'MENU'], enter: () => this.enterLoading() },
        PLAYING: { to: ['PAUSED', 'GAME_OVER'], enter: () => this.enterPlaying() },
        PAUSED: { to: ['PLAYING', 'MENU'], enter: () => this.enterPaused() },
        GAME_OVER: { to: ['LOADING', 'MENU'], enter: () => this.enterGameOver() },
      },
      'MENU',
    );
  }

  start(): void {
    this.fsm.start();
  }

  dispose(): void {
    this.fsm.dispose();
    this.endSession();
    this.sound.dispose();
    this.renderer.dispose();
  }

  private enterMenu(): () => void {
    this.endSession();
    const { error, mode } = this;
    this.error = null;
    const menu = showMenu(this.ui, {
      mode: mode.kind, difficulty: mode.kind === 'zombies' ? mode.difficulty : loadDifficulty(), error,
      credits: `${CAR_CREDITS}\n${WEAPON_CREDITS}`,
      switches: [
        { label: this.timeLabel(), next: () => this.nextTime() },
        { label: this.qualityLabel(), next: () => this.nextQuality() },
        { label: this.musicLabel(), next: () => this.toggleMusic() },
      ],
      best: (id) => {
        const best = this.records[id];
        return best ? `Your best: wave ${best.wave} · ${best.score.toLocaleString('en')} points` : '';
      },
      play: (chosen) => {
        this.mode = chosen;
        if (chosen.kind === 'zombies') saveDifficulty(chosen.difficulty);
        this.fsm.go('LOADING');
      },
    });
    menu.setLight(0);
    const abort = new AbortController();
    let frame = 0;
    // The menu works without its film; a map that cannot be loaded is reported when somebody wants to play.
    pause(MENU_FILM.after).then(() => this.prepare(abort.signal)).then((map) => {
      const film = new MenuFilm(map);
      const start = performance.now();
      const draw = () => {
        frame = requestAnimationFrame(draw);
        const { zombies, light, ...pose } = film.at((performance.now() - start) / 1000);
        this.renderer.draw({ ...pose, eye: 0, horde: { zombies, behind: 0 } });
        menu.setLight(light);
      };
      draw();
    }).catch((cause: unknown) => {
      if (!abort.signal.aborted) console.error('No film behind the menu', cause);
    });
    return () => {
      abort.abort();
      cancelAnimationFrame(frame);
      menu.remove();
    };
  }

  /** Loads the map once and builds its view, unless that is already there. */
  private async prepare(signal: AbortSignal): Promise<GameMap> {
    signal.throwIfAborted();
    const map = this.map ??= await loadMap(signal);
    this.renderer.setQuality(this.quality);
    this.renderer.setTime(this.time);
    await this.renderer.showMap(map, signal);
    signal.throwIfAborted();
    return map;
  }

  private qualityLabel(): string {
    return `Graphics: ${QUALITY[this.quality].label}`;
  }

  private nextQuality(): string {
    this.quality = QUALITY_NAMES[(QUALITY_NAMES.indexOf(this.quality) + 1) % QUALITY_NAMES.length]!;
    saveQuality(this.quality);
    return this.qualityLabel();
  }

  private timeLabel(): string {
    return `Time: ${this.time === 'day' ? 'Day' : 'Night'}`;
  }

  private nextTime(): string {
    this.time = TIMES[(TIMES.indexOf(this.time) + 1) % TIMES.length]!;
    saveTime(this.time);
    return this.timeLabel();
  }

  private musicLabel(): string {
    return `Music: ${this.sound.musicOn ? 'On' : 'Off'}`;
  }

  private toggleMusic(): string {
    this.sound.musicOn = !this.sound.musicOn;
    saveMusic(this.sound.musicOn);
    return this.musicLabel();
  }

  /** Keeps the result of the match that is ending; returns which records it broke. */
  private keepResult(): (keyof Best)[] {
    const horde = this.session?.simulation.horde;
    if (!horde || horde.wave === 0 || this.mode.kind !== 'zombies') return [];
    const { records, broken } = addRun(this.records, this.mode.difficulty, horde);
    this.records = records;
    saveRecords(records);
    return broken;
  }

  private enterLoading(): () => void {
    this.endSession();
    this.sound.start();
    const abort = new AbortController();
    const removeScreen = showScreen(this.ui, { title: 'Loading', tone: 'loading', lines: [this.mode.kind === 'zombies' ? `Zombies · ${DIFFICULTIES[this.mode.difficulty].name}` : 'Free Roam'] });
    this.prepare(abort.signal)
      .then((map) => {
        this.input.yaw = this.input.pitch = 0;
        this.session = new GameSession(this.renderer, this.ui, map, this.mode, this.input, this.sound);
        this.fsm.go('PLAYING');
      })
      .catch((cause: unknown) => {
        if (abort.signal.aborted) return;
        // Details go to the console; the player sees a plain message.
        console.error('Loading failed', cause);
        this.error = 'The map could not be loaded. Please try again.';
        this.fsm.go('MENU');
      });
    return () => {
      abort.abort();
      removeScreen();
    };
  }

  private enterPlaying(): () => void {
    this.sound.start();
    const stopLoop = this.session!.run((cause) => {
      this.killedBy = cause;
      this.fsm.go('GAME_OVER');
    });
    const stopInput = this.input.activate(() => {
      if (this.fsm.can('PAUSED')) this.fsm.go('PAUSED');
    });
    return () => {
      stopInput();
      stopLoop();
    };
  }

  private enterPaused(): () => void {
    this.sound.pause();
    return showScreen(this.ui, {
      title: 'Paused',
      actions: [
        { label: 'Resume', run: () => this.fsm.go('PLAYING') },
        { label: 'Main menu', quiet: true, run: () => { this.keepResult(); this.fsm.go('MENU'); } },
      ],
    });
  }

  private enterGameOver(): () => void {
    this.sound.stopMusic();
    const broken = this.keepResult();
    const horde = this.session!.simulation.horde;
    return showScreen(this.ui, {
      title: 'You died',
      tone: 'dead',
      lines: [DEATH_LINES[this.killedBy]],
      ...(broken.length && { record: `New record: ${broken.join(', ')}`.toUpperCase() }),
      ...(horde && { stats: [['Wave', String(horde.wave)], ['Kills', String(horde.kills)], ['Headshots', String(horde.headshots)], ['Score', horde.score.toLocaleString('en')]] as const }),
      actions: [
        { label: 'Play again', run: () => this.fsm.go('LOADING') },
        { label: 'Main menu', quiet: true, run: () => this.fsm.go('MENU') },
      ],
    });
  }

  private endSession(): void {
    this.session?.dispose();
    this.session = null;
  }
}
