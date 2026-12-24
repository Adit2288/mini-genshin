# Cronic 3.0

Pick Enkanomiya, Windhaven, Sakura Isle, Wisteria Peak or Infernal Abyss. Play as Vita, Elowen, Halvar or Durgan. Four bosses rotate across waves.

## New modes

- Choose **1v1** for a private internet match on two PCs. See [ONLINE_PLAY.md](./ONLINE_PLAY.md) for room creation, controls and the optional relay.
- Choose **Adventure** for the normal map picker and hero entrance. Press **N** at a keeper or beacon. Press **B** to see your quest, change gear, drink a tonic or travel.
- Adventure saves are local to each hero, browser and website address. The bag protects quest progress when switching maps. Travel starts a fresh wave at the destination. Clearing browser data also clears the saves.

## Run on Windows

Install Node.js 22.12 or later. Double-click `RUN_WINDOWS.bat` or run these commands in the project folder.

```sh
npm ci
npm run dev
```

Open the address Vite prints. You can play without Blender.

On a lower-spec PC, click **Graphics · High** on the menu to switch to **Performance**, or open this address if Vite uses port 5173.

http://127.0.0.1:5173/?map=enkanomiya&quality=low

Performance skips the extra reflection, shadow and bloom passes and limits pixel density. You still get the same character animation, moving water, ripples and soft shadows beneath the characters. Performance still depends on the device and browser.

## Try the new sound and movement

1. Choose Wisteria Peak. Walk from the grass onto the red bridge and listen for the change to hollow wooden steps. The sound of the current grows as you approach.
2. Leave the bridge at either end and enter the water from the bank. Shallow water slows you down. Swim with the usual movement keys and release them to tread water. Reach the shallows to stand and use your abilities again.
3. Approach a Gate Warden and turn the camera. Its footsteps and armour should change sides in headphones. Watch the warning circle, then listen for the impact as the swing lands.
4. Press **Esc** and adjust **Effects**, **Ambience** and **Voices**. Press **M** to mute everything. The browser remembers the levels and mute setting for this site. If audio is silent when opening a map link, click inside the game first.

## Heroes

Choose one at the top of the start screen. The game remembers your choice.

| Hero | `?hero=` | Style |
| :--- | :--- | :--- |
| Vita | `vita` | Katana and lightning. 3600 HP, fights up close. |
| Elowen | `elowen` | Elf with a bow and forest magic. 3000 HP, slightly faster, fights from afar. |
| Halvar | `halvar` | Thunder warrior with a war hammer. 4000 HP, slightly slower, hits hard and wide. |
| Durgan | `durgan` | Dwarf with a great axe. 4600 HP, the slowest, very hard to stop. |

All use the same keys:

| Key | Vita | Elowen |
| :--- | :--- | :--- |
| Click / J | Three sword strikes | Three arrows. The third is stronger and passes through enemies. |
| F | Shuriken | Briar Arrow: vines hold the target in place. |
| E | Electro slash and projectile fan | Gale Leap: springs backwards and shoots five arrows. |
| R | Storm Ward: heals 750 | Blessing of the Grove: heals 1000 over 5 seconds and holds nearby enemies. |
| Q | Tempest Burst | Starfall Rain: six volleys fall on the target. |
| X | Heavenfall Tempest | Worldtree Ascendant |

| Key | Halvar | Durgan |
| :--- | :--- | :--- |
| Click / J | Two swings and a ground smash | Two chops and a ground smash that raises stone |
| F | Homeward Hammer: hits on the way out and again on the way back. Any other move calls it back at once. | Hatchet Throw: passes through enemies. |
| E | Thunderfall: leaps and lands with lightning. | Whirling Steel: spins, hitting four times. |
| R | Stormheart: heals 700. For 8 seconds, hits are electric and 25% stronger. | Stoneskin: heals 900. For 6 seconds, takes 60% less damage. |
| Q | Tempest Call: five waves of lightning around him. | Earthshaker: stone spikes burst out around him. |
| X | Wrath of the Skyforge | Mountainbreaker |

Elowen aims at the enemy nearest the middle of the screen, or at the locked target. Her nature attacks make Hydro Slimes bloom, which also hurts enemies beside them.

Stats, cooldowns and names are in `src/heroes.ts`. Elowen's costume and bow are built in `src/elf.ts`, her shooting poses in `src/bowMotions.ts`, and her arrows, vines and tree in `src/archery.ts`. Her textures are made from Vita's by `scripts/build_elf_textures.py`.

Halvar and Durgan's bodies, armour and weapons are built in `src/heavyHeroes.ts`, their swings in `src/heavyMotions.ts`, and their lightning, stone and ultimates in `src/heavy.ts`. How long their R skills last and what they do is `CHARGED` and `STONESKIN` in `src/heroes.ts`.

