import { spatialMix } from '../src/audio';
import cues from '../src/audioCues.json';
import { buildWater } from '../src/water';
import { dressShore, shoreHeight } from '../src/shore';
import { seededRandom } from '../src/world';

import { buildWindhaven } from '../src/windhaven';
import type { Obstacle } from '../src/world';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { PlayerController } from '../src/player';
import { EnemyManager } from '../src/enemies';
import { buildCharacterClips } from '../src/characterMotions';
import { ATTACKS } from '../src/combat';
import { CHARGED, HEROES, STONESKIN } from '../src/heroes';
import { HeroIntro, INTROS } from '../src/intro';
import { dressElf } from '../src/elf';
import { dressHeavy } from '../src/heavyHeroes';
import { TempestCall } from '../src/heavy';
import { ArrowFlight, ArrowRain } from '../src/archery';
import { HERO_ULTIMATE, ULTIMATES } from '../src/ultimates';
import { VILLAIN_LINES, VillainVoice } from '../src/villainVoice';
import villainClips from '../src/villainLines.json';
import { ENKA, getGroundHeight, getRiverCenterZ, getRiverHalfWidth, getTerrainOnlyHeight, districtName, ISLAND_RADIUS, riverDepth, setActiveMap, SUMMIT, WATER_LEVEL } from '../src/terrain';
import { buildEnkanomiya, ENKA_TREES } from '../src/enkanomiya';
import { buildWisteriaPeak, WISTERIA_TREES } from '../src/wisteria';
import { buildInferno, GEYSER_VENTS } from '../src/inferno';
import { buildLava, lavaTile } from '../src/lava';
import { FireGeysers, GEYSER } from '../src/geysers';
import { INFERNO, lavaShore } from '../src/terrain';
import { prepareKatana } from '../src/assets';
import { buildSlime, buildWarden } from '../src/minions';
import { dressVillain, VILLAIN_ORDER, VILLAINS, villainForWave } from '../src/villains';

// Preserve the real mesh, skin and VRM metadata. Texture decoding needs a browser,
// so the CPU regression fixture substitutes plain materials only.
function withoutTextures(path: string): ArrayBuffer {
  const data = readFileSync(path); const size = data.readUInt32LE(12);
  const doc = JSON.parse(data.subarray(20,20+size).toString());
  const bin = data.subarray(28+size);
  doc.images=[];doc.textures=[];doc.samplers=[];
  doc.materials = (doc.materials ?? []).map((m:any) => ({name:m.name,pbrMetallicRoughness:{baseColorFactor:m.pbrMetallicRoughness?.baseColorFactor ?? [0.7,0.7,0.7,1]},doubleSided:true}));
  if(doc.extensions?.VRM?.materialProperties) doc.extensions.VRM.materialProperties=doc.materials.map((m:any)=>({name:m.name,shader:'VRM_USE_GLTFSHADER',renderQueue:2000,floatProperties:{},vectorProperties:{},textureProperties:{},keywordMap:{},tagMap:{}}));
  doc.extensionsUsed=(doc.extensionsUsed??[]).filter((e:string)=>!e.toLowerCase().includes('material'));
  let json=Buffer.from(JSON.stringify(doc));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
  const head=Buffer.alloc(20);head.writeUInt32LE(0x46546c67);head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+bin.length,8);head.writeUInt32LE(json.length,12);head.writeUInt32LE(0x4e4f534a,16);
  const bh=Buffer.alloc(8);bh.writeUInt32LE(bin.length);bh.writeUInt32LE(0x004e4942,4);
  return Uint8Array.from(Buffer.concat([head,json,bh,bin])).buffer;
}
const loader = new GLTFLoader();loader.register(p=>new VRMLoaderPlugin(p));
const parsed = await loader.parseAsync(withoutTextures('public/assets/vita-hero.vrm'), '');
const vrm=parsed.userData.vrm;assert.ok(vrm);
VRMUtils.rotateVRM0(vrm);
const katana=(await loader.parseAsync(withoutTextures('public/assets/Katana by Pichuliru - 15A7InejC7.glb'),'')).scene;
const box=new THREE.Box3().setFromObject(katana);const dims=box.getSize(new THREE.Vector3());
console.log('Original katana dimensions:',dims.toArray());
const assets:any={heroVrm:vrm,animSource:null,katanaTemplate:prepareKatana(katana),shurikenTemplate:null,ultimateMonsterVrm:null,regularMonsterTemplate:null,worldPack:{}};
const scene=new THREE.Scene();const player:any=new PlayerController(scene,assets);
const events:any[]=[];
const vfx:any=new Proxy({}, {get:(_,key)=>key==='spawnShuriken'?(...args:any[])=>events.push({projectile:args[0].clone(),damage:args[3]}):()=>{}});
const zero=new THREE.Vector3();
function reset(){
  player.cancelAttack();player.hurtTimer=0;player.deathTimer=0;player.landingTimer=0;player.dashTimer=0;player.bufferedCommand=null;
  player.cdDash=0;player.cdShuriken=0;player.cdSkillE=0;player.cdBurstQ=0;player.iFrameTimer=0;player.comboStep=0;
  player.stamina=100;player.hp=player.maxHp;player.horizontalVelocity.set(0,0,0);player.knockVelocity.set(0,0,0);player.velY=0;player.grounded=true;player.gliding=false;
  player.position.set(12,getGroundHeight(12,18),18);player.facingYaw=0;player.group.rotation.y=0;events.length=0;
}
function step(seconds:number,dir=zero){const hits=[];for(let t=0;t<seconds-1e-8;t+=1/120){const hit=player.update(Math.min(1/120,seconds-t),dir,[],vfx);if(hit)hits.push(hit);}return hits;}

test('every sword strike has its own motion, including articulated feet and fingers',()=>{
 const clips=buildCharacterClips(vrm);
 assert.notDeepEqual(clips.combo1.tracks[0].values,clips.combo2.tracks[0].values);
 assert.notDeepEqual(clips.combo2.tracks[0].values,clips.combo3.tracks[0].values);
 for(const bone of ['leftFoot','rightFoot','rightIndexProximal','rightThumbProximal']){
  const node=vrm.humanoid.getNormalizedBoneNode(bone);assert.ok(node,bone);
  assert.ok(clips.combo1.tracks.some(t=>t.name===`${node.uuid}.quaternion`),bone);
 }
 for(const clip of Object.values(clips))for(const track of clip.tracks){
  assert.ok([...track.values].every(Number.isFinite));
  if(track.name.endsWith('.quaternion'))for(let i=0;i<track.values.length;i+=4)assert.ok(Math.abs(Math.hypot(...track.values.slice(i,i+4))-1)<0.0001);
 }
});

test('attacks emit once at their configured contact and end with matching clip time',()=>{
 for(const kind of ['combo1','combo2','combo3','skillE','burstQ'] as const){
  reset();player.startAction(kind);
  assert.equal(step(ATTACKS[kind].duration*ATTACKS[kind].contact-0.02).length,0,kind);
  const hits=step(0.03);assert.equal(hits.length,1,kind);assert.equal(hits[0].kind,kind);
  assert.equal(step(ATTACKS[kind].duration).length,0,kind);assert.equal(player.actionKind,'none');
 }
});

test('animation playback and combat markers share the same clock at different frame rates',()=>{
 for (const dt of [1/30,1/60,1/120]) {
  reset();player.startAction('combo2');let elapsed=0;let contact=-1;
  while(elapsed<0.4){
   const hit=player.update(dt,zero,[],vfx);elapsed+=dt;if(hit)contact=elapsed;
   const action=player.actions.combo2;
   assert.ok(Math.abs(action.time/action.getClip().duration - elapsed/ATTACKS.combo2.duration)<1e-5);
  }
  const expected=ATTACKS.combo2.duration*ATTACKS.combo2.contact;
  assert.ok(contact>=expected-1e-6 && contact<=expected+dt+1e-6);
 }
});

test('three buffered strikes advance the combo and have exactly three contacts',()=>{
 reset();player.triggerBasicAttack();let hits=step(0.2);player.triggerBasicAttack();hits.push(...step(0.29));
 assert.equal(player.actionKind,'combo2');hits.push(...step(0.2));player.triggerBasicAttack();hits.push(...step(1.5));
 assert.deepEqual(hits.map(h=>h.kind),['combo1','combo2','combo3']);
});

test('dodge preserves early attack commitment and cancels recovery without ghost damage',()=>{
 reset();player.triggerBasicAttack();assert.equal(player.triggerDash(new THREE.Vector3(1,0,0),vfx),false);
 step(0.31);assert.equal(player.triggerDash(new THREE.Vector3(1,0,0),vfx),true);assert.equal(player.actionKind,'none');
 assert.equal(step(0.6).length,0);assert.ok(player.position.x>12);
});

test('throw releases one projectile from its own animation at the release marker',()=>{
 reset();player.triggerShurikenThrow(()=>false);step(0.24);assert.equal(events.length,0);
 step(0.03);assert.equal(events.length,1);assert.equal(player.currentClipKey,'throw');step(0.8);assert.equal(events.length,1);
});

test('movement accelerates, stops, and runs equally fast diagonally',()=>{
 reset();step(1/120,new THREE.Vector3(1,0,0));assert.ok(player.speed>0&&player.speed<1);
 step(0.5,new THREE.Vector3(1,0,0));const straight=player.speed;assert.ok(straight<=5.2+1e-5);
 step(0.3);assert.equal(player.speed,0);
 reset();step(0.5,new THREE.Vector3(1,0,1));assert.ok(Math.abs(player.speed-straight)<1e-4);
});

test('hurt interrupts attacks, invulnerability rejects repeated damage, defeat delays respawn',()=>{
 reset();player.triggerBasicAttack();assert.equal(player.takeDamage(100,vfx),true);assert.equal(player.actionKind,'none');
 const hp=player.hp;assert.equal(player.takeDamage(100,vfx),false);assert.equal(player.hp,hp);assert.equal(step(0.6).length,0);
 player.iFrameTimer=0;player.takeDamage(99999,vfx);assert.equal(player.hp,0);assert.equal(player.isDefeated,true);
 player.triggerBasicAttack();assert.equal(step(2).length,0);assert.equal(player.hp,0);step(0.6);assert.equal(player.hp,player.maxHp);assert.equal(player.position.z,22);
});

test('enemy contacts respect elevation; boss poise permits a heavy stagger; knockback uses velocity',()=>{
 reset();const manager:any=Object.create(EnemyManager.prototype);manager.enemies=[];
 const e:any={id:1,type:'boss',dead:false,position:player.position.clone().add(new THREE.Vector3(0,0,1)),radius:1,state:'chase',attackCooldown:0,poise:0};
 manager.enemies=[e];manager.damageEnemy=()=>{};manager.tryTriggerReaction=()=>{};manager.playEnemyClip=()=>{};
 const hit:any={kind:'combo3',origin:player.position.clone(),forward:new THREE.Vector3(0,0,1),range:2,arcCos:0,damage:380,element:'physical'};
 assert.equal(manager.applyPlayerHit({...hit,origin:hit.origin.clone().add(new THREE.Vector3(0,5,0))},vfx),0);
 const pos=e.position.clone();assert.equal(manager.applyPlayerHit(hit,vfx),1);assert.ok(e.position.equals(pos));assert.ok(e.knockVelocity.length()>0);
 assert.notEqual(e.state,'stagger');manager.applyPlayerHit(hit,vfx);assert.equal(e.state,'stagger');
});

