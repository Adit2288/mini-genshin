<div align="center">

# Cronic 3.0

**A stylized 3D Action RPG built with Three.js, `@pixiv/three-vrm`, TypeScript, and Vite.**

[![Version](https://img.shields.io/badge/version-3.0.0-0ea5e9?style=flat-square)](#maps)
[![Three.js](https://img.shields.io/badge/Three.js-0.187-black?style=flat-square&logo=threedotjs)](https://threejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=flat-square)](./LICENSE)

[**Play Live Demo (GitHub Pages)**](https://adit2288.github.io/mini-genshin/)

</div>

---

## Playing on a phone

Open the game in a browser with WebGL 2. Choose a hero and tap a map. Landscape gives you the widest view. Portrait also works. Touch devices start in **Performance** mode. Tap the graphics button on the map screen to switch to **High**.

- Use the left stick to walk, run or swim. Swipe the world to turn, pinch to zoom and tap during an intro to skip it.
- Hold the large gold button for combos. Use the crosshair to lock or release a target, the double chevron to dodge, and the up arrow to jump. Tap it again in the air to glide.
- The outer buttons use your hero’s skills. The crown lights up when your ultimate is ready. **Menu → Controls** shows each icon and skill. Switching apps pauses play.

For local testing on a trusted Wi-Fi network, run `npm run dev -- --host 0.0.0.0` on your computer after installing dependencies. Open the network URL printed by Vite on your phone.

## Sound, swimming and movement

| Vita swimming at Wisteria Peak | Elowen treading water in the ruins |
| --- | --- |
| ![Vita swimming near the red bridge, leaving a wake](./docs/river-crawl.jpg) | ![Elowen treading water by the blue bridge](./docs/river-tread.jpg) |

These views are rendered in the game with High graphics and the HUD hidden.

- Steps change between grass, stone, the wooden bridge and shallow water. Enemy footsteps and impacts move across the stereo field as the camera turns. The river gets louder near the bank.
- Walk into deep water to swim. Both heroes alternate strokes and kick, then slow down and tread water when you release the movement keys. Look for ripples at each hand and a wake that fades as you stop.
- Slimes, wardens and bosses pursue from farther away, route around walls and recover faster after attacking. The Gate Warden leans into charges and finishes each swing before returning to guard.
- Reeds, pebbles, water lilies, weathered surfaces and soft contact shadows give the banks more detail. High graphics also reflects nearby scenery in the water.

## Maps

| Enkanomiya | Windhaven | Sakura Isle | Wisteria Peak | Infernal Abyss |
| --- | --- | --- | --- | --- |
| ![Enkanomiya Dainichi Mikoshi ruins](./public/maps/enkanomiya.jpg) | ![Windhaven lake and cathedral](./public/maps/windhaven.jpg) | ![Cherry blossom island](./public/maps/island.jpg) | ![Wisteria sanctuary](./public/maps/wisteria.jpg) | ![Skull throne below a volcano](./public/maps/inferno.jpg) |
| Cross the Bridge of Helios to The Serpent's Heart beneath the blazing Dainichi Mikoshi (`T` toggles Whitenight / Evernight). | Cross Dawn Bridge and fight through the market to High Court. | Swim across the river or defend the bridge to the ruins. | Follow the flower tunnel and climb the stairs to the summit. | Cross the lava on a bridge of bones, dodge fire geysers and face Vharok at his throne (`T` toggles Ember Night / Blood Eclipse). |

Choose **Graphics · Performance** on the map screen for integrated graphics. The first click in the world activates mouse look. Hold W and move the mouse to steer. Press **C** to release the cursor or **Esc** to pause. Choose **Main menu** to change hero or map.

## Combat

Play as Vita with a katana, Elowen with a bow, Halvar with a war hammer or Durgan with a great axe. Fight through waves of slimes and wardens. Each wave ends with a rotating boss encounter against the Remnant Overlord, Vharok, Skaldrith or Nyxaroth. Use Vita’s **Storm Ward** to heal and strike nearby enemies, or Elowen’s **Blessing of the Grove** to heal over time and hold enemies in place. Halvar’s **Stormheart** charges his blows with lightning, and Durgan’s **Stoneskin** softens every hit he takes.

See [the game guide](./START_HERE.md) for setup, map links, boss abilities and tests.

## Controls

| Action | Input |
| :--- | :--- |
| Move | `W` `A` `S` `D` or Arrow Keys |
| Capture or release mouse | Click the world to capture or press `C` to toggle. |
| Turn / zoom | Move mouse / scroll wheel |
| Mouse speed | `-` and `+` |
| Dodge while captured | Right click |
| Katana combo / three arrows | `Left Click` or `J` |
| Shuriken / Briar Arrow | `F` |
| Electro Slash / Gale Leap | `E` |
| Storm Ward / Blessing of the Grove | `R` |
| Tempest Burst / Starfall Rain | `Q` |
| Ultimate when charged | `X` |
| Dash *(Invulnerability Frames)* | `Shift` |
| Jump or toggle glide in the air | `Space` |
| Target Lock-On | `Tab` cycles. Middle click locks or releases. |
| Change time of day or switch Evernight / Whitenight, Ember Night / Blood Eclipse | `T` |
| Pause and adjust Effects, Ambience or Voices | `Esc` |
| Mute / Unmute Audio | `M` |

---

## Getting Started

Use Node.js 22.12 or newer. If you already have the source on Windows, run `RUN_WINDOWS.bat` to install the dependencies and open the game in Performance mode. For a fresh checkout, use the commands below.

```bash
git clone https://github.com/Adit2288/mini-genshin.git
cd mini-genshin
npm ci
npm run dev
```

Open the local URL printed by Vite (default: `http://127.0.0.1:5173`).

> **Avatars:** Vita is the default hero and Darkness Shibu is the boss. Use **Load .VRM** to try another avatar with terms that allow combat.

Run the regression tests and create a production build.

```bash
npm test
npm run build
```

---

## Sound assets

The game reads 90 sound clips and variations from [foley.mp3](./public/audio/foley.mp3) using [a table of offsets](./src/audioCues.json). The cues are synthesized offline. The heroes and the villains keep their separate voice files in `public/voice/`. To change the sounds, edit [render_foley.py](./scripts/render_foley.py) and run `python scripts/render_foley.py` at the project root with NumPy, SciPy and FFmpeg installed. Only sound designers need these tools.

## License

The game code uses the [MIT License](./LICENSE). The bundled avatars are legacy VRoid samples marked CC0 in their files.

- Hero: [Vita by pixiv](https://github.com/madjin/vrm-samples/blob/master/vroid/beta/Vita.vrm)
- Boss: [Darkness Shibu by pixiv](https://github.com/madjin/vrm-samples/blob/master/vroid/beta/Darkness_Shibu.vrm)

See [animation credits](./THIRD_PARTY_ANIMATIONS.md) for the animation sources.

The glass logo reveal on the intro screen ([glassReveal.ts](./src/glassReveal.ts)) ports the shader and timeline of [zanwei/glass-icon-reveal](https://github.com/zanwei/glass-icon-reveal) (MIT).