### Entrances

The hero is introduced in a short scene when a map starts. Press any key or click to skip. Add `?nointro` to the address to leave it out while testing.

Timing, camera and words are in `INTROS` in `src/intro.ts`. The voices are read from `public/voice/<hero>.mp3` (`vita`, `elowen`, `halvar`, `durgan`); without a file, the hero speaks in subtitles only. The times in `INTROS` follow the recordings: a line `t` seconds into the file is heard at `speaks + t`. Halvar's voice is Brian and Durgan's is Callum, stock voices from vidIQ.

## Controls

F, E, Q and R below describe Vita. See the tables above for the others.

- WASD / arrows: move.
- Click once in the world to capture the mouse. Move it to look around. Hold W to steer as you turn.
- Press Esc, or click **☰ Menu**, to pause. From there you can resume, restart or go back to the main menu to change hero or map. C frees the mouse without pausing. The wheel zooms and − / + adjust mouse speed.
- Left click while captured or press J to attack. Turn and click again during a swing to aim the next strike.
- Right click while captured to dodge. When the cursor is free, hold the right button and drag to turn.
- If the browser blocks mouse capture, drag to turn and tap to attack. Press C to retry.
- F: throw shuriken from the left hand.
- E: electro sword skill and projectile fan.
- Q triggers Tempest Burst.
- R activates Storm Ward. It restores up to 750 HP, blocks damage for 1.2 seconds and launches 12 blades. The cooldown is 12 seconds.
- X: ultimate, once the ring around the button is full. Landing hits fills it.
- Shift: dodge. Attacks have a brief commitment phase; a dodge requested near its end is buffered.
- Space: jump; press again in the air to toggle the glider.
- Tab cycles targets. Middle click locks or releases. Turn horizontally to break the lock.
- H: help; M: sound; T: time of day.

## Maps

Choose a map on the start screen. To go back there from the game, press Esc and choose **Main menu**. That ends the run.

| Map | `?map=` | Setting |
| :--- | :--- | :--- |
| Enkanomiya | `enkanomiya` | Subterranean Byakuyakoku Greek ruins, chained floating islands, Spirit Manta Rays, Serpent's Heart & Dainichi Mikoshi artificial sun (`Whitenight` / `Evernight`) |
| Windhaven | `windhaven` | Lake, city gates, markets, windmills and cathedral |
| Sakura Isle | `island` | Cherry trees, stone bridge, ruined courtyard |
| Wisteria Peak | `wisteria` | Mountain sanctuary: flower tunnel, red bridge, stairs, summit courtyard and pagoda |
| Infernal Abyss | `inferno` | Hell: lava river, bone bridge, fire geysers and a skull throne below a volcano (`Ember Night` / `Blood Eclipse`) |

Try `?map=enkanomiya`, `?map=windhaven&quality=low`, or `?map=wisteria&villain=ember` after the local URL to start directly.

### Explore Enkanomiya

The patrol waits until you move or fight. Follow the inlaid path, cross the bridge and climb the stairs to the round chamber. The boss guards the floor seal. The paths on both sides lead to the archives. Continue up the far staircase to reach the tower. The distant chained islands are scenery.

Press T to switch between Evernight and Whitenight. The light stays in the selected state until you change it again. This original level expands the ruins included in the uploaded project.

### Explore Windhaven

Head north from spawn to Dawn Bridge. The first patrol guards the crossing. Follow the blue-edged avenue through Sun Gate to the fountain and market, then climb the first stairs to fight the boss in High Court. The second climb leads to Star Cathedral. Buildings are exterior scenery. The south trail leads to Sunring Ruins.

### Explore Infernal Abyss

Go through the Gate of the Damned and cross the bone bridge over the River of Fire. Fight through the Field of Chains, then climb the Stairs of Ash between two lava falls to the Throne of Embers. Vharok waits there as the first boss.

- **Lava** burns a tenth of your full health at each touch and throws you back to the bank. You cannot swim in it. Magma Slimes can cross it.
- **Fire geysers** glow on the ground before they erupt. Step out of the circle, or lure enemies in: the fire hurts them too. The minimap shows where they are.
- **T** switches between Ember Night and Blood Eclipse.

The scenery is in `src/inferno.ts`, the lava in `src/lava.ts`, and the geysers' timing and damage in `GEYSER` in `src/geysers.ts`. The cost of touching lava is `LAVA` in `src/player.ts`.

