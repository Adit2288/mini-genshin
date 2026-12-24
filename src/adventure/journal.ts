import * as THREE from 'three';
import { MAPS, type MapId } from '../terrain';
import type { Obstacle } from '../world';
import type { EnemyType } from '../enemies';
import type { PlayerController } from '../player';
import type { VfxSystem } from '../vfx';
import { Progress, items, maps, threshold, cap } from './progress';
import { chapters, endings, buildPlaces, type Place } from './places';
import './journal.css';

export class Journal {
  private progress: Progress;
  private places: ReturnType<typeof buildPlaces>;
  private window = document.createElement('div');
  private prompt = document.createElement('button');
  private notice = document.createElement('div');
  private bag = document.createElement('button');
  private nearby?: Place;
  private time = 0;
  private attack = 1;
  constructor(private player: PlayerController, private map: MapId, scene: THREE.Scene, obstacles: Obstacle[],
    private vfx: VfxSystem, private freeze: () => boolean, private resume: () => void,
    private travel: (map: MapId) => void) {
    this.progress = new Progress(player.heroId);
    this.places = buildPlaces(scene,map,obstacles);
    this.apply(true);
    this.window.className = 'journal-screen';
    this.window.hidden = true;
    this.window.setAttribute('role','dialog');
    this.window.setAttribute('aria-modal','true');
    this.window.setAttribute('aria-label','Adventure journal');
    document.body.append(this.window);
    this.prompt.className='talk-prompt';
    this.prompt.onclick = () => this.talk();
    this.notice.className='loot-notice';
    this.bag.className='field-bag';
    this.bag.onclick=()=>this.open();
    this.bag.hidden=this.prompt.hidden=this.notice.hidden=true;
    document.querySelector('.brand-progress')!.append(this.bag);
    document.getElementById('hud')!.append(this.prompt,this.notice);
  }
  private apply(spawn = false) {
    const p = this.player, s = this.progress.stats;
    const fraction = spawn ? 1 : p.hp / p.maxHp;
    this.attack = 1 + s.attack/100;
    p.maxHp = Math.round(p.hero.hp * (1 + s.life/100));
    p.hp = fraction * p.maxHp;
    p.maxStamina = s.stamina;
    p.stamina = spawn ? s.stamina : Math.min(p.stamina, s.stamina);
  }
  damage(amount: number) { return Math.round(amount * this.attack); }
  private reward(text: string) {
    if (!text) return;
    this.apply();
    this.time = 3.25;
    this.notice.textContent = text;
  }
  defeated(type: EnemyType) { this.reward(this.progress.kill(this.map,type)); }
  get visible() { return !this.window.hidden; }
  private get quest() { return this.progress.chapters[this.map]; }
  private target() {
    const q = this.quest;
    if (q.stage==='meet' || q.stage==='return' && q.boss) return this.places.places[0];
    if (q.stage==='patrol' && q.kills===2) return this.places.places[1];
    if (q.stage==='light') return this.places.places.find(p=>p.kind==='beacon' && !(q.beacons & (1<<p.id)));
  }
  private get task() {
    const q=this.quest;
    const next=this.target();
    if (next) return `${next.kind==='beacon'?'Light':'Talk to'} ${next.name} · ${Math.round(next.position.distanceTo(this.player.position))} m`;
    if (q.stage==='patrol') return `Clear the road · ${q.kills}/2 enemies`;
    if (q.stage==='return') return 'Defeat the regional boss';
    return 'Chapter complete';
  }
  update(dt: number, time: number, visible: boolean) {
    this.time -= dt;
    this.places.update(this.player.position,time,this.quest.beacons,visible);
    this.nearby = visible && !this.player.isDefeated ? this.places.places.find(p=>p.position.distanceTo(this.player.position)<=3.25) : undefined;
    this.prompt.hidden=!this.nearby;
    this.notice.hidden=!visible||this.time<=0;
    this.bag.hidden=!visible;
    const label=`Lv ${this.progress.level}  ·  Bag [B]`;
    if (this.bag.textContent!==label) this.bag.textContent=label;
    if (this.nearby) {
      const talk=`[N]  ${this.nearby.kind==='beacon'?'Inspect':'Talk to'} ${this.nearby.name}`;
      if(this.prompt.textContent!==talk) this.prompt.textContent=talk;
    }
  }
  get objective() { return this.quest.stage==='meet'||this.quest.stage==='done' ? '' : this.task; }
  draw(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number) {
    const next=this.target();
    for (const place of this.places.places) {
      if (place.kind==='beacon' && place!==next) continue;
      const {x,z}=place.position;
      const dx=(x-this.player.position.x)*scale, dz=(z-this.player.position.z)*scale;
      const dist=Math.hypot(dx,dz);
      if(dist>cx*.85 && next!==place) continue;
      const k=dist?Math.min(1,cx*.82/dist):1;
      const px=cx+dx*k, py=cy+dz*k, r=next===place?4.5:3;
      ctx.beginPath();ctx.moveTo(px-r,py);ctx.lineTo(px,py-r*1.4);ctx.lineTo(px+r,py);ctx.lineTo(px,py+r*1.4);ctx.closePath();
      ctx.fillStyle=place===next?'#ffdc75':'#a7f3d0';ctx.fill();
      ctx.strokeStyle='#06243d';ctx.lineWidth=1;ctx.stroke();
    }
  }
  close() {
    if (!this.visible) return;
    this.window.hidden=true;
    this.resume();
  }
  private show(title: string, body: string) {
    if (!this.visible && !this.freeze()) return false;
    this.window.innerHTML=`<section><header><div><small>${MAPS[this.map].name} · ${chapters[this.map][0]}</small><h2>${title}</h2></div><button class="journal-back">Close</button></header>${body}
      ${this.progress.saving?'':'<p>Browser storage is unavailable. Progress may only last this session.</p>'}</section>`;
    this.window.hidden=false;
    const close = this.window.querySelector<HTMLButtonElement>('.journal-back')!;
    close.onclick=()=>this.close();
    close.focus({preventScroll:true});
    return true;
  }
  open() {
    const p=this.progress, stats=p.stats, hero=this.player;
    const gear=Array.from(p.bag);
    const next = p.level === cap ? 'Max level' : `${p.xp} / ${threshold(p.level+1)} XP`;
    const rows=gear.map(id=>{
      const item=items[id];
      const equipped=p.gear[item.slot]===id;
      return `<button data-gear="${id}" aria-pressed="${equipped}"><small>${item.slot} · ${equipped?'Equipped':'Equip'}</small><b>${item.name}</b>${item.bonus}</button>`;
    }).join('');
    if(!this.show(`${hero.hero.name} · Lv ${p.level}`,`<p>${next} &nbsp; · &nbsp; Damage +${stats.attack}% &nbsp; · &nbsp; HP ${Math.ceil(hero.hp)} / ${hero.maxHp} &nbsp; · &nbsp; Stamina ${hero.maxStamina}</p>
      <div class="j-task"><small>Journal · ${maps.filter(m=>p.chapters[m].stage==='done').length} / 5</small><p>${this.task}</p></div>
      <div class="j-gear"><button id="j-brew" ${!p.brews||hero.hp>=hero.maxHp||hero.isDefeated?'disabled':''}><small>Use tonic × ${p.brews}</small><b>Moon tonic</b>Restore 35% HP</button>${rows}</div>
      <p>${gear.length?'Select equipped gear to remove it. One item per slot.':'Defeat enemies to find weapons, armor and charms.'}</p>
      <small>Travel · begins a new wave</small><div class="j-travel">${maps.map(m=>`<button data-map="${m}" ${this.map===m?'disabled':''}>${MAPS[m].name} ${p.chapters[m].stage==='done'?'✓':''}</button>`).join('')}</div>`)) return;
    this.window.querySelector<HTMLButtonElement>('#j-brew')!.onclick=()=>{
      if(!hero.isDefeated && hero.hp<hero.maxHp && p.drink()) hero.heal(Math.round(hero.maxHp*.35),this.vfx);
      this.open();
    };
    for(const id of gear) this.window.querySelector<HTMLButtonElement>(`[data-gear="${id}"]`)!.onclick=()=>{
      p.toggle(id); this.apply(); this.open();
    };
    for(const map of maps) this.window.querySelector<HTMLButtonElement>(`[data-map="${map}"]`)!.onclick=()=>this.travel(map);
  }
  talk() {
    const spot=this.nearby;
    if (!spot || this.player.isDefeated) return;
    const [title,hook,hint]=chapters[this.map];
    const q=this.quest;
    let text='Follow the gold diamond on your map.', action='';
    if (spot.kind==='mira' && q.stage==='meet') {
      text=hook+' Clear two enemies from the road and speak to Orin across the bridge.';
      action='Accept · '+title;
    } else if (spot.kind==='orin' && q.stage==='patrol' && q.kills===2) {
      text=hint+' Take my bell. It will steady your breathing on the journey.';
      action='Take the bell';
    } else if(spot.kind==='beacon') {
      if(q.beacons & (1<<spot.id)) text='The flame still burns.';
      else if(q.stage==='light') { text='The lantern is cold. A spark from the bell could wake it.'; action='Light the beacon'; }
      else text='A bell is carved into the stone. Orin may know what it means.';
    } else if(q.stage==='return' && q.boss && spot.kind==='mira') {
      text=endings[this.map]; action='Claim reward';
    } else if(q.stage==='done') text=endings[this.map];
    else if(spot.kind==='orin'&&q.stage==='light') text=hint;
    if(!this.show(spot.name,`<p class="j-line">${text}</p><p>${this.task}</p>${action?`<button id="j-next">${action}</button>`:''}`)) return;
    const next = this.window.querySelector<HTMLButtonElement>('#j-next');
    if(next) next.onclick=()=>{
      const reward=spot.kind==='beacon'?this.progress.light(this.map,spot.id):this.progress.speak(this.map,spot.kind);
      this.reward(reward);
      this.close();
    };
  }
}
