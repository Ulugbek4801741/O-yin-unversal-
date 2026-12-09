# STRONG GAME

Original online multiplayer prototype combining:
- compact arena combat and character abilities inspired by the broad genre of mobile arena games;
- an explorable city with movement inspired by open-world games;
- Android-friendly browser controls and desktop keyboard controls.

## Run locally
```bash
npm install
npm start
``
Open http://localhost:3000. Health endpoint: /health.

## Controls
- Desktop: WASD / arrow keys to move, Space to attack.
- Touch: on-screen directional pad and attack button.

## Architecture
- Node.js HTTP server serves the PWA-style web client.
- WebSocket server maintains live player positions and simple server-side combat.
- The server is authoritative for movement bounds, attack cooldown, hit detection and scoring.

## Current prototype limits
This is an early 2D multiplayer prototype, not a finished GTA-scale 3D game. It currently has a single shared world, basic movement and melee combat. Persistence, matchmaking, accounts, vehicles, quests, anti-cheat, moderation, production scaling and native Android packaging are future milestones.

All characters, names, maps and visual assets in this prototype are original placeholders. Do not copy proprietary game assets or code.
