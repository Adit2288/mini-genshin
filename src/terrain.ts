import * as THREE from 'three';

export type MapId = 'island' | 'wisteria' | 'windhaven' | 'enkanomiya' | 'inferno';

export const MAPS: Record<MapId, { name: string; blurb: string }> = {
  enkanomiya: {
    name: 'Enkanomiya',
    blurb: 'Cross the luminous strait and awaken the sun above the ruins.',
  },
  windhaven: { name: 'Windhaven', blurb: 'Cross the lake to a walled market city and a hilltop cathedral.' },
  island: { name: 'Sakura Isle', blurb: 'Cherry trees, an old stone bridge and a ruined courtyard.' },
  wisteria: { name: 'Wisteria Peak', blurb: 'A mountain sanctuary of hanging flowers above a sea of clouds.' },
  inferno: { name: 'Infernal Abyss', blurb: 'Cross a bridge of bones over the river of fire. A tyrant waits on his throne.' },
};

let activeMap: MapId = 'island';

/** Choose the map. Call it before building the world: terrain, player and enemies all read from it. */
export function setActiveMap(id: MapId): void {
  activeMap = id;
  ISLAND_RADIUS = id === 'windhaven' ? 180 : id === 'enkanomiya' ? 88 : id === 'inferno' ? 74 : 56;
}

export function getActiveMap(): MapId {
  return activeMap;
}

export let ISLAND_RADIUS = 56;
const smooth = THREE.MathUtils.smoothstep;
export const WATER_LEVEL = -0.45;

/**
 * S-curve river centerline Z coordinate as a function of X.
 */
export function getRiverCenterZ(x: number): number {
  if (activeMap === 'windhaven') {
    return -2 + Math.sin(x * 0.054) * 6 * smooth(Math.abs(x), 10, 80);
  }
  if (activeMap === 'enkanomiya') {
    return -1.5 + Math.sin(x * 0.06) * 3.0 * smooth(Math.abs(x), 4, 36);
  }
  if (activeMap === 'inferno') {
    return -1 + Math.sin(x * 0.07) * 5 * smooth(Math.abs(x), 4, 34);
  }
  return Math.sin(x * 0.085) * 4.5 - 1.5;
}

export function getRiverHalfWidth(x: number): number {
  if (activeMap === 'windhaven') {
    return 10 + 21 * smooth(Math.abs(x), 30, 72) * (1 - smooth(Math.abs(x), 85, 132));
  }
  if (activeMap === 'enkanomiya') {
    return 5.2 + Math.cos(x * 0.09) * 0.5;
  }
  if (activeMap === 'inferno') {
    return 5 + 2.2 * smooth(Math.abs(x), 12, 50) + Math.sin(x * 0.31) * 0.5 * smooth(Math.abs(x), 4, 14);
  }
  return 3.4 + Math.cos(x * 0.14) * 0.45;
}

/**
 * Winding dirt trail centerline X coordinate as a function of Z.
 */
export function getTrailCenterX(z: number): number {
  if (activeMap === 'windhaven') {
    return Math.sin(z * 0.072) * 8 * smooth(z, 24, 60);
  }
  // The sanctuary and Enkanomiya processional avenues lie along one central axis.
  if (activeMap === 'wisteria' || activeMap === 'enkanomiya' || activeMap === 'inferno') return 0;
  return Math.sin(z * 0.09) * 3.8;
}

/**
 * Checks if (x, z) is on the arched stone bridge crossing the river.
 */
