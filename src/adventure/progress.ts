import type { EnemyType } from '../enemies';
import type { HeroId } from '../heroes';
import { MAPS, type MapId } from '../terrain';

export type Slot = 'Weapon' | 'Armor' | 'Charm';
type Item = {name: string; slot: Slot; bonus: string; attack?: number; life?: number; stamina?: number};
export const items = {
  edge: {name:'Windsteel edge', slot:'Weapon', bonus:'+8% damage', attack:8},
  coat: {name:'Harbor coat', slot:'Armor', bonus:'+10% maximum HP', life:10},
  bell: {name:'Bell of returning', slot:'Charm', bonus:'+20 stamina', stamina:20},
  fang: {name:'Ember fang', slot:'Weapon', bonus:'+16% damage', attack:16},
  mail: {name:'Tideguard mail', slot:'Armor', bonus:'+18% maximum HP', life:18},
  star: {name:'Fallen star', slot:'Charm', bonus:'+8% damage', attack:8},
} satisfies Record<string, Item>;
export type ItemId = keyof typeof items;
export const maps = Object.keys(MAPS) as MapId[];
export const cap = 20;
export const levelAt = (xp: number) => Math.min(cap, 1 + Math.floor(Math.sqrt(xp / 100)));
export const threshold = (level: number) => (level - 1) ** 2 * 100;
type Stage = 'meet' | 'patrol' | 'light' | 'return' | 'done';
interface Chapter { stage: Stage; kills: number; boss: boolean; beacons: number }
const stages: Stage[] = ['meet','patrol','light','return','done'];
const fresh = (): Chapter => ({stage:'meet', kills:0, boss:false, beacons:0});
const bounded = (n: unknown, max: number, fallback = 0) => typeof n === 'number' && Number.isFinite(n)
  ? Math.floor(Math.max(0, Math.min(max, n))) : fallback;
const itemId = (id: unknown): id is ItemId => typeof id === 'string' && Object.hasOwnProperty.call(items, id);

/** One local profile per hero. Never read by the duel scene. */
export class Progress {
  xp = 0;
  brews = 2;
  saving = true;
  bag = new Set<ItemId>();
  gear: Partial<Record<Slot, ItemId>> = {};
  chapters = Object.fromEntries(maps.map(id => [id, fresh()])) as Record<MapId, Chapter>;
  private readonly key: string;
  constructor(hero: HeroId, private store?: Pick<Storage, 'getItem' | 'setItem'>) {
    this.key = 'cronic.adventure.v1.' + hero;
    try {
      const raw = (this.store ?? localStorage).getItem(this.key);
      if (!raw) return;
      const value = JSON.parse(raw);
      this.xp = bounded(value?.xp, threshold(cap));
      this.brews = bounded(value?.brews, 9, 2);
      if (Array.isArray(value?.bag)) for (const id of value.bag) if (itemId(id)) this.bag.add(id);
      for (const slot of ['Weapon','Armor','Charm'] as const) {
        const id = value?.gear?.[slot];
        if (itemId(id) && this.bag.has(id) && items[id].slot === slot) this.gear[slot] = id;
      }
      for (const map of maps) {
        const v = value?.chapters?.[map];
        if (!v || !stages.includes(v.stage)) continue;
        this.chapters[map] = { stage:v.stage, kills:bounded(v.kills, 2), boss:v.boss === true,
          beacons:bounded(v.beacons, map === 'windhaven' ? 7 : 1) };
      }
    } catch { this.saving = false; }
  }
  private save() {
    const {xp, brews, gear, chapters} = this;
    try {
      (this.store ?? localStorage).setItem(this.key, JSON.stringify({xp, brews, gear, chapters, bag:[...this.bag]}));
      this.saving = true;
    } catch { this.saving = false; }
  }
  get level() { return levelAt(this.xp); }
  get stats() {
    let attack = (this.level - 1) * 2, life = attack, stamina = 100;
    for (const id of Object.values(this.gear)) {
      const item: Item = items[id];
      attack += item.attack ?? 0;
      life += item.life ?? 0;
      stamina += item.stamina ?? 0;
    }
    return {attack, life, stamina};
  }
  toggle(id: ItemId) {
    if (!this.bag.has(id)) return;
    const slot = items[id].slot;
    if (this.gear[slot] === id) delete this.gear[slot];
    else this.gear[slot] = id;
    this.save();
  }
  drink() {
    if (!this.brews) return false;
    this.brews--;
    this.save();
    return true;
  }
  private reward(xp: number, brew: number, drop?: ItemId) {
    const level = this.level;
    this.xp = Math.min(threshold(cap), this.xp + xp);
    const received = drop && !this.bag.has(drop) ? drop : undefined;
    if (received) this.bag.add(received);
    const amount = Math.min(brew, 9 - this.brews);
    this.brews += amount;
    this.save();
    return [this.level !== level ? `Level ${this.level}` : level === cap ? '' : `+${xp} XP`,
      received ? items[received].name : '', amount ? `+${amount} tonic` : ''].filter(Boolean).join(' · ');
  }
  kill(map: MapId, type: EnemyType) {
    const quest = this.chapters[map];
    if (quest.stage !== 'meet' && quest.stage !== 'done') {
      quest.kills = Math.min(2, quest.kills + 1);
      if (type === 'boss') quest.boss = true;
    }
    if (type === 'boss') return this.reward(240, 2, 'fang');
    if (type === 'hammer') return this.reward(90, 1, 'coat');
    return this.reward(45, 0, 'edge');
  }
  speak(map: MapId, who: 'mira' | 'orin') {
    const q = this.chapters[map];
    if (q.stage === 'meet' && who === 'mira') {
      q.stage = 'patrol';
      this.save();
      return 'Quest accepted';
    }
    if (q.stage === 'patrol' && q.kills >= 2 && who === 'orin') {
      q.stage = 'light';
      return this.reward(125, 1, 'bell');
    }
    if (q.stage === 'return' && q.boss && who === 'mira') {
      q.stage = 'done';
      return this.reward(400, 2, this.bag.has('mail') ? 'star' : 'mail');
    }
    return '';
  }
  light(map: MapId, index: number) {
    const q = this.chapters[map];
    if (q.stage !== 'light' || !Number.isInteger(index) || index < 0 ||
      index >= (map === 'windhaven' ? 3 : 1) || q.beacons & (1 << index)) return '';
    q.beacons |= 1 << index;
    if (q.beacons === (map === 'windhaven' ? 7 : 1)) q.stage = 'return';
    return this.reward(95, 0);
  }
}
