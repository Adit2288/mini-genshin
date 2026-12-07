import './style.css';
import * as THREE from 'three';
import { buildWorld, ISLAND_RADIUS } from './world';
import { PlayerController } from './player';
import { EnemyManager } from './enemies';
import { VfxSystem } from './vfx';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const worldUiLayer = document.getElementById('world-ui-layer') as HTMLElement;
const minimapCanvas = document.getElementById('minimap') as HTMLCanvasElement;
const minimapCtx = minimapCanvas.getContext('2d')!;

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
const cdDashEl = document.getElementById('cd-dash')!;
const fpsBadgeEl = document.getElementById('fps-badge')!;
const scoreBadgeEl = document.getElementById('score-badge')!;

// Renderer tuned for crisp visuals + smooth FPS on integrated GPUs
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.2, 320);

const world = buildWorld(scene);
const vfx = new VfxSystem(scene, worldUiLayer);
const player = new PlayerController(scene);
const enemyMgr = new EnemyManager(scene, worldUiLayer);

// Camera Orbit State (starts slightly over-the-shoulder facing the arena center)
let camYaw = 0.28;
let camPitch = 0.34;
let camDist = 7.4;
let shakeIntensity = 0;
let hitStopTimer = 0;

// Input Tracking
const keys = new Set<string>();
const moveVec = new THREE.Vector3();

window.addEventListener('keydown', (e) => {
  const code = e.code;
  keys.add(code);
  if (code === 'Space') {
    e.preventDefault();
    player.jump();
  } else if (code === 'KeyE') {
    player.triggerSkillE();
  } else if (code === 'KeyQ') {
    if (player.triggerBurstQ()) shakeIntensity = 0.28;
  } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
    player.triggerDash(computeCameraRelativeMove(), vfx);
  } else if (code === 'KeyJ') {
    player.triggerBasicAttack();
  }
});

window.addEventListener('keyup', (e) => keys.delete(e.code));

// Mouse drag to orbit, short click to slash
let isDragging = false;
let dragMoved = false;
let lastMouseX = 0;
let lastMouseY = 0;

canvas.addEventListener('mousedown', (e) => {
  isDragging = true;
  dragMoved = false;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
});

window.addEventListener('mousemove', (e) => {
  if (!isDragging) return;
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  if (Math.hypot(dx, dy) > 4) dragMoved = true;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  camYaw -= dx * 0.006;
  camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.005, 0.08, 1.15);
});

window.addEventListener('mouseup', (e) => {
  if (isDragging && !dragMoved && e.button === 0) {
    player.triggerBasicAttack();
  }
  isDragging = false;
});

canvas.addEventListener(
  'wheel',
  (e) => {
    camDist = THREE.MathUtils.clamp(camDist + e.deltaY * 0.005, 4.5, 13.5);
  },
  { passive: true }
);

// Clickable HUD skill buttons
document.getElementById('btn-skill-e')!.addEventListener('click', () => player.triggerSkillE());
document.getElementById('btn-skill-q')!.addEventListener('click', () => {
  if (player.triggerBurstQ()) shakeIntensity = 0.28;
});
document.getElementById('btn-skill-dash')!.addEventListener('click', () => {
  player.triggerDash(computeCameraRelativeMove(), vfx);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function computeCameraRelativeMove(): THREE.Vector3 {
  let fwdInput = 0;
  let rightInput = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) fwdInput += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) fwdInput -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) rightInput += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) rightInput -= 1;

  moveVec.set(0, 0, 0);
  if (fwdInput === 0 && rightInput === 0) return moveVec;

  // Camera looks from (sin(camYaw), ..., cos(camYaw)) toward player -> forward is (-sin, -cos)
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

function updateCooldownBadge(el: HTMLElement, value: number): void {
  if (value > 0.05) {
    el.classList.remove('hidden');
    el.textContent = value >= 1 ? `${value.toFixed(1)}s` : `${value.toFixed(1)}`;
  } else {
    el.classList.add('hidden');
  }
}

