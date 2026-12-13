import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { loadAllGameAssets, loadVrmFromFile } from './assets';
import { buildWorld, getRiverCenterZ, ISLAND_RADIUS, MapId, MAPS, setActiveMap } from './world';
import { PlayerController } from './player';
import { EnemyManager } from './enemies';
import { VfxSystem } from './vfx';
import { sound } from './audio';
import { VILLAIN_ORDER } from './villains';
import { ULTIMATE_GAIN } from './combat';
import { HERO_ULTIMATE, ULTIMATES, warmUltimates } from './ultimates';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const loadingBanner = document.getElementById('loading-banner')!;
const worldUiLayer = document.getElementById('world-ui-layer') as HTMLElement;
const lockReticleEl = document.getElementById('lock-reticle')!;
const minimapCanvas = document.getElementById('minimap') as HTMLCanvasElement;
const minimapCtx = minimapCanvas.getContext('2d')!;

const waveBadgeEl = document.getElementById('wave-badge')!;
const questBadgeEl = document.getElementById('quest-badge')!;
const waveBannerEl = document.getElementById('wave-banner')!;
const comboBadgeEl = document.getElementById('combo-badge')!;
const comboCountEl = document.getElementById('combo-count')!;

const bossBarEl = document.getElementById('boss-bar')!;
const bossNameEl = document.getElementById('boss-name')!;
const bossFillEl = document.getElementById('boss-fill')!;
const bossPctEl = document.getElementById('boss-pct')!;

const hpFillEl = document.getElementById('player-hp-fill')!;
const hpTextEl = document.getElementById('player-hp-text')!;
const srFillEl = document.getElementById('player-sr-fill')!;
const srTextEl = document.getElementById('player-sr-text')!;

const cdEEl = document.getElementById('cd-e')!;
const cdQEl = document.getElementById('cd-q')!;
const cdFEl = document.getElementById('cd-f')!;
const cdDashEl = document.getElementById('cd-dash')!;
const btnUltimateEl = document.getElementById('btn-skill-r')!;
const ultimateCardEl = document.getElementById('ultimate-card')!;
const ultimateNameEl = document.getElementById('ultimate-name')!;
const ultimateHintEl = document.getElementById('ultimate-hint')!;
const fpsBadgeEl = document.getElementById('fps-badge')!;
const scoreBadgeEl = document.getElementById('score-badge')!;
const btnTimeEl = document.getElementById('btn-time')!;
const btnMuteEl = document.getElementById('btn-mute')!;
const btnHelpEl = document.getElementById('btn-help')!;
const helpCardEl = document.getElementById('help-card')!;
const btnLoadVrm = document.getElementById('btn-load-vrm')!;
const vrmFileInput = document.getElementById('vrm-file-input') as HTMLInputElement;

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
const params = new URLSearchParams(location.search);
const lowQuality = params.get('quality') === 'low';
// `?villain=ember` starts the run with that villain instead of the Overlord.
const firstVillain = VILLAIN_ORDER.find((id) => id === params.get('villain'));
renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowQuality ? 1 : 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = !lowQuality;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const EXPOSURE = 1.06;
renderer.toneMappingExposure = EXPOSURE;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.2, 420);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.38,
  0.36,
  0.94
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

/** Map choice. `?map=` or `?villain=` links skip the menu. */
function chooseMap(): Promise<MapId> {
  const asked = params.get('map');
  if (asked && asked in MAPS) return Promise.resolve(asked as MapId);
  if (firstVillain) return Promise.resolve('island');
  const menu = document.getElementById('map-menu')!;
  const cards = document.getElementById('map-cards')!;
  return new Promise((resolve) => {
    for (const [id, map] of Object.entries(MAPS)) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'map-card';
      card.innerHTML = `<img src="./maps/${id}.jpg" alt="" /><b>${map.name}</b><span>${map.blurb}</span>`;
      card.addEventListener('click', () => {
        menu.classList.add('hidden');
        resolve(id as MapId);
      });
      cards.append(card);
    }
    menu.classList.remove('hidden');
    (cards.firstElementChild as HTMLElement).focus();
  });
}

document.getElementById('btn-map')!.addEventListener('click', () => {
  // Maps are built once per page load, so changing map starts a fresh run.
  location.search = lowQuality ? '?quality=low' : '';
});

