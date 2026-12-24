import { Journal } from './adventure/journal';
import { contactShadows } from './surfaces';
import './style.css';
import './mobile.css';
import { setupLobby, type Session } from './duel/lobby';
import { bindTouch, touchScreen } from './touch';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { loadAllGameAssets, loadVrmFromFile } from './assets';
import { buildWorld, getGroundHeight, getRiverCenterZ, getRiverHalfWidth, districtName, INFERNO, lavaShore, ISLAND_RADIUS, WATER_LEVEL, MapId, MAPS, setActiveMap } from './world';
import { PlayerController } from './player';
import { EnemyManager } from './enemies';
import { VfxSystem } from './vfx';
import { sound } from './audio';
import { VILLAIN_ORDER } from './villains';
import { ULTIMATE_GAIN } from './combat';
import { GEYSER } from './geysers';
import { ULTIMATES, warmUltimates } from './ultimates';
import { HeroId, HEROES } from './heroes';
import { loadElfTextures } from './elf';
import { archeryWarmUp } from './archery';
import { heavyWarmUp } from './heavy';
import type { ProjectileHit } from './archery';
import { HeroIntro } from './intro';
import { UltimateScene } from './ultimateScene';
import { VillainVoice } from './villainVoice';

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
const cdStormEl = document.getElementById('cd-r')!;
const cdQEl = document.getElementById('cd-q')!;
const cdFEl = document.getElementById('cd-f')!;
const cdDashEl = document.getElementById('cd-dash')!;
const btnUltimateEl = document.getElementById('btn-skill-x')!;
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

const params = new URLSearchParams(location.search);
if (params.has('nohud')) document.getElementById('hud')!.classList.add('hidden');
document.documentElement.classList.toggle('touch', touchScreen);
const lowQuality = params.has('quality') ? params.get('quality') === 'low' : touchScreen;
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !lowQuality,
  powerPreference: 'high-performance',
});
// `?villain=ember` starts the run with that villain instead of the Overlord.
const firstVillain = VILLAIN_ORDER.find((id) => id === params.get('villain'));
function pixelRatio() {
  const maxPixels = lowQuality ? (touchScreen ? 960*540 : 1280*720) : 1920*1080;
  return Math.min(window.devicePixelRatio, lowQuality ? (touchScreen ? 1.35 : 1) : 1.5,
    Math.sqrt(maxPixels / (window.innerWidth * window.innerHeight)));
}
renderer.setPixelRatio(pixelRatio());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = !lowQuality;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const EXPOSURE = 1.06;
renderer.toneMappingExposure = EXPOSURE;

const scene = new THREE.Scene();
const fieldOfView = () => touchScreen && innerHeight > innerWidth ? 71 : 56;
const camera = new THREE.PerspectiveCamera(fieldOfView(), window.innerWidth / window.innerHeight, 0.2, 420);

// Low quality renders directly, without allocating the bloom framebuffers.
const composer = lowQuality ? null : new EffectComposer(renderer);
if (composer) {
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight), 0.32, 0.36, 0.94
  ));
  composer.addPass(new OutputPass());
}

// The window may resize while the map picker is still open.
window.addEventListener('resize', () => {
  camera.fov = fieldOfView();
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(pixelRatio());
  composer?.setPixelRatio(renderer.getPixelRatio());
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer?.setSize(window.innerWidth, window.innerHeight);
});

const isHero = (id: string | null): id is HeroId => id !== null && Object.prototype.hasOwnProperty.call(HEROES, id);
/** `?hero=elowen`, otherwise whoever was played last. */
let heroId: HeroId = 'vita';
{
  const asked = params.get('hero');
  let last: string | null = null;
  try { last = localStorage.getItem('cronic.hero'); } catch {}
  if (isHero(asked)) heroId = asked;
  else if (isHero(last)) heroId = last;
}

function showHeroChoice(): void {
  const row = document.getElementById('hero-cards')!;
  for (const [id, hero] of Object.entries(HEROES)) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'hero-card';
    card.innerHTML = `<img src="./heroes/${id}.jpg" alt="" /><span><b>${hero.name}</b>${hero.blurb}</span>`;
    const mark = () => card.setAttribute('aria-pressed', String(heroId === id));
    card.addEventListener('click', () => {
      heroId = id as HeroId;
      try { localStorage.setItem('cronic.hero', id); } catch {}
      row.querySelectorAll('.hero-card').forEach((other) => other.setAttribute('aria-pressed', String(other === card)));
    });
    mark();
    row.append(card);
  }
}

/** Skill buttons and controls card for the chosen hero. */
function labelSkills(): void {
  const hero = HEROES[heroId];
  document.getElementById('help-basic')!.textContent = hero.basic;
  for (const [key, skill] of Object.entries(hero.skills)) {
    const button = document.getElementById(`btn-skill-${key.toLowerCase()}`)!;
    button.title = `${skill.name} (${key})`;
    button.querySelector('.skill-icon')!.textContent = skill.icon;
    document.getElementById(`help-${key.toLowerCase()}`)!.textContent = skill.text;
  }
}