test('feet remain grounded during idle and the sword grip extends away from the arm',()=>{
 reset();step(0.3);
 const feet=['leftFoot','rightFoot'].map(b=>vrm.humanoid.getNormalizedBoneNode(b).getWorldPosition(new THREE.Vector3()).y);
 assert.ok(Math.abs(Math.min(...feet)-player.position.y-player.footRestHeight)<0.02);
 const hand=vrm.humanoid.getNormalizedBoneNode('rightHand');
 const lower=vrm.humanoid.getNormalizedBoneNode('rightLowerArm');
 const h=hand.getWorldPosition(new THREE.Vector3());const direction=h.clone().sub(lower.getWorldPosition(new THREE.Vector3())).normalize();
 const tip=player.weaponSocket.localToWorld(new THREE.Vector3(0,0.9,0)).sub(h).normalize();
 assert.ok(tip.dot(direction)>0, 'blade must point away from the elbow');
});

test('real enemy manager preserves death animation and cleans defeated actors after their transition',async()=>{
 const element=()=>({style:{},appendChild(){},remove(){},textContent:''});
 (globalThis as any).document={createElement:element};
 (globalThis as any).window={innerWidth:1280,innerHeight:720};
 const legacy=await loader.parseAsync(withoutTextures('public/assets/anims-humanoid.glb'),'');
 const enemyAssets={...assets,heroVrm:null,animSource:{root:legacy.scene,clips:legacy.animations}};
 const manager=new EnemyManager(scene,element() as any,enemyAssets);
 const hammer=manager.enemies.find(e=>e.type==='hammer')!;
 assert.ok(hammer.actions?.hurt);assert.ok(hammer.actions?.stagger);
 reset();player.position.copy(hammer.position).add(new THREE.Vector3(0,0,-1));
 const hit:any={kind:'combo3',origin:player.position.clone(),forward:new THREE.Vector3(0,0,1),range:2,arcCos:0,damage:99999,element:'physical'};
 manager.applyPlayerHit(hit,vfx);assert.equal(hammer.dead,true);assert.ok((hammer.deathTimer??0)>0);
 manager.update(0.4,player,new THREE.PerspectiveCamera(),vfx);assert.ok(scene.getObjectById(hammer.group.id));
 manager.update(0.5,player,new THREE.PerspectiveCamera(),vfx);assert.equal(scene.getObjectById(hammer.group.id),undefined);
 manager.resolveCollisions(player,[]);
 assert.ok(manager.enemies.every(e=>e.position.toArray().every(Number.isFinite)));
 delete (globalThis as any).document;delete (globalThis as any).window;
});

for (const map of ['island','wisteria','windhaven','enkanomiya'] as const) {
  test(`${map} has a swimmable river and a dry bridge`, t => {
    setActiveMap(map);
    t.after(() => setActiveMap('island'));
    for (const x of [12, 0]) {
      reset();
      const start = getRiverCenterZ(x) + getRiverHalfWidth(x) + 2;
      player.position.set(x, getGroundHeight(x, start), start);
      const states: string[] = [];
      const direction = new THREE.Vector3(0, 0, -1);
      for (let frame = 0; frame < 1800 && player.position.z > start - 2 * getRiverHalfWidth(x) - 4; frame++) {
        player.update(1/120, direction, [], vfx);
        if (states.at(-1) !== player.waterState) states.push(player.waterState);
        if (player.waterState === 'swim') {
          assert.equal(player.currentClipKey, 'swim');
          assert.equal(player.triggerDash(direction, vfx), false);
          assert.ok(Math.abs(player.position.y - (WATER_LEVEL - 0.88)) < 0.05);
        }
      }
      assert.deepEqual(states, x ? ['dry', 'wade', 'swim', 'wade', 'dry'] : ['dry']);
    }
  });
}

test('guardian charges the marked lane and the awakened boss follows its rush with a sweep', () => {
  const element = () => ({style:{}, appendChild(){}, remove(){}});
  (globalThis as any).document = {createElement: element};
  (globalThis as any).window = {innerWidth:800, innerHeight:600};
  try {
    for (const kind of ['hammer', 'boss']) {
      reset();
      const manager = new EnemyManager(new THREE.Scene(), element() as any, assets);
      const enemy = manager.enemies.find(e => e.type === kind)!;
      manager.enemies = [enemy];
      enemy.position.set(8, getGroundHeight(8, 18), 18);
      enemy.attackCooldown = 0;
      if (kind === 'boss') enemy.hp = enemy.maxHp * 0.4;
      player.position.copy(enemy.position).z += 6;
      const camera = new THREE.PerspectiveCamera();
      manager.update(1/60, player, camera, vfx);
      assert.equal(enemy.move, kind === 'hammer' ? 'charge' : 'rush');
      assert.ok(enemy.lane?.visible);
      manager.enemies = [enemy];
      player.position.x += 5;
      const originX = enemy.position.x;
      const originZ = enemy.position.z;
      for (let frame = 0; frame < (kind === 'hammer' ? 88 : 75); frame++) manager.update(1/60, player, camera, vfx);
      assert.equal(player.hp, player.maxHp);
      assert.ok(Math.abs(enemy.position.x - originX) < 0.01);
      assert.ok(enemy.position.z > originZ + 6);
      assert.equal(enemy.lane?.visible, false);
      if (kind === 'boss') assert.equal(enemy.move, 'scythe');
      else assert.equal(enemy.state, 'recover');
    }
  } finally {
    delete (globalThis as any).document;
    delete (globalThis as any).window;
  }
});

async function loadBossVrm() {
  const boss = (await loader.parseAsync(withoutTextures('public/assets/shibu-boss.vrm'), '')).userData.vrm;
  VRMUtils.rotateVRM0(boss);
  boss.scene.add(boss.humanoid.normalizedHumanBonesRoot);
  return boss;
}

test('each wave brings the next villain and the rotation can start anywhere', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((w) => villainForWave(w)), ['overlord', 'ember', 'rime', 'void', 'overlord']);
  assert.deepEqual([1, 2, 3].map((w) => villainForWave(w, 'void')), ['void', 'overlord', 'ember']);
});

test('villain costumes are well formed and come off without a trace', async () => {
  const boss = await loadBossVrm();
  const snapshot = () => {
    const out: string[] = [];
    boss.scene.traverse((o: any) => out.push(`${o.name}|${o.visible}|${o.position.toArray().map((n: number) => n.toFixed(6))}`));
    return out;
  };
  const before = snapshot();
  for (const id of VILLAIN_ORDER.filter((v) => v !== 'overlord')) {
    const costume = dressVillain(boss, id);
    for (let i = 0; i < 20; i++) {
      boss.scene.position.x += 0.05;
      costume.update(1 / 60);
    }
    boss.scene.position.x = 0;
    boss.scene.traverse((o: any) => {
      if (!o.geometry || !o.visible) return;
      for (const name of ['position', 'color', 'normal']) {
        const attr = o.geometry.attributes[name];
        if (attr) assert.ok(attr.array.every(Number.isFinite), `${id} ${o.name} ${name}`);
      }
    });
    assert.ok(boss.scene.getObjectByName('VillainWeapon'), id);
  }
  dressVillain(boss, 'overlord');
  assert.equal(boss.scene.getObjectByName('VillainWeapon'), undefined);
  assert.deepEqual(snapshot(), before);
});

test('signature attacks: eruptions can be walked out of, volleys fan out, blinks are followed by a telegraphed sweep', async () => {
  const element = () => ({style:{}, appendChild(){}, remove(){}});
  (globalThis as any).document = {createElement: element};
  (globalThis as any).window = {innerWidth:800, innerHeight:600};
  try {
    const boss = await loadBossVrm();
    const camera = new THREE.PerspectiveCamera();
    const start = (id: any) => {
      reset();
      const orbs: THREE.Vector3[] = [];
      const fx: any = new Proxy({}, {get: (_, key) => key === 'spawnEnemyOrb' ? (_o: any, dir: THREE.Vector3) => orbs.push(dir.clone()) : () => {}});
      const manager: any = new EnemyManager(new THREE.Scene(), element() as any, {...assets, ultimateMonsterVrm: boss}, undefined, undefined, id);
      const e = manager.enemies.find((x: any) => x.type === 'boss');
      assert.equal(e.name, VILLAINS[id as keyof typeof VILLAINS].name);
      manager.enemies = [e];
      e.position.set(8, getGroundHeight(8, 18), 18);
      e.attackCooldown = 0;
      e.attackCount = 1;
      player.position.copy(e.position).z += 6;
      const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1/60) { manager.update(1/60, player, camera, fx); manager.enemies = [e]; } };
      return {manager, e, orbs, run};
    };

    for (const dodge of [false, true]) {
      const {manager, e, run} = start('ember');
      run(0.05);
      assert.equal(e.move, 'eruption');
      run(0.75);
      assert.equal(manager.hazards.length, 3);
      assert.equal(player.hp, player.maxHp);
      // Sidestep between the outer spots.
      if (dodge) {
        const spots = manager.hazards.map((h: any) => h.mesh.position.clone());
        for (let a = 0; a < 6.28; a += 0.05) {
          const x = spots[0].x + Math.cos(a) * 2.6, z = spots[0].z + Math.sin(a) * 2.6;
          if (spots.every((s: any) => Math.hypot(s.x - x, s.z - z) > 2.2)) { player.position.set(x, getGroundHeight(x, z), z); break; }
        }
      }
      e.attackCooldown = 99; e.state = 'recover'; e.stateTimer = 99;
      run(1.4);
      assert.equal(manager.hazards.length, 0);
      assert.equal(player.hp === player.maxHp, dodge);
    }

    const rime = start('rime');
    rime.run(0.05);
    assert.equal(rime.e.move, 'volley');
    assert.ok(rime.e.fan.visible);
    rime.run(0.9);
    assert.equal(rime.orbs.length, 5);
    assert.equal(rime.e.fan.visible, false);

    const hollow = start('void');
    hollow.run(0.05);
    assert.equal(hollow.e.move, 'blink');
    hollow.run(0.75);
    assert.equal(hollow.e.move, 'scythe');
    assert.equal(hollow.e.state, 'windup');
    assert.equal(player.hp, player.maxHp);
    const behind = hollow.e.position.clone().sub(player.position).setY(0);
    assert.ok(behind.length() < 2.6);
    assert.ok(behind.normalize().dot(new THREE.Vector3(Math.sin(player.facingYaw), 0, Math.cos(player.facingYaw))) < -0.9);

    // Falling mid-eruption clears the marked ground with it.
    const last = start('ember');
    last.run(0.85);
    assert.ok(last.manager.hazards.length > 0);
    last.manager.damageEnemy(last.e, 1e6, 'normal', vfx);
    assert.equal(last.manager.hazards.length, 0);
  } finally {
    delete (globalThis as any).document;
    delete (globalThis as any).window;
  }
});

test('hero ultimate needs a full charge, strikes in order and cannot be interrupted', () => {
  reset();
  player.ultimateCharge = 99;
  assert.equal(player.triggerUltimate(vfx, null), false);
  player.gainUltimate(5);
  assert.equal(player.ultimateCharge, 100);
  const target = player.position.clone().add(new THREE.Vector3(5, 0, 0));
  assert.equal(player.triggerUltimate(vfx, target), true);
  assert.equal(player.ultimateCharge, 0);
  const before = step(ATTACKS.ultimate.duration * ATTACKS.ultimate.contact - 0.02);
  assert.equal(before.length, HERO_ULTIMATE.ticks.length);
  assert.ok(before.every((h: any) => h.pinning && h.damage === HERO_ULTIMATE.tickDamage));
  assert.equal(player.takeDamage(500, vfx), false);
  const last = step(0.04);
  assert.equal(last.length, 1);
  assert.equal(last[0].damage, ATTACKS.ultimate.damage);
  assert.ok(Math.hypot(last[0].origin.x - target.x, last[0].origin.z - target.z) < 1e-6);
  step(1.5);
  assert.equal(player.actionKind, 'none');
  assert.equal(player.vrm.scene.position.y, 0);
  reset();
});

