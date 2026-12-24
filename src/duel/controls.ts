import { Action } from './match';
import * as THREE from 'three';
import { sound } from '../audio';

const keys: Record<string, number> = {
  KeyW: Action.up, KeyS: Action.down, KeyA: Action.left, KeyD: Action.right,
  ArrowUp: Action.up, ArrowDown: Action.down, ArrowLeft: Action.left, ArrowRight: Action.right,
  KeyJ: Action.attack, Space: Action.jump, ShiftLeft: Action.dash, ShiftRight: Action.dash,
  KeyF: Action.throw, KeyE: Action.skill, KeyQ: Action.burst, KeyR: Action.ward, KeyX: Action.ultimate,
};
const fullTurn = Math.PI * 2;

/** Camera is local. Only a quantized heading and action bits go onto the wire. */
export class DuelControls {
  private down = new Set<string>();
  private taps = 0;
  private dragging = false;
  private looking = 0;
  private yaw = 0;
  private pitch = .32;
  private distance = 4.5;
  private active = false;
  private aborter = new AbortController();
  constructor(el: HTMLCanvasElement, menu: () => void) {
    const options = { signal: this.aborter.signal };
    window.addEventListener('keydown', e => {
      if (!this.active || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.code === 'Escape' && !e.repeat) { menu(); return; }
      if (e.code === 'KeyM' && !e.repeat) { sound.toggleMute(); return; }
      if (!keys[e.code]) return;
      e.preventDefault();
      if (!e.repeat) this.taps |= keys[e.code];
      this.down.add(e.code);
    }, options);
    window.addEventListener('keyup', e => this.down.delete(e.code), options);
    window.addEventListener('blur', () => this.clear(), options);
    el.addEventListener('mousedown', e => {
      if (!this.active) return;
      if (e.button === 2) this.dragging = true;
      if (e.button === 0) { this.down.add('Mouse'); this.taps |= Action.attack; }
    }, options);
    window.addEventListener('mousemove', e => {
      if (!this.dragging) return;
      this.yaw -= e.movementX * .006;
      this.pitch = THREE.MathUtils.clamp(this.pitch + e.movementY * .004, .12, .88);
      this.looking = 1.1;
    }, options);
    window.addEventListener('mouseup', e => {
      if (e.button === 0) this.down.delete('Mouse');
      if (e.button === 2) this.dragging = false;
    }, options);
    el.addEventListener('contextmenu', e => e.preventDefault(), options);
    el.addEventListener('wheel', e => {
      this.distance = THREE.MathUtils.clamp(this.distance + e.deltaY * .004, 3.4, 7);
    }, options);
  }
  clear() { this.down.clear(); this.dragging = false; this.taps = 0; }
  enable(value: boolean) { this.clear(); this.active = value; }
  dispose() { this.aborter.abort(); }
  read() {
    let result = this.taps;
    this.taps = 0;
    for (const key of this.down) result |= key === 'Mouse' ? Action.attack : keys[key];
    return result | ((Math.round(this.yaw / fullTurn * 1024) & 1023) << 12);
  }
  follow(camera: THREE.PerspectiveCamera, me: THREE.Vector3, other: THREE.Vector3, dt: number, reset = false) {
    const desired = Math.atan2(me.x - other.x, me.z - other.z);
    this.looking -= dt;
    if (reset) { this.yaw = desired; this.looking = 0; }
    if (!this.dragging && this.looking <= 0) {
      const delta = desired - this.yaw;
      this.yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 10));
    }
    const y = this.yaw;
    const focus = me.clone().lerp(other, .16);
    focus.y = me.y * .84 + other.y * .16 + .94;
    // Over the shoulder keeps the other fighter visible through a close combo.
    const arm = this.distance * Math.cos(this.pitch);
    camera.position.set(focus.x + Math.sin(y) * arm + Math.cos(y) * 1.12,
      focus.y + this.distance * Math.sin(this.pitch) + .38,
      focus.z + Math.cos(y) * arm - Math.sin(y) * 1.12);
    focus.x += Math.cos(y) * .55;
    focus.z -= Math.sin(y) * .55;
    camera.lookAt(focus);
    camera.updateMatrixWorld();
    sound.listen(me, y, 30, false);
  }
}
