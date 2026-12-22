import type { MotionKey } from './characterMotions';
import type { BowMotion } from './bowMotions';
import type { HeavyMotion } from './heavyMotions';

export interface AttackSpec {
  clip: MotionKey | BowMotion | HeavyMotion;
  duration: number;
  contact: number;
  cancel: number;
  range: number;
  arc: number;
  damage: number;
  advance: number;
  /** Bows only: when the string is gripped and let go. */
  draw?: readonly [number, number];
  /** Lighter blows before the main one, as fractions of the action. */
  ticks?: readonly number[];
}

/** Seconds and normalized clip markers, shared by gameplay and animation. */
export const ATTACKS = {
  combo1: { clip: 'combo1', duration: 0.48, contact: 0.43, cancel: 0.63, range: 1.65, arc: 0.12, damage: 340, advance: 0.48 },
  combo2: { clip: 'combo2', duration: 0.56, contact: 0.46, cancel: 0.65, range: 1.8, arc: 0.02, damage: 420, advance: 0.58 },
  combo3: { clip: 'combo3', duration: 0.96, contact: 0.52, cancel: 0.76, range: 2.05, arc: -0.15, damage: 690, advance: 0.9 },
  shuriken: { clip: 'throw', duration: 0.6, contact: 0.42, cancel: 0.72, range: 0, arc: 0, damage: 310, advance: 0 },
  skillE: { clip: 'skillE', duration: 0.85, contact: 0.47, cancel: 0.76, range: 2.5, arc: -0.3, damage: 720, advance: 1.1 },
  burstQ: { clip: 'cast', duration: 0.9, contact: 0.58, cancel: 0.87, range: 8, arc: -1, damage: 1520, advance: 0 },
  ultimate: { clip: 'cast', duration: 2.8, contact: 0.8, cancel: 0.95, range: 8, arc: -1, damage: 2200, advance: 0 },
} as const;

/** Ultimate charge (0-100) gained per landed attack. */
export const ULTIMATE_GAIN: Record<AttackKind, number> = {
  combo1: 5, combo2: 5, combo3: 8, shuriken: 3, skillE: 9, burstQ: 12, ultimate: 0,
};
export type AttackKind = keyof typeof ATTACKS;
export const DASH_DURATION = 0.36;
export const INPUT_BUFFER = 0.2;

export function canCancel(kind: AttackKind | 'none', elapsed: number, attacks: Record<AttackKind, AttackSpec> = ATTACKS): boolean {
  return kind === 'none' || elapsed >= attacks[kind].duration * attacks[kind].cancel;
}

/** A bounded approach avoids large frame-dependent changes and diagonal speed boosts. */
export function approach(current: number, target: number, maxDelta: number): number {
  return current + Math.max(-maxDelta, Math.min(maxDelta, target - current));
}