/** Map choice. `?map=` or `?villain=` links skip the menu. */
function chooseMap(): Promise<MapId | Session> {
  const asked = params.get('map');
  if (asked && Object.prototype.hasOwnProperty.call(MAPS, asked)) return Promise.resolve(asked as MapId);
  if (firstVillain) return Promise.resolve('island');
  const quality = document.getElementById('quality')!;
  quality.textContent = lowQuality ? 'Graphics · Performance' : 'Graphics · High';
  quality.addEventListener('click', () => {
    if (document.getElementById('map-menu')!.classList.contains('duel')) params.set('mode', 'duel');
    else params.delete('mode');
    params.set('quality', lowQuality ? 'high' : 'low');
    location.search = params.toString();
  });
  showHeroChoice();
  const menu = document.getElementById('map-menu')!;
  const cards = document.getElementById('map-cards')!;
  return new Promise((resolve) => {
    setupLobby(heroId, session => {
      menu.classList.add('hidden');
      resolve(session);
    });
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
    if (!menu.classList.contains('duel')) (cards.firstElementChild as HTMLElement).focus({ preventScroll: true });
  });
}

/** Maps are built once per page load, so the menu and a restart both load the page anew. */
function openPage(query: Record<string, string>): void {
  if (params.has('quality')) query.quality = lowQuality ? 'low' : 'high';
  const search = new URLSearchParams(query).toString();
  location.assign(location.pathname + (search ? `?${search}` : ''));
}