export function getBridgeDeckHeight(x: number, z: number): number | null {
  if (activeMap === 'windhaven') {
    if (Math.abs(x) > 3.8 || Math.abs(z + 2) > 12) return null;
    return 0.85 + (1 - ((z + 2) / 12) ** 2) * 1.2;
  }
  if (activeMap === 'enkanomiya') {
    if (Math.abs(x) > 3.1) return null;
    const riverZ = getRiverCenterZ(0);
    const spanHalf = getRiverHalfWidth(0) + 2.1;
    const dz = z - riverZ;
    if (Math.abs(dz) > spanHalf) return null;
    const t = dz / spanHalf;
    return 0.95 + (1 - t * t) * 1.1;
  }
  if (activeMap === 'inferno') {
    if (Math.abs(x) > 3) return null;
    const t = (z - getRiverCenterZ(0)) / (getRiverHalfWidth(0) + 1.9);
    return Math.abs(t) > 1 ? null : INFERNO.low + (1 - t * t) * 0.95;
  }
  if (Math.abs(x) > 2.35) return null;
  const riverZ = getRiverCenterZ(0);
  const spanHalf = getRiverHalfWidth(0) + 1.8;
  const dz = z - riverZ;
  if (Math.abs(dz) > spanHalf) return null;
  const t = dz / spanHalf;
  return 0.45 + (1 - t * t) * 0.9;
}

/** Stairs climb from the river to the summit terrace on Wisteria Peak. */
export const SUMMIT = { height: 4.75, foot: 0.55, stairStart: -8.4, stairEnd: -14.6, courtZ: -24, courtRadius: 9 };

/** Key coordinates and terraces for Enkanomiya (The Narrows -> Serpent's Heart -> Dainichi Mikoshi). */
export const ENKA = {
  altarZ: -24,
  altarRadius: 12.5,
  sanctumZ: -45,
  towerZ: -62,
  stair1Start: -11.5,
  stair1End: -15.5,
  stair2Start: -36.0,
  stair2End: -41.0,
  altarHeight: 2.85,
  sanctumHeight: 5.25,
} as const;

/** Key coordinates of the Infernal Abyss: the field, the stairs and the throne above them. */
export const INFERNO = {
  low: 0.9,
  high: 5.1,
  gateZ: 12.5,
  fieldZ: -18,
  fieldRadius: 14,
  stairStart: -28,
  stairEnd: -36,
  throneZ: -50,
  throneRadius: 13,
  /** Lava falls from the cliff into these, on both sides of the stairs. */
  pools: [{ x: -9.6, z: -28.6, r: 2.8 }, { x: 9.6, z: -28.6, r: 2.8 }],
} as const;

/** True on the road, the field and the throne floor, where nothing may block the way. */
export function isInfernoPaved(x: number, z: number): boolean {
  if (Math.abs(x) < 5 && z < 30 && z > -62) return true;
  return Math.hypot(x, z - INFERNO.fieldZ) < INFERNO.fieldRadius || Math.hypot(x, z - INFERNO.throneZ) < INFERNO.throneRadius + 1.5;
}

/** Distance to the nearest lava, negative inside it. Infinite on maps without any. */
export function lavaShore(x: number, z: number): number {
  if (activeMap !== 'inferno') return Infinity;
  let shore = Math.abs(z - getRiverCenterZ(x)) - getRiverHalfWidth(x);
  for (const p of INFERNO.pools) shore = Math.min(shore, Math.hypot(x - p.x, z - p.z) - p.r);
  return shore;
}

/** The nearest dry ground to a point in the lava, `margin` metres from the edge. */
export function lavaExit(x: number, z: number, margin: number): { x: number; z: number } {
  for (const p of INFERNO.pools) {
    const dx = x - p.x, dz = z - p.z;
    const d = Math.hypot(dx, dz);
    if (d >= p.r) continue;
    // Away from the cliff the lava falls from.
    const away = d < 0.01 || dz < 0 ? { x: Math.sign(-p.x) * 0.35, z: 0.94 } : { x: dx / d, z: dz / d };
    return { x: p.x + away.x * (p.r + margin), z: p.z + away.z * (p.r + margin) };
  }
  const side = z >= getRiverCenterZ(x) ? 1 : -1;
  // Stay on the island where the river pours over its rim.
  const ex = THREE.MathUtils.clamp(x, 14 - ISLAND_RADIUS, ISLAND_RADIUS - 14);
  return { x: ex, z: getRiverCenterZ(ex) + side * (getRiverHalfWidth(ex) + margin) };
}