test('the opening scene holds the ultimate back, spends the charge once and keeps its target', () => {
  reset();
  player.ultimateCharge = 100;
  const target = player.position.clone().add(new THREE.Vector3(0, 0, 5));
  const held: (() => void)[] = [];
  player.openUltimate = (cast: () => void) => { held.push(cast); player.beginIntro(); player.act('vow', 0); };
  try {
    assert.equal(player.triggerUltimate(vfx, target), true);
    for (let i = 0; i < 120; i++) assert.equal(player.update(1 / 60, new THREE.Vector3(0, 0, 1), [], vfx), null);
    assert.equal(held.length, 1);
    assert.equal(player.isCastingUltimate, false);
    assert.equal(player.ultimateCharge, 100);
    // The blade points at the sky for the lightning.
    assert.ok(player.bladeTip().y > player.position.y + 1.9, `tip at ${player.bladeTip().y - player.position.y}`);
    player.endIntro(false);
    held[0]();
    assert.equal(player.isCastingUltimate, true);
    assert.equal(player.ultimateCharge, 0);
    const hits = step(ATTACKS.ultimate.duration);
    assert.equal(hits.length, HERO_ULTIMATE.ticks.length + 1);
    assert.ok(hits.every((h: any) => Math.hypot(h.origin.x - target.x, h.origin.z - target.z) < 0.01));
  } finally { player.openUltimate = null; }
});

test('villains take turns with their lines, finish them while casting and fall silent when defeated', () => {
  for (const [id, lines] of Object.entries(VILLAIN_LINES)) {
    const clips = (villainClips as any)[id];
    assert.equal(clips.length, lines.length, id);
    for (const [from, length] of clips) assert.ok(from >= 0 && length > 1 && length < 4.5, `${id}: ${length}`);
  }
  const shown: any = { textContent: '', style: { setProperty() {} } };
  const voice = new VillainVoice(Promise.resolve(null), shown);
  for (const line of [0, 1, 0]) {
    voice.speak('ember', 0xffffff);
    assert.equal(shown.textContent, VILLAIN_LINES.ember[line]);
    voice.update(1, true);
    assert.notEqual(shown.textContent, '');
    voice.update(4, true);
    assert.equal(shown.textContent, '');
  }
  voice.speak('rime', 0xffffff);
  voice.update(0.1, false);
  assert.equal(shown.textContent, '');
  voice.speak('warden', 0xffffff);
  assert.equal(shown.textContent, '');
});

test('every enemy ultimate hits a player who ignores it and can be escaped on foot', () => {
  const element = () => ({style:{}, appendChild(){}, remove(){}});
  (globalThis as any).document = {createElement: element};
  (globalThis as any).window = {innerWidth:800, innerHeight:600};
  const dt = 1/60;
  try {
    const camera = new THREE.PerspectiveCamera();
    /** Plays one ultimate; `steer` returns the direction to run and may jump. */
    const play = (id: string, steer?: (ult: any, e: any) => THREE.Vector3 | null) => {
      reset();
      const fightScene = new THREE.Scene();
      const manager: any = new EnemyManager(fightScene, element() as any, assets, undefined, undefined, id in VILLAINS ? id as any : undefined);
      const type = id === 'warden' ? 'hammer' : id === 'slime' ? 'slime' : 'boss';
      const e = manager.enemies.find((x: any) => x.type === type);
      manager.enemies = [e];
      const objects = fightScene.children.length;
      const gap = id === 'slime' ? 2 : 5;
      player.position.set(12, getGroundHeight(12, 18), 18);
      e.position.set(12, getGroundHeight(12, 18 + gap), 18 + gap);
      e.hp = e.maxHp * 0.5; e.phase2Triggered = true; e.ultimateTimer = 0;
      const announced: string[] = [];
      manager.onUltimate = (u: string) => announced.push(u);
      manager.update(dt, player, camera, vfx);
      assert.equal(e.state, 'ultimate', id);
      assert.deepEqual(announced, type === 'boss' ? [id] : []);
      const ult = e.ultimate;
      let seconds = 0;
      while (e.ultimate) {
        player.update(dt, steer?.(ult, e) ?? zero, [], vfx);
        manager.update(dt, player, camera, vfx);
        seconds += dt;
        assert.ok(seconds < 8, `${id} never ends`);
      }
      assert.equal(e.state, 'recover');
      assert.equal(fightScene.children.length, objects, `${id} leaves nothing behind`);
      assert.ok(seconds + 2 * dt >= ULTIMATES[id as keyof typeof ULTIMATES].release);
      return player.maxHp - player.hp;
    };
    const away = (from: THREE.Vector3) => player.position.clone().sub(from).setY(0).normalize();
    const jumpWaves = (ult: any) => {
      const d = Math.hypot(player.position.x - ult.center.x, player.position.z - ult.center.z);
      const waves = ult.field.u.uWaves.value.toArray();
      if (waves.some((r: number) => r > 0 && d - r > 0 && d - r < 2.6) && player.grounded) player.jump();
      return null;
    };
    const nearest = (ult: any) => {
      const s = ult.shelters.slice().sort((a: any, b: any) => a.distanceTo(player.position) - b.distanceTo(player.position))[0];
      const d = s.clone().sub(player.position).setY(0);
      return d.length() > 0.4 ? d.normalize() : null;
    };
    for (let round = 0; round < 6; round++) {
      for (const id of ['overlord', 'ember', 'rime', 'void', 'warden', 'slime']) {
        assert.ok(play(id) >= ULTIMATES[id as keyof typeof ULTIMATES].damage * 0.99, `${id} misses a standing player`);
      }
      assert.equal(play('overlord', jumpWaves), 0);
      assert.equal(play('ember', () => new THREE.Vector3(1, 0, 0)), 0);
      assert.equal(play('rime', nearest), 0);
      assert.equal(play('void', (ult) => away(ult.center)), 0);
      assert.equal(play('warden', () => new THREE.Vector3(1, 0, 0)), 0);
      assert.equal(play('slime', (_u, e) => away(e.position)), 0);
    }
  } finally {
    delete (globalThis as any).document;
    delete (globalThis as any).window;
  }
});

test('warden suit follows the animated rig and is shared; the slime keeps its face on its skin', async () => {
  const pack = await loader.parseAsync(withoutTextures('public/assets/anims-humanoid.glb'), '');
  const warden = buildWarden(pack.scene);
  const suit: any = warden.getObjectByName('Warden_solid');
  const again: any = buildWarden(pack.scene).getObjectByName('Warden_solid');
  assert.equal(suit.geometry, again.geometry);
  assert.notEqual(suit.skeleton, again.skeleton);
  const bounds = () => {
    warden.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = 0; i < suit.geometry.attributes.position.count; i += 7) box.expandByPoint(suit.getVertexPosition(i, v).applyMatrix4(suit.matrixWorld));
    return box;
  };
  const mixer = new THREE.AnimationMixer(warden);
  const pose = (name: string, time: number) => {
    mixer.stopAllAction();
    mixer.clipAction(pack.animations.find((a: any) => a.name.endsWith(name))!).play();
    mixer.setTime(time);
    return bounds();
  };
  const idle = pose('Idle_swordRight', 0.5);
  assert.ok(Math.abs(idle.min.y) < 0.12, `feet at ${idle.min.y}`);
  assert.ok(idle.max.y > 2.6 && idle.max.y < 3.4, `top at ${idle.max.y}`);
  assert.ok(pose('swordAttackJump', 0.6).max.y < idle.max.y - 0.3, 'the hammer swings down');

  const slime = buildSlime();
  slime.update(1, 0, true);
  slime.object.updateMatrixWorld(true);
  slime.object.traverse((o: any) => {
    if (o.geometry) assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(o.matrixWorld.elements.every(Number.isFinite));
  });
});

test('villain ultimates ignore the grace after a lesser hit, but not a dodge', () => {
  reset();
  assert.equal(player.takeDamage(100, vfx), true);
  step(0.1);
  assert.equal(player.takeDamage(100, vfx), false);
  assert.equal(player.takeDamage(100, vfx, undefined, true), true);
  reset();
  assert.equal(player.triggerDash(new THREE.Vector3(1, 0, 0), vfx), true);
  assert.equal(player.takeDamage(100, vfx, undefined, true), false);
  reset();
});

test('a casting villain is guarded and cannot be staggered, and falling ends the ultimate', () => {
  const element = () => ({style:{}, appendChild(){}, remove(){}});
  (globalThis as any).document = {createElement: element};
  (globalThis as any).window = {innerWidth:800, innerHeight:600};
  try {
    reset();
    const fightScene = new THREE.Scene();
    const manager: any = new EnemyManager(fightScene, element() as any, assets, undefined, undefined, 'void');
    const e = manager.enemies.find((x: any) => x.type === 'boss');
    manager.enemies = [e];
    const objects = fightScene.children.length;
    e.position.copy(player.position).z += 3;
    e.phase2Triggered = true; e.ultimateTimer = 0;
    manager.update(1/60, player, new THREE.PerspectiveCamera(), vfx);
    const hit: any = {kind:'combo3', origin: player.position.clone(), forward: new THREE.Vector3(0,0,1), range: 4, arcCos: -1, damage: 400, element:'physical'};
    let hp = e.hp;
    for (let i = 0; i < 5; i++) manager.applyPlayerHit(hit, vfx);
    assert.equal(e.state, 'ultimate');
    assert.ok(hp - e.hp < 5 * 400 * 0.4);
    hp = e.hp;
    manager.applyPlayerHit({...hit, kind:'ultimate'}, vfx);
    assert.ok(hp - e.hp > 360);
    manager.damageEnemy(e, 1e6, 'normal', vfx);
    assert.equal(e.ultimate, undefined);
    assert.equal(fightScene.children.length, objects);
  } finally {
    delete (globalThis as any).document;
    delete (globalThis as any).window;
  }
});

