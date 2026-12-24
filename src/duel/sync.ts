import type { DuelMatch, Pair, Side } from './match';
import { opponent, STEP } from './match';
import type { Camera } from 'three';

const limit = 0x3fffff;
export interface FramePacket { type: 'frames'; first: number; keys: number[] }

/** Paired input frames. Reliable ordered links mean neither user can run ahead, even when
 * displays refresh at different rates. A bounded lead covers the half RTT without guessing hits. */
export class Lockstep {
  private local: number[] = [];
  private remote: number[] = [];
  private sent = 0;
  private received = 0;
  private budget = 0;
  private pending = 0;
  constructor(readonly match: DuelMatch, readonly side: Side, private send: (p: FramePacket) => void) {}
  receive(first: unknown, keys: unknown) {
    if (first !== this.received || !Array.isArray(keys) || keys.length < 1 || keys.length > 12 ||
        !keys.every(v => Number.isInteger(v) && v >= 0 && v <= limit) ||
        this.remote.length + keys.length > 48) return false;
    this.received += keys.length;
    this.remote.push(...keys);
    return true;
  }
  advance(dt: number, sample: number, camera: Camera, ping: number) {
    this.pending |= sample & 4095;
    this.budget = Math.min(.2, this.budget + Math.max(0, dt));
    const lead = Math.min(24, 3 + Math.ceil(Math.max(0, ping) * .03));
    const batch: number[] = [];
    while (this.budget >= STEP && this.local.length < lead && batch.length < 12) {
      this.budget -= STEP;
      batch.push(sample | this.pending);
      this.pending = 0;
      this.local.push(batch[batch.length - 1]);
    }
    if (batch.length) {
      this.send({type: 'frames', first: this.sent, keys: batch});
      this.sent += batch.length;
    }
    if (this.local.length >= lead) this.budget = Math.min(STEP, this.budget);
    const inputs: Pair<number> = [0, 0];
    for (let n = 0; n < 12 && this.local.length && this.remote.length && this.match.result === null; n++) {
      inputs[this.side] = this.local.shift()!;
      inputs[opponent(this.side)] = this.remote.shift()!;
      this.match.step(inputs, camera);
    }
  }
}
