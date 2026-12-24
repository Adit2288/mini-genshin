import * as THREE from 'three';
import { ULTIMATE_GAIN } from '../combat';
import type { PlayerController, ActiveHitEvent } from '../player';
import type { ProjectileHit } from '../archery';
import type { VfxSystem } from '../vfx';
import { ENKA } from '../terrain';

export const ARENA = { radius: 8, z: ENKA.altarZ, y: ENKA.altarHeight };
const UP = new THREE.Vector3(0, 1, 0);
export const STEP = 1 / 60;
export const DURATION = 90;
export type Side = 0 | 1;
export type Result = Side | 'draw';
export type Pair<T> = [T, T];
export const SIDES = [0, 1] as const;
export const opponent = (i: Side) => i === 0 ? 1 : 0;
export const Action = {
  left: 1, right: 2, up: 4, down: 8, attack: 16, dash: 32, jump: 64,
  throw: 128, skill: 256, ward: 512, burst: 1024, ultimate: 2048,
} as const;
export function connects(hit: ActiveHitEvent, at: THREE.Vector3): boolean {
  const diff = at.clone().sub(hit.origin);
  if (Math.abs(diff.y) > (hit.kind === 'ultimate' ? 5 : hit.kind === 'burstQ' ? 3 : 1.5)) return false;
  diff.y = 0;
  const d = diff.length();
  return d <= hit.range + .43 && (d < .01 || hit.arcCos <= -.99 || diff.dot(hit.forward) >= hit.arcCos * d);
}
function clampRing(p: THREE.Vector3) {
  const r = Math.hypot(p.x, p.z - ARENA.z);
  if (r > ARENA.radius) {
    p.x *= ARENA.radius / r;
    p.z = ARENA.z + (p.z - ARENA.z) * ARENA.radius / r;
  }
}
function separate(a: THREE.Vector3, b: THREE.Vector3) {
  clampRing(a);
  clampRing(b);
  if (Math.abs(a.y - b.y) > 1.4) return;
  const diff = b.clone().sub(a).setY(0);
  const distance = diff.length();
  if (distance >= .94) return;
  if (distance < .001) diff.set(1, 0, 0);
  diff.normalize();
  const push = (.94 - distance) * .5;
  a.addScaledVector(diff, -push);
  b.addScaledVector(diff, push);
  clampRing(a);
  clampRing(b);
}
type Packet = { damage: number; gain: number; root: number; chain: boolean };

