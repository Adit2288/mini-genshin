import { ATTACKS } from './combat';
import type { AttackKind, AttackSpec } from './combat';

export type HeroId = 'vita' | 'elowen';

type SkillSlot = 'F' | 'E' | 'R' | 'Q' | 'X';

export interface HeroDef {
  name: string;
  blurb: string;
  hp: number;
  /** Multiplies walking and gliding speed. */
  speed: number;
  /** Fights from afar: aims at what the camera looks at, instead of swinging where she stands. */
  ranged: boolean;
  attacks: Record<AttackKind, AttackSpec>;
  cooldowns: { shuriken: number; skillE: number; burstQ: number; storm: number };
  ultimate: { name: string; color: number };
  /** Name of the basic attack, for the controls card. */
  basic: string;
  skills: Record<SkillSlot, { icon: string; name: string; text: string }>;
}

/**
 * Same slots as the sword attacks. `draw` is when the string is gripped and let go, as
 * fractions of the action; it must match the clip timings in `bowMotions.ts`.
 */
const BOW: Record<AttackKind, AttackSpec> = {
  combo1: { clip: 'shot1', duration: 0.56, contact: 0.5, cancel: 0.66, range: 0, arc: 0, damage: 250, advance: 0, draw: [0.18, 0.5] },
  combo2: { clip: 'shot2', duration: 0.56, contact: 0.5, cancel: 0.66, range: 0, arc: 0, damage: 270, advance: 0, draw: [0.18, 0.5] },
  combo3: { clip: 'shot3', duration: 0.96, contact: 0.5625, cancel: 0.74, range: 0, arc: 0, damage: 600, advance: 0, draw: [0.125, 0.5625] },
  shuriken: { clip: 'shot2', duration: 0.6, contact: 0.5, cancel: 0.7, range: 0, arc: 0, damage: 260, advance: 0, draw: [0.18, 0.5] },
  skillE: { clip: 'leapshot', duration: 0.86, contact: 0.5, cancel: 0.76, range: 0, arc: 0, damage: 230, advance: -3.4, draw: [0.14, 0.5] },
  burstQ: { clip: 'rainshot', duration: 0.96, contact: 0.5, cancel: 0.8, range: 4.6, arc: -1, damage: 265, advance: 0, draw: [0.125, 0.5] },
  ultimate: { clip: 'skyshot', duration: 2.8, contact: 0.8, cancel: 0.95, range: 8, arc: -1, damage: 2100, advance: 0, draw: [0.125, 0.5] },
};

export const HEROES: Record<HeroId, HeroDef> = {
  vita: {
    name: 'Vita', blurb: 'Katana and lightning. Fights up close.',
    hp: 3600, speed: 1, ranged: false, attacks: ATTACKS,
    cooldowns: { shuriken: 0.65, skillE: 2.8, burstQ: 6.5, storm: 12 },
    ultimate: { name: 'HEAVENFALL TEMPEST', color: 0x7dd3fc },
    basic: 'Katana Combo',
    skills: {
      F: { icon: '✦', name: 'Shuriken', text: 'Shuriken' },
      E: { icon: '⚡', name: 'Electro Shuriken Slash', text: 'Electro Slash + Fan' },
      R: { icon: '✵', name: 'Storm Ward', text: 'Storm Ward · heal 750, block damage for 1.2s and throw 12 blades' },
      Q: { icon: '💠', name: 'Tempest Burst', text: 'Tempest Burst' },
      X: { icon: '🗡️', name: 'Heavenfall Tempest', text: 'Ultimate: Heavenfall (charge it by landing hits)' },
    },
  },
  elowen: {
    name: 'Elowen', blurb: 'Elven bow and forest magic. Fights from afar.',
    hp: 3000, speed: 1.08, ranged: true, attacks: BOW,
    cooldowns: { shuriken: 5, skillE: 3.6, burstQ: 7.5, storm: 13 },
    ultimate: { name: 'WORLDTREE ASCENDANT', color: 0x9dffb4 },
    basic: 'Bow Combo · the third arrow pierces',
    skills: {
      F: { icon: '🌿', name: 'Briar Arrow', text: 'Briar Arrow · vines hold the target in place' },
      E: { icon: '🍃', name: 'Gale Leap', text: 'Gale Leap · spring back and loose five arrows' },
      R: { icon: '🌸', name: 'Blessing of the Grove', text: 'Blessing of the Grove · heal 1000 over 5s and root nearby enemies' },
      Q: { icon: '🏹', name: 'Starfall Rain', text: 'Starfall Rain · arrows rain on the target' },
      X: { icon: '🌳', name: 'Worldtree Ascendant', text: 'Ultimate: Worldtree (charge it by landing hits)' },
    },
  },
};
