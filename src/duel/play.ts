import * as THREE from 'three';
import { type LoadedGameAssets, loadVrmFromUrl } from '../assets';
import { loadElfTextures } from '../elf';
import { sound } from '../audio';
import { setActiveMap } from '../terrain';
import { PlayerController } from '../player';
import { VfxSystem } from '../vfx';
import { buildArena } from './arena';
import { DuelControls } from './controls';
import { DuelMatch, opponent, type Pair, SIDES } from './match';
import { Lockstep } from './sync';
import type { Session } from './lobby';

export async function playDuel(session: Session, loading: Promise<LoadedGameAssets>, scene: THREE.Scene,
  camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, low: boolean, banner: HTMLElement) {
  setActiveMap('enkanomiya');
  const { heroes, side, send, leave } = session;
  const [assets, secondRig, elfTextures] = await Promise.all([loading,
    loadVrmFromUrl('./assets/vita-hero.vrm', low),
    heroes.includes('elowen') ? loadElfTextures() : undefined]);
  if (!assets.heroVrm || !secondRig) throw Error('Missing duel fighter model');
  const arena = buildArena(scene, assets.worldPack, low);
  const fighters = SIDES.map(i => new PlayerController(scene, {
    ...assets, hero: heroes[i], heroVrm: i ? secondRig : assets.heroVrm, elfTextures,
  })) as Pair<PlayerController>;
  const me = fighters[side], rival = fighters[opponent(side)];
  const layer = document.createElement('div');
  layer.className = 'duel-layer';
  const bar = (p: PlayerController, friend: boolean) => `
    <div class="d-bar ${friend ? '' : 'rival'}" style="--team:${(side === 0) === friend ? '#7be8ff' : '#ffa78f'}">
      <img src="./heroes/${p.heroId}.jpg" alt=""/>
      <div><b>${p.hero.name}</b><small>${friend ? 'You' : 'Rival'}</small><span></span></div>
      <i><em></em></i><i><em></em></i><i><em></em></i>
    </div>`;
  const slots = [['Shift','Dodge'],...(['F','E','R','Q','X'] as const).map(key => [key, me.hero.skills[key].name])];
  layer.innerHTML = `<div id="d-effects"></div>
    <div class="d-strip">${bar(me, true)}<div class="d-clock"><strong>90</strong><span></span></div>${bar(rival, false)}</div>
    <div class="d-call"></div>
    <div class="d-dock">${slots.map(([k, name]) => `<div><kbd>${k}</kbd><span>${name}</span></div>`).join('')}
    <p>WASD move &nbsp; · &nbsp; Hold click or J to attack &nbsp; · &nbsp; Space jump &nbsp; · &nbsp; Right drag to look &nbsp; · &nbsp; M sound &nbsp; · &nbsp; Esc leave</p></div>
    <div class="d-shade" hidden><article><small>Private duel</small><h2></h2><p></p>
    <button class="d-gold"></button><button class="d-text">Leave room</button></article></div>`;
  document.body.append(layer);
  const vfx = new VfxSystem(scene, layer.querySelector('#d-effects')!);
  const overlay = layer.querySelector<HTMLElement>('.d-shade')!;
  const primary = overlay.querySelector<HTMLButtonElement>('.d-gold')!;
  const call = layer.querySelector<HTMLElement>('.d-call')!;
  const timer = layer.querySelector('.d-clock strong')!;
  const network = layer.querySelector('.d-clock span')!;
  const bars = Array.from(layer.querySelectorAll('.d-bar')).map(b => ({
    label: b.querySelector('small')!, hp: b.querySelector('span')!, meters: b.querySelectorAll('em'),
  }));
  const skills = layer.querySelectorAll('.d-dock div');
  function hud() {
    timer.textContent = String(match.time);
    network.textContent = ping ? `${ping} ms` : '1v1';
    [me, rival].forEach((p, i) => {
      bars[i].hp.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
      bars[i].meters[0].style.transform = `scaleX(${p.hp / p.maxHp})`;
      bars[i].meters[1].style.transform = `scaleX(${p.stamina / p.maxStamina})`;
      bars[i].meters[2].style.transform = `scaleX(${p.ultimateCharge / 100})`;
      const state = p.combatState;
      bars[i].label.textContent = state === 'ultimate' ? 'Ultimate' :
        state === 'burstQ' ? 'Burst' : state === 'skillE' ? 'Skill' : i===0 ? 'You' : 'Rival';
    });
    const cd = [Math.max(me.cdDash, (22 - me.stamina) / 16), me.cdShuriken, me.cdSkillE, me.cdStorm, me.cdBurstQ];
    skills.forEach((el, i) => {
      const ult = i === slots.length - 1;
      const cooling = ult ? me.ultimateCharge < 100 : cd[i] > 0;
      el.classList.toggle('cool', cooling);
      el.classList.toggle('charged', ult && !cooling);
      el.querySelector('span')!.textContent = !cooling ? slots[i][1] : ult ?
        `Ultimate ${Math.floor(me.ultimateCharge)}%` : `${slots[i][1]} · ${cd[i].toFixed(1)}`;
    });
  }
  function dialog(title: string, description: string, action: string, run: () => void) {
    controls.enable(false);
    overlay.querySelector('h2')!.textContent = title;
    overlay.querySelector('p')!.textContent = description;
    primary.textContent = action;
    primary.disabled = false;
    primary.onclick = run;
    overlay.hidden = false;
    primary.focus({preventScroll: true});
  }
  overlay.querySelector<HTMLButtonElement>('.d-text')!.onclick = () => leave();
  const controls = new DuelControls(renderer.domElement, () => {
    if (match.result !== null) return;
    dialog('Leave the duel?', 'The round keeps running while this menu is open.', 'Keep fighting', () => {
      overlay.hidden = true;
      controls.enable(true);
    });
  });
  let match: DuelMatch;
  let sync: Lockstep;
  let round = 0, ping = 0, lastPacket = performance.now(), lastProgress = lastPacket;
  let ready = false, again = false, otherAgain = false, confirmed = false;
  let ended = 0;
  let localResult = '', remoteResult = '';
  const score = [0, 0];
  function begin() {
    vfx.clearRound();
    match = new DuelMatch(fighters, vfx);
    sync = new Lockstep(match, side, p => send({...p, round}));
    ready = again = otherAgain = confirmed = false;
    ended = 0;
    localResult = remoteResult = '';
    overlay.hidden = true;
    overlay.querySelector('h2')!.textContent = '';
    controls.enable(false);
    controls.follow(camera, me.position, rival.position, 0, true);
    arena(0, fighters);
    renderer.render(scene, camera);
    hud();
    lastPacket = lastProgress = performance.now();
    send({type: 'loaded', round});
  }
  function next() {
    if (again && otherAgain) { round++; begin(); }
  }
  function verify() {
    if (!localResult || !remoteResult || confirmed) return;
    if (localResult !== remoteResult) { leave('Round out of sync. No result recorded.'); return; }
    confirmed = true;
    const winner = match.result!;
    if (winner !== 'draw') score[winner]++;
    const reason = !me.hp || !rival.hp ? 'Knockout' : 'Time up';
    dialog(winner === 'draw' ? 'Draw' : winner === side ? 'Victory' : 'Defeat',
      `${reason}  ·  You ${score[side]} – ${score[opponent(side)]} Rival`,
      otherAgain ? 'Accept rematch' : 'Rematch', () => {
        again = true;
        primary.disabled = true;
        primary.textContent = 'Waiting for your friend…';
        send({type: 'again', round});
        next();
      });
  }
  banner.textContent = 'Waiting for both fighters…';
  begin();
  session.listen(packet => {
    lastPacket = performance.now();
    if (packet.type === 'ping' && typeof packet.at === 'number') { send({type:'pong', at: packet.at}); return; }
    if (packet.type === 'pong' && typeof packet.at === 'number') {
      ping = Math.max(1, Math.min(999, Math.round(lastPacket - packet.at)));
      return;
    }
    if (packet.round !== round) return;
    if (packet.type === 'loaded' && !ready) {
      ready = true;
      controls.enable(true);
      lastProgress = lastPacket;
      banner.classList.add('hidden');
      banner.hidden = true;
    } else if (packet.type === 'frames' && match.result === null && !sync.receive(packet.first, packet.keys)) {
      leave('Lost the sequence of inputs. Please start a new room.');
    } else if (packet.type === 'finish' && typeof packet.digest === 'string') {
      remoteResult = packet.digest;
      verify();
    } else if (packet.type === 'again' && remoteResult) {
      otherAgain = true;
      if (confirmed && !again) primary.textContent = 'Accept rematch';
      next();
    }
  });
  let last = performance.now();
  const heartbeat = setInterval(() => {
    const now = performance.now();
    send({type: 'ping', at: now});
    if (now - lastPacket > (ready ? 18000 : 90000)) leave('Lost connection to your opponent.');
    if (ready && !confirmed && now - lastProgress > 30000) leave('Your opponent stopped responding.');
  }, 1500);
  window.addEventListener('pagehide', () => { controls.dispose(); clearInterval(heartbeat); });
  function animate(now: number) {
    requestAnimationFrame(animate);
    const dt = Math.max(0, Math.min(.2, (now - last) / 1000));
    last = now;
    if (!ready) return;
    if (match.result === null) {
      const before = match.tick;
      sync.advance(dt, controls.read(), camera, ping);
      if (match.tick !== before) lastProgress = now;
      call.textContent = now - lastProgress > 1750 ? 'Waiting for opponent…' :
        match.tick < 0 ? String(Math.ceil(-match.tick / 60)) : match.tick < 37 ? 'Fight' : '';
      if (match.result !== null) {
        controls.enable(false);
        call.textContent = '';
        localResult = [match.tick, match.result, ...fighters.map(f => Math.ceil(f.hp))].join('/');
        send({type: 'finish', round, digest: localResult});
        verify();
      }
    } else {
      ended += dt;
      if (ended > 1.3) return;
      for (const p of fighters) if (p.isDefeated) p.update(dt, new THREE.Vector3(), [], vfx);
      vfx.update(dt, camera);
    }
    controls.follow(camera, me.position, rival.position, dt);
    hud();
    arena(now / 1000, fighters);
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
}