test('Wisteria Peak: player and boss can both travel between the gate and the summit', () => {
  const context = new Proxy({}, {get: () => () => ({addColorStop(){}}), set: () => true});
  const element = () => ({style:{}, appendChild(){}, remove(){}, getContext: () => context});
  (globalThis as any).document = {createElement: element};
  (globalThis as any).window = {innerWidth:800, innerHeight:600};
  setActiveMap('wisteria');
  try {
    // The courtyard is flat enough to fight on, and the trees stand on dry land.
    for (let a = 0; a < 6.28; a += 0.3) for (const r of [2, 5, 8.5]) {
      assert.ok(Math.abs(getTerrainOnlyHeight(Math.cos(a) * r, SUMMIT.courtZ + Math.sin(a) * r) - SUMMIT.height) < 0.05);
    }
    for (const t of WISTERIA_TREES) assert.equal(riverDepth(t.x, t.z), 0);

    const peakScene = new THREE.Scene();
    const obstacles: any[] = [];
    buildWisteriaPeak({scene: peakScene, obstacles, lanternLights: []});
    peakScene.traverse((o: any) => {
      if (o.geometry) assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));
      if (o.isInstancedMesh) assert.ok(o.instanceMatrix.array.every(Number.isFinite));
    });

    reset();
    player.position.set(0, getGroundHeight(0, 22), 22);
    const north = new THREE.Vector3(0, 0, -1);
    for (let i = 0; i < 120 * 14 && player.position.z > SUMMIT.courtZ; i++) player.update(1/120, north, obstacles, vfx);
    assert.ok(player.position.z <= SUMMIT.courtZ, `player stopped at z=${player.position.z}`);
    assert.ok(Math.abs(player.position.y - SUMMIT.height) < 0.3);

    // The boss chases the player back down the stairs and over the bridge.
    const manager: any = new EnemyManager(new THREE.Scene(), element() as any, assets);
    const boss = manager.enemies.find((e: any) => e.type === 'boss');
    assert.ok(Math.abs(boss.position.y - SUMMIT.height) < 0.1);
    reset();
    player.position.set(0, getGroundHeight(0, 5), 5);
    const camera = new THREE.PerspectiveCamera();
    for (let i = 0; i < 60 * 15 && boss.position.distanceTo(player.position) > 3.2; i++) {
      manager.enemies = [boss];
      boss.attackCooldown = 9;
      manager.update(1/60, player, camera, vfx);
      manager.resolveCollisions(player, obstacles);
    }
    assert.ok(boss.position.distanceTo(player.position) < 3.6, `boss stuck at ${boss.position.toArray()}`);
  } finally {
    setActiveMap('island');
    delete (globalThis as any).document;
    delete (globalThis as any).window;
  }
});

if(process.env.EXPORT_POSES){
 mkdirSync('verification',{recursive:true});
 const clips=buildCharacterClips(vrm);
 for(const [key,time] of [['idle',0.2],['combo1',0.19],['combo2',0.25],['combo3',1],['throw',0.25],['glide',0.5],['hurt',0.07]] as const){
  reset();player.position.set(0,0,0);player.group.rotation.set(0,0,0);player.mixer.stopAllAction();
  const action=player.mixer.clipAction(clips[key]);action.reset().setLoop(THREE.LoopOnce,1).play();player.mixer.setTime(time);player.groundFeet();vrm.update(0);scene.updateMatrixWorld(true);
  const meshes:any[]=[];
  vrm.scene.traverse((o:any)=>{if(!o.isMesh)return;const verts=[];const pos=o.geometry.attributes.position;const v=new THREE.Vector3();
   for(let i=0;i<pos.count;i++){v.fromBufferAttribute(pos,i);if(o.isSkinnedMesh)o.applyBoneTransform(i,v);v.applyMatrix4(o.matrixWorld);verts.push(v.toArray());}
   meshes.push({name:o.name,verts,indices:o.geometry.index?Array.from(o.geometry.index.array):Array.from({length:pos.count},(_,i)=>i),groups:o.geometry.groups});
  });
  writeFileSync(`verification/${key}.json`,JSON.stringify(meshes));
 }
}

test('downhill running stays in locomotion and a real glide ends on touchdown', () => {
  reset();
  const downhill = new THREE.Vector3(0, 0, -1);
  for (let i = 0; i < 120; i++) {
    player.update(1/60, downhill, [], vfx);
    assert.equal(player.grounded, true);
    assert.notEqual(player.currentClipKey, 'land');
  }
  player.jump();
  step(0.25);
  player.jump();
  step(0.1);
  assert.equal(player.gliderMesh.visible, true);
  step(4);
  assert.equal(player.grounded, true);
  assert.equal(player.gliderMesh.visible, false);
});

test('Storm Ward heals once, launches twelve blades and expires before cooldown', () => {
  reset();
  player.hp -= 1000;
  assert.equal(player.triggerStorm(vfx, () => false), true);
  assert.equal(player.triggerStorm(vfx, () => false), false);
  assert.equal(events.length, 12);
  assert.equal(player.hp, player.maxHp - 250);
  assert.equal(player.takeDamage(100, vfx), false);
  step(1.3);
  assert.equal(player.takeDamage(100, vfx), true);
});

test('Windhaven has a dry two-way route through the gate and up both terraces', t => {
  setActiveMap('windhaven');
  t.after(() => setActiveMap('island'));
  reset();
  const obstacles: Obstacle[] = [];
  const turn = buildWindhaven(new THREE.Scene(), obstacles, getGroundHeight, WATER_LEVEL);
  turn(1);
  player.position.set(0,getGroundHeight(0,22),22);
  for (const direction of [-1,1]) {
    const input = new THREE.Vector3(0,0,direction);
    const end = direction === -1 ? -94 : 21;
    for (let i = 0; i < 1500 && (end-player.position.z)*direction > 0; i++) {
      player.update(1/60,input,obstacles,vfx);
      assert.equal(player.waterState,'dry');
      assert.equal(player.grounded,true);
    }
    assert.ok(Math.abs(player.position.z-end)<0.2, 'avenue clear to '+end);
  }
  player.position.set(0,getGroundHeight(0,-32),-32);
  for (let i=0;i<120;i++) player.update(1/60,new THREE.Vector3(1,0,0),obstacles,vfx);
  assert.ok(player.position.x > 5 && player.position.x < 7, 'shop wall stops movement');
});

test('map selection switches boundaries, boss locations and district labels together', t => {
  const element = () => ({style:{}, appendChild(){}, remove(){}});
  (globalThis as any).document = {createElement: element};
  t.after(() => {
    setActiveMap('island');
    delete (globalThis as any).document;
  });
  for (const map of ['enkanomiya','windhaven','wisteria','island'] as const) {
    setActiveMap(map);
    const manager = new EnemyManager(new THREE.Scene(), element() as any, assets);
    const boss = manager.enemies.find(e => e.type === 'boss')!;
    assert.equal(boss.position.z, map === 'windhaven' ? -78 : map === 'enkanomiya' ? -24 : -21);
    assert.equal(ISLAND_RADIUS, map === 'windhaven' ? 180 : map === 'enkanomiya' ? 88 : 56);
    assert.equal(
      districtName(0, map === 'enkanomiya' ? -24 : -78),
      map === 'enkanomiya'
        ? "The Serpent's Heart"
        : map === 'windhaven'
          ? 'High Court'
          : map === 'wisteria'
            ? 'Wisteria Peak'
            : 'Sakura Isle'
    );
    for (const enemy of manager.enemies) assert.equal(riverDepth(enemy.position.x, enemy.position.z), 0);
  }
});

test("Enkanomiya: dry route from The Narrows across Bridge of Helios to Serpent's Heart and Dainichi Sanctum", t => {
  const context = new Proxy({}, {get: () => () => ({addColorStop(){}}), set: () => true});
  const element = () => ({style:{}, appendChild(){}, remove(){}, getContext: () => context});
  (globalThis as any).document = {createElement: element};
  t.after(() => {
    setActiveMap('island');
    delete (globalThis as any).document;
  });
  setActiveMap('enkanomiya');

  // Serpent's Heart combat dais is level, ghost-trees stand on dry land, and Dainichi Mikoshi district resolves.
  for (let a = 0; a < 6.28; a += 0.4) {
    assert.ok(Math.abs(getTerrainOnlyHeight(Math.cos(a) * 8, ENKA.altarZ + Math.sin(a) * 8) - ENKA.altarHeight) < 0.06);
  }
  for (const gt of ENKA_TREES) assert.equal(riverDepth(gt.x, gt.z), 0);
  assert.equal(districtName(0, ENKA.towerZ), 'Dainichi Mikoshi');

  const enkaScene = new THREE.Scene();
  const obstacles: Obstacle[] = [];
  const handles = buildEnkanomiya({scene: enkaScene, obstacles, lanternLights: []});
  handles.update(2.5);
  handles.setSky(new THREE.Color(0x1b3a70), new THREE.Color(0x233863), 0.98);
  handles.setSky(new THREE.Color(0xf5e5bf), new THREE.Color(0xdbe4f0), 2.05);
  enkaScene.traverse((o: any) => {
    if (o.geometry) assert.ok(o.geometry.attributes.position.array.every(Number.isFinite));
    if (o.isInstancedMesh) assert.ok(o.instanceMatrix.array.every(Number.isFinite));
  });

  reset();
  player.position.set(0, getGroundHeight(0, 22), 22);
  for (const direction of [-1, 1]) {
    const input = new THREE.Vector3(0, 0, direction);
    const end = direction === -1 ? -46 : 21;
    for (let i = 0; i < 1500 && (end - player.position.z) * direction > 0; i++) {
      player.update(1 / 60, input, obstacles, vfx);
      assert.equal(player.waterState, 'dry');
      assert.equal(player.grounded, true);
    }
    assert.ok(Math.abs(player.position.z - end) < 0.25, `Enkanomiya avenue clear to ${end}, got ${player.position.z}`);
  }

  // Dainichi Mikoshi citadel plinth stops movement past z = -50.
  player.position.set(0, getGroundHeight(0, -48), -48);
  for (let i = 0; i < 180; i++) player.update(1 / 60, new THREE.Vector3(0, 0, -1), obstacles, vfx);
  assert.ok(player.position.z < -49.5 && player.position.z > -51.5, `tower base stops at ${player.position.z}`);
});

test('turning between clicks redirects the next swing, leaving the current strike intact', () => {
  reset();
  const north = player.position.clone().add(new THREE.Vector3(0,0,-10));
  const east = player.position.clone().add(new THREE.Vector3(10,0,0));
  player.triggerBasicAttack(north);
  const first = step(ATTACKS.combo1.duration * .5);
  player.triggerBasicAttack(east);
  assert.ok(Math.cos(player.facingYaw) < -.99);
  const contacts = [...first, ...step(ATTACKS.combo1.duration * .5 + ATTACKS.combo2.duration + .1)];
  assert.equal(contacts.length, 2);
  assert.ok(contacts[0].forward.z < -.99);
  assert.ok(contacts[1].forward.x > .98);
});

// Elowen. She has her own avatar instance, because the costume changes it.
async function archer(hero = 'elowen') {
  const heroVrm = (await loader.parseAsync(withoutTextures('public/assets/vita-hero.vrm'), '')).userData.vrm;
  VRMUtils.rotateVRM0(heroVrm);
  const world = new THREE.Scene();
  const elf: any = new PlayerController(world, { ...assets, hero, heroVrm });
  const effects: any[] = [];
  const fx: any = new Proxy({}, {
    get: (_, key) => key === 'addEffect' ? (make: any) => { const e = make(world); effects.push(e); return e; } : () => {},
  });
  elf.position.set(12, getGroundHeight(12, 18), 18);
  const run = (seconds: number) => {
    const hits: any[] = [];
    for (let t = 0; t < seconds; t += 1 / 120) {
      const hit = elf.update(1 / 120, zero, [], fx);
      if (hit) hits.push(hit);
      for (const e of [...effects]) if (e.update(1 / 120)) effects.splice(effects.indexOf(e), 1);
    }
    return hits;
  };
  return { elf, fx, run, heroVrm, effects };
}

test('the elf costume is well formed and comes off without a trace', async () => {
  const bare = (await loader.parseAsync(withoutTextures('public/assets/vita-hero.vrm'), '')).userData.vrm;
  const snapshot = () => {
    const out: string[] = [];
    bare.scene.traverse((o: any) => out.push(`${o.name}|${o.visible}|${o.material?.uuid ?? [].concat(o.material ?? []).length}`));
    return out;
  };
  const before = snapshot();
  const costume = dressElf(bare, null);
  assert.notDeepEqual(snapshot(), before);
  for (let i = 0; i < 20; i++) costume.update(1 / 60);
  bare.scene.traverse((o: any) => {
    if (!o.geometry || !o.visible) return;
    for (const name of ['position', 'normal', 'color', 'skinWeight']) {
      const attr = o.geometry.attributes[name];
      if (attr) assert.ok(attr.array.every(Number.isFinite), `${o.name} ${name}`);
    }
  });
  costume.dispose();
  assert.deepEqual(snapshot(), before);
});

