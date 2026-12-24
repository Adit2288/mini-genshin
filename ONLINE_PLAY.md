# Cronic on two PCs

## First match

1. Both players need the same version. After the update is published you can both open the same game URL. To play before publishing, each player can extract the ZIP, install Node.js 22.12 or newer and run `RUN_WINDOWS.bat`. Keep the terminal open. Use the game in the root folder.
2. Click **1v1** on the opening screen. Choose a fighter on each PC. Both players can choose the same hero.
3. One player clicks **Create room**, waits for the code to become available and clicks **Copy code**. Send it privately to the other player.
4. The second player enters the eight characters and clicks **Join**. Once each of you sees the other fighter, click **Ready**. Wait for both PCs to finish loading and for the countdown to end.
5. Win by knockout or by having the larger fraction of your health left at 90 seconds. Equal percentages or simultaneous knockouts produce a draw. Both players must accept a rematch. Leaving or reloading closes the room.

## Duel controls

| Input | Action |
| --- | --- |
| W A S D or arrow keys | Move relative to your view |
| Hold left mouse or J | Attack and chain a combo |
| Hold right mouse and drag | Look around. The camera returns to the opponent after release |
| Mouse wheel | Zoom |
| Shift plus direction | Dodge. Shift alone retreats |
| Space | Jump or glide |
| F | Ranged attack |
| E | Hero skill |
| R | Ward or hero buff |
| Q | Burst |
| X | Ultimate when charged |
| M | Mute or unmute |
| Esc | Leave confirmation. The match keeps running |

The first meter is health, the green meter shows stamina and gold shows ultimate charge. The ring around your boots matches your health bar. Skills aim at your opponent, but range, direction and timing still matter. A well-timed dodge can avoid a hit. Both players see the fight continuously during an ultimate. Gear, save files and imported avatars stay in Adventure.

## Direct internet play

The normal `npm run dev` launcher and an unconfigured GitHub Pages build use PeerJS to find the room and a WebRTC data channel for game messages. This uses external signaling and ICE services, requires internet access and may reveal network addresses to the other player. Play with friends you trust. No microphone, camera or account is required. A room code is an invitation. Anyone who obtains it can attempt to take the second seat.

Different game releases, blocked WebRTC, provider outages or restrictive home and campus networks can stop the direct link. Keep the game tab active. A stalled player can hold up both simulations. If the link keeps timing out, use the relay below.

## One relay for both players

For a public game address with a relay, deploy this repository as **one Node web service** with WebSocket support. The included server serves both the built game and `/duel`. A single instance keeps room membership in memory. A restart ends all its matches.

| Setting | Value |
| --- | --- |
| Root | Repository root |
| Node | 22.12 or newer |
| Build | `npm ci && npm run build` |
| Start | `npm start` |
| Port | Host-provided `PORT` or 3000 |
| Health endpoint | `/health` |
| Public access | HTTPS with WebSocket upgrade support for `/duel` |

Use the same public HTTPS address on both PCs. Each PC running its own copy of `npm start` would create two separate room lists. The server URL serves the game directly. A local `localhost` address works only on its own PC.

To keep GitHub Pages as the front end, set **Settings → Secrets and variables → Actions → Variables** in the repository. Add the public variable `VITE_DUEL_SERVER` with your relay URL, such as `wss://your-game-host.example/duel`. Use your actual host and redeploy Pages. This is a public build setting. Keep secrets out of it. Leave it empty for direct play.

For a developer test with two browser windows on one PC, run `npm run dev:relay`. Both windows must open the same Vite address. You can also run `npm run build` and `npm start` and open `http://localhost:3000` in two windows.

## Match rules and limitations

The clients send ordered button states and viewing directions. Both advance the same 60 Hz combat simulation after receiving both inputs. They compare the round tick, result and remaining health before reporting a win. A slow PC or link can slow a match. The relay limits packet size, message rate and room capacity. It does not independently simulate combat. This is a friend-to-friend duel mode without ranked anti-cheat, spectator slots, account sync or mid-match reconnection.

On a lower-end PC, pick **Graphics · Performance** before creating the room. If a friend cannot join, check that you share the same build and connection type, then create a fresh room. The server closes empty invitations after 15 minutes.