async function initGame(): Promise<void> {
  // Assets load behind the menu, so choosing a map rarely means waiting.
  const loading = loadAllGameAssets(lowQuality);
  const mapId = await chooseMap();
  if (typeof mapId !== 'string') {
    document.getElementById('hud')!.classList.add('hidden');
    loadingBanner.textContent = 'Preparing the arena…';
    try {
      const { playDuel } = await import('./duel/play');
      await playDuel(mapId, loading, scene, camera, renderer, lowQuality, loadingBanner);
    } catch (error) {
      console.error(error);
      mapId.leave('Could not load the arena. Refresh and try again.');
    }
    return;
  }
  const elfTextures = heroId === 'elowen' ? loadElfTextures() : null;
  // Counts as the click that lets the browser play sound.
  sound.unlock(mapId);
  const voice = sound.loadVoice(`./voice/${heroId}.mp3`);
  const villainVoice = new VillainVoice(sound.loadVoice('./voice/villains.mp3'));
  setActiveMap(mapId);
  const city = mapId === 'windhaven';
  const enka = mapId === 'enkanomiya';
  const hell = mapId === 'inferno';
  const assets = await loading;
  const recording = await voice;
  assets.hero = heroId;
  if (heroId === 'elowen') assets.elfTextures = await elfTextures;
  labelSkills();
  loadingBanner.classList.add('hidden');

  const world = buildWorld(scene, assets.worldPack, lowQuality);
  const groundActors = contactShadows(scene);
  const vfx = new VfxSystem(scene, worldUiLayer, world.water.ripple);
  if (hell) vfx.splashColor = 0xff8a2a;
  const player = new PlayerController(scene, assets);

  let enteredCombat = false;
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
    // The Ember Tyrant rules the abyss.
    firstVillain ?? (hell ? 'ember' : undefined),
    world.obstacles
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
  enemyMgr.onUltimate = (id) => {
    showUltimateCard(ULTIMATES[id].name, ULTIMATES[id].hint, ULTIMATES[id].color);
    villainVoice.speak(id, ULTIMATES[id].color);
  };
  enemyMgr.onShake = (strength) => { shakeIntensity = Math.max(shakeIntensity, strength); };

  const castUltimate = (): void => {
    const target = enemyMgr.getEnemyById(lockedEnemyId)?.position ?? enemyMgr.findNextLockTarget(player.position, null)?.position;
    player.triggerUltimate(vfx, target);
  };
  /** The opening of the hero's ultimate, while it plays. */
  let opening: { scene: UltimateScene; cast: () => void } | null = null;
  let scenesOn = true;
  try { scenesOn = localStorage.getItem('cronic.scenes') !== 'off'; } catch { /* Private browsing. */ }
  player.openUltimate = (cast) => {
    if (!scenesOn || !assets.heroVrm) {
      cast();
      showUltimateCard(player.hero.ultimate.name, '', player.hero.ultimate.color);
      return;
    }
    touch?.reset();
    ultimateCardEl.classList.remove('show');
    villainVoice.stop();
    // Nobody may stand between the camera and the hero.
    for (const enemy of enemyMgr.enemies) enemy.group.visible = false;
    opening = { cast, scene: new UltimateScene(scene, player, recording, openWay, (strength) => { shakeIntensity = Math.max(shakeIntensity, strength); }) };
  };
  const closeOpening = (): void => {
    if (!opening) return;
    const { scene: played, cast } = opening;
    opening = null;
    played.end();
    for (const enemy of enemyMgr.enemies) enemy.group.visible = true;
    cast();
  };

  const endWarmUp = warmUltimates(scene, player.position, player.hero.arms === 'sword' ? assets.katanaTemplate : null);
  const warmArrows = player.hero.ranged ? archeryWarmUp(scene, player.position)
    : player.hero.arms === 'sword' ? [] : heavyWarmUp(scene, player.position);
  let warmUpFrames = 3;

  const registerComboHit = (): void => {
    comboHits++;
    comboTimer = 2.6;
  };

  const onShurikenHit = (pos: THREE.Vector3, dmg: number, arrow?: ProjectileHit) => {
    const hit = enemyMgr.checkProjectileHit(pos, journal.damage(dmg), vfx, arrow);
    if (hit) {
      registerComboHit();
      player.gainUltimate(arrow ? (arrow.heavy ? 6 : 4) : ULTIMATE_GAIN.shuriken);
      if (arrow?.heavy) shakeIntensity = Math.max(shakeIntensity, 0.1);
    }
    return hit;
  };
  player.onArrow = onShurikenHit;

  let camYaw = city || enka || hell ? 0 : 0.12;
  let camPitch = city ? 0.105 : enka ? -0.055 : hell ? -0.03 : 0.26;
  let camDist = enka || hell ? 7.2 : 6.2;
  camera.position.copy(player.position).add(new THREE.Vector3(
    Math.sin(camYaw) * Math.cos(camPitch) * camDist,
    1.42 + Math.sin(camPitch) * camDist,
    Math.cos(camYaw) * Math.cos(camPitch) * camDist
  ));
  const cameraWalls = world.obstacles.filter(o => o.blocksCamera || (enka && o.radius >= 0.65));
  /** How much of the way from a point is free of walls, from 0 to 1. */
  const openWay = (from: THREE.Vector3, vx: number, vz: number): number => {
    const lengthSq = vx*vx + vz*vz;
    let fraction = 1;
    if (lengthSq > 0.01) for (const wall of cameraWalls) {
      const dx = wall.x - from.x, dz = wall.z - from.z;
      const r = wall.radius + 0.28;
      if (Math.abs(dx) > Math.abs(vx)+r || Math.abs(dz) > Math.abs(vz)+r) continue;
      const dot = vx*dx + vz*dz;
      if (dot <= 0) continue;
      const discriminant = dot*dot - lengthSq*(dx*dx + dz*dz - r*r);
      if (discriminant > 0) fraction = Math.min(fraction, (dot-Math.sqrt(discriminant))/lengthSq);
    }
    return fraction;
  };
  let orbitFraction = 1;
  let ridgeLift = 0;
  const district = document.getElementById('district')!;
  const lake = new Path2D();
  for (const side of [1,-1]) {
    for (let i = -ISLAND_RADIUS; i <= ISLAND_RADIUS; i += 2) {
      const x = side * i;
      lake.lineTo(x, getRiverCenterZ(x) + side * getRiverHalfWidth(x));
    }
  }
  lake.closePath();

  const entrance = !params.has('nohud') && !params.has('nointro') && assets.heroVrm;
  let intro = entrance ? new HeroIntro(player, vfx, recording, (strength) => { shakeIntensity = Math.max(shakeIntensity, strength); }) : null;

  const keys = new Set<string>();
  const moveVec = new THREE.Vector3();

  function computeCameraRelativeMove(): THREE.Vector3 {
    let fwdInput = touch?.forward ?? 0;
    let rightInput = touch?.right ?? 0;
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
    moveVec.clampLength(0, 1);
    return moveVec;
  }

  function aimPoint(): THREE.Vector3 {
    const target = enemyMgr.getEnemyById(lockedEnemyId);
    if (!target) {
      lockedEnemyId = null;
      // An archer shoots at whoever is in the middle of the view.
      const seen = player.hero.ranged ? enemyMgr.findAimTarget(player.position, camYaw + Math.PI) : null;
      if (seen) return seen.position;
      return new THREE.Vector3(player.position.x - 12 * Math.sin(camYaw),
        player.position.y, player.position.z - 12 * Math.cos(camYaw));
    }
    return target.position;
  }

  const pauseMenuEl = document.getElementById('pause-menu')!;
  const pauseSoundEl = document.getElementById('pause-sound')!;
  let paused = false;
  let pausedAt = 0;
  function pause(): void {
    if (paused || (intro && player.stage)) return;
    closeOpening();
    paused = true;
    sound.setPaused(true);
    pausedAt = performance.now();
    keys.clear();
    touch?.reset();
    dragButton = -1;
    if (captured()) document.exitPointerLock();
    pauseMenuEl.classList.remove('hidden');
    document.getElementById('pause-resume')!.focus();
  }
  function resume(): void {
    if (!paused) return;
    paused = false;
    sound.setPaused(false);
    pauseMenuEl.classList.add('hidden');
    (document.activeElement as HTMLElement | null)?.blur();
    // Browsers refuse this for a moment after Esc. Then a click in the world does it.
    if (!touchScreen && !fallback) void capture(true);
  }
  const journal = new Journal(player, mapId, scene, world.obstacles, vfx, () => {
    if (paused || intro || opening || player.isDefeated) return false;
    pause();
    pauseMenuEl.classList.add('hidden');
    return true;
  }, resume, (map) => openPage({map, hero:heroId, nointro:''}));
  enemyMgr.onDefeated = type => journal.defeated(type);
  document.getElementById('btn-menu')!.addEventListener('click', pause);
  document.getElementById('pause-resume')!.addEventListener('click', resume);
  document.getElementById('pause-home')!.addEventListener('click', () => openPage({}));
  document.getElementById('pause-restart')!.addEventListener('click', () => openPage({
    map: mapId, hero: heroId, nointro: '', ...(firstVillain ? { villain: firstVillain } : {}),
  }));
  document.getElementById('pause-controls')!.addEventListener('click', () => {
    if (touchScreen) {
      const guide = document.getElementById('touch-help')!;
      guide.hidden = !guide.hidden;
      if (!guide.hidden) guide.scrollIntoView({ block: 'nearest' });
      return;
    }
    helpCardEl.classList.remove('hidden');
    resume();
  });
  pauseSoundEl.addEventListener('click', toggleMute);
  const pauseScenesEl = document.getElementById('pause-scenes')!;
  const showScenes = (): void => { pauseScenesEl.textContent = `Ultimate scenes: ${scenesOn ? 'on' : 'off'}`; };
  showScenes();
  pauseScenesEl.addEventListener('click', () => {
    scenesOn = !scenesOn;
    try { localStorage.setItem('cronic.scenes', scenesOn ? 'on' : 'off'); } catch { /* Private browsing. */ }
    showScenes();
  });

  sound.bindMixer();
  syncSoundLabel();
  function toggleMute(): void {
    sound.toggleMute();
    syncSoundLabel();
  }
  function syncSoundLabel(): void {
    const muted = sound.muted;
    btnMuteEl.textContent = muted ? '🔇' : '🔊';
    pauseSoundEl.textContent = `Sound: ${muted ? 'off' : 'on'}`;
  }

  window.addEventListener('keydown', (e) => {
    sound.unlock();
    const code = e.code;
    if (journal.visible) {
      if (!e.repeat && (code==='Escape' || code==='KeyB' || code==='KeyN')) journal.close();
      return;
    }
    if (paused) {
      // The Esc that released the mouse may arrive here as well.
      if (code === 'Escape' && !e.repeat && performance.now() - pausedAt > 250) resume();
      else if (code === 'KeyM' && !e.repeat) toggleMute();
      return;
    }
    keys.add(code);
    if (code === 'Tab' || code === 'Space') e.preventDefault();
    if (e.repeat) return;
    if (intro && player.stage && code !== 'KeyM') {
      // Not for volume, screenshots and the like.
      if (/^(Key|Digit|Arrow|Space|Enter|Escape|Tab|Shift)/.test(code) && !e.ctrlKey && !e.altKey && !e.metaKey) intro.skip();
      return;
    }
    if (opening && code !== 'KeyM') {
      // Only these, because players keep attacking while the scene starts.
      if (code === 'KeyX' || code === 'Enter' || code === 'Escape') opening.scene.skip();
      return;
    }
    if (code === 'KeyB') { journal.open(); return; }
    if (code === 'KeyN') { journal.talk(); return; }
    if (code === 'Escape') {
      pause();
      return;
    }
    if (code === 'KeyC') {
      if (captured()) {
        freeing = true;
        document.exitPointerLock();
      }
      else capture();
      return;
    }
    if (code === 'Equal' || code === 'Minus') {
      sensitivity = THREE.MathUtils.clamp(sensitivity + (code === 'Equal' ? 1 : -1), 2, 20);
      try { localStorage.setItem('cronic.camera', String(sensitivity)); } catch {}
      hint('Mouse speed  ' + (sensitivity / 10).toFixed(1) + '×', 1500);
      return;
    }
    if (code === 'Space') {
      e.preventDefault();
      player.jump();
    } else if (code === 'Tab') {
      e.preventDefault();
      manualTurn = 0;
      const next = enemyMgr.findNextLockTarget(player.position, lockedEnemyId);
      lockedEnemyId = next ? next.id : null;
    } else if (code === 'KeyE') {
      player.triggerSkillE(onShurikenHit, aimPoint());
    } else if (code === 'KeyR') {
      player.triggerStorm(vfx, onShurikenHit);
    } else if (code === 'KeyQ') {
      if (player.triggerBurstQ(aimPoint()) && !player.hero.ranged) shakeIntensity = 0.28;
    } else if (code === 'KeyX') {
      castUltimate();
    } else if (code === 'KeyF') {
      player.triggerShurikenThrow(onShurikenHit, aimPoint());
    } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
      player.triggerDash(computeCameraRelativeMove(), vfx);
    } else if (code === 'KeyJ') {
      player.triggerBasicAttack(aimPoint());
    } else if (code === 'KeyT') {
      world.advanceTimePhase();
    } else if (code === 'KeyM') {
      toggleMute();
    } else if (code === 'KeyH') {
      helpCardEl.classList.toggle('hidden');
    }
  });

  window.addEventListener('keyup', (e) => keys.delete(e.code));

  const banner = document.getElementById('mouse-tip')!;
  const captured = () => document.pointerLockElement === canvas;
  let sensitivity = 10;
  try { sensitivity = THREE.MathUtils.clamp(Number(localStorage.getItem('cronic.camera')) || 10, 2, 20); } catch {}
  let hintTimer = 0;
  function hint(message: string, ms = 4000) {
    clearTimeout(hintTimer);
    banner.textContent = message;
    hintTimer = window.setTimeout(() => { banner.textContent = ''; }, ms);
  }
  let dragButton = -1, travel = 0;
  let fallback = !canvas.requestPointerLock;
  let pending = false;
  let firstDelta = false;
  /** The mouse is being released with C, to use the buttons without pausing. */
  let freeing = false;
  let quiet = false;
  function dragHint() {
    pending = false;
    if (quiet) {
      hint('Click to steer  ·  Esc for menu');
      return;
    }
    fallback = true;
    hint('Drag to turn  ·  Tap to attack  ·  C retries mouse look');
  }
  /** `gently`: a refusal is expected, and does not mean that the browser cannot do it. */
  async function capture(gently = false) {
    if (captured() || pending) return;
    quiet = gently;
    pending = true;
    try { await canvas.requestPointerLock(); } catch { dragHint(); }
  }
  if (touchScreen) hint('Drag to look  ·  Hold attack for combos', 3800);
  else if (fallback) dragHint();
  else hint('Click to steer  ·  Esc for menu  ·  H for controls', 7000);
  document.addEventListener('pointerlockerror', dragHint);
  document.addEventListener('pointerlockchange', () => {
    pending = false;
    dragButton = -1;
    if (captured()) {
      firstDelta = true;
      fallback = false;
      hint('Move mouse to turn  ·  Click to attack  ·  Esc for menu', 2800);
    } else {
      keys.clear();
      lockedEnemyId = null;
      hint('Click to steer  ·  Right-drag to look around');
      // Esc releases the mouse before the game hears of it.
      if (!freeing) pause();
      freeing = false;
    }
  });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('mousedown', e => {
    sound.unlock();
    e.preventDefault();
    if (intro && player.stage) {
      intro.skip();
      if (e.button === 0 && !captured() && !fallback) void capture();
      return;
    }
    if (opening) return;
    if (e.button === 1) {
      toggleLock();
    } else if (e.button === 0 && captured()) {
      player.triggerBasicAttack(aimPoint());
    } else if (e.button === 0 && !fallback) {
      void capture();
    } else if (!captured() && (e.button === 0 || e.button === 2)) {
      dragButton = e.button;
      travel = 0;
    } else if (e.button === 2) {
      player.triggerDash(computeCameraRelativeMove(), vfx);
    }
  });
  let manualTurn = 0;
  function toggleLock() {
    manualTurn = 0;
    lockedEnemyId = lockedEnemyId === null
      ? enemyMgr.findNextLockTarget(player.position, null)?.id ?? null : null;
  }
  function zoom(amount: number) {
    camDist = THREE.MathUtils.clamp(camDist + amount, 4.2, 14);
  }
  const touch = touchScreen ? bindTouch(canvas, player.hero, {
    attack: () => player.triggerBasicAttack(aimPoint()),
    jump: () => player.jump(),
    lock: toggleLock,
    look: (dx, dy) => look(dx, dy, 3.5 / Math.max(480, Math.min(850, innerWidth))),
    zoom,
    skip: () => {
      sound.unlock();
      // Once the HUD returns, the remaining entrance is only a camera fade.
      if (intro && player.stage) { intro.skip(); return true; }
      if (opening) opening.scene.skip();
      return paused || !!opening;
    },
  }) : null;
  let repeatIn = .15;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && touch) {
      touch.reset();
      pause();
    }
  });
  window.addEventListener('mousemove', e => {
    if (pending || (!captured() && dragButton < 0)) return;
    const dx = e.movementX, dy = e.movementY;
    // Some browsers report the cursor warp into the viewport as a full turn.
    if (captured() && Math.max(Math.abs(dx), Math.abs(dy)) > 280) return;
    if (captured() && firstDelta) {
      firstDelta = false;
      if (Math.abs(dx) > 100 || Math.abs(dy) > 100) return;
    }
    travel += Math.abs(dx) + Math.abs(dy);
    if (!captured() && travel < 4) return;
    look(dx, dy, sensitivity * .00029);
  });
  function look(dx: number, dy: number, speed: number) {
    if (lockedEnemyId !== null) {
      manualTurn += dx;
      if (Math.abs(manualTurn) > 22) lockedEnemyId = null;
    } else manualTurn = 0;
    camYaw -= dx * speed;
    camPitch = THREE.MathUtils.clamp(camPitch + dy * speed * 0.85, -0.62, 1.22);
  }
  window.addEventListener('mouseup', e => {
    if (e.button !== dragButton) return;
    if (dragButton === 0 && travel < 4) player.triggerBasicAttack(aimPoint());
    dragButton = -1;
  });
  window.addEventListener('blur', () => {
    keys.clear();
    touch?.reset();
    dragButton = -1;
    if (captured()) document.exitPointerLock();
  });

  canvas.addEventListener(
    'wheel',
    (e) => {
      zoom(e.deltaY * 0.005);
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
    player.triggerShurikenThrow(onShurikenHit, aimPoint())
  );
  document.getElementById('btn-skill-e')!.addEventListener('click', () =>
    player.triggerSkillE(onShurikenHit, aimPoint())
  );
  document.getElementById('btn-skill-r')!.addEventListener('click', () => player.triggerStorm(vfx, onShurikenHit));
  document.getElementById('btn-skill-q')!.addEventListener('click', () => {
    if (player.triggerBurstQ(aimPoint()) && !player.hero.ranged) shakeIntensity = 0.28;
  });
  btnUltimateEl.addEventListener('click', castUltimate);
  document.getElementById('btn-skill-dash')!.addEventListener('click', () => {
    player.triggerDash(computeCameraRelativeMove(), vfx);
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
    const scale = (size * 0.44) / (city ? 112 : ISLAND_RADIUS);
    const location = districtName(player.position.x, player.position.z);
    if (district.textContent !== location) district.textContent = location;

    minimapCtx.clearRect(0, 0, size, size);

    const islandCx = cx - player.position.x * scale;
    const islandCy = cy - player.position.z * scale;
    minimapCtx.save();
    minimapCtx.beginPath();
    minimapCtx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
    minimapCtx.clip();

    minimapCtx.beginPath();
    minimapCtx.arc(islandCx, islandCy, ISLAND_RADIUS * scale, 0, Math.PI * 2);
    minimapCtx.fillStyle = hell ? 'rgba(62, 34, 36, 0.66)' : enka ? 'rgba(46, 68, 108, 0.52)' : 'rgba(74, 150, 72, 0.38)';
    minimapCtx.fill();
    minimapCtx.strokeStyle = hell ? 'rgba(255, 122, 60, 0.6)' : enka ? 'rgba(103, 232, 249, 0.65)' : 'rgba(134, 239, 172, 0.55)';
    minimapCtx.lineWidth = 1.5;
    minimapCtx.stroke();

    minimapCtx.clip();
    minimapCtx.translate(islandCx, islandCy);
    minimapCtx.scale(scale,scale);
    minimapCtx.fillStyle = hell ? '#ff5a1a' : enka ? '#1d4ed8' : '#358fae';
    minimapCtx.fill(lake);
    if (city) {
      minimapCtx.fillStyle = 'rgba(217,178,121,0.6)';
      minimapCtx.fillRect(-35,-112,70,89);
      minimapCtx.strokeStyle = '#f2dfbb';
      minimapCtx.lineWidth = 3;
      minimapCtx.beginPath();
      minimapCtx.arc(0,91,10,0,Math.PI*2);
      minimapCtx.stroke();
      minimapCtx.fillStyle = '#a75c45';
      for (const side of [-1,1]) {
        minimapCtx.fillRect(side*29-5,-108,10,78);
        minimapCtx.fillRect(side*16-4,-94,8,64);
      }
      minimapCtx.fillStyle = '#f2dfbb';
      minimapCtx.fillRect(-35,-24,70,3);
      minimapCtx.fillRect(-4,-98,8,110);
      minimapCtx.fillRect(-31,-54,62,6);
      minimapCtx.fillRect(-31,-81,62,6);
      minimapCtx.fillStyle = '#424f80';
      minimapCtx.fillRect(-8,-112,16,16);
      minimapCtx.fillStyle = '#ffdf84';
      minimapCtx.fillRect(-3,-107,6,6);
    } else if (enka) {
      minimapCtx.fillStyle = 'rgba(216, 226, 242, 0.72)';
      minimapCtx.fillRect(-3.6, -50, 7.2, 78);
      minimapCtx.fillRect(-29, -27, 58, 6);
      minimapCtx.fillRect(-31, -31, 12, 14);
      minimapCtx.fillRect(19, -31, 12, 14);
      minimapCtx.beginPath();
      minimapCtx.arc(0, -24, 12.5, 0, Math.PI * 2);
      minimapCtx.fill();
      minimapCtx.strokeStyle = '#67e8f9';
      minimapCtx.lineWidth = 1.8;
      minimapCtx.stroke();
      // Dainichi Mikoshi Helios Beacon
      minimapCtx.beginPath();
      minimapCtx.arc(0, -62, 11, 0, Math.PI * 2);
      minimapCtx.fillStyle = '#facc15';
      minimapCtx.fill();
    } else if (hell) {
      for (const p of INFERNO.pools) {
        minimapCtx.beginPath();
        minimapCtx.arc(p.x, p.z, p.r, 0, Math.PI * 2);
        minimapCtx.fill();
      }
      minimapCtx.fillStyle = 'rgba(214, 190, 170, 0.5)';
      minimapCtx.fillRect(-3, -42, 6, 70);
      minimapCtx.beginPath();
      minimapCtx.arc(0, INFERNO.fieldZ, INFERNO.fieldRadius - 3, 0, Math.PI * 2);
      minimapCtx.fill();
      minimapCtx.beginPath();
      minimapCtx.arc(0, INFERNO.throneZ, INFERNO.throneRadius, 0, Math.PI * 2);
      minimapCtx.fill();
      minimapCtx.strokeStyle = '#ff7a3c';
      minimapCtx.lineWidth = 1.6;
      minimapCtx.stroke();
      // The next vents to erupt
      minimapCtx.fillStyle = '#ffb054';
      for (const v of world.geysers!.vents) {
        if (v.clock < GEYSER.period - GEYSER.burn - GEYSER.warning) continue;
        minimapCtx.beginPath();
        minimapCtx.arc(v.at.x, v.at.z, GEYSER.radius, 0, Math.PI * 2);
        minimapCtx.fill();
      }
    } else {
      minimapCtx.fillStyle = '#ead3a8';
      minimapCtx.fillRect(-2.35, getRiverCenterZ(0)-getRiverHalfWidth(0)-1.8, 4.7, 2*(getRiverHalfWidth(0)+1.8));
    }
    minimapCtx.restore();
    journal.draw(minimapCtx,cx,cy,scale);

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
    minimapCtx.rotate(-camYaw);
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
    updateCooldownBadge(cdStormEl, player.cdStorm);
    updateCooldownBadge(cdQEl, player.cdBurstQ);
    btnUltimateEl.style.setProperty('--charge', `${player.ultimateCharge}%`);
    btnUltimateEl.classList.toggle('ready', player.ultimateCharge >= 100);
    updateCooldownBadge(cdFEl, player.cdShuriken);
    updateCooldownBadge(cdDashEl, player.cdDash);
    scoreBadgeEl.textContent = `Defeated: ${enemyMgr.defeatedCount}`;
    waveBadgeEl.textContent = `Wave ${enemyMgr.waveNumber} · Left: ${enemyMgr.enemies.length}`;

    const obj = enemyMgr.getNearestObjective(player.position);
    questBadgeEl.textContent = journal.objective ? '◆ ' + journal.objective :
      obj ? `◆ ${obj.label} · ${obj.distance}m` : '◆ Area Cleared!';

    if (comboHits > 0) {
      comboBadgeEl.classList.remove('hidden');
      comboCountEl.textContent = `${comboHits}`;
    } else {
      comboBadgeEl.classList.add('hidden');
    }

    const phase = world.getTimePhaseLabel();
    const phaseText = hell
      ? phase === 'Day' ? '🌑 Blood Eclipse' : '🔥 Ember Night'
      : enka
      ? phase === 'Day'
        ? '☀️ Whitenight'
        : phase === 'Afternoon'
          ? '🌗 Eclipse'
          : '🌙 Evernight'
      : phase === 'Day'
        ? '☀️ Day'
        : phase === 'Afternoon'
          ? '🌅 Afternoon'
          : '🌙 Night';

    if (btnTimeEl.textContent !== phaseText) btnTimeEl.textContent = phaseText;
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

    if (touch && touch.lock.getAttribute('aria-pressed') !== String(lockedEnemyId !== null)) {
      touch.lock.setAttribute('aria-pressed', String(lockedEnemyId !== null));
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
    const frameTime = (now - lastTime) / 1000;
    const rawDt = Math.min(0.05, frameTime);
    lastTime = now;
    if (paused) return;

    fpsFrames++;
    fpsTimer += frameTime;
    if (fpsTimer >= 0.5) {
      fpsBadgeEl.textContent = `${Math.round(fpsFrames / fpsTimer)} FPS`;
      fpsFrames = 0;
      fpsTimer = 0;
    }

    if (hitStopTimer > 0) {
      hitStopTimer -= rawDt;
      if (composer) composer.render(); else renderer.render(scene, camera);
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

    const shoreline = Math.min(lavaShore(player.position.x, player.position.z),
      Math.abs(player.position.z - getRiverCenterZ(player.position.x)) - getRiverHalfWidth(player.position.x));
    sound.listen(player.position, camYaw, Math.max(0, shoreline) + Math.max(0, player.position.y - 1), player.gliding);
    world.update(dt, elapsed, player.position);

    if (touch?.held && !intro && !opening) {
      repeatIn -= dt;
      if (repeatIn <= 0) {
        player.triggerBasicAttack(aimPoint());
        repeatIn = .15;
      }
    } else repeatIn = .15;
    const moveInput = computeCameraRelativeMove();
    // Let the player look around before the first patrol advances.
    if (!enteredCombat && (moveInput.lengthSq() || player.combatActive)) enteredCombat = true;
    intro?.perform(dt);
    if (opening?.scene.perform(dt)) closeOpening();
    const hitEvent = player.update(dt, moveInput, world.obstacles, vfx);
    world.water.wake(player.position, player.facingYaw, player.waterState === 'swim' ? player.speed : 0, dt);
    if (hitEvent) {
      const landed = enemyMgr.applyPlayerHit({...hitEvent, damage:journal.damage(hitEvent.damage)}, vfx);
      if (landed > 0) {
        registerComboHit();
        player.gainUltimate(hitEvent.light ? 2 : ULTIMATE_GAIN[hitEvent.kind]);
        if (!hitEvent.light) hitStopTimer = hitEvent.kind === 'ultimate' ? (hitEvent.pinning ? 0 : 0.1) : hitEvent.kind === 'burstQ' ? 0.055 : 0.032;
        shakeIntensity = Math.max(shakeIntensity, hitEvent.light ? 0.06 : hitEvent.kind === 'burstQ' ? 0.24 : 0.11);
      }
      if (hitEvent.kind === 'ultimate') shakeIntensity = Math.max(shakeIntensity, hitEvent.pinning ? 0.2 : 1);
    }

    const lockedTarget = enemyMgr.getEnemyById(lockedEnemyId);
    if (lockedTarget && dragButton < 0) {
      const dx = lockedTarget.position.x - player.position.x;
      const dz = lockedTarget.position.z - player.position.z;
      const desiredYaw = Math.atan2(-dx, -dz);
      let diff = desiredYaw - camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      camYaw += diff * Math.min(1, dt * 3.5);
    }

    // Dim the world and step back, so that ultimates and their warnings read clearly.
    const casting = player.isCastingUltimate || enemyMgr.villainCasting || opening !== null || (intro?.dark ?? false);
    ultimateMood = THREE.MathUtils.damp(ultimateMood, casting ? 1 : 0, casting ? 4 : 2.5, dt);
    renderer.toneMappingExposure = EXPOSURE * (1 - 0.42 * ultimateMood);
    const viewPitch = Math.max(camPitch, THREE.MathUtils.lerp(camPitch, enka ? 0.16 : 0.4, ultimateMood));
    // Enkanomiya's gates would end up between a high, distant camera and the fight.
    const distance = camDist + (enka ? 1 : 3.8) * ultimateMood;
    // Orbit a little above the ground, then tilt the view up independently.
    const orbitPitch = Math.max(0.055, viewPitch);
    const horizDist = Math.cos(orbitPitch) * distance;
    const vertDist = Math.sin(orbitPitch) * distance;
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

    camera.position.copy(desiredCamPos);
    // Shorten the orbit at a facade before it can hide the hero.
    const fraction = openWay(targetLookAt, camera.position.x - targetLookAt.x, camera.position.z - targetLookAt.z);
    // Move in immediately when a wall intervenes, then ease back out.
    orbitFraction = Math.min(fraction, THREE.MathUtils.damp(orbitFraction, 1, 11, dt));
    if (orbitFraction < 1) camera.position.lerp(targetLookAt, 1-Math.max(0.05, orbitFraction));
    const eye = camera.position;
    eye.y = Math.max(eye.y, getGroundHeight(eye.x, eye.z)+0.48, WATER_LEVEL + .32);
    if (hell) {
      // Look over the jagged ridges instead of into them.
      let over = eye.y;
      for (let f = 0.2; f < 1; f += 0.1) {
        const ground = getGroundHeight(THREE.MathUtils.lerp(targetLookAt.x, eye.x, f), THREE.MathUtils.lerp(targetLookAt.z, eye.z, f)) + 0.3;
        over = Math.max(over, targetLookAt.y + (ground - targetLookAt.y) / f);
      }
      ridgeLift = Math.max(Math.min(over - eye.y, 7), THREE.MathUtils.damp(ridgeLift, 0, 4, dt));
      eye.y += ridgeLift;
    }
    const viewDistance = Math.max(0.01, Math.hypot(eye.x-targetLookAt.x, eye.z-targetLookAt.z));
    targetLookAt.y += (Math.tan(orbitPitch) - Math.tan(viewPitch)) * viewDistance;
    camera.lookAt(targetLookAt);
    if (intro) {
      if (intro.film(camera, targetLookAt)) intro = null;
      else if (shakeIntensity > 0) camera.position.y += (Math.random() - 0.5) * shakeIntensity * 0.5;
    }

    if (opening) {
      opening.scene.film(camera);
      if (shakeIntensity > 0) camera.position.y += (Math.random() - 0.5) * shakeIntensity * 0.3;
    }

    // The fight stands still while an ultimate opens.
    if (!opening) enemyMgr.update(enteredCombat && !intro ? dt : 0, player, camera, vfx);
    if (enteredCombat && !intro && !opening) world.geysers?.update(dt, player, enemyMgr.enemies, vfx, (enemy, from) => enemyMgr.scorch(enemy, from, GEYSER.enemyDamage, vfx));
    enemyMgr.resolveCollisions(player, world.obstacles);
    groundActors(player.position, enemyMgr.enemies);
    villainVoice.update(dt, enemyMgr.villainCasting);
    if (!opening) vfx.update(dt, camera);
    journal.update(dt, elapsed, !intro && !opening);
    updateHud();

    if (composer) composer.render(); else renderer.render(scene, camera);
    if (warmUpFrames > 0 && --warmUpFrames === 0) {
      endWarmUp();
      // Hidden rather than disposed, so their compiled shaders stay ready.
      warmArrows.forEach((object) => { object.visible = false; });
    }
  }

  requestAnimationFrame(animate);
}

initGame();
