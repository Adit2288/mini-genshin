import type { HeroDef } from './heroes';

export const touchScreen = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;

type TouchActions = {
  skip: () => boolean;
  look: (dx: number, dy: number) => void;
  zoom: (amount: number) => void;
  attack: () => void;
  jump: () => void;
  lock: () => void;
};

// Monochrome glyphs stay legible over scenery and don't depend on emoji fonts.
const glyphs = {
  attack: 'M7 14 18 3l3-1-1 4L10 17M4 12l8 8M3 21l5-5M2 19l3 3',
  bow: 'M3 5Q20 4 19 21L3 5M4 20 21 3M15 4l6-1-1 6M4 16l-.5 4.5L8 20',
  jump: 'M4 12 12 4l8 8M12 5v14M5 20q7 3 14 0',
  lock: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 1v6m0 10v6M1 12h6m10 0h6M11 12h2',
  dash: 'M9 4l7 8-7 8m6-16 7 8-7 8M3 8h4m-6 4h9m-7 4h4',
  star: 'M12 1q1 9 11 11-9 2-11 11Q10 14 1 12 10 10 12 1ZM12 10v4',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7Z',
  ward: 'M12 2 3 6q0 12 9 16 9-4 9-16ZM12 7v9M8 11.5h8',
  burst: 'M12 1 20 12 12 23 4 12ZM8 12l4-5 4 5-4 5ZM1 8l2-2m18 0 2 2M1 16l2 2m18 0 2-2',
  crown: 'M3 7 8 12 12 3 16 12 21 7 18 18H6ZM7 21h10M12 12v2',
  leaf: 'M6 18C-2 8 13 5 21 3q-1 20-15 15ZM3 22l12-12M8 17v-5',
  wind: 'M2 9h11a3 3 0 1 0-3-3M4 13h15a3 3 0 1 0-3-3M2 17h9a2.5 2.5 0 1 1-2.5 2.5',
};
function icon(key: keyof typeof glyphs) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${glyphs[key]}"/></svg>`;
}

export function bindTouch(canvas: HTMLCanvasElement, hero: HeroDef, actions: TouchActions) {
  const stick = document.getElementById('stick')!;
  const thumb = stick.firstElementChild as HTMLElement;
  const dock = document.querySelector<HTMLElement>('.skills-dock')!;
  const help = document.getElementById('touch-help')!;
  const lock = document.getElementById('btn-lock')!;
  const state = { right: 0, forward: 0, held: false, reset, lock };
  let moving: number | null = null, attacking: number | null = null;
  const view = new Map<number, {x: number; y: number}>();
  const skills = {
    f: hero.ranged ? 'leaf' : 'star', e: hero.ranged ? 'wind' : 'bolt', r: 'ward',
    q: hero.ranged ? 'bow' : 'burst', x: 'crown', dash: 'dash',
  } as const;
  const buttons = { attack: hero.ranged ? 'bow' : 'attack', jump: 'jump', lock: 'lock' } as const;
  for (const [key, glyph] of Object.entries(skills)) {
    const button = document.getElementById('btn-skill-' + key)!;
    button.querySelector('.skill-icon')!.innerHTML = icon(glyph);
    const label = key === 'dash' ? 'Dodge' : hero.skills[key.toUpperCase() as keyof HeroDef['skills']].text;
    button.setAttribute('aria-label', label);
    help.insertAdjacentHTML('beforeend', `<div>${icon(glyph)}<span>${label}</span></div>`);
  }
  for (const key of ['attack', 'jump', 'lock'] as const) {
    const button = document.getElementById('btn-' + key)!;
    button.innerHTML = icon(buttons[key]);
    button.addEventListener('click', actions[key]);
    help.insertAdjacentHTML('beforeend', `<div>${button.innerHTML}<span>${button.getAttribute('aria-label')}</span></div>`);
  }
  document.querySelectorAll('.intro-skip').forEach(el => el.textContent = 'Tap to skip');

  function releaseStick() {
    moving = null;
    state.right = state.forward = 0;
    thumb.style.transform = '';
    stick.classList.remove('active');
  }
  function reset() {
    releaseStick();
    view.clear();
    state.held = false;
    attacking = null;
  }
  function steer(e: PointerEvent) {
    if (moving !== e.pointerId) return;
    const rect = stick.getBoundingClientRect();
    const dx = e.clientX - rect.left - rect.width/2;
    const dy = e.clientY - rect.top - rect.height/2;
    const d = Math.hypot(dx,dy) || 1, limit = rect.width * .34;
    const travel = Math.min(d,limit) / d;
    const strength = Math.max(0, (Math.min(1, d/limit) - .12) / .88);
    state.right = strength * dx / d;
    state.forward = -strength * dy / d;
    thumb.style.transform = `translate(${dx * travel}px,${dy * travel}px)`;
  }
  stick.addEventListener('pointerdown', e => {
    if (moving !== null || actions.skip()) return;
    moving = e.pointerId;
    stick.setPointerCapture(moving);
    stick.classList.add('active');
    steer(e);
  });
  stick.addEventListener('pointermove', steer);

  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    e.preventDefault(); // Suppress the mouse event that would capture the cursor.
    if (actions.skip() || view.size === 2) return;
    view.set(e.pointerId, {x:e.clientX, y:e.clientY});
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    const p = view.get(e.pointerId);
    if (!p) return;
    const other = [...view.values()].find(v => v !== p);
    if (other) {
      const before = Math.hypot(p.x - other.x, p.y - other.y);
      actions.zoom((before - Math.hypot(e.clientX - other.x, e.clientY - other.y)) * .025);
    } else actions.look(e.clientX - p.x, e.clientY - p.y);
    p.x = e.clientX;
    p.y = e.clientY;
  });
  // Fire on contact, including non-primary fingers. Ignore the later synthetic click.
  dock.addEventListener('pointerdown', e => {
    const button = (e.target as Element).closest('button');
    if (!button || e.pointerType === 'mouse' || actions.skip()) return;
    e.preventDefault();
    if (button.id === 'btn-attack') {
      attacking = e.pointerId;
      state.held = true;
    }
    button.setPointerCapture(e.pointerId);
    button.click();
  });
  dock.addEventListener('click', e => {
    if (e.detail && (e as PointerEvent).pointerType !== 'mouse') e.stopPropagation();
  }, true);
  function release(e: PointerEvent) {
    if (e.pointerId === moving) releaseStick();
    if (e.pointerId === attacking) { attacking = null; state.held = false; }
    view.delete(e.pointerId);
  }
  for (const el of [stick, dock, canvas]) {
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
  window.addEventListener('resize', reset);
  window.addEventListener('blur', reset);
  return state;
}
