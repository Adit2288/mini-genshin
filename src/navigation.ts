import { getBridgeDeckHeight, ISLAND_RADIUS, lavaShore, riverDepth } from './terrain';
import type { Obstacle } from './world';

type Point = { x: number; z: number };
type Agent = { position: Point; radius: number; type: string };
type Route = { goal: Point; path: Point[]; last: Point; checked: number };

const STEP = 0.5;
const MAX_VISITS = 28000;
const distanceSq = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
export const bodyRadius = (enemy: Agent) => enemy.radius * .7;
export const dryFooting = (x: number, z: number) =>
  getBridgeDeckHeight(x, z) !== null || (lavaShore(x, z) >= 0 && riverDepth(x, z) <= .8);

/** Static map, shared by the wave. Only blocked pursuits need a grid search.
 * Use the actual colliders for sight and shortcuts so rounded corners stay round.
 */
export class EnemyNavigation {
  private routes = new WeakMap<Agent, Route>();
  private half = Math.ceil(ISLAND_RADIUS / STEP);
  private size = this.half * 2 + 1;
  private clearance = new Float32Array(this.size ** 2).fill(2);
  private terrain = new Uint8Array(this.size ** 2);
  private parent = new Int32Array(this.size ** 2);
  private queue = new Int32Array(MAX_VISITS);

  constructor(private obstacles: Obstacle[]) {
    // Store distance to the edge, so differently sized enemies share one grid.
    for (const o of obstacles) {
      const spread = Math.ceil((o.radius + 1.2) / STEP);
      const cx = Math.round(o.x / STEP), cz = Math.round(o.z / STEP);
      for (let z = cz - spread; z <= cz + spread; z++) {
        for (let x = cx - spread; x <= cx + spread; x++) {
          if (Math.abs(x) > this.half || Math.abs(z) > this.half) continue;
          const i = this.index(x * STEP, z * STEP);
          this.clearance[i] = Math.min(this.clearance[i], Math.hypot(x * STEP - o.x, z * STEP - o.z) - o.radius);
        }
      }
    }
  }

  private index(x: number, z: number) {
    return (Math.round(z / STEP) + this.half) * this.size + Math.round(x / STEP) + this.half;
  }

  private point(i: number): Point {
    return { x: (i % this.size - this.half) * STEP, z: (Math.floor(i / this.size) - this.half) * STEP };
  }

  clear(a: Point, b: Point, radius: number, landOnly: boolean): boolean {
    const dx = b.x - a.x, dz = b.z - a.z;
    const d2 = dx * dx + dz * dz;
    for (const o of this.obstacles) {
      const r = radius + o.radius;
      const x = o.x - a.x, z = o.z - a.z;
      if (Math.abs(x) > Math.abs(dx) + r || Math.abs(z) > Math.abs(dz) + r) continue;
      const t = (dx*x + dz*z) / (d2 || 1);
      // Allow escape from contact, including after knockback against a wall.
      if (t <= 0 && d2 > 0) continue;
      const u = Math.min(1, t);
      if ((x - u*dx) ** 2 + (z - u*dz) ** 2 < r*r) return false;
    }
    if (landOnly) {
      const steps = Math.max(1, Math.ceil(Math.sqrt(d2) / .3));
      for (let k = 1; k <= steps; k++) {
        if (!dryFooting(a.x + dx*k/steps, a.z + dz*k/steps)) return false;
      }
    }
    return true;
  }

  private search(a: Point, b: Point, radius: number, landOnly: boolean): Point[] {
    const start = this.index(a.x, a.z);
    const queue = this.queue, parent = this.parent;
    const offsets = [1, -1, this.size, -this.size];
    queue[0] = start;
    parent[start] = start;
    let count = 1, best = start, closest = distanceSq(a, b);
    // Four neighbours prevent diagonal corner cutting. If the player is swimming
    // or hugging a wall, finish at the closest reachable point on this bank.
    for (let head = 0; head < count && count < MAX_VISITS - 4; head++) {
      const i = queue[head];
      const p = this.point(i);
      const d = distanceSq(p, b);
      if (d < closest) { closest = d; best = i; }
      if (d < 1 && this.clear(p, b, .1, false)) break;
      // At contact with two walls the rounded start may have no free axial
      // neighbour. Allow a diagonal first step only if its full segment fits.
      const steps = i === start ? [...offsets, this.size+1, this.size-1, 1-this.size, -1-this.size] : offsets;
      for (const offset of steps) {
        const j = i + offset;
        if (parent[j] || this.clearance[j] < radius + .12) continue;
        if (i === start && !this.clear(a, this.point(j), radius, landOnly)) continue;
        if (!this.terrain[j]) {
          const { x, z } = this.point(j);
          this.terrain[j] = x*x + z*z > (ISLAND_RADIUS - 3) ** 2 ? 3 : dryFooting(x,z) ? 1 : 2;
        }
        if (this.terrain[j] > (landOnly ? 1 : 2)) continue;
        queue[count++] = j;
        parent[j] = i;
      }
    }
    const path: Point[] = [];
    for (let i = best; i !== start; i = parent[i]) path.push(this.point(i));
    for (let i = 0; i < count; i++) parent[queue[i]] = 0;
    return path;
  }

  steer(enemy: Agent, goal: Point, time: number): Point {
    const a = enemy.position, r = bodyRadius(enemy), landOnly = enemy.type !== 'slime';
    if (this.clear(a, goal, r, landOnly)) {
      this.routes.delete(enemy);
      return goal;
    }
    let route = this.routes.get(enemy);
    if (route && time - route.checked > .55) {
      // Replan after a shove, a traffic jam or a failed turn.
      if (distanceSq(a, route.last) < .08 || distanceSq(a, route.last) > 36) route = undefined;
      else { route.checked = time; route.last = { x: a.x, z: a.z }; }
    }
    if (!route || distanceSq(goal, route.goal) > 2.25) {
      route = { goal: {x: goal.x, z: goal.z}, path: this.search(a, goal, r, landOnly),
        last: {x: a.x, z: a.z}, checked: time };
      this.routes.set(enemy, route);
    }
    // Path is stored backwards. Steer past as many cells as the body can clear.
    const path = route.path;
    while (path.length && distanceSq(a, path[path.length - 1]) < .12) path.pop();
    for (let i = path.length - 2; i >= 0; i--) {
      if (!this.clear(a, path[i], r + .06, landOnly)) break;
      path.pop();
    }
    return path[path.length - 1] ?? a;
  }
}
