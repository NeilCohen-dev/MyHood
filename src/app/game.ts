import { Sound } from '../audio/sound.ts';
import { QUALITY, QUALITY_NAMES, type QualityName } from '../config/quality.ts';
import { StateMachine } from '../core/fsm.ts';
import { KeyboardMouse } from '../input/keyboardMouse.ts';
import { loadMap } from '../map/loadMap.ts';
import { Renderer } from '../render/renderer.ts';
import { CAR_CREDITS } from '../config/carModels.ts';
import { WEAPON_CREDITS } from '../config/weaponModels.ts';
import { showScreen } from '../ui/screens.ts';
import { GameSession } from './session.ts';
import { loadQuality, saveQuality } from './settings.ts';

export type GameState = 'MENU' | 'LOADING' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

/** Wires the domains together and decides what exists in each state. */
export class Game {
  private readonly fsm: StateMachine<GameState>;
  private readonly renderer: Renderer;
  private readonly ui: HTMLElement;
  private readonly input: KeyboardMouse;
  private readonly sound = new Sound();
  private session: GameSession | null = null;
  private error: string | null = null;
  private quality: QualityName = loadQuality();

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    this.renderer = new Renderer(canvas);
    this.ui = ui;
    this.input = new KeyboardMouse(canvas);
    this.fsm = new StateMachine<GameState>(
      {
        MENU: { to: ['LOADING'], enter: () => this.enterMenu() },
        LOADING: { to: ['PLAYING', 'MENU'], enter: () => this.enterLoading() },
        PLAYING: { to: ['PAUSED', 'GAME_OVER'], enter: () => this.enterPlaying() },
        PAUSED: { to: ['PLAYING', 'MENU'], enter: () => this.enterPaused() },
        // Reached once there is a way to lose; nothing triggers it yet.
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
    const error = this.error;
    this.error = null;
    return showScreen(this.ui, {
      title: 'קרב שכונה',
      credits: `${CAR_CREDITS}\n${WEAPON_CREDITS}`,
      lines: ['תנועה: WASD או חצים · מבט: עכבר', 'ריצה: Q או Shift · קפיצה: רווח · התכופפות: Tab · הפסקה: Esc', 'רכב: E ליד רכב כדי להיכנס ולצאת · W גז · S בלם ואחורה · A ו-D היגוי · רווח בלם יד',
        'נשקים: R איסוף וטעינה · קליק שמאלי או F ירי · קליק ימני או C כוונת', '1 נשק ארוך · 2 אקדח · 3 או G רימון · גלגלת להחלפה'],
      error,
      actions: [
        { label: 'כניסה לשכונה', run: () => this.fsm.go('LOADING') },
        { label: this.qualityLabel(), quiet: true, run: () => this.nextQuality() },
      ],
    });
  }

  private qualityLabel(): string {
    return `איכות גרפיקה: ${QUALITY[this.quality].label}`;
  }

  private nextQuality(): string {
    this.quality = QUALITY_NAMES[(QUALITY_NAMES.indexOf(this.quality) + 1) % QUALITY_NAMES.length]!;
    saveQuality(this.quality);
    return this.qualityLabel();
  }

  private enterLoading(): () => void {
    this.endSession();
    this.sound.start();
    const abort = new AbortController();
    const removeScreen = showScreen(this.ui, { title: 'טוען את השכונה…' });
    loadMap(abort.signal)
      .then(async (map) => {
        this.renderer.setQuality(this.quality);
        await this.renderer.showMap(map, abort.signal);
        if (abort.signal.aborted) return;
        this.input.yaw = this.input.pitch = 0;
        this.session = new GameSession(this.renderer, this.ui, map, this.input, this.sound);
        this.fsm.go('PLAYING');
      })
      .catch((cause: unknown) => {
        if (abort.signal.aborted) return;
        // Details go to the console; the player sees a plain message.
        console.error('Loading failed', cause);
        this.error = 'טעינת המפה נכשלה. נסו שוב.';
        this.fsm.go('MENU');
      });
    return () => {
      abort.abort();
      removeScreen();
    };
  }

  private enterPlaying(): () => void {
    this.sound.start();
    const stopLoop = this.session!.run();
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
      title: 'הפסקה',
      actions: [
        { label: 'המשך', run: () => this.fsm.go('PLAYING') },
        { label: 'חזרה לתפריט', quiet: true, run: () => this.fsm.go('MENU') },
      ],
    });
  }

  private enterGameOver(): () => void {
    return showScreen(this.ui, {
      title: 'המשחק נגמר',
      actions: [
        { label: 'משחק חדש', run: () => this.fsm.go('LOADING') },
        { label: 'חזרה לתפריט', quiet: true, run: () => this.fsm.go('MENU') },
      ],
    });
  }

  private endSession(): void {
    this.session?.dispose();
    this.session = null;
  }
}
