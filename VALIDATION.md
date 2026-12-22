# Cronic 3.0 validation

The production build passes strict TypeScript checks. The 58 tests in `npm test` cover character movement, combat timing, boss abilities and navigation. Each map with water has its own swimming and bridge test. The suite also checks Windhaven’s two-way cathedral route, Wisteria’s summit climb and map-specific enemy positions. For Infernal Abyss it checks the walk from gate to throne, the cost of lava and where it throws the hero, and the geysers’ warning and damage.

The Enkanomiya test follows the main path in both directions, checks the tower boundary and verifies finite geometry. An additional test checks that a turn between clicks changes the next strike without redirecting the current one.

Chromium checks used software WebGL. The camera checks covered mouse capture, directional movement, attack heading, target release, lighting changes and the drag fallback. The test harness supplied mouse motion events to check direction.

## Sound, water and enemy checks

- The audio tests check the packaged bank boundaries, spatial direction and distance falloff. The browser decoded the first 70 cues. The mixer produced a signal with ambience and impacts, reached silence on mute and restored audio on unmute.
- A production build served under `/mini-genshin/` in Chromium passed pause, resume, mute and saved slider checks. A changed ambience level survived a reload.
- All four hero rigs were checked during a turn, alternating strokes, deceleration and treading. The bridge test also checks that a swimmer cannot walk through the side of the deck.
- The water tests cover finite geometry on the four maps with water, the six-ripple pool and fading wakes. Software WebGL rendered Wisteria Peak and Enkanomiya on High and Sakura Isle and Windhaven on Performance.
- The Warden test loads the animated model and checks hand height and clip time when damage lands at 30, 60 and 120 simulation steps per second. A separate test checks both boss and Warden turns, acceleration and immobilisation.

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
