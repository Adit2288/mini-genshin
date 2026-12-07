# Mini-Genshin 3D

A **Genshin-Impact-inspired stylized 3D action RPG vertical slice** built with **Three.js**, **TypeScript**, and **Vite** — developed iteratively milestone by milestone.

> **Live Demo (GitHub Pages):** `https://adit2288.github.io/mini-genshin/` *(enable via Settings → Pages → Source: GitHub Actions)*

![Mini-Genshin 3D Milestone 1 Preview](./docs/milestone-1.png)

---

## Features (Milestone 1 — v0.1)
- **Stylized 3D Floating Island:** Cel-shaded (`MeshToonMaterial`) terrain, ancient stone ruins, swaying instanced grass blades, wildflowers, distant floating islands, and a warm gradient sky dome.
- **Third-Person Action Combat:** Camera-relative `WASD` movement, orbit camera, jumping, dash with i-frames, 3-hit sword combo, **Electro Crescent (`E`)**, and **Tempest Burst (`Q`)**.
- **Enemies & Elemental Reactions:** Translucent **Hydro Slimes** and a **Remnant Guard** with attack telegraphs. Hitting wet slimes with `E` or `Q` triggers **`ELECTRO-CHARGED!`** chain lightning and floating damage popups.
- **Action RPG HUD:** Live circular radar minimap, target boss bar, player HP/Stamina bars, FPS counter, and skill cooldown timers.

---

## Controls
| Action | Input |
| --- | --- |
| Move | `W` `A` `S` `D` or Arrow Keys |
| Orbit Camera / Zoom | Click & Drag / Scroll Wheel |
| Basic Sword Combo | Left Click or `J` |
| Elemental Skill (Electro Crescent) | `E` |
| Elemental Burst (Tempest Surge) | `Q` |
| Dash (i-frames) | `Shift` |
| Jump | `Space` |

---

## Project Structure
```text
mini-genshin/
├── .github/workflows/deploy.yml   # GitHub Pages auto-deploy
├── docs/milestone-1.png           # Milestone 1 gameplay screenshot
├── index.html                     # Canvas + HUD layout
└── src/
    ├── main.ts                    # Game loop, third-person camera, input & HUD sync
    ├── world.ts                   # Floating island, ruins, instanced grass & sky dome
    ├── player.ts                  # Hero rig, locomotion, combo & skill state machine
    ├── enemies.ts                 # Hydro Slimes, Remnant Guard AI & elemental reactions
    ├── vfx.ts                     # Slash arcs, particles, lightning & floating damage text
    ├── toon.ts                    # 3-band toon gradient map & procedural textures
    └── style.css                  # Genshin-inspired HUD styling
```

---

## Run Locally
```bash
git clone https://github.com/Adit2288/mini-genshin.git
cd mini-genshin
npm install
npm run dev
```
Open the local URL printed by Vite (default: `http://127.0.0.1:5173`).

To create a production build:
```bash
npm run build
```

---

## Roadmap
- [x] **Milestone 1:** Core 3D island, third-person combat, slimes & guard, elemental reactions, and HUD
- [ ] **Milestone 2:** Visual overhaul (stylized painted textures, WebGL Bloom glow, Fresnel slime shaders, anime outlines, denser foliage & clouds)
- [ ] **Milestone 3:** Rigged `.glb` anime character + Mixamo combat animations
- [ ] **Milestone 4:** Character switching (`1` / `2`) & multi-element reactions
