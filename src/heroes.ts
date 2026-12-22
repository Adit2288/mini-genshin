import { ATTACKS } from './combat';
import type { AttackKind, AttackSpec } from './combat';

export type HeroId = 'vita' | 'elowen' | 'halvar' | 'durgan';

type SkillSlot = 'F' | 'E' | 'R' | 'Q' | 'X';

export interface HeroDef {
  name: string;
  blurb: string;
  hp: number;
  /** Multiplies walking and gliding speed. */
  speed: number;
  /** Fights from afar: aims at what the camera looks at, instead of swinging where she stands. */
  ranged: boolean;
  arms: 'sword' | 'bow' | 'hammer' | 'axe';
  /** How far below the surface the feet of a swimmer are. Less for short legs. */
  floats: number;
  /** Colour of dashes and slashes. */
  trail: number;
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

/** Slower than the sword, but wider and harder. Contacts must match the clips in `heavyMotions.ts`. */
const HAMMER: Record<AttackKind, AttackSpec> = {
  combo1: { clip: 'combo1', duration: 0.58, contact: 0.43, cancel: 0.66, range: 1.9, arc: 0, damage: 430, advance: 0.5 },
  combo2: { clip: 'combo2', duration: 0.66, contact: 0.46, cancel: 0.68, range: 2, arc: -0.05, damage: 510, advance: 0.6 },
  combo3: { clip: 'smash', duration: 1, contact: 0.52, cancel: 0.78, range: 2.5, arc: -0.3, damage: 860, advance: 0.9 },
  shuriken: { clip: 'hurl', duration: 0.6, contact: 0.42, cancel: 0.75, range: 0, arc: 0, damage: 390, advance: 0 },
  skillE: { clip: 'leapsmash', duration: 1, contact: 0.5, cancel: 0.76, range: 3.6, arc: -1, damage: 880, advance: 4 },
  burstQ: { clip: 'summon', duration: 0.9, contact: 0.58, cancel: 0.87, range: 7, arc: -1, damage: 300, advance: 0 },
  ultimate: { clip: 'skybreak', duration: 2.8, contact: 0.8, cancel: 0.95, range: 8, arc: -1, damage: 2300, advance: 0 },
};
const AXE: Record<AttackKind, AttackSpec> = {
  combo1: { clip: 'combo1', duration: 0.64, contact: 0.43, cancel: 0.68, range: 2, arc: -0.1, damage: 480, advance: 0.45 },
  combo2: { clip: 'combo2', duration: 0.72, contact: 0.46, cancel: 0.7, range: 2.1, arc: -0.15, damage: 560, advance: 0.5 },
  combo3: { clip: 'smash', duration: 1, contact: 0.52, cancel: 0.8, range: 2.5, arc: -0.25, damage: 940, advance: 0.7 },
  shuriken: { clip: 'hurl', duration: 0.6, contact: 0.42, cancel: 0.75, range: 0, arc: 0, damage: 420, advance: 0 },
  skillE: { clip: 'whirl', duration: 1.2, contact: 0.78, cancel: 0.88, range: 2.8, arc: -1, damage: 520, advance: 2.2, ticks: [0.22, 0.38, 0.56] },
  burstQ: { clip: 'quake', duration: 1.1, contact: 0.6 / 1.1, cancel: 0.85, range: 7, arc: -1, damage: 1600, advance: 0 },
  ultimate: { clip: 'skybreak', duration: 2.8, contact: 0.8, cancel: 0.95, range: 8.5, arc: -1, damage: 2500, advance: 0 },
};

/** What the R skills of the two do while they last. */
export const CHARGED = { heal: 700, seconds: 8, bonus: 1.25 };
export const STONESKIN = { heal: 900, seconds: 6, taken: 0.4 };

export const HEROES: Record<HeroId, HeroDef> = {
  vita: {
    name: 'Vita', blurb: 'Katana and lightning. Fights up close.',
    hp: 3600, speed: 1, ranged: false, arms: 'sword', floats: 0.88, trail: 0x67e8f9, attacks: ATTACKS,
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
    hp: 3000, speed: 1.08, ranged: true, arms: 'bow', floats: 0.88, trail: 0x9dffb4, attacks: BOW,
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
  halvar: {
    name: 'Halvar', blurb: 'War hammer and thunder. Hits hard and wide.',
    hp: 4000, speed: 0.97, ranged: false, arms: 'hammer', floats: 0.92, trail: 0x8fd4ff, attacks: HAMMER,
    cooldowns: { shuriken: 3.5, skillE: 4.5, burstQ: 8, storm: 15 },
    ultimate: { name: 'WRATH OF THE SKYFORGE', color: 0x8fd4ff },
    basic: 'Hammer Combo · the third blow shakes the ground',
    skills: {
      F: { icon: '🔨', name: 'Homeward Hammer', text: 'Homeward Hammer · flies out, returns, and hits both ways' },
      E: { icon: '⚡', name: 'Thunderfall', text: 'Thunderfall · leap forward and land with lightning' },
      R: { icon: '🔥', name: 'Stormheart', text: 'Stormheart · heal 700, and 8s of stronger, electric blows' },
      Q: { icon: '🌩️', name: 'Tempest Call', text: 'Tempest Call · lightning rains around you' },
      X: { icon: '🌋', name: 'Wrath of the Skyforge', text: 'Ultimate: Skyforge (charge it by landing hits)' },
    },
  },
  durgan: {
    name: 'Durgan', blurb: 'Dwarf with a great axe. Slow, and very hard to stop.',
    hp: 4600, speed: 0.92, ranged: false, arms: 'axe', floats: 0.66, trail: 0xffb35c, attacks: AXE,
    cooldowns: { shuriken: 2.5, skillE: 5, burstQ: 9, storm: 16 },
    ultimate: { name: 'MOUNTAINBREAKER', color: 0xffb35c },
    basic: 'Axe Combo · the third blow splits stone',
    skills: {
      F: { icon: '🪓', name: 'Hatchet Throw', text: 'Hatchet Throw · passes through enemies' },
      E: { icon: '🌀', name: 'Whirling Steel', text: 'Whirling Steel · spin forward, four hits all around' },
      R: { icon: '🛡️', name: 'Stoneskin', text: 'Stoneskin · heal 900 and take 60% less damage for 6s' },
      Q: { icon: '⛰️', name: 'Earthshaker', text: 'Earthshaker · stone spikes burst out around you' },
      X: { icon: '🏔️', name: 'Mountainbreaker', text: 'Ultimate: Mountainbreaker (charge it by landing hits)' },
    },
  },
};