export function isEnkanomiyaPaved(x: number, z: number): boolean {
  if (Math.abs(x) < 5.0 && z > -51.5 && z < 31) return true;
  if (Math.hypot(x, z - ENKA.altarZ) < ENKA.altarRadius + 1.2) return true;
  if (Math.abs(x) < 13.5 && z <= -36 && z >= -51.5) return true;
  if (Math.abs(x) < 31 && Math.abs(z - ENKA.altarZ) < 3.4) return true;
  if (Math.abs(Math.abs(x) - 25) < 7.5 && Math.abs(z - ENKA.altarZ) < 8.5) return true;
  return false;
}

function getSanctuaryHeight(x: number, z: number, rolling: number): number {
  const climb = THREE.MathUtils.clamp((SUMMIT.stairStart - z) / (SUMMIT.stairStart - SUMMIT.stairEnd), 0, 1);
  const base = THREE.MathUtils.lerp(SUMMIT.foot, SUMMIT.height, climb);
  // Keep the central path, stairs and courtyard level; let the garden roll and the flanks rise.
  const wild = Math.max(
    THREE.MathUtils.smoothstep(Math.abs(x), 4, 10) * THREE.MathUtils.smoothstep(Math.hypot(x, z - SUMMIT.courtZ), 10, 15),
    THREE.MathUtils.smoothstep(-z, 48, 54)
  );
  const flank = THREE.MathUtils.smoothstep(Math.abs(x), 24, 44) * 3.4;
  const entrance = Math.max(0, (z - 12) * 0.1);
  return base + entrance + (rolling * 0.8 + flank) * wild;
}

/**
 * Natural rolling Mondstadt-style terrain height (Spawn Hill -> River Valley -> Ruins Plateau).
 */
export function getTerrainOnlyHeight(x: number, z: number): number {
  if (activeMap === 'windhaven') return windhavenHeight(x, z);
  if (activeMap === 'enkanomiya') return enkanomiyaHeight(x, z);
  if (activeMap === 'inferno') return infernoHeight(x, z);
  const dist = Math.hypot(x, z);
  const edgeDip = Math.max(0, (dist - (ISLAND_RADIUS - 5.5)) * 0.24);

  const riverZ = getRiverCenterZ(x);
  const halfW = getRiverHalfWidth(x);
  const distToRiver = Math.abs(z - riverZ);

  // Gentle overlook hill at south (+Z) & elevated ruins terrace at north (-Z)
  const spawnHill = Math.max(0, (z - 12) * 0.12);
  const ruinTerrace = Math.max(0, (-z - 10) * 0.08);
  const rolling =
    Math.sin(x * 0.065) * Math.cos(z * 0.065) * 0.85 +
    Math.sin(x * 0.14 + z * 0.11) * 0.28;

  // Keep central ruins arena (-24.. -12) reasonably level for boss fighting
  const inArena = Math.max(0, 1 - Math.hypot(x, z + 20) / 13);
  const leveled = activeMap === 'wisteria'
    ? getSanctuaryHeight(x, z, rolling)
    : THREE.MathUtils.lerp(rolling + spawnHill + ruinTerrace, 1.05, inArena * 0.72);

  const bank = distToRiver / halfW;
  const bed = WATER_LEVEL - 1.65 + 1.65 * THREE.MathUtils.smoothstep(bank, 0.08, 1);
  const land = leveled - edgeDip;
  const terrain = THREE.MathUtils.lerp(bed, Math.max(WATER_LEVEL + 0.18, land),
    THREE.MathUtils.smoothstep(bank, 0.98, 1.35)) +
    Math.min(0, land - WATER_LEVEL - 0.18) * THREE.MathUtils.smoothstep(bank, 1.35, 1.9);
  const distanceToAbutment = Math.abs(Math.abs(z - getRiverCenterZ(0)) - getRiverHalfWidth(0) - 1.8);
  const ramp = (1 - THREE.MathUtils.smoothstep(distanceToAbutment, 0, 1.6)) *
    (1 - THREE.MathUtils.smoothstep(Math.abs(x), 2.3, 3.2));
  return THREE.MathUtils.lerp(terrain, 0.44, ramp);
}

export function getGroundHeight(x: number, z: number): number {
  const bridgeH = getBridgeDeckHeight(x, z);
  if (bridgeH !== null) return bridgeH;
  return getTerrainOnlyHeight(x, z);
}

