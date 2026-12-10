# Cronic 2.0

A stylized **3D Action RPG** built with **Three.js**, **@pixiv/three-vrm**, **TypeScript**, and **Vite**.

> **Live Demo (GitHub Pages):** `https://adit2288.github.io/mini-genshin/` *(enable via Settings → Pages → Source: GitHub Actions)*

![Cronic 2.0 Gameplay Preview](./docs/cronic-2.0.png)

---

## Version 2.0 Progress (v1.0 → v2.0)
- **Rebranded to Cronic 2.0 (`v2.0.0`):** Updated title, HUD branding, wave progression, and combat feedback.
- **Real 3D Characters & Weapons:** Added `@pixiv/three-vrm` support (plus an in-game **`Load .VRM`** loader), **Katana** right-hand attachment, spinning thrown **Shurikens**, an armored **Abyssal Stalker** (`.glb`), and the **Remnant Overlord** boss.
- **Cherry Blossom Island, Flowing River & Day/Night Cycle:** Added multi-branch cherry blossom trees with drifting petals, painted grass/stone/bark textures, an animated river shader with a lantern-lit wooden bridge, and a **Day → Afternoon → Night** atmosphere cycle (`T` key).
- **Combat & Visual Overhaul:** Added `UnrealBloomPass` glow, Fresnel rim-glow Hydro Slimes, `ELECTRO-CHARGED!` chain lightning, **`Tab` target lock-on**, hit combo counter, wave-clear healing progression, and Web Audio combat SFX (`M` to mute).

---

## Controls
| Action | Input |
| --- | --- |
| Move | `W` `A` `S` `D` or Arrow Keys |
| Orbit Camera / Zoom | Click & Drag / Scroll Wheel |
| Katana 3-Hit Combo | Left Click or `J` |
| Throw Shuriken | `F` or Right Click |
| Elemental Skill (Electro Shuriken Slash) | `E` |
| Elemental Burst (Tempest Surge) | `Q` |
| Dash (i-frames) | `Shift` |
| Jump | `Space` |
| Target Lock-On | `Tab` or Middle Click |
| Switch Time (Day / Afternoon / Night) | `T` |
| Mute / Unmute SFX | `M` |

---

## Run Locally
```bash
git clone https://github.com/Adit2288/mini-genshin.git
cd mini-genshin
npm install
npm run dev
```

To create a production build:
```bash
npm run build
```

---

## License
Distributed under the **MIT License**. See [LICENSE](./LICENSE) for more information.
