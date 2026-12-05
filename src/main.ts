import './styles.css';
import { Game } from './game/Game';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('#app not found');

const game = new Game(app);
game.start();

// Gesture / zoom / context-menu guards (mobile browsers).
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 0) e.preventDefault();
  },
  { passive: false },
);

window.addEventListener('beforeunload', () => game.destroy());

export {};
