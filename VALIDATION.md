# Validation of the character/combat upgrade

## Passed

- TypeScript strict compilation and Vite production build (`npm run build`).
- 11 CPU regression tests (`npm test`), using the supplied VRM's actual skeleton and meshes:
  1. Distinct sword animations; articulated feet and fingers; finite normalized quaternions.
  2. One damage event per attack at the configured contact marker.
  3. Animation clock/contact agreement at 30, 60 and 120 simulation steps per second.
  4. Three buffered strikes produce exactly three contacts in sequence.
  5. Early attack commitment and legal recovery cancellation; no leftover damage during dodges.
  6. Dedicated throw motion and a single projectile at release.
  7. Acceleration, stopping and equal diagonal/straight movement speed.
  8. Damage interrupts attacks, invulnerability blocks duplicate damage, defeat delays respawn.
  9. Elevation checks, boss poise/stagger and velocity-based knockback.
  10. Idle foot grounding and sword direction away from the elbow.
  11. Real enemy manager/knight reaction binding, death transition, actor cleanup and finite collision results.
- CPU-rendered pose inspection of idle, the three sword strikes, throw, hurt and glide using the supplied mesh with plain inspection materials.

## Limits of these checks

The local Chromium launcher exists but its executable is missing, so an end-to-end live browser playtest was unavailable. No FPS measurement, real-time shader/audio validation or input-latency measurement is claimed. The provided world and GPU effects still need to be played on the target PC. The optional low-quality mode reduces shadow/postprocessing overhead.

Root-height grounding is not a full foot IK solver. Weapon hit detection remains a tuned forward arc at contact rather than swept triangle-level blade collision. Attack markers, camera behavior and extreme garment poses may need another visual tuning pass during live play.

Vite reports a large bundle advisory (approximately 2.05 MB minified / 452 KB gzip). The production build completes successfully. Animation curves add data, but do not require a heavy animation engine or Blender at runtime.