async function initGame(): Promise<void> {
  // Assets load behind the menu, so choosing a map rarely means waiting.
  const loading = loadAllGameAssets();
  setActiveMap(await chooseMap());
  const assets = await loading;
  loadingBanner.classList.add('hidden');

  const world = buildWorld(scene, assets.worldPack);
  const vfx = new VfxSystem(scene, worldUiLayer);
  const player = new PlayerController(scene, assets);

  let waveBannerTimer = 0;
  let comboHits = 0;
  let comboTimer = 0;
  let lockedEnemyId: number | null = null;
  let shakeIntensity = 0;
  let hitStopTimer = 0;
  let ultimateCardTimer = 0;
  /** 0 to 1: how far the sky has dimmed and the camera pulled back for an ultimate. */
  let ultimateMood = 0;

  const enemyMgr = new EnemyManager(
    scene,
    worldUiLayer,
    assets,
    (clearedWave) => {
      player.heal(450, vfx);
      waveBannerEl.textContent = `WAVE ${clearedWave} CLEARED! +450 HP`;
      waveBannerEl.classList.remove('hidden');
      waveBannerTimer = 2.4;
    },
    () => {
      shakeIntensity = Math.max(shakeIntensity, 0.22);
    },
    firstVillain
  );

  const showUltimateCard = (name: string, hint: string, color: number): void => {
    ultimateNameEl.textContent = name;
    ultimateHintEl.textContent = hint;
    ultimateCardEl.style.setProperty('--ult', `#${color.toString(16).padStart(6, '0')}`);
    ultimateCardEl.classList.remove('show');
    void ultimateCardEl.offsetWidth; // restart the animation
    ultimateCardEl.classList.add('show');
    // The hero's has no advice to read, and should clear the view before the sword lands.
    ultimateCardTimer = hint ? 2.6 : 1.3;
  };
  enemyMgr.onUltimate = (id) => showUltimateCard(ULTIMATES[id].name, ULTIMATES[id].hint, ULTIMATES[id].color);
  enemyMgr.onShake = (strength) => { shakeIntensity = Math.max(shakeIntensity, strength); };

  const castUltimate = (): void => {
    const target = getLockedPos() ?? enemyMgr.findNextLockTarget(player.position, null)?.position;
    if (player.triggerUltimate(vfx, target)) showUltimateCard(HERO_ULTIMATE.name, '', HERO_ULTIMATE.color);
  };

  const endWarmUp = warmUltimates(scene, player.position);
  let warmUpFrames = 3;

  const registerComboHit = (): void => {
    comboHits++;
    comboTimer = 2.6;
  };

  const onShurikenHit = (pos: THREE.Vector3, dmg: number) => {
    const hit = enemyMgr.checkProjectileHit(pos, dmg, vfx);
    if (hit) {
      registerComboHit();
      player.gainUltimate(ULTIMATE_GAIN.shuriken);
    }
    return hit;
  };

  let camYaw = 0.12;
  let camPitch = 0.26;
  let camDist = 6.2;

  const keys = new Set<string>();
  const moveVec = new THREE.Vector3();

  function computeCameraRelativeMove(): THREE.Vector3 {
    let fwdInput = 0;
    let rightInput = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) fwdInput += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) fwdInput -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) rightInput += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) rightInput -= 1;

    moveVec.set(0, 0, 0);
    if (fwdInput === 0 && rightInput === 0) return moveVec;

    const camFwdX = -Math.sin(camYaw);
    const camFwdZ = -Math.cos(camYaw);
    const camRightX = Math.cos(camYaw);
    const camRightZ = -Math.sin(camYaw);

    moveVec.set(
      camFwdX * fwdInput + camRightX * rightInput,
      0,
      camFwdZ * fwdInput + camRightZ * rightInput
    );
    moveVec.normalize();
    return moveVec;
  }

  function getLockedPos(): THREE.Vector3 | null {
    const target = enemyMgr.getEnemyById(lockedEnemyId);
    if (!target) {
      lockedEnemyId = null;
      return null;
    }
    return target.position;
  }

  function toggleMute(): void {
    const muted = sound.toggleMute();
    btnMuteEl.textContent = muted ? '🔇' : '🔊';
  }

  window.addEventListener('keydown', (e) => {
    sound.unlock();
    const code = e.code;
    keys.add(code);
    if (e.repeat) return;
    if (code === 'Space') {
      e.preventDefault();
      player.jump();
    } else if (code === 'Tab') {
      e.preventDefault();
      const next = enemyMgr.findNextLockTarget(player.position, lockedEnemyId);
      lockedEnemyId = next ? next.id : null;
    } else if (code === 'KeyE') {
      player.triggerSkillE(onShurikenHit, getLockedPos());
    } else if (code === 'KeyQ') {
      if (player.triggerBurstQ()) shakeIntensity = 0.28;
    } else if (code === 'KeyR') {
      castUltimate();
    } else if (code === 'KeyF') {
      player.triggerShurikenThrow(onShurikenHit, getLockedPos());
    } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
      player.triggerDash(computeCameraRelativeMove(), vfx);
    } else if (code === 'KeyJ') {
      player.triggerBasicAttack(getLockedPos());
    } else if (code === 'KeyT') {
      world.advanceTimePhase();
    } else if (code === 'KeyM') {
      toggleMute();
    } else if (code === 'KeyH') {
      helpCardEl.classList.toggle('hidden');
    }
  });

  window.addEventListener('keyup', (e) => keys.delete(e.code));

  let isDragging = false;
  let lastMouseX = 0;
  let lastMouseY = 0;

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    sound.unlock();
    if (e.button === 1) {
      e.preventDefault();
      const next = enemyMgr.findNextLockTarget(player.position, lockedEnemyId);
      lockedEnemyId = next ? next.id : null;
      return;
    }
    if (e.button === 0) {
      player.triggerBasicAttack(getLockedPos());
      return;
    }
    isDragging = e.button === 2;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  });

  window.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - lastMouseX;
    const dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    camYaw -= dx * 0.006;
    camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.005, 0.06, 1.15);
  });

  window.addEventListener('mouseup', () => { isDragging = false; });
  window.addEventListener('blur', () => { keys.clear(); isDragging = false; });

  canvas.addEventListener(
    'wheel',
    (e) => {
      camDist = THREE.MathUtils.clamp(camDist + e.deltaY * 0.005, 4.2, 14.0);
    },
    { passive: true }
  );

  btnTimeEl.addEventListener('click', () => world.advanceTimePhase());
  btnMuteEl.addEventListener('click', toggleMute);
  btnHelpEl.addEventListener('click', () => helpCardEl.classList.toggle('hidden'));
  btnLoadVrm.addEventListener('click', () => vrmFileInput.click());
  vrmFileInput.addEventListener('change', async () => {
    const file = vrmFileInput.files?.[0];
    if (!file) return;
    const vrm = await loadVrmFromFile(file);
    if (vrm) player.setHeroVrm(vrm);
  });

  document.getElementById('btn-skill-f')!.addEventListener('click', () =>
    player.triggerShurikenThrow(onShurikenHit, getLockedPos())
  );
  document.getElementById('btn-skill-e')!.addEventListener('click', () =>
    player.triggerSkillE(onShurikenHit, getLockedPos())
  );
  document.getElementById('btn-skill-q')!.addEventListener('click', () => {
    if (player.triggerBurstQ()) shakeIntensity = 0.28;
  });
  btnUltimateEl.addEventListener('click', castUltimate);
  document.getElementById('btn-skill-dash')!.addEventListener('click', () => {
    player.triggerDash(computeCameraRelativeMove(), vfx);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    bloomPass.setSize(window.innerWidth, window.innerHeight);
  });

  function updateCooldownBadge(el: HTMLElement, value: number): void {
    if (value > 0.05) {
      el.classList.remove('hidden');
      el.textContent = `${value.toFixed(1)}s`;
    } else {
      el.classList.add('hidden');
    }
  }

  function drawMinimap(): void {
    const size = minimapCanvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const scale = (size * 0.44) / ISLAND_RADIUS;

    minimapCtx.clearRect(0, 0, size, size);

    const islandCx = cx - player.position.x * scale;
    const islandCy = cy - player.position.z * scale;
    minimapCtx.save();
    minimapCtx.beginPath();
    minimapCtx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
    minimapCtx.clip();

    minimapCtx.beginPath();
    minimapCtx.arc(islandCx, islandCy, ISLAND_RADIUS * scale, 0, Math.PI * 2);
    minimapCtx.fillStyle = 'rgba(74, 150, 72, 0.38)';
    minimapCtx.fill();
    minimapCtx.strokeStyle = 'rgba(134, 239, 172, 0.55)';
    minimapCtx.lineWidth = 1.5;
    minimapCtx.stroke();

    minimapCtx.beginPath();
    for (let x = -ISLAND_RADIUS; x <= ISLAND_RADIUS; x += 2) {
      const mx = islandCx + x * scale;
      const mz = islandCy + getRiverCenterZ(x) * scale;
      if (x === -ISLAND_RADIUS) minimapCtx.moveTo(mx, mz);
      else minimapCtx.lineTo(mx, mz);
    }
    minimapCtx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
    minimapCtx.lineWidth = 4.5;
    minimapCtx.stroke();
    minimapCtx.restore();

    for (const e of enemyMgr.enemies) {
      const ex = cx + (e.position.x - player.position.x) * scale;
      const ey = cy + (e.position.z - player.position.z) * scale;
      if (Math.hypot(ex - cx, ey - cy) > size * 0.45) continue;
      minimapCtx.beginPath();
      minimapCtx.arc(
        ex,
        ey,
        e.type === 'boss' ? 4.8 : e.type === 'hammer' ? 3.8 : 2.8,
        0,
        Math.PI * 2
      );
      minimapCtx.fillStyle =
        e.type === 'boss' ? '#f43f5e' : e.type === 'hammer' ? '#fb923c' : '#38bdf8';
      minimapCtx.fill();
    }

    minimapCtx.save();
    minimapCtx.translate(cx, cy);
    minimapCtx.rotate(camYaw);
    minimapCtx.beginPath();
    minimapCtx.moveTo(0, 0);
    minimapCtx.arc(0, 0, 32, -Math.PI / 2 - 0.42, -Math.PI / 2 + 0.42);
    minimapCtx.closePath();
    minimapCtx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    minimapCtx.fill();
    minimapCtx.restore();

    minimapCtx.save();
    minimapCtx.translate(cx, cy);
    minimapCtx.rotate(-player.facingYaw + Math.PI);
    minimapCtx.beginPath();
    minimapCtx.moveTo(0, -6);
    minimapCtx.lineTo(4.5, 5);
    minimapCtx.lineTo(0, 2.5);
    minimapCtx.lineTo(-4.5, 5);
    minimapCtx.closePath();
    minimapCtx.fillStyle = '#fde047';
    minimapCtx.fill();
    minimapCtx.restore();
  }

  const lockProj = new THREE.Vector3();

  function updateHud(): void {
    hpFillEl.style.width = `${(player.hp / player.maxHp) * 100}%`;
    hpTextEl.textContent = `HP: ${Math.round(player.hp)} / ${player.maxHp}`;
    srFillEl.style.width = `${(player.stamina / player.maxStamina) * 100}%`;
    srTextEl.textContent = `SR: ${Math.round(player.stamina)} / ${player.maxStamina}`;

    updateCooldownBadge(cdEEl, player.cdSkillE);
    updateCooldownBadge(cdQEl, player.cdBurstQ);
    btnUltimateEl.style.setProperty('--charge', `${player.ultimateCharge}%`);
    btnUltimateEl.classList.toggle('ready', player.ultimateCharge >= 100);
    updateCooldownBadge(cdFEl, player.cdShuriken);
    updateCooldownBadge(cdDashEl, player.cdDash);
    scoreBadgeEl.textContent = `Defeated: ${enemyMgr.defeatedCount}`;
    waveBadgeEl.textContent = `Wave ${enemyMgr.waveNumber} · Left: ${enemyMgr.enemies.length}`;

    const obj = enemyMgr.getNearestObjective(player.position);
    questBadgeEl.textContent = obj ? `◆ ${obj.label} · ${obj.distance}m` : '◆ Area Cleared!';

    if (comboHits > 0) {
      comboBadgeEl.classList.remove('hidden');
      comboCountEl.textContent = `${comboHits}`;
    } else {
      comboBadgeEl.classList.add('hidden');
    }

    const phase = world.getTimePhaseLabel();
    btnTimeEl.textContent =
      phase === 'Day' ? '☀️ Day' : phase === 'Afternoon' ? '🌅 Afternoon' : '🌙 Night';

    const boss = enemyMgr.enemies.find((e) => e.type === 'boss');
    if (boss && boss.position.distanceTo(player.position) < 38) {
      bossBarEl.classList.remove('hidden');
      bossNameEl.textContent = boss.phase2Triggered ? boss.name + ' · Awakened' : boss.name;
      const pct = Math.max(0, Math.round((boss.hp / boss.maxHp) * 100));
      bossFillEl.style.width = `${pct}%`;
      bossPctEl.textContent = `${pct}%`;
    } else {
      bossBarEl.classList.add('hidden');
    }

    const lockedTarget = enemyMgr.getEnemyById(lockedEnemyId);
    if (lockedTarget) {
      lockProj.copy(lockedTarget.position);
      lockProj.y += lockedTarget.type === 'slime' ? 0.65 : 1.15;
      lockProj.project(camera);
      if (lockProj.z <= 1) {
        lockReticleEl.classList.remove('hidden');
        lockReticleEl.style.left = `${(lockProj.x * 0.5 + 0.5) * window.innerWidth}px`;
        lockReticleEl.style.top = `${(-lockProj.y * 0.5 + 0.5) * window.innerHeight}px`;
      } else {
        lockReticleEl.classList.add('hidden');
      }
    } else {
      lockedEnemyId = null;
      lockReticleEl.classList.add('hidden');
    }

    drawMinimap();
  }

  let lastTime = performance.now();
  let elapsed = 0;
  let fpsFrames = 0;
  let fpsTimer = 0;
  const targetLookAt = new THREE.Vector3();
  const desiredCamPos = new THREE.Vector3();

  function animate(now: number): void {
    requestAnimationFrame(animate);
    const rawDt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    fpsFrames++;
    fpsTimer += rawDt;
    if (fpsTimer >= 0.5) {
      fpsBadgeEl.textContent = `${Math.round(fpsFrames / fpsTimer)} FPS`;
      fpsFrames = 0;
      fpsTimer = 0;
    }

    if (hitStopTimer > 0) {
      hitStopTimer -= rawDt;
      if (lowQuality) renderer.render(scene, camera); else composer.render();
      return;
    }

    const dt = rawDt;
    elapsed += dt;

    if (waveBannerTimer > 0) {
      waveBannerTimer -= dt;
      if (waveBannerTimer <= 0) waveBannerEl.classList.add('hidden');
    }

    if (ultimateCardTimer > 0) {
      ultimateCardTimer -= dt;
      if (ultimateCardTimer <= 0) ultimateCardEl.classList.remove('show');
    }

    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) comboHits = 0;
    }

    world.update(dt, elapsed);

    const moveInput = computeCameraRelativeMove();
    const hitEvent = player.update(dt, moveInput, world.obstacles, vfx);
    if (hitEvent) {
      const landed = enemyMgr.applyPlayerHit(hitEvent, vfx);
      if (landed > 0) {
        registerComboHit();
        player.gainUltimate(ULTIMATE_GAIN[hitEvent.kind]);
        hitStopTimer = hitEvent.kind === 'ultimate' ? (hitEvent.pinning ? 0 : 0.1) : hitEvent.kind === 'burstQ' ? 0.055 : 0.032;
        shakeIntensity = Math.max(shakeIntensity, hitEvent.kind === 'burstQ' ? 0.24 : 0.11);
      }
      if (hitEvent.kind === 'ultimate') shakeIntensity = Math.max(shakeIntensity, hitEvent.pinning ? 0.2 : 1);
    }

    const lockedTarget = enemyMgr.getEnemyById(lockedEnemyId);
    if (lockedTarget && !isDragging) {
      const dx = lockedTarget.position.x - player.position.x;
      const dz = lockedTarget.position.z - player.position.z;
      const desiredYaw = Math.atan2(-dx, -dz);
      let diff = desiredYaw - camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      camYaw += diff * Math.min(1, dt * 3.5);
    }

    // Dim the world and step back, so that ultimates and their warnings read clearly.
    const casting = player.isCastingUltimate || enemyMgr.villainCasting;
    ultimateMood = THREE.MathUtils.damp(ultimateMood, casting ? 1 : 0, casting ? 4 : 2.5, dt);
    renderer.toneMappingExposure = EXPOSURE * (1 - 0.42 * ultimateMood);
    const pitch = Math.max(camPitch, THREE.MathUtils.lerp(camPitch, 0.4, ultimateMood));
    const distance = camDist + 3.8 * ultimateMood;
    const horizDist = Math.cos(pitch) * distance;
    const vertDist = Math.sin(pitch) * distance;
    targetLookAt.set(player.position.x, player.position.y + 1.42, player.position.z);
    desiredCamPos.set(
      targetLookAt.x + Math.sin(camYaw) * horizDist,
      targetLookAt.y + vertDist,
      targetLookAt.z + Math.cos(camYaw) * horizDist
    );

    if (shakeIntensity > 0.002) {
      desiredCamPos.x += (Math.random() - 0.5) * shakeIntensity;
      desiredCamPos.y += (Math.random() - 0.5) * shakeIntensity;
      shakeIntensity *= Math.pow(0.001, dt);
    } else {
      shakeIntensity = 0;
    }

    camera.position.lerp(desiredCamPos, Math.min(1, dt * 14));
    camera.lookAt(targetLookAt);

    enemyMgr.update(dt, player, camera, vfx);
    enemyMgr.resolveCollisions(player, world.obstacles);
    vfx.update(dt, camera);
    updateHud();

    if (lowQuality) renderer.render(scene, camera); else composer.render();
    if (warmUpFrames > 0 && --warmUpFrames === 0) endWarmUp();
  }

  requestAnimationFrame(animate);
}

initGame();
