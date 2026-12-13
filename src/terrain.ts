import * as THREE from 'three';

export type MapId = 'island' | 'wisteria';

export const MAPS: Record<MapId, { name: string; blurb: string }> = {
  island: { name: 'Sakura Isle', blurb: 'Cherry trees, an old stone bridge and a ruined courtyard.' },
  wisteria: { name: 'Wisteria Peak', blurb: 'A mountain sanctuary of hanging flowers above a sea of clouds.' },
};

let activeMap: MapId = 'island';

/** Choose the map. Call it before building the world: terrain, player and enemies all read from it. */
export function setActiveMap(id: MapId): void {
  activeMap = id;
}

export function getActiveMap(): MapId {
  return activeMap;
}

export const ISLAND_RADIUS = 56;
export const WATER_LEVEL = -0.45;

/**
 * S-curve river centerline Z coordinate as a function of X.
 */
export function getRiverCenterZ(x: number): number {
  return Math.sin(x * 0.085) * 4.5 - 1.5;
}

export function getRiverHalfWidth(x: number): number {
  return 3.4 + Math.cos(x * 0.14) * 0.45;
}

/**
 * Winding dirt trail centerline X coordinate as a function of Z.
 */
export function getTrailCenterX(z: number): number {
  // The sanctuary is laid out along one straight axis.
  if (activeMap === 'wisteria') return 0;
  return Math.sin(z * 0.09) * 3.8;
}

/**
 * Checks if (x, z) is on the arched stone bridge crossing the river at X in [-2.4, 2.4].
 */
export function getBridgeDeckHeight(x: number, z: number): number | null {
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
  if (getBridgeDeckHeight(x, z) !== null || Math.abs(z - getRiverCenterZ(x)) > getRiverHalfWidth(x)) return 0;
  return Math.max(0, WATER_LEVEL - getTerrainOnlyHeight(x, z));
}