export function riverDepth(x: number, z: number): number {
  if (activeMap === 'inferno') {
    if (lavaShore(x, z) >= 0 || getBridgeDeckHeight(x, z) !== null) return 0;
    return Math.max(0, WATER_LEVEL - getTerrainOnlyHeight(x, z));
  }
  if (getBridgeDeckHeight(x, z) !== null || Math.abs(z - getRiverCenterZ(x)) > getRiverHalfWidth(x)) return 0;
  return Math.max(0, WATER_LEVEL - getTerrainOnlyHeight(x, z));
}

function windhavenHeight(x: number, z: number): number {
  const shore = Math.abs(z - getRiverCenterZ(x)) - getRiverHalfWidth(x);
  if (shore < 0) return WATER_LEVEL - 2.3 * smooth(-shore, 0, 5);
  const hills = 3 + 2.3 * Math.sin(x * 0.066) * Math.cos(z * 0.054) +
    1.4 * Math.sin(z * 0.12 + x * 0.08) + 8 * smooth(Math.hypot(x,z), 93, 140);
  const terraces = 1.45 + 5 * smooth(-z, 56, 68) + 4 * smooth(-z, 84, 95);
  const overlook = 1.45 + 4.6 * smooth(z, 11, 28);
  const flat = z < -2 ? terraces : overlook;
  const wild = Math.max(smooth(Math.abs(x), 39, 64), smooth(z, 32, 62));
  const land = THREE.MathUtils.lerp(flat, Math.max(0.25,hills), wild);
  const bank = THREE.MathUtils.lerp(WATER_LEVEL, 0.85, smooth(shore, 0, 2));
  return THREE.MathUtils.lerp(bank, land, smooth(shore, 2, 6));
}

function enkanomiyaHeight(x: number, z: number): number {
  const shore = Math.abs(z - getRiverCenterZ(x)) - getRiverHalfWidth(x);
  if (shore < 0) return WATER_LEVEL - 2.2 * smooth(-shore, 0, 2.4);

  const northPlatform =
    0.95 +
    (ENKA.altarHeight - 0.95) * smooth(-z, -ENKA.stair1Start, -ENKA.stair1End) +
    (ENKA.sanctumHeight - ENKA.altarHeight) * smooth(-z, -ENKA.stair2Start, -ENKA.stair2End);
  const southOverlook = 0.95 + 1.65 * smooth(z, 8, 22) + 1.15 * smooth(z, 26, 46);
  const structured = z < -1.5 ? northPlatform : southOverlook;

  const crags =
    1.8 +
    1.75 * Math.sin(x * 0.075) * Math.cos(z * 0.068) +
    0.95 * Math.sin(z * 0.13 - x * 0.09) +
    3.2 * smooth(Math.hypot(x, z), 58, 82);
  const edgeDip = Math.max(0, (Math.hypot(x, z) - (ISLAND_RADIUS - 5.5)) * 0.32);

  const inSanctuary = Math.max(
    (1 - smooth(Math.abs(x), 6, 13)) * (1 - smooth(z, 34, 46)) * smooth(z, -74, -66),
    1 - smooth(Math.hypot(x, z - ENKA.altarZ), 13.5, 19),
    (1 - smooth(Math.abs(x), 28, 34)) * (1 - smooth(Math.abs(z - ENKA.altarZ), 3.5, 7.5)),
    (1 - smooth(Math.abs(Math.abs(x) - 25), 7.5, 13)) * (1 - smooth(Math.abs(z - ENKA.altarZ), 8.5, 14)),
    (1 - smooth(Math.abs(x), 14, 21)) * smooth(-z, 38, 44) * smooth(z, -74, -66)
  );
  const land = THREE.MathUtils.lerp(Math.max(0.35, crags), structured, inSanctuary) - edgeDip;
  const bank = THREE.MathUtils.lerp(WATER_LEVEL, 0.95, smooth(shore, 0, 2.1));
  return THREE.MathUtils.lerp(bank, Math.max(WATER_LEVEL + 0.16, land), smooth(shore, 2.1, 4.4));
}

