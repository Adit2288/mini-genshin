# Mini-Genshin 3D

A Genshin-Impact-inspired stylized 3D action RPG vertical slice built with **Three.js**, **TypeScript**, and **Vite** — developed iteratively milestone by milestone.

## Current Milestone (v0.1 — Milestone 1)
- **Stylized 3D Floating Island:** Cel-shaded (`MeshToonMaterial`) terrain, ancient stone ruins, swaying instanced grass blades, wildflowers, and gradient sky dome.
- **Third-Person Combat:** Camera-relative `WASD` movement, orbit camera, jumping, dash with i-frames, 3-hit sword combo, **Electro Crescent (`E`)**, and **Tempest Burst (`Q`)**.
- **Enemies & Elemental Reactions:** Translucent **Hydro Slimes** and a **Remnant Guard** with attack telegraphs. Hitting wet slimes with `E` or `Q` triggers **`ELECTRO-CHARGED!`** chain lightning and floating damage popups.
- **HUD:** Live circular radar minimap, target boss bar, player HP/Stamina bars, FPS counter, and skill cooldown timers.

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

## Run Locally
```bash
npm install
npm run dev
```
Then open the local URL printed by Vite (default: `http://127.0.0.1:5173`).

## Roadmap
- [x] **Milestone 1:** Core 3D island, third-person combat, slimes & guard, elemental reactions, and HUD
- [ ] **Milestone 2:** Visual overhaul (stylized painted textures, WebGL Bloom glow, Fresnel slime shaders, anime outlines, denser foliage & clouds)
- [ ] **Milestone 3:** Rigged `.glb` anime character + Mixamo combat animations
- [ ] **Milestone 4:** Character switching (`1` / `2`) & multi-element reactions