test('every bow shot looses its arrow at the marked moment, along the bow and towards the target', async () => {
  const { elf, run } = await archer();
  assert.equal(elf.maxHp, HEROES.elowen.hp);
  const target = elf.position.clone().add(new THREE.Vector3(-3, 0, -9));
  let reached = Infinity;
  let shots: number[] = [];
  elf.onArrow = (pos: THREE.Vector3, damage: number) => {
    reached = Math.min(reached, Math.hypot(pos.x - target.x, pos.z - target.z));
    if (reached > 0.6) return false;
    shots.push(damage);
    return true;
  };
  for (const [index, kind] of (['combo1', 'combo2', 'combo3'] as const).entries()) {
    const spec = HEROES.elowen.attacks[kind];
    reached = Infinity; shots = [];
    elf.comboStep = index;
    elf.triggerBasicAttack(target);
    assert.equal(elf.actionKind, kind);
    run(spec.duration * spec.draw![0] + 0.05);
    assert.equal(elf.bow.drawn, true, `${kind} string drawn`);
    run(spec.duration * spec.contact - spec.duration * spec.draw![0]);
    assert.equal(elf.bow.drawn, false, `${kind} string let go`);
    run(1.2);
    assert.ok(reached <= 0.6, `${kind} passed ${reached} m from the target`);
    assert.equal(shots[0], spec.damage);
  }
});

/** A first wave without a browser page. */
/** Runs with the Infernal Abyss selected and a stand-in for the page. */
function inAbyss(run: (element: () => any) => void): void {
  const context = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const element = () => ({ style: {}, appendChild() {}, remove() {}, getContext: () => context });
  (globalThis as any).document = { createElement: element };
  (globalThis as any).window = { innerWidth: 800, innerHeight: 600 };
  setActiveMap('inferno');
  reset();
  player.hp = player.maxHp;
  try { run(element); } finally {
    setActiveMap('island');
    reset();
    player.hurled = null;
    player.hp = player.maxHp;
    player.velY = 0;
    player.knockVelocity.set(0, 0, 0);
    delete (globalThis as any).document;
    delete (globalThis as any).window;
  }
}

test('Infernal Abyss: dry road from the gate to the throne, and the tyrant follows back over the bridge', () => inAbyss((element) => {
  const world = new THREE.Scene();
  const lava = buildLava(world, seededRandom(733), new THREE.Color(), new THREE.Vector3(0, 1, 0));
  const obstacles: Obstacle[] = [];
  buildInferno({ scene: world, obstacles, lanternLights: [], lava: lava.uniforms });
  world.traverse((o: any) => {
    if (o.geometry) for (const a of Object.values(o.geometry.attributes) as any[]) assert.ok(a.array.every(Number.isFinite), o.name);
    if (o.isInstancedMesh) assert.ok(o.instanceMatrix.array.every(Number.isFinite));
  });
  for (let a = 0; a < 6.28; a += 0.3) for (const r of [2, 7, 12.5]) {
    assert.ok(Math.abs(getTerrainOnlyHeight(Math.cos(a) * r, INFERNO.throneZ + Math.sin(a) * r) - INFERNO.high) < 0.05);
  }
  for (const v of GEYSER_VENTS) {
    assert.ok(lavaShore(v.x, v.z) > GEYSER.radius);
    assert.ok(obstacles.every((o) => Math.hypot(o.x - v.x, o.z - v.z) > o.radius + 0.5), `vent ${v.x},${v.z} is blocked`);
  }
  for (const [from, to] of [[22, INFERNO.throneZ], [INFERNO.throneZ, 22]]) {
    reset();
    player.position.set(0, getGroundHeight(0, from), from);
    const way = new THREE.Vector3(0, 0, Math.sign(to - from));
    for (let i = 0; i < 120 * 22 && (to - player.position.z) * way.z > 0; i++) {
      player.update(1 / 120, way, obstacles, vfx);
      assert.equal(player.waterState, 'dry');
    }
    assert.ok((to - player.position.z) * way.z <= 0, `stopped at z=${player.position.z}`);
    assert.equal(player.hp, player.maxHp);
  }
  // Every boss move aside, the chase never leaves the road or enters the lava.
  const manager: any = new EnemyManager(new THREE.Scene(), element() as any, assets, undefined, undefined, 'ember');
  const boss = manager.enemies.find((e: any) => e.type === 'boss');
  assert.equal(boss.name, VILLAINS.ember.name);
  assert.ok(manager.enemies.filter((e: any) => e.type === 'slime').every((e: any) => e.name === 'Magma Slime' && e.aura === 'pyro'));
  assert.ok(manager.enemies.filter((e: any) => e.type === 'hammer').every((e: any) => e.name === 'Infernal Warden'));
  const camera = new THREE.PerspectiveCamera();
  for (let i = 0; i < 60 * 40 && boss.position.z < 9; i++) {
    const z = Math.min(14, boss.position.z + 9);
    player.position.set(z > 8 ? 6 : 0, getGroundHeight(0, z), z);
    manager.enemies = [boss];
    boss.attackCooldown = 9;
    manager.update(1 / 60, player, camera, vfx);
    manager.resolveCollisions(player, obstacles);
    assert.ok(riverDepth(boss.position.x, boss.position.z) < 0.1);
  }
  assert.ok(boss.position.z >= 6, `boss stuck at ${boss.position.toArray()}`);
}));

test('lava burns a tenth of full health once, and throws the hero back to the side they came from', () => inAbyss(() => {
  const still = new THREE.Vector3();
  const burn = (x: number, z: number, way: THREE.Vector3, before?: () => void) => {
    reset();
    player.hp = player.maxHp;
    player.position.set(x, getGroundHeight(x, z), z);
    before?.();
    let i = 0;
    for (; i < 600 && player.hp === player.maxHp; i++) player.update(1 / 60, way, [], vfx);
    assert.ok(i < 600, 'never touched the lava');
    for (let k = 0; k < 90; k++) {
      player.update(1 / 60, still, [], vfx);
      assert.equal(player.waterState, 'dry');
    }
    assert.equal(player.hp, player.maxHp - Math.round(player.maxHp * 0.1));
    assert.ok(lavaShore(player.position.x, player.position.z) > 0.5);
    assert.ok(Math.abs(player.position.y - getGroundHeight(player.position.x, player.position.z)) < 0.05);
  };
  const north = new THREE.Vector3(0, 0, -1), south = new THREE.Vector3(0, 0, 1), east = new THREE.Vector3(1, 0, 0);
  for (const x of [-40, -12, 12, 40]) {
    const centre = getRiverCenterZ(x), half = getRiverHalfWidth(x);
    burn(x, centre + half + 3, north);
    assert.ok(player.position.z > centre);
    burn(x, centre - half - 3, south);
    assert.ok(player.position.z < centre);
  }
  // Off the side of the bridge, into a pool under the falls, while protected, and from the air
  burn(0, getRiverCenterZ(0), east);
  burn(INFERNO.pools[1].x, INFERNO.pools[1].z + 5, north);
  burn(12, getRiverCenterZ(12) + getRiverHalfWidth(12) + 3, north, () => { player.iFrameTimer = 99; });
  burn(12, getRiverCenterZ(12), still, () => { player.position.y = 6; player.grounded = false; player.gliding = true; player.velY = -1; });

  // The last touch defeats, and the hero starts again at the gate.
  reset();
  player.hp = 10;
  player.position.set(12, WATER_LEVEL - 0.5, getRiverCenterZ(12));
  player.update(1 / 60, still, [], vfx);
  assert.ok(player.isDefeated);
  for (let k = 0; k < 200; k++) player.update(1 / 60, still, [], vfx);
  assert.equal(player.hp, player.maxHp);
  assert.equal(player.position.z, 22);
}));

test('fire geysers warn first, then burn everyone on them once, enemies included', () => inAbyss((element) => {
  const geysers = new FireGeysers(new THREE.Scene(), [{ x: 0, z: -18 }], lavaTile(seededRandom(1)));
  const manager: any = new EnemyManager(new THREE.Scene(), element() as any, assets);
  const warden = manager.enemies.find((e: any) => e.type === 'hammer');
  const slime = manager.enemies.find((e: any) => e.type === 'slime');
  const burn = (e: any, from: THREE.Vector3) => manager.scorch(e, from, GEYSER.enemyDamage, vfx);
  const eruption = (standing: boolean) => {
    reset();
    player.hp = player.maxHp;
    player.position.set(standing ? 0.5 : GEYSER.radius + 0.4, getGroundHeight(0, -18), -18);
    warden.position.set(0.6, player.position.y, -18);
    slime.position.set(9, player.position.y, -18);
    warden.hp = warden.maxHp;
    let waited = 0;
    for (; !geysers.vents[0].burning; waited += 1 / 60) {
      geysers.update(1 / 60, player, manager.enemies, vfx, burn);
      if (geysers.vents[0].burning) break;
      assert.equal(player.hp, player.maxHp);
      assert.equal(warden.hp, warden.maxHp);
    }
    for (let i = 0; i < 70; i++) {
      player.iFrameTimer = 0;
      warden.position.set(0.6, player.position.y, -18);
      geysers.update(1 / 60, player, manager.enemies, vfx, burn);
    }
    assert.equal(warden.maxHp - warden.hp, GEYSER.enemyDamage);
    assert.equal(slime.hp, slime.maxHp);
    return waited;
  };
  eruption(true);
  assert.equal(player.maxHp - player.hp, GEYSER.playerDamage);
  assert.ok(eruption(false) > GEYSER.warning);
  assert.equal(player.hp, player.maxHp);
  // Lightning on a burning slime blows up over its neighbours.
  slime.position.set(0, 1, -10);
  warden.position.set(2, 1, -10);
  const before = [slime.hp, warden.hp];
  manager.tryTriggerReaction(slime, 'electro', vfx);
  assert.ok(slime.hp < before[0] && warden.hp < before[1]);
}));

function patrol(): any {
  const element = () => ({ style: {}, appendChild() {}, remove() {} });
  (globalThis as any).document = { createElement: element };
  try {
    return new EnemyManager(new THREE.Scene(), element() as any, assets);
  } finally {
    delete (globalThis as any).document;
  }
}

test('arrows strike each enemy once; piercing ones go on, plain ones stop', () => {
  const manager = patrol();
  const [a, b, ...rest] = manager.enemies;
  for (const e of rest) e.dead = true;
  for (const e of [a, b]) { e.maxHp = e.hp = 100000; e.aura = 'none'; }
  const y = getGroundHeight(0, 10);
  a.position.set(0, y, 10);
  b.position.set(0, y, 4);
  const shoot = (traits: object) => {
    a.hp = b.hp = 100000;
    const world = new THREE.Scene();
    const arrow = new ArrowFlight(world, new THREE.Vector3(0, y + 1, 18), new THREE.Vector3(0, 0, -1), null, 100, traits,
      (pos: any, damage: any, hit: any) => manager.checkProjectileHit(pos, damage, vfx, hit), vfx);
    for (let i = 0; i < 120 && !arrow.update(1 / 60); i++);
    return [100000 - a.hp, 100000 - b.hp];
  };
  const once = (n: number) => n >= 94 && n <= 108;
  const plain = shoot({});
  assert.ok(once(plain[0]) && plain[1] === 0, `plain ${plain}`);
  const piercing = shoot({ pierce: true });
  assert.ok(piercing.every(once), `piercing ${piercing}`);
});

