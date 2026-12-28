import { MENU_FILM } from '../config/menu.ts';
import { DIFFICULTIES, DIFFICULTY_IDS, type DifficultyId, type Mode } from '../config/modes.ts';
import { element } from './screens.ts';

export interface MenuOptions {
  mode: Mode['kind'];
  difficulty: DifficultyId;
  error: string | null;
  credits: string;
  play: (mode: Mode) => void;
  /** Settings that a click moves on to their next choice; `next` returns the new label. */
  switches: readonly { label: string; next: () => string }[];
  /** The best that was reached on a difficulty, in words. */
  best: (difficulty: DifficultyId) => string;
}
export interface Menu {
  /** How much of the film behind the menu is seen, 0 to 1. */
  setLight(light: number): void;
  remove(): void;
}

const TITLE = 'MYHOOD';
const KEYS: readonly (readonly [keys: string, does: string])[] = [
  ['W A S D', 'Move'], ['Mouse', 'Look'], ['Q / Shift', 'Run'], ['Space', 'Jump'], ['Tab', 'Crouch'], ['Left click / F', 'Fire'], ['Right click / C', 'Aim'], ['R', 'Reload · pick up'],
  ['1 2 3 / Wheel', 'Switch weapon'], ['G', 'Grenade'], ['X', 'Knife'], ['B', 'Shop at the kiosk'], ['N', 'Call the next wave'], ['T', 'Torch at night'], ['E', 'Get in or out of a car'], ['V', 'First-person view'], ['Esc', 'Pause'],
];

/** The entry screen: title, choice of mode and difficulty, and the way in. */
export function showMenu(root: HTMLElement, options: MenuOptions): Menu {
  let { mode, difficulty } = options;
  const menu = element('section', 'menu');
  const veil = element('div', 'veil');
  const embers = element('div', 'embers');
  for (let i = 0; i < MENU_FILM.embers; i++) {
    const ember = element('i', '');
    const random = (from: number, to: number) => from + Math.random() * (to - from);
    for (const [name, value] of [['--x', `${random(0, 100)}vw`], ['--drift', `${random(-14, 14)}vw`], ['--size', `${random(1.5, 4.5)}px`], ['--time', `${random(6, 15)}s`], ['--late', `${random(-15, 0)}s`]] as const) ember.style.setProperty(name, value);
    embers.append(ember);
  }

  const title = element('h1', '');
  title.setAttribute('aria-label', TITLE);
  title.append(...[...TITLE].map((letter, i) => {
    const node = element('span', '', letter);
    node.style.setProperty('--i', String(i));
    node.ariaHidden = 'true';
    return node;
  }));
  const head = element('header', '');
  head.append(title, element('p', 'tagline', 'Survive your own streets'));

  const pick = (className: string, onPick: () => void, ...children: HTMLElement[]) => {
    const button = element('button', className) as HTMLButtonElement;
    button.type = 'button';
    button.append(...children);
    button.addEventListener('click', onPick);
    return button;
  };
  const card = (kind: Mode['kind'] | null, name: string, line: string) => {
    const button = pick(`card ${kind ?? 'pvp'}`, () => {
      if (kind) mode = kind;
      show();
    }, element('b', '', name), element('span', '', line));
    button.disabled = kind === null;
    if (kind === null) button.append(element('em', '', 'Coming soon'));
    return { kind, button };
  };
  const cards = [card('zombies', 'Zombies', 'Endless waves. How long can you last?'), card(null, 'PvP', 'Friends against friends, online.'), card('roam', 'Free Roam', 'Walk, drive and shoot. Nobody bites.')];
  const modes = element('div', 'cards');
  modes.append(...cards.map((c) => c.button));

  const levels = DIFFICULTY_IDS.map((id) => ({ id, button: pick(`level ${id}`, () => { difficulty = id; show(); }, element('b', '', DIFFICULTIES[id].name)) }));
  const row = element('div', 'levels');
  row.append(...levels.map((l) => l.button));
  const blurb = element('p', 'blurb');
  const danger = element('div', 'danger');
  const best = element('p', 'best');
  danger.append(element('h2', '', 'Difficulty'), row, blurb, best);

  const play = pick('play', () => options.play(mode === 'zombies' ? { kind: 'zombies', difficulty } : { kind: 'roam' }), element('b', '', 'Play'));
  const keys = element('div', 'keys');
  keys.hidden = true;
  const list = element('dl', '');
  for (const [key, does] of KEYS) {
    const pair = element('div', '');
    pair.append(element('dt', '', key), element('dd', '', does));
    list.append(pair);
  }
  const toggleKeys = () => {
    keys.hidden = !keys.hidden;
    controls.ariaExpanded = String(!keys.hidden);
    (keys.hidden ? controls : close).focus();
  };
  const controls = pick('small', toggleKeys, element('span', '', 'Controls'));
  const close = pick('small', toggleKeys, element('span', '', 'Close'));
  keys.append(list, close);
  controls.ariaExpanded = 'false';
  const switches = options.switches.map(({ label, next }) => {
    const button = pick('small', () => { button.textContent = next(); }, element('span', '', label));
    return button;
  });
  const tools = element('div', 'tools');
  tools.append(controls, ...switches);
  const start = element('div', 'start');
  start.append(play, tools);

  const show = () => {
    for (const { kind, button } of cards) button.ariaPressed = String(kind === mode);
    for (const { id, button } of levels) button.ariaPressed = String(id === difficulty);
    danger.classList.toggle('off', mode !== 'zombies');
    danger.inert = mode !== 'zombies';
    blurb.textContent = DIFFICULTIES[difficulty].blurb;
    best.textContent = options.best(difficulty);
  };
  show();

  const body = element('div', 'body');
  body.append(head, modes, danger, start);
  if (options.error) body.append(element('p', 'error', options.error));
  menu.append(veil, embers, body, keys, element('small', 'credit', options.credits));
  root.append(menu);
  play.focus();
  return {
    setLight: (light) => { veil.style.opacity = String(1 - light); },
    remove: () => menu.remove(),
  };
}