function infernoHeight(x: number, z: number): number {
  const shore = lavaShore(x, z);
  if (shore < 0) return WATER_LEVEL - 1.9 * smooth(-shore, 0, 1.8);
  const ax = Math.abs(x);
  const dist = Math.hypot(x, z);
  // A slope under the stairs, and a cliff on both sides of them.
  const cliff = smooth(ax, 4.2, 5.8);
  const from = THREE.MathUtils.lerp(-INFERNO.stairStart, 31.4, cliff);
  const to = THREE.MathUtils.lerp(-INFERNO.stairEnd, 33.6, cliff);
  const climb = THREE.MathUtils.clamp((-z - from) / (to - from), 0, 1);
  const base = THREE.MathUtils.lerp(INFERNO.low, INFERNO.high, climb) + 1.3 * smooth(z, 10, 30);
  // Broken ground away from the road, rising to a jagged rim.
  const wild = Math.max(smooth(ax, 6, 11), smooth(-z, 65, 69), smooth(z, 31, 36)) *
    smooth(Math.hypot(x, z - INFERNO.fieldZ), INFERNO.fieldRadius + 0.5, INFERNO.fieldRadius + 5) *
    smooth(Math.hypot(x, z - INFERNO.throneZ), INFERNO.throneRadius + 2, INFERNO.throneRadius + 7);
  const crags = 1.5 * Math.abs(Math.sin(x * 0.19 + z * 0.12)) + 1.1 * Math.abs(Math.sin(z * 0.26 - x * 0.1)) +
    4.2 * smooth(dist, 50, 66);
  const land = Math.max(WATER_LEVEL + 0.6, base + crags * wild - Math.max(0, dist - 69) * 0.5);
  return THREE.MathUtils.lerp(WATER_LEVEL, land, smooth(shore, 0, 2));
}

export function inTown(x: number, z: number): boolean {
  return activeMap === 'windhaven' && Math.abs(x) < 42 && z < -17 && z > -112;
}

export function districtName(x: number, z: number): string {
  if (activeMap === 'enkanomiya') {
    if (getBridgeDeckHeight(x, z) !== null) return 'Bridge of Helios';
    if (Math.abs(z - getRiverCenterZ(x)) <= getRiverHalfWidth(x)) return 'Abyssal Strait';
    if (z < -51 || Math.hypot(x, z - ENKA.towerZ) < 15) return 'Dainichi Mikoshi';
    if (Math.abs(x) < 14 && z <= -36) return 'Dainichi Sanctum';
    if (Math.hypot(x, z - ENKA.altarZ) < 13.8) return "The Serpent's Heart";
    if (Math.abs(x) >= 15 && z < -13 && z > -36) return 'Temple of Evernight';
    if (z > 6) return 'The Narrows';
    return 'Evernight Chasm';
  }
  if (activeMap === 'inferno') {
    if (getBridgeDeckHeight(x, z) !== null) return 'Bridge of Bones';
    if (lavaShore(x, z) < 0) return 'River of Fire';
    if (z < INFERNO.stairEnd) return 'Throne of Embers';
    if (z < INFERNO.stairStart + 1) return 'Stairs of Ash';
    return z < -1 ? 'Field of Chains' : 'Gate of the Damned';
  }
  if (activeMap !== 'windhaven') return MAPS[activeMap].name;
  if (Math.hypot(x-139,z-62)<23) return 'Moonbell Grove';
  if (Math.hypot(x+139,z-62)<23) return 'Tidal Arch';
  if (Math.hypot(x,z-150)<23) return 'South Watch';
  if (getBridgeDeckHeight(x,z) !== null) return 'Dawn Bridge';
  if (Math.abs(z-getRiverCenterZ(x)) <= getRiverHalfWidth(x)) return 'Mirror Lake';
  if (inTown(x,z)) {
    if (z < -84) return 'Star Cathedral';
    if (z < -60) return 'High Court';
    if (z < -36) return 'Market Square';
    return 'Sun Gate';
  }
  if (Math.abs(x) < 24 && z >= 8 && z <= 33) return 'Windhaven';
  if (Math.hypot(x,z-91) < 16) return 'Sunring Ruins';
  return z > 0 ? 'Southfields' : 'Highlands';
}