test('vines hold an enemy, a boss for half as long, and nobody during an ultimate', () => {
  const manager = patrol();
  const boss = manager.enemies.find((e: any) => e.type === 'boss');
  const other = manager.enemies.find((e: any) => e.type !== 'boss');
  manager.rootEnemy(boss, 2, vfx);
  manager.rootEnemy(other, 2, vfx);
  assert.equal(boss.rootTimer, 1);
  assert.equal(other.rootTimer, 2);
  boss.rootTimer = 0;
  boss.state = 'ultimate';
  manager.rootEnemy(boss, 2, vfx);
  assert.equal(boss.rootTimer, 0);
});

test('aiming picks the enemy in view, not one behind', () => {
  const manager = patrol();
  const [near, far, ...rest] = manager.enemies;
  for (const e of rest) e.dead = true;
  near.position.set(0, 0, -6);
  far.position.set(0, 0, 12);
  const from = new THREE.Vector3();
  assert.equal(manager.findAimTarget(from, 0), far);
  assert.equal(manager.findAimTarget(from, Math.PI), near);
  assert.equal(manager.findAimTarget(from, Math.PI / 2), null);
});

test('Blessing of the Grove heals 1000 over five seconds and stops when she falls', async () => {
  const { elf, fx, run } = await archer();
  elf.hp = 500;
  assert.equal(elf.triggerStorm(fx, () => false), true);
  const hits = run(2.5);
  assert.equal(hits.filter((h) => h.root).length, 1);
  assert.ok(Math.abs(elf.hp - 1000) < 10, `${elf.hp} halfway`);
  run(4);
  assert.ok(Math.abs(elf.hp - 1500) < 1, `${elf.hp} at the end`);
  assert.equal(elf.triggerStorm(fx, () => false), false);
  elf.cdStorm = 0;
  elf.triggerStorm(fx, () => false);
  elf.iFrameTimer = 0;
  elf.takeDamage(99999, fx);
  run(1);
  assert.equal(elf.hp, 0);
});

test('rain strikes once per volley, and the Worldtree strikes and heals', async () => {
  const { elf, fx, run, effects } = await archer();
  const target = elf.position.clone().add(new THREE.Vector3(0, 0, -8));
  elf.triggerBurstQ(target);
  const rain = run(4);
  assert.equal(rain.length, ArrowRain.WAVES);
  assert.ok(rain.every((h) => Math.hypot(h.origin.x - target.x, h.origin.z - target.z) < 1e-6));
  elf.hp = 100;
  elf.ultimateCharge = 100;
  assert.equal(elf.triggerUltimate(fx, target), true);
  const hits = run(6);
  assert.equal(hits.length, HERO_ULTIMATE.ticks.length + 1);
  assert.equal(hits[hits.length - 1].damage, HEROES.elowen.attacks.ultimate.damage);
  assert.ok(Math.abs(elf.hp - 800) < 1);
  assert.equal(elf.actionKind, 'none');
  assert.equal(effects.length, 0);
});

test('a custom avatar keeps the bow but not the elf costume', async () => {
  const { elf, heroVrm } = await archer();
  const own = (await loader.parseAsync(withoutTextures('public/assets/vita-hero.vrm'), '')).userData.vrm;
  elf.setHeroVrm(own);
  assert.equal(elf.costume, null);
  assert.equal(elf.bow.object.parent.parent, own.humanoid.getNormalizedBoneNode('leftHand'));
  assert.equal(heroVrm.scene.parent, null);
});

test('the bodies of Halvar and Durgan are well formed and come off without a trace', async () => {
  for (const id of ['halvar', 'durgan'] as const) {
    const bare = (await loader.parseAsync(withoutTextures('public/assets/vita-hero.vrm'), '')).userData.vrm;
    const snapshot = () => {
      const out: string[] = [];
      bare.scene.traverse((o: any) => out.push(`${o.name}|${o.visible}|${o.position.toArray()}|${o.scale.toArray()}`));
      return out;
    };
    const before = snapshot();
    const costume = dressHeavy(bare, id);
    assert.notDeepEqual(snapshot(), before);
    costume.express!(1, 1);
    for (let i = 0; i < 20; i++) costume.update(1 / 60);
    bare.scene.traverse((o: any) => {
      for (const name of ['position', 'normal', 'color', 'skinWeight']) {
        const attr = o.geometry?.attributes[name];
        if (attr) assert.ok(attr.array.every(Number.isFinite), `${id} ${o.name} ${name}`);
      }
    });
    costume.dispose();
    assert.deepEqual(snapshot(), before, id);
  }
  const height = async (id: string) => (await archer(id)).elf.vrm.humanoid.getNormalizedBoneNode('head').getWorldPosition(new THREE.Vector3()).y;
  assert.ok(await height('halvar') > await height('durgan') + 0.35);
});

test('hammer and axe blows land at their marked moments and leave nothing behind', async () => {
  for (const id of ['halvar', 'durgan'] as const) {
    const { elf: hero, run, effects } = await archer(id);
    for (const kind of ['combo1', 'combo2', 'combo3', 'skillE'] as const) {
      const spec = HEROES[id].attacks[kind];
      hero.startAction(kind);
      const before = run(spec.duration * spec.contact - 0.03);
      assert.equal(before.length, spec.ticks?.length ?? 0, `${id} ${kind}`);
      assert.ok(before.every((h) => h.light && h.damage < spec.damage));
      const hits = run(0.05);
      assert.equal(hits.length, 1, `${id} ${kind}`);
      assert.equal(hits[0].range, spec.range);
      assert.equal(hits[0].damage, spec.damage);
      assert.equal(hits[0].element, id === 'halvar' && kind === 'skillE' ? 'electro' : 'physical');
      assert.equal(run(2.5).length, 0);
      assert.equal(hero.actionKind, 'none');
      assert.equal(effects.length, 0, `${id} ${kind}`);
    }
  }
});

test('the hammer strikes on the way out and back to his hand; the hatchet only on the way out', async () => {
  for (const id of ['halvar', 'durgan'] as const) {
    const { elf: hero, run, effects } = await archer(id);
    hero.facingYaw = 0;
    const strikes: string[] = [];
    let direction = 1;
    let last = -Infinity;
    const target = hero.position.clone().add(new THREE.Vector3(0, 0, 6));
    hero.triggerShurikenThrow((p: THREE.Vector3, _damage: number, hit: any) => {
      direction = Math.sign(p.z - last); last = p.z;
      if (hit.struck.has(1) || Math.abs(p.z - target.z) > 0.7) return false;
      hit.struck.add(1);
      strikes.push(`${hit.element} ${direction}`);
      return true;
    }, target);
    run(0.45);
    assert.equal(hero.weaponSocket.visible, id === 'durgan', id);
    run(2.5);
    assert.deepEqual(strikes, id === 'halvar' ? ['electro 1', 'electro -1'] : ['physical 1'], id);
    assert.equal(hero.weaponSocket.visible, true);
    assert.equal(effects.length, 0);
  }
  // Another move calls the hammer back at once.
  const { elf: halvar, run } = await archer('halvar');
  halvar.triggerShurikenThrow(() => false, null);
  run(0.5);
  assert.equal(halvar.weaponSocket.visible, false);
  halvar.triggerSkillE(() => false, null);
  run(0.2);
  assert.equal(halvar.actionKind, 'skillE');
  assert.equal(halvar.weaponSocket.visible, true);
});

test('Stormheart strengthens blows and Stoneskin softens them, both for a limited time', async () => {
  const storm = await archer('halvar');
  storm.elf.hp = 1000;
  assert.equal(storm.elf.triggerStorm(storm.fx, () => false), true);
  assert.equal(storm.elf.hp, 1000 + CHARGED.heal);
  storm.elf.startAction('combo1');
  const [hit] = storm.run(0.6);
  assert.equal(hit.element, 'electro');
  assert.equal(hit.damage, Math.round(HEROES.halvar.attacks.combo1.damage * CHARGED.bonus));
  storm.run(CHARGED.seconds);
  storm.elf.startAction('combo1');
  assert.equal(storm.run(0.6)[0].element, 'physical');
  assert.equal(storm.effects.length, 0);

  const stone = await archer('durgan');
  assert.equal(stone.elf.triggerStorm(stone.fx, () => false), true);
  const lost = () => {
    stone.elf.iFrameTimer = 0;
    const hp = stone.elf.hp;
    stone.elf.takeDamage(500, stone.fx);
    return hp - stone.elf.hp;
  };
  assert.equal(lost(), 500 * STONESKIN.taken);
  stone.run(STONESKIN.seconds + 0.2);
  assert.equal(lost(), 500);
  assert.equal(stone.effects.length, 0);
  // Falling ends it.
  stone.elf.stoneskin = 5;
  stone.elf.iFrameTimer = 0;
  stone.elf.takeDamage(99999, stone.fx);
  assert.equal(stone.elf.stoneskin, 0);
});

test('Tempest Call strikes in waves, Earthshaker once, and both ultimates strike in order', async () => {
  for (const id of ['halvar', 'durgan'] as const) {
    const { elf: hero, fx, run, effects } = await archer(id);
    const { attacks } = HEROES[id];
    assert.equal(hero.triggerBurstQ(null), true);
    const burst = run(4);
    assert.equal(burst.length, id === 'halvar' ? TempestCall.WAVES : 1);
    assert.equal(burst[0].damage, attacks.burstQ.damage);
    const target = hero.position.clone().add(new THREE.Vector3(5, 0, 0));
    hero.ultimateCharge = 100;
    assert.equal(hero.triggerUltimate(fx, target), true);
    const early = run(attacks.ultimate.duration * attacks.ultimate.contact - 0.03);
    assert.equal(early.length, HERO_ULTIMATE.ticks.length);
    assert.ok(early.every((h) => h.pinning));
    assert.equal(hero.takeDamage(500, fx), false);
    const last = run(4);
    assert.equal(last.length, 1);
    assert.equal(last[0].damage, attacks.ultimate.damage);
    assert.ok(Math.hypot(last[0].origin.x - target.x, last[0].origin.z - target.z) < 1e-6);
    assert.equal(hero.actionKind, 'none');
    assert.equal(effects.length, 0, id);
  }
});

