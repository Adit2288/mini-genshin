<div align="center">

# Cronic 2.0

**A stylized 3D Action RPG built with Three.js, `@pixiv/three-vrm`, TypeScript, and Vite.**

[![Version](https://img.shields.io/badge/version-2.0.0-0ea5e9?style=flat-square)](#whats-new-in-v20)
[![Three.js](https://img.shields.io/badge/Three.js-0.187-black?style=flat-square&logo=threedotjs)](https://threejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=flat-square)](./LICENSE)

[**Play Live Demo (GitHub Pages)**](https://adit2288.github.io/mini-genshin/)

</div>

---

## Showcase

| Daylight — Cherry Blossom Arena & River | Starlit Night — Lanterns & Fireflies |
| :---: | :---: |
| ![Cronic 2.0 Day](./docs/cronic-day.png) | ![Cronic 2.0 Night](./docs/cronic-night.png) |

---

## What's New in v2.0

- **Rebranded to Cronic 2.0 (`v2.0.0`):** Updated HUD branding, wave progression (`Wave X · Left: Y`), wave-clear healing bonuses, hit combo counter, and `Tab` target lock-on with a projected reticle.
- **VRM Characters & 3D Weapons:** Full `@pixiv/three-vrm` humanoid animation & SpringBone physics support (plus an in-game **`Load .VRM`** picker), right-hand **Katana** attachment, spinning **Shuriken** projectiles, armored **Abyssal Stalker** enemies, and the **Remnant Overlord** boss.
- **Cherry Blossom Island, Flowing River & Day/Night Cycle:** Multi-branch cherry blossom trees with drifting petals, painted terrain/stone/bark textures, an animated GLSL river shader with a lantern-lit wooden bridge, and smooth **Day → Afternoon → Night** transitions (`T` key).
- **Shaders, Bloom & Audio:** Selective `UnrealBloomPass` glow, Fresnel rim-glow Hydro Slimes, `ELECTRO-CHARGED!` chain lightning reactions, and synthesized Web Audio combat SFX (`M` to mute).

---

## Controls

| Action | Input |
| :--- | :--- |
| Move | `W` `A` `S` `D` or Arrow Keys |
| Orbit Camera / Zoom | Click & Drag / Scroll Wheel |
| Katana 3-Hit Combo | `Left Click` or `J` |
| Throw Shuriken | `F` or `Right Click` |
| Elemental Skill *(Electro Shuriken Slash)* | `E` |
| Elemental Burst *(Tempest Surge)* | `Q` |
| Dash *(Invulnerability Frames)* | `Shift` |
| Jump | `Space` |
| Target Lock-On | `Tab` or `Middle Click` |
| Cycle Time *(Day / Afternoon / Night)* | `T` |
| Mute / Unmute Audio | `M` |

---

## Getting Started

```bash
git clone https://github.com/Adit2288/mini-genshin.git
cd mini-genshin
npm install
npm run dev
```

Open the local URL printed by Vite (default: `http://127.0.0.1:5173`).

> **Custom VRM Avatars:** You can place a local `.vrm` file at `public/assets/hero.vrm` (ignored by Git via `.gitignore`) or click **`Load .VRM`** in the top-right HUD to load any VRM character directly in your browser.

To create a production build:

```bash
npm run build
```

---

## License

Distributed under the **MIT License**. See [LICENSE](./LICENSE) for details.
