# Cronic 3.0 validation

The production build passes strict TypeScript checks. The 26 tests in `npm test` cover character movement, combat timing, boss abilities and navigation. Each map has its own swimming and bridge test. The suite also checks Windhaven’s two-way cathedral route, Wisteria’s summit climb and map-specific enemy positions.

The Enkanomiya test follows the main path in both directions, checks the tower boundary and verifies finite geometry. An additional test checks that a turn between clicks changes the next strike without redirecting the current one.

Chromium checks used software WebGL. The camera checks covered mouse capture, directional movement, attack heading, target release, lighting changes and the drag fallback. The test harness supplied mouse motion events to check direction.

## Character regression coverage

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

## Limits

Browser tests used software rendering. Frame rate, audio and input latency still depend on the target PC. Foot grounding uses a root-height adjustment. Hit detection uses timed arcs.

Vite reports a large JavaScript bundle warning. The game includes the 3D engine and animation data. The warning does not prevent a production build.