test('entrances end, or can be skipped at any moment, with the hero ready to play', async () => {
  const element = () => ({ textContent: '', style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {} } });
  const made = new Map<string, any>();
  (globalThis as any).document = { getElementById: (id: string) => made.get(id) ?? made.set(id, element()).get(id) };
  try {
    for (const hero of ['vita', 'elowen', 'halvar', 'durgan'] as const) {
      const script = INTROS[hero];
      assert.ok(script.camera[script.camera.length - 1].t >= script.length - 1e-6);
      for (const line of script.lines) assert.ok(line.from >= script.speaks && line.to <= script.length);
      for (const skipAt of [0, 0.3, 1, 1.7, 3.3, 5.6, Infinity]) {
        const heroVrm = (await loader.parseAsync(withoutTextures('public/assets/vita-hero.vrm'), '')).userData.vrm;
        VRMUtils.rotateVRM0(heroVrm);
        const world = new THREE.Scene();
        const actor: any = new PlayerController(world, { ...assets, hero, heroVrm });
        const effects: any[] = [];
        const fx: any = new Proxy({}, { get: (_, key) => key === 'addEffect' ? (make: any) => effects.push(make(world)) : () => {} });
        const home = actor.position.clone();
        const intro = new HeroIntro(actor, fx, null, () => {});
        const camera = new THREE.PerspectiveCamera();
        const look = new THREE.Vector3();
        let time = 0;
        let done = false;
        while (!done && time < 15) {
          time += 1 / 60;
          if (time > skipAt) intro.skip();
          intro.perform(1 / 60);
          actor.update(1 / 60, zero, [], fx);
          look.copy(home).setY(home.y + 1.42);
          camera.position.copy(look).add(new THREE.Vector3(0.7, 1.6, 6));
          const game = camera.position.clone();
          done = intro.film(camera, look);
          assert.ok(camera.position.toArray().every(Number.isFinite));
          if (done) assert.ok(camera.position.distanceTo(game) < 1e-6);
          for (const e of [...effects]) if (e.update(1 / 60)) effects.splice(effects.indexOf(e), 1);
        }
        const when = `${hero} skipped at ${skipAt}`;
        assert.ok(done && time < (skipAt === Infinity ? script.length + 1.2 : skipAt + 0.6), `${when}: took ${time}`);
        assert.equal(actor.stage, null, when);
        assert.equal(actor.vrm.scene.visible, true, when);
        assert.equal(actor.vrm.scene.position.y, 0, when);
        assert.ok(actor.position.distanceTo(home) < 0.05, when);
        assert.equal(actor.vrm.expressionManager.getValue('aa') ?? 0, 0, when);
        actor.triggerBasicAttack(null);
        assert.equal(actor.actionKind, 'combo1', when);
      }
    }
  } finally {
    delete (globalThis as any).document;
  }
});

test('foley regions are ordered, padded and kept inside the packaged bank', () => {
  const mp3 = readFileSync('public/audio/foley.mp3');
  // The generator uses 112 kb/s CBR. Allow for ID3 headers and encoder delay.
  const seconds = mp3.length*8/112000;
  let last = 0;
  for (const list of Object.values(cues)) for (const [start,length] of list) {
    assert.ok(start >= last && length > .08);
    last = start + length;
  }
  assert.ok(seconds > last && seconds < last+.3);
  assert.ok(cues.stroke.length > 2 && cues.stone.length > 2 && cues.giant.length > 1);
});

test('audio rotates with the camera, rolls off with distance and stays finite at the listener', () => {
  assert.deepEqual(spatialMix(0,0,0), { pan:0, level:1 });
  assert.ok(spatialMix(4,0,0).pan > .7);
  assert.ok(spatialMix(4,0,Math.PI).pan < -.7);
  assert.ok(spatialMix(2,0,0).level > spatialMix(18,0,0).level);
  assert.equal(spatialMix(0,50,0).level,0);
});

test('all heroes alternate hand entries, coast to a stop and tread with their heads above water', async t => {
  const others = await Promise.all(['elowen','halvar','durgan'].map(async h => (await archer(h)).elf));
  setActiveMap('windhaven');
  t.after(()=>{ setActiveMap('island'); reset(); player.waterState='dry'; });
  reset();
  for (const actor of [player,...others]) {
    const center = getRiverCenterZ(12);
    actor.position.set(12,getGroundHeight(12,center),center);
    const contacts: number[] = [];
    const fx = { spawnWaterRipple: (p: THREE.Vector3, plunge: boolean, strength: number) => {
      if (!plunge && strength > .9) contacts.push(p.z - actor.position.z);
    }};
    const sample = (name: string) => actor.vrm.humanoid.getNormalizedBoneNode(name).getWorldPosition(new THREE.Vector3());
    const forward = new THREE.Vector3(1,0,0);
    for (let i=0; i<175; i++) {
      actor.update(1/60,forward,[],fx);
      if (i>30) {
        assert.ok(sample('head').y > WATER_LEVEL+.06);
        assert.ok(sample('leftEye').y > WATER_LEVEL+.09);
      }
    }
    assert.equal(actor.currentClipKey,'swim');
    assert.ok(contacts.length >= 4 && contacts.length <= 5);
    for(let i=1;i<contacts.length;i++) assert.ok(contacts[i]*contacts[i-1]<0);
    const start=actor.position.x;
    for(let i=0;i<115;i++) actor.update(1/60,zero,[],fx);
    assert.ok(actor.position.x-start>.15 && actor.position.x-start<.85);
    assert.equal(actor.currentClipKey,'tread');
    assert.equal(actor.speed,0);
    assert.ok(sample('head').y > WATER_LEVEL+.1);
    assert.equal(actor.weaponSocket.visible,false);
    assert.equal(actor.bowSocket.visible,false);
  }
});

test('a swimmer cannot climb onto the bridge by passing through its side', t => {
  setActiveMap('island');
  reset();
  t.after(()=>{reset();player.waterState='dry';});
  const z = getRiverCenterZ(3);
  player.position.set(4,getGroundHeight(4,z),z);
  step(1.7,new THREE.Vector3(-1,0,0));
  assert.equal(player.waterState,'swim');
  assert.ok(player.position.x>2.35 && player.position.x<2.45);
  assert.ok(player.position.y < WATER_LEVEL);
});

test('bank height uses both triangles of the displayed terrain, even at coarse resolution', () => {
  const grid = new THREE.PlaneGeometry(2,2,8,8);
  const pos = grid.attributes.position;
  for (let i=0; i<pos.count; ++i) pos.setY(i, Math.sin(i*2));
  const sample = shoreHeight(grid,17);
  const at = (i: number,j: number) => {
    const u = i/4-1, v = j/4-1;
    return sample(17*u*Math.sqrt(1-v*v/2),17*v*Math.sqrt(1-u*u/2));
  };
  for (let i=0; i<pos.count; ++i) assert.ok(Math.abs(at(i%9,Math.floor(i/9))-pos.getY(i)) < 1e-6);
  const a = 4+3*9;
  assert.ok(Math.abs(at(4.25,3.25)-(.5*pos.getY(a)+.25*(pos.getY(a+1)+pos.getY(a+9)))) < 1e-6);
  assert.ok(Math.abs(at(4.75,3.75)-(.5*pos.getY(a+10)+.25*(pos.getY(a+1)+pos.getY(a+9)))) < 1e-6);
});