`src/terrain.ts` defines the ground and water for each map. `src/world.ts` builds shared scenery, `src/wisteria.ts` builds the sanctuary and `src/windhaven.ts` builds the city. Map images live in `public/maps/`.

## Villains

Each wave brings a different boss, in this order, then repeats:

| Wave | Villain | `?villain=` | Signature attack |
| :--- | :--- | :--- | :--- |
| 1 | Remnant Overlord | `overlord` | None (original moves) |
| 2 | Vharok, the Ember Tyrant | `ember` | Marks the ground, which then erupts. Keep moving. |
| 3 | Skaldrith, the Rime Reaver | `rime` | Fan of five ice crescents. Stand between the lanes. |
| 4 | Nyxaroth, the Hollow Seer | `void` | Vanishes, reappears behind you, then sweeps. |

In Infernal Abyss, Vharok comes first.

To start with a particular villain, add it to the address: http://localhost:5173/?villain=ember

To look at them up close while `npm run dev` is running, open http://localhost:5173/villains.html

Names, health, speed, colours, armour and weapons are in `src/villains.ts`; the shape-building tools are in `src/armor.ts`; the armour of both Wardens and the two slimes are in `src/minions.ts`; attack timing and damage are in `eliteMoves` in `src/enemies.ts`.

## Ultimates

Every character has one.

| Character | Ultimate | How it works |
| :--- | :--- | :--- |
| Vita | Heavenfall Tempest | Lightning pins everything near the target, then a giant katana falls from the sky. You cannot be hurt while casting. |
| Elowen | Worldtree Ascendant | Roots hold everything near the target, then a giant arrow falls and grows into a glowing tree. Heals 700. You cannot be hurt while casting. |
| Halvar | Wrath of the Skyforge | Lightning pins everything near the target, then a giant hammer falls from the storm. You cannot be hurt while casting. |
| Durgan | Mountainbreaker | The ground shakes and holds everything near the target, then a giant axe splits it open. You cannot be hurt while casting. |
| Remnant Overlord | Abyssal Harvest | Three waves roll outward. Jump over each, or dash through it. |
| Vharok | Fall of the Dragonheart | Small meteors chase you, then a huge one lands. Get out of the great circle. |
| Skaldrith | Absolute Zero | Everything freezes except the golden shelters. Reach one. |
| Nyxaroth | The Eye Devours | An eye pulls you in, then collapses. Run away from it. |
| Gate Warden | Earthsplitter | A line of stone spikes. Step sideways. |
| Hydro Slime | Tidal Bloom | Swells, then bursts into eight water orbs. Back away. |
| Infernal Warden | Hellsplitter | A line of burning spikes. Step sideways. |
| Magma Slime | Magma Burst | Swells, then bursts into eight lava orbs. Back away. |

A short scene opens each hero's ultimate, and the fight stands still meanwhile. Press **X** again to skip it, or turn off **Ultimate scenes** in the pause menu. Camera, timing and words are in `ULTIMATE_SCENES` in `src/ultimateScene.ts`; the line is a part of the hero's recording in `public/voice/`.

Villains cast theirs shortly after awakening at half health, then about every 16 seconds. They take reduced damage while casting (except from your ultimate) and are exhausted afterwards, which is the time to strike. Wardens and slimes cast once, at half health.

Each villain has two lines, spoken in turn. The words are in `VILLAIN_LINES` in `src/villainVoice.ts`. `scripts/build_villain_voices.py` makes `public/voice/villains.mp3` from the plain recording beside it; change the effects there and run it again.

Names, warning times and damage are at the top of `src/ultimates.ts`. Vita's timing and reach are `ATTACKS.ultimate` in `src/combat.ts`, the other heroes' are in `src/heroes.ts`, and charge per hit is `ULTIMATE_GAIN` in the same file.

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
- Mouse look, camera-relative movement and aiming work across all five maps.

## Validation

Run `npm test` for the CPU animation/controller regression suite, then `npm run build` for a production build. The tests load the real character skeleton and meshes with plain materials so they do not need a GPU or image decoder.

See [validation notes](./VALIDATION.md) for browser checks and limitations.

## Useful files

- `src/combat.ts`: attack duration, contact/cancellation markers, reach and advance distance.
- `src/characterMotions.ts`: normalized VRM binding, supplemental poses, legacy-knight recoil.
- `src/motions.json`: baked animation curves and source hashes.
- `src/player.ts`: movement, attack/cancellation states, grip and grounding.
- `src/enemies.ts`: enemy reactions, attacks, defeat and collision separation.
- `src/assets.ts`: weapon preparation.
- `tests/regression.ts`: behavior and real-rig regression checks.
- `scripts/build_motions.py`: optional reproducible animation bake from the licensed source packs.
