# Cronic — Character & Combat Upgrade

This is a complete source copy of your uploaded mini-genshin-3d project, with the character/combat upgrade applied. Extract it into a NEW folder so you can compare it with your original.

Vita is the playable hero and Darkness Shibu is the boss.

## Run on Windows

Install Node.js if it is not already installed. Open this folder in VS Code, open Terminal, and run:

```sh
npm install
npm run dev
```

Open the address Vite prints. Blender is NOT needed to run or edit the game code. You can also double-click `RUN_WINDOWS.bat` after installing Node.js.

For the lighter graphics mode, add `?quality=low` to the address, for example:

http://127.0.0.1:5173/?quality=low

This disables real-time shadows and the bloom pass and limits pixel density. It does not reduce the character animation quality. Performance still depends on the device and browser.

## Controls

- WASD / arrows: move.
- Left mouse button / J: sword attack. Press again during a strike to queue the next strike.
- Right mouse drag: orbit camera; mouse wheel: zoom.
- F: throw shuriken from the left hand.
- E: electro sword skill and projectile fan.
- Q: elemental burst.
- R: ultimate, once the ring around the button is full. Landing hits fills it.
- Shift: dodge. Attacks have a brief commitment phase; a dodge requested near its end is buffered.
- Space: jump; press again in the air to toggle the glider.
- Tab / middle mouse button: cycle target lock.
- H: help; M: sound; T: time of day.

## Maps

Choose a map on the start screen. The **Maps** button in the game goes back there and starts a new run.

| Map | `?map=` | Setting |
| :--- | :--- | :--- |
| Sakura Isle | `island` | Cherry trees, stone bridge, ruined courtyard |
| Wisteria Peak | `wisteria` | Mountain sanctuary: flower tunnel, red bridge, stairs, summit courtyard and pagoda |

Links can skip the start screen and combine options: http://localhost:5173/?map=wisteria&villain=ember

Ground shape for both maps is in `src/terrain.ts`. The scenery of Wisteria Peak is in `src/wisteria.ts`. Both maps share the same river and bridge position, because enemy movement and swimming depend on it. Menu pictures are in `public/maps/`.

## Villains

Each wave brings a different boss, in this order, then repeats:

| Wave | Villain | `?villain=` | Signature attack |
| :--- | :--- | :--- | :--- |
| 1 | Remnant Overlord | `overlord` | None (original moves) |
| 2 | Vharok, the Ember Tyrant | `ember` | Marks the ground, which then erupts. Keep moving. |
| 3 | Skaldrith, the Rime Reaver | `rime` | Fan of five ice crescents. Stand between the lanes. |
| 4 | Nyxaroth, the Hollow Seer | `void` | Vanishes, reappears behind you, then sweeps. |

To start with a particular villain, add it to the address: http://localhost:5173/?villain=ember

To look at them up close while `npm run dev` is running, open http://localhost:5173/villains.html

Names, health, speed, colours, armour and weapons are in `src/villains.ts`; the shape-building tools are in `src/armor.ts`; attack timing and damage are in `eliteMoves` in `src/enemies.ts`.

## Ultimates

Every character has one.

| Character | Ultimate | How it works |
| :--- | :--- | :--- |
| Hero | Heavenfall Tempest | Lightning pins everything near the target, then a giant katana falls from the sky. You cannot be hurt while casting. |
| Remnant Overlord | Abyssal Harvest | Three waves roll outward. Jump over each, or dash through it. |
| Vharok | Fall of the Dragonheart | Small meteors chase you, then a huge one lands. Get out of the great circle. |
| Skaldrith | Absolute Zero | Everything freezes except the golden shelters. Reach one. |
| Nyxaroth | The Eye Devours | An eye pulls you in, then collapses. Run away from it. |
| Gate Warden | Earthsplitter | A line of stone spikes. Step sideways. |
| Hydro Slime | Tidal Bloom | Swells, then bursts into eight water orbs. Back away. |

Villains cast theirs shortly after awakening at half health, then about every 16 seconds. They take reduced damage while casting (except from your ultimate) and are exhausted afterwards, which is the time to strike. Wardens and slimes cast once, at half health.

Names, warning times and damage are at the top of `src/ultimates.ts`. The hero's timing and reach are `ATTACKS.ultimate` in `src/combat.ts`, and charge per hit is `ULTIMATE_GAIN` in the same file.

## Included changes

- Three distinct licensed sword animations, each with its own contact/recovery timing.
- Licensed locomotion, throw, hurt, knockback, landing and death animations, adapted to the VRM humanoid hierarchy, including shoulder, foot, toe and finger bones.
- The throw is mirrored to the left hand so the right hand can retain the sword.
- Dedicated supplemental fall and glide poses.
- Hip-height motion, foot grounding correction, speed-matched locomotion, acceleration and braking.
- Corrected katana asset axis and a separate hand grip socket.
- Shared timing data for animation playback, damage, projectile release and attack cancellation.
- Buffered combo inputs and short buffered ability/dodge inputs; cancelled attacks cannot leave pending hits.
- Player hurt interrupts attacks, heavy hits stagger, defeat has a visible transition and delayed respawn.
- Enemy recoil, poise on the boss, smooth knockback, death transitions, obstacle/body separation and height-aware hit checks.
- Mouse attacks trigger on press, with camera drag on the right button.

## Validation

Run `npm test` for the CPU animation/controller regression suite, then `npm run build` for a production build. The tests load the real character skeleton and meshes with plain materials so they do not need a GPU or image decoder.

Animation poses were also inspected through CPU 3D renders. This is not a measured FPS result or an end-to-end browser gameplay test. The local browser executable was unavailable, so live shader rendering, camera feel, audio and performance should be checked on your PC.

## Useful files

- `src/combat.ts`: attack duration, contact/cancellation markers, reach and advance distance.
- `src/characterMotions.ts`: normalized VRM binding, supplemental poses, legacy-knight recoil.
- `src/motions.json`: baked animation curves and source hashes.
- `src/player.ts`: movement, attack/cancellation states, grip and grounding.
- `src/enemies.ts`: enemy reactions, attacks, defeat and collision separation.
- `src/assets.ts`: weapon preparation.
- `tests/regression.ts`: behavior and real-rig regression checks.
- `scripts/build_motions.py`: optional reproducible animation bake from the licensed source packs.

The existing world and encounters are retained. This is a substantial combat/animation upgrade, not a complete recreation of Genshin Impact. The new animations are a practical starting set; model-specific garment intersections, extreme poses, final strike contact markers and camera tuning still benefit from in-game review. Foot grounding is a root-height correction, not a full two-leg IK solver.
