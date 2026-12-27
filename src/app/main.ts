import '../ui/styles.css';
import { Game } from './game.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#view');
const ui = document.querySelector<HTMLElement>('#ui');
if (!canvas || !ui) throw new Error('Page is missing #view or #ui');

const game = new Game(canvas, ui);
game.start();
import.meta.hot?.dispose(() => game.dispose());
