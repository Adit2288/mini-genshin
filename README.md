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

## Maps

| Enkanomiya | Windhaven | Sakura Isle | Wisteria Peak |
| --- | --- | --- | --- |
| ![Enkanomiya Dainichi Mikoshi ruins](./public/maps/enkanomiya.jpg) | ![Windhaven lake and cathedral](./public/maps/windhaven.jpg) | ![Cherry blossom island](./public/maps/island.jpg) | ![Wisteria sanctuary](./public/maps/wisteria.jpg) |
| Cross the Bridge of Helios to The Serpent's Heart beneath the blazing Dainichi Mikoshi (`T` toggles Whitenight / Evernight). | Cross Dawn Bridge and fight through the market to High Court. | Swim across the river or defend the bridge to the ruins. | Follow the flower tunnel and climb the stairs to the summit. |

Choose **Graphics · Performance** on the map screen for integrated graphics. The first click in the world activates mouse look. Hold W and move the mouse to steer. Press Esc for the cursor, then use **Maps** to start a new run.

## Combat

Vita fights through waves of slimes and wardens. Each wave ends with a rotating boss encounter against the Remnant Overlord, Vharok, Skaldrith or Nyxaroth. Use **Storm Ward** to recover health and send a ring of projectiles at nearby enemies.

See [the game guide](./START_HERE.md) for setup, map links, boss abilities and tests.

## Controls

| Action | Input |
| :--- | :--- |
| Move | `W` `A` `S` `D` or Arrow Keys |
| Capture or release mouse | Click the world or press `C`. Press `Esc` to release. |
| Turn / zoom | Move mouse / scroll wheel |
| Mouse speed | `-` and `+` |
| Dodge while captured | Right click |
| Katana 3-Hit Combo | `Left Click` or `J` |
| Throw Shuriken | `F` |
| Elemental Skill *(Electro Shuriken Slash)* | `E` |
| Storm Ward | `R` |
| Elemental Burst *(Tempest Burst)* | `Q` |
| Dash *(Invulnerability Frames)* | `Shift` |
| Jump or toggle glide in the air | `Space` |
| Target Lock-On | `Tab` cycles. Middle click locks or releases. |
| Cycle Time *(Day / Afternoon / Night)* | `T` |
| Mute / Unmute Audio | `M` |

---

## Getting Started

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

## License

The game code uses the [MIT License](./LICENSE). The bundled avatars are legacy VRoid samples marked CC0 in their files.

- Hero: [Vita by pixiv](https://github.com/madjin/vrm-samples/blob/master/vroid/beta/Vita.vrm)
- Boss: [Darkness Shibu by pixiv](https://github.com/madjin/vrm-samples/blob/master/vroid/beta/Darkness_Shibu.vrm)

See [animation credits](./THIRD_PARTY_ANIMATIONS.md) for the animation sources.