test('water geometry and shoreline props stay finite, with a bounded pool of ripple uniforms', t => {
  t.after(()=>setActiveMap('island'));
  for(const id of ['island','wisteria','windhaven','enkanomiya'] as const) {
    setActiveMap(id);
    const world = new THREE.Scene();
    const water = buildWater(world,true,seededRandom(733),new THREE.Color(),new THREE.Vector3(0,1,0));
    dressShore(world,true,seededRandom(829));
    assert.equal(world.children.length,2);
    for (const obj of world.children) {
      const mesh = obj as THREE.Mesh;
      for (const attr of Object.values(mesh.geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
    }
    assert.equal((world.children[0] as any).isReflector,undefined);
    for(let i=0;i<42;i++) water.ripple(new THREE.Vector3(i,0,0),1);
    assert.equal(water.uniforms.uSplashes.value.length,6);
    assert.ok(water.uniforms.uSplashes.value.every(v=>v.x>=36));
    water.wake(new THREE.Vector3(1,0,0),0,2.35,.2);
    assert.ok(water.uniforms.uWake.value.z>.5);
    water.wake(zero,0,0,1);
    assert.ok(water.uniforms.uWake.value.z<.01);
  }
});

test('a Warden reaches the bottom of the swing on contact at 30, 60 and 120 Hz', async t => {
  const pack=await loader.parseAsync(withoutTextures('public/assets/anims-humanoid.glb'),'');
  const element = () => ({style:{}, appendChild(){}, remove(){}});
  (globalThis as any).document = {createElement: element};
  (globalThis as any).window = {innerWidth:800,innerHeight:600};
  t.after(()=>{delete (globalThis as any).document;delete (globalThis as any).window;reset()});
  const camera=new THREE.PerspectiveCamera();
  for(const fps of [30,60,120]) {
    reset();
    const mgr=new EnemyManager(new THREE.Scene(),element() as any,{...assets,animSource:{root:pack.scene,clips:pack.animations}});
    const giant=mgr.enemies.find(e=>e.type==='hammer')!;
    mgr.enemies=[giant];
    giant.position.copy(player.position).z-=2.3;
    giant.attackCooldown=0;
    for(let i=0;i<fps*1.2 && player.hp===player.maxHp;i++) mgr.update(1/fps,player,camera,vfx);
    assert.ok(player.hp<player.maxHp);
    assert.equal(giant.state,'recover');
    assert.equal(giant.currentClip,'jumpSlash');
    const clip=giant.actions!.jumpSlash!;
    assert.ok(Math.abs(clip.time/clip.getClip().duration-.50)<.03);
    const hand=giant.visualRoot.getObjectByName('PalmR')!.getWorldPosition(new THREE.Vector3());
    assert.ok(hand.y - giant.position.y < 1);
  }
});

test('large enemies turn smoothly, accelerate, then stop walking when rooted', t => {
  const element = () => ({style:{}, appendChild(){}, remove(){}});
  (globalThis as any).document = {createElement: element};
  (globalThis as any).window = {innerWidth:800,innerHeight:600};
  t.after(()=>{delete (globalThis as any).document;delete (globalThis as any).window;reset()});
  const camera=new THREE.PerspectiveCamera();
  for (const kind of ['hammer','boss']) {
    reset();
    const mgr=new EnemyManager(new THREE.Scene(),element() as any,assets);
    const e=mgr.enemies.find(o=>o.type===kind)!;
    mgr.enemies=[e];
    e.position.copy(player.position).x-=9;
    e.attackCooldown=20;
    mgr.update(1/60,player,camera,vfx);
    const first=e.gait!.speed;
    assert.ok(e.group.rotation.y > 0 && e.group.rotation.y < .1);
    for(let i=0;i<54;i++) mgr.update(1/60,player,camera,vfx);
    assert.ok(e.gait!.speed>first+2);
    const from=e.position.clone();
    mgr.rootEnemy(e,2,vfx);
    for(let i=0;i<24;i++) mgr.update(1/60,player,camera,vfx);
    assert.ok(e.position.distanceTo(from)<.001);
    assert.equal(e.gait!.speed,0);
  }
});

test('all three enemy types back out of a dead end and round the wall before attacking', t => {
  const element = () => ({style:{}, appendChild(){}, remove(){}});
  (globalThis as any).document = {createElement: element};
  (globalThis as any).window = {innerWidth:800, innerHeight:600};
  t.after(() => { delete (globalThis as any).document; delete (globalThis as any).window; reset(); });
  const camera = new THREE.PerspectiveCamera();
  const walls: Obstacle[] = [];
  for (let x = -3; x <= 3; x++) walls.push({x, z: 18, radius: .65});
  for (const x of [-3, 3]) for (let z = 19; z <= 23; z++) walls.push({x, z, radius: .65});
  for (const kind of ['hammer', 'boss', 'slime']) {
    reset();
    player.position.set(0, getGroundHeight(0, 15), 15);
    const mgr = new EnemyManager(new THREE.Scene(), element() as any, assets, undefined, undefined, undefined, walls);
    const e = mgr.enemies.find(o => o.type === kind)!;
    mgr.enemies = [e];
    e.position.set(1.45, getGroundHeight(1.45, 19.55), 19.55);
    e.attackCooldown = 0;
    let backtracked = false;
    for (let i = 0; i < 30 * 15 && e.position.distanceTo(player.position) > 3.1; i++) {
      mgr.update(1/30, player, camera, vfx);
      mgr.resolveCollisions(player, walls);
      backtracked ||= e.position.z > 24;
      if (!backtracked) assert.notEqual(e.state, 'windup');
      for (const wall of walls)
        assert.ok(Math.hypot(e.position.x-wall.x, e.position.z-wall.z) >= wall.radius + e.radius*.7 - .015);
    }
    assert.ok(backtracked && e.position.distanceTo(player.position) <= 3.1, kind + ' stuck at ' + e.position.toArray());
  }
});

test('Windhaven pursuit uses the alley around a real house and stays out of its walls', t => {
  const element = () => ({style:{}, appendChild(){}, remove(){}});
  (globalThis as any).document = {createElement: element};
  (globalThis as any).window = {innerWidth:844, innerHeight:390};
  setActiveMap('windhaven');
  t.after(() => { setActiveMap('island'); delete (globalThis as any).document; delete (globalThis as any).window; reset(); });
  reset();
  const scene = new THREE.Scene(), walls: Obstacle[] = [];
  buildWindhaven(scene, walls, getGroundHeight, WATER_LEVEL);
  const mgr = new EnemyManager(scene, element() as any, assets, undefined, undefined, undefined, walls);
  const camera = new THREE.PerspectiveCamera();
  const boss = mgr.enemies.find(e => e.type === 'boss')!;
  mgr.enemies = [boss];
  boss.position.set(3, getGroundHeight(3,-32), -32);
  player.position.set(16, getGroundHeight(16,-32), -32);
  let turned = false;
  for (let frame=0; frame<60*10 && boss.position.distanceTo(player.position)>3.15; frame++) {
    boss.attackCooldown = 10;
    mgr.update(1/60, player, camera, vfx);
    mgr.resolveCollisions(player, walls);
    turned ||= Math.abs(boss.position.z+32) > 4;
    assert.ok(!walls.some(o => Math.hypot(o.x-boss.position.x, o.z-boss.position.z) < o.radius + .82));
  }
  assert.ok(turned && boss.position.distanceTo(player.position) < 3.2, boss.position.toArray().join(', '));
});

import { DuelMatch, Action, type Pair, type Side, ARENA } from '../src/duel/match';
import { type FramePacket, Lockstep } from '../src/duel/sync';
import { Progress, threshold, cap, maps } from '../src/adventure/progress';
import { buildPlaces } from '../src/adventure/places';

const duelCamera = new THREE.PerspectiveCamera();
function duelPair() {
  setActiveMap('enkanomiya');
  const s = new THREE.Scene();
  const pair = [0,1].map(()=>new PlayerController(s,{...assets,heroVrm:null,hero:'vita'})) as Pair<PlayerController>;
  return new DuelMatch(pair,vfx);
}
test('duel accepts simultaneous hits, starts fresh and resolves a double KO fairly', t => {
  t.after(()=>setActiveMap('island'));
  const m=duelPair();
  const [a,b]=m.fighters;
  for(let n=0;n<180;n++) m.step([Action.attack,Action.up],duelCamera);
  assert.equal(m.tick,0);
  assert.equal(a.combatState,'none');
  assert.equal(b.position.z,ARENA.z);
  a.position.x=-.65; b.position.x=.65;
  a.hp=b.hp=100;
  for(let n=0;n<40;n++) m.step([Action.attack,Action.attack],duelCamera);
  assert.equal(m.result,'draw');
  assert.equal(a.hp,0); assert.equal(b.hp,0);
  new DuelMatch(m.fighters,vfx);
  assert.equal(a.hp,a.maxHp);
  assert.equal(b.isDefeated,false);
  assert.equal(b.combatState,'none');
  assert.equal(a.iFrameTimer,0);
});
test('dodge i-frames, arena bounds and a timed duel scored by health percentage', t=>{
  t.after(()=>setActiveMap('island'));
  const m=duelPair();
  m.tick=0;
  const [a,b]=m.fighters;
  a.position.x=-.7; b.position.x=.7;
  m.step([Action.attack,0],duelCamera);
  for(let n=0;n<7;n++)m.step([0,0],duelCamera);
  m.step([0,Action.dash|Action.left],duelCamera);
  for(let n=0;n<120;n++)m.step([Action.left,Action.right],duelCamera);
  assert.equal(b.hp,b.maxHp);
  for(const p of m.fighters) assert.ok(Math.hypot(p.position.x,p.position.z-ARENA.z)<=ARENA.radius+.0001);
  m.tick=90*60-1;
  b.maxHp=4600; b.hp=3800;
  m.step([0,0],duelCamera);
  assert.equal(m.result,0);
});
test('two frame queues with unequal refresh rates agree on every final health total, even with delayed batches',t=>{
  t.after(()=>setActiveMap('island'));
  const packets: Pair<FramePacket[]>=[[],[]];
  const games = ([0,1] as Side[]).map(i=>new Lockstep(duelPair(), i, p=>packets[1-i].push(p)));
  assert.equal(games[0].receive(1,[4]),false);
  assert.equal(games[0].receive(0,[null]),false);
  for (let i=0;i<2000;i++) {
    games.forEach((game,index)=>{
      if(index===1 && i%2) return;
      if(i%5===0) {
        for (const p of packets[index].splice(0)) assert.ok(game.receive(p.first,p.keys));
      }
      const mask=index===1?0:game.match.tick<72?Action.right:Action.attack;
      game.advance(index===1?1/30:1/60,mask,duelCamera,120);
    });
    if (games.every(g=>g.match.result!==null)) break;
  }
  assert.equal(games[0].match.result,0);
  assert.equal(games[1].match.result,0);
  assert.equal(games[0].match.tick,games[1].match.tick);
  assert.deepEqual(games[0].match.fighters.map(p=>p.hp),games[1].match.fighters.map(p=>p.hp));
});
test('hero saves, drops, one item per slot, quest gates and one-time chapter rewards',()=>{
  const memory=new Map<string,string>();
  const store={getItem:(key:string)=>memory.get(key)??null,setItem:(k:string,v:string)=>{memory.set(k,v);}};
  const p=new Progress('vita',store);
  p.toggle('fang');
  assert.equal(p.gear.Weapon,undefined);
  assert.equal(p.speak('windhaven','orin'),'');
  assert.equal(p.light('windhaven',0),'');
  p.speak('windhaven','mira');
  p.kill('windhaven','slime');
  p.kill('windhaven','hammer');
  p.kill('windhaven','boss');
  p.toggle('edge'); p.toggle('coat');
  const stats=p.stats;
  p.toggle('fang');
  assert.equal(p.stats.attack,stats.attack+8);
  assert.equal(p.stats.life,stats.life);
  assert.equal(p.speak('windhaven','mira'),'');
  p.speak('windhaven','orin');
  p.light('windhaven',2);
  assert.equal(p.light('windhaven',2),'');
  p.light('windhaven',0);p.light('windhaven',1);
  assert.ok(p.speak('windhaven','mira'));
  const xp=p.xp;
  assert.equal(p.speak('windhaven','mira'),'');
  assert.equal(p.xp,xp);
  assert.equal(p.chapters.windhaven.stage,'done');
  assert.equal(p.chapters.inferno.stage,'meet');
  const loaded=new Progress('vita',store);
  assert.equal(loaded.xp,xp);
  assert.equal(loaded.gear.Weapon,'fang');
  assert.equal(loaded.chapters.windhaven.stage,'done');
  assert.equal(new Progress('durgan',store).level,1);
  while(loaded.drink()){}
  assert.equal(loaded.brews,0);
  assert.equal(loaded.drink(),false);
});
test('malformed and unavailable adventure saves cannot grant illegal stats or break play',()=>{
  const p=new Progress('vita',{getItem:()=>JSON.stringify({xp:1e12,brews:-2,gear:{Weapon:'coat',Armor:'mail'},bag:['coat','invalid']}),setItem:()=>{}});
  assert.equal(p.level,cap);
  assert.equal(p.xp,threshold(cap));
  assert.equal(p.brews,0);
  assert.deepEqual(p.gear,{});
  const noStorage=new Progress('vita',{getItem:()=>'{',setItem:()=>{throw new Error('unavailable')}});
  noStorage.kill('island','slime');
  assert.equal(noStorage.saving,false);
  assert.equal(noStorage.xp,45);
});
test('all five stories start within talking range and landmarks stand on dry playable terrain',t=>{
  t.after(()=>setActiveMap('island'));
  for (const map of maps) {
    setActiveMap(map);
    const {places}=buildPlaces(new THREE.Scene(),map,[]);
    assert.equal(places.length,map==='windhaven'?5:3);
    const spawn=new THREE.Vector3(0,getGroundHeight(0,22),22);
    assert.ok(places[0].position.distanceTo(spawn)<=3.25,map);
    for(const p of places) {
      assert.ok(Math.hypot(p.position.x,p.position.z)<ISLAND_RADIUS-2,p.name);
      assert.equal(riverDepth(p.position.x,p.position.z),0,p.name);
      if(map==='windhaven' && p.kind==='beacon') assert.equal(districtName(p.position.x,p.position.z),p.name);
    }
  }
});

test('duel mirror matches own two independent rigs and start with both arms lowered', async t=>{
  t.after(()=>setActiveMap('island'));
  setActiveMap('enkanomiya');
  const a=await archer('vita'), b=await archer('vita');
  new DuelMatch([a.elf, b.elf],vfx);
  assert.notEqual(a.elf.group,b.elf.group);
  for (const item of [a,b]) {
    const at = (bone:string) => item.heroVrm.humanoid.getNormalizedBoneNode(bone).getWorldPosition(new THREE.Vector3());
    for (const side of ['left','right']) assert.ok(at(side+'Hand').y < at(side+'UpperArm').y-.08);
  }
  a.elf.triggerSkillE(a.elf.onArrow,b.elf.position);
  assert.equal(b.elf.combatState,'none');
  assert.equal(b.elf.cdSkillE,0);
});

test('projectiles from one seat cannot hit twice or recharge the wrong player',t=>{
  t.after(()=>setActiveMap('island'));
  const m=duelPair();
  m.tick=0;
  const [a,b]=m.fighters;
  const arrow={struck:new Set<number>(),direction:new THREE.Vector3(1,0,0),element:'nature' as const};
  assert.equal(a.onArrow(a.position,300,arrow),false);
  assert.equal(a.onArrow(b.position,300,arrow),true);
  assert.equal(a.onArrow(b.position,300,arrow),false);
  m.step([0,0],duelCamera);
  assert.equal(a.hp,a.maxHp);
  assert.equal(b.hp,b.maxHp-Math.round(300*.63));
  assert.ok(a.ultimateCharge>b.ultimateCharge);
  assert.ok(b.ultimateCharge<4);
});

test('terrain alignment restores the animated leg pose before the next sample',async t=>{
  setActiveMap('island');
  t.after(()=>setActiveMap('island'));
  const {elf,run}=await archer('vita');
  run(.6);
  const turns = [...elf.footing.previous.entries()] as [THREE.Object3D,THREE.Quaternion][];
  assert.ok(turns.length>=3);
  assert.ok(turns.some(([bone,base])=>bone.quaternion.angleTo(base)>.01));
  elf.footing.restore();
  for(const [bone,base] of turns) assert.ok(base.equals(bone.quaternion));
  elf.jump();
  run(.08);
  assert.equal(elf.footing.previous.size,0);
});