/** Both controllers advance before damage is applied. A double KO is a draw. */
export class DuelMatch {
  readonly previous: Pair<number> = [0, 0];
  private readonly nextAttack = [0, 0];
  private readonly roots = [0, 0];
  private readonly pending: Pair<Packet[]> = [[], []];
  tick = -180;
  result: Result | null = null;
  constructor(readonly fighters: Pair<PlayerController>, readonly vfx: VfxSystem) {
    for (const i of SIDES) {
      const f = fighters[i];
      f.resetDuel();
      f.position.set(i ? 3.25 : -3.25, ARENA.y, ARENA.z);
      f.group.rotation.y = f.facingYaw = (i ? -1 : 1) * Math.PI / 2;
      f.onArrow = (pos, damage, arrow) => this.projectile(i, pos, damage, arrow);
      // Apply the idle pose before the first render, even while waiting for the other PC.
      f.update(STEP, new THREE.Vector3(), [], this.vfx);
    }
  }
  get time() { return Math.ceil(Math.max(0, DURATION - Math.max(0, this.tick) / 60)); }
  private projectile(i: Side, pos: THREE.Vector3, damage: number, arrow?: ProjectileHit) {
    const j = opponent(i);
    const target = this.fighters[j].position;
    if (this.result !== null || arrow?.struck.has(j) || pos.y < target.y - .2 || pos.y > target.y + 1.98 ||
      Math.hypot(pos.x - target.x, pos.z - target.z) > .88) return false;
    arrow?.struck.add(j);
    this.pending[i].push({ damage, gain: 5, root: arrow?.root ?? 0, chain: false });
    return true;
  }
  private command(i: Side, mask: number) {
    const f = this.fighters[i];
    const target = this.fighters[opponent(i)].position;
    const pressed = mask & ~this.previous[i];
    this.previous[i] = mask;
    const move = new THREE.Vector3(Number(!!(mask & Action.right)) - Number(!!(mask & Action.left)),
      0, Number(!!(mask & Action.down)) - Number(!!(mask & Action.up))).normalize();
    move.applyAxisAngle(UP, (mask >>> 12) * (Math.PI * 2 / 1024));
    if (this.roots[i] > this.tick) move.set(0, 0, 0);
    if (f.combatState === 'none' && !move.lengthSq()) {
      const angle = Math.atan2(target.x - f.position.x, target.z - f.position.z) - f.facingYaw;
      f.facingYaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * .18;
    }
    f.gainUltimate(STEP * 1.45);
    if (pressed & Action.dash && this.roots[i] <= this.tick) {
      if (!move.lengthSq()) move.subVectors(f.position, target).setY(0).normalize();
      f.triggerDash(move, this.vfx);
    } else if (pressed & Action.jump && this.roots[i] <= this.tick) f.jump();
    else if (pressed & Action.ultimate) f.triggerUltimate(this.vfx, target);
    else if (pressed & Action.burst) f.triggerBurstQ(target);
    else if (pressed & Action.ward) f.triggerStorm(this.vfx, f.onArrow);
    else if (pressed & Action.skill) f.triggerSkillE(f.onArrow, target);
    else if (pressed & Action.throw) f.triggerShurikenThrow(f.onArrow, target);
    else if ((mask & Action.attack) && (pressed & Action.attack || this.nextAttack[i] <= this.tick)) {
      f.triggerBasicAttack(target);
      this.nextAttack[i] = this.tick + 9;
    }
    return move;
  }
  step(inputs: Pair<number>, camera: THREE.Camera) {
    if (this.result !== null) return;
    const [a, b] = this.fighters;
    if (this.tick < 0) {
      for (const f of this.fighters) f.update(STEP, new THREE.Vector3(), [], this.vfx);
      this.tick++;
      return;
    }
    const moves = SIDES.map(i => this.command(i, inputs[i]));
    const hits = this.fighters.map((f, i) => f.update(STEP, moves[i], [], this.vfx));
    separate(a.position, b.position);
    for (const i of SIDES) {
      const hit = hits[i];
      if (hit && connects(hit, this.fighters[opponent(i)].position)) {
        this.pending[i].push({ damage: hit.damage, gain: hit.light ? 2 : ULTIMATE_GAIN[hit.kind],
          root: hit.root ?? 0, chain: hit.kind === 'ultimate' || !!hit.light });
      }
    }
    // Projectiles move on the same clock as attacks, even on a slow display.
    this.vfx.update(STEP, camera);
    for (const i of SIDES) {
      const j = opponent(i);
      const source = this.fighters[i], victim = this.fighters[j];
      for (const packet of this.pending[i]) {
        const amount = Math.max(1, Math.round(packet.damage * .63));
        if (!victim.takeDamage(amount, this.vfx, source.position, packet.chain)) continue;
        source.gainUltimate(packet.gain);
        victim.gainUltimate(Math.min(6, amount / 65));
        if (packet.root) this.roots[j] = this.tick + Math.round(60 * Math.min(packet.root, .72));
        this.vfx.spawnParticles(victim.position.clone().setY(victim.position.y + 1), source.hero.trail, 9, 3);
      }
      this.pending[i].length = 0;
    }
    this.tick++;
    if (!a.hp || !b.hp || this.time <= 0) {
      // Compare exact health fractions. A 4600 HP fighter cannot win just for having a larger pool.
      const diff = a.hp * b.maxHp - b.hp * a.maxHp;
      this.result = diff === 0 ? 'draw' : diff > 0 ? 0 : 1;
    }
  }
}