function drawMinimap(): void {
  const size = minimapCanvas.width;
  const cx = size / 2;
  const cy = size / 2;
  const scale = (size * 0.43) / ISLAND_RADIUS;

  minimapCtx.clearRect(0, 0, size, size);

  // Island circle
  minimapCtx.beginPath();
  minimapCtx.arc(cx, cy, ISLAND_RADIUS * scale, 0, Math.PI * 2);
  minimapCtx.fillStyle = 'rgba(74, 150, 72, 0.35)';
  minimapCtx.fill();
  minimapCtx.strokeStyle = 'rgba(134, 239, 172, 0.55)';
  minimapCtx.lineWidth = 1.5;
  minimapCtx.stroke();

  // Enemy dots relative to world center (with player centered or island centered)
  for (const e of enemyMgr.enemies) {
    const ex = cx + (e.position.x - player.position.x) * scale;
    const ey = cy + (e.position.z - player.position.z) * scale;
    if (Math.hypot(ex - cx, ey - cy) > size * 0.45) continue;
    minimapCtx.beginPath();
    minimapCtx.arc(ex, ey, e.type === 'guard' ? 4.5 : 3.2, 0, Math.PI * 2);
    minimapCtx.fillStyle = e.type === 'guard' ? '#fb923c' : '#38bdf8';
    minimapCtx.fill();
  }

  // Camera view cone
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

  // Player arrow at center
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

function updateHud(): void {
  hpFillEl.style.width = `${(player.hp / player.maxHp) * 100}%`;
  hpTextEl.textContent = `HP: ${Math.round(player.hp)} / ${player.maxHp}`;
  srFillEl.style.width = `${(player.stamina / player.maxStamina) * 100}%`;
  srTextEl.textContent = `SR: ${Math.round(player.stamina)} / ${player.maxStamina}`;

  updateCooldownBadge(cdEEl, player.cdSkillE);
  updateCooldownBadge(cdQEl, player.cdBurstQ);
  updateCooldownBadge(cdDashEl, player.cdDash);
  scoreBadgeEl.textContent = `Defeated: ${enemyMgr.defeatedCount}`;

  // Show Remnant Guard in top boss bar if alive
  const guard = enemyMgr.enemies.find((e) => e.type === 'guard');
  if (guard) {
    bossBarEl.classList.remove('hidden');
    bossNameEl.textContent = guard.name;
    const pct = Math.max(0, Math.round((guard.hp / guard.maxHp) * 100));
    bossFillEl.style.width = `${pct}%`;
    bossPctEl.textContent = `${pct}%`;
  } else {
    bossBarEl.classList.add('hidden');
  }

  drawMinimap();
}

// Main Loop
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
    const fps = Math.round(fpsFrames / fpsTimer);
    fpsBadgeEl.textContent = `${fps} FPS`;
    fpsFrames = 0;
    fpsTimer = 0;
  }

  if (hitStopTimer > 0) {
    hitStopTimer -= rawDt;
    renderer.render(scene, camera);
    return;
  }

  const dt = rawDt;
  elapsed += dt;

  world.update(elapsed);

  const moveInput = computeCameraRelativeMove();
  const hitEvent = player.update(dt, moveInput, world.obstacles, vfx);
  if (hitEvent) {
    const landed = enemyMgr.applyPlayerHit(hitEvent, vfx);
    if (landed > 0) {
      hitStopTimer = hitEvent.kind === 'burstQ' ? 0.055 : 0.032;
      shakeIntensity = Math.max(shakeIntensity, hitEvent.kind === 'burstQ' ? 0.24 : 0.11);
    }
  }

  // Update camera position smoothly behind player
  const horizDist = Math.cos(camPitch) * camDist;
  const vertDist = Math.sin(camPitch) * camDist;
  targetLookAt.set(player.position.x, player.position.y + 1.35, player.position.z);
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
  vfx.update(dt, camera);
  updateHud();

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
