import { playGlassReveal } from './glassReveal';

/** The Cronic emblem: a four-pointed star with a cut-out heart, inside a ring. */
export const CRONIC_LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<path fill="currentColor" fill-rule="evenodd" d="M50 2 58 42 98 50 58 58 50 98 42 58 2 50 42 42Z M50 37 54.5 50 50 63 45.5 50Z"/>
<circle cx="50" cy="50" r="31" fill="none" stroke="currentColor" stroke-width="5"/>
</svg>`;

const SEEN = 'cronic.introSeen';

/**
 * The intro screen: the emblem is revealed through liquid glass, then a few lines on the game.
 * Shown once per browser session (`?intro` shows it again). Any key, click or tap goes on.
 */
export function showSplash(params: URLSearchParams): Promise<void> {
  let seen = false;
  try { seen = sessionStorage.getItem(SEEN) === '1'; } catch {}
  const splash = document.getElementById('splash');
  if (!splash || (seen && !params.has('intro'))) {
    splash?.remove();
    return Promise.resolve();
  }
  try { sessionStorage.setItem(SEEN, '1'); } catch {}

  const reveal = playGlassReveal(splash.querySelector<HTMLElement>('.splash-logo')!, {
    logo: CRONIC_LOGO,
    background: '#050b17',
    plateColor: '#0a1526',
    logoColor: '#ffe3a3',
    tileSize: 220,
    logoScale: 0.58,
    centerY: 0.36,
  });
  splash.classList.add('playing');

  return new Promise((resolve) => {
    const started = performance.now();
    const go = (event: Event) => {
      // A press in the first instant is more likely left over than meant.
      if (performance.now() - started < 350) return;
      event.preventDefault();
      window.removeEventListener('keydown', go, true);
      splash.removeEventListener('pointerdown', go);
      splash.classList.add('leaving');
      resolve();
      setTimeout(() => {
        reveal?.dispose();
        splash.remove();
      }, 700);
    };
    window.addEventListener('keydown', go, true);
    splash.addEventListener('pointerdown', go);
  });
}
