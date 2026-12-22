# Public deployment

**[Play DUEL POV](https://rift-rush-ar.vercel.app/)** on a phone or computer. The game still uses the same production URL and QR code. No player needs a Vercel or Neon account. The computer used for deployment can be switched off.

<img src="play.png" width="200" alt="QR code for https://rift-rush-ar.vercel.app/">

## ChatGPT Sites and Cloudflare

**[Open the public Sites copy](https://duel-pov.chauhanjai838.chatgpt.site/)** · [Sites QR code](play-sites.png)

The Sites copy runs as a Cloudflare Worker. It serves the browser client and forwards same-origin WebSocket upgrades at `/api/ws` to the original Vercel game server. Both links use the same rooms, health, points and results. A player can join by code from either domain. Reopen the original tab to recover a dropped seat, since browser storage is separate for each domain.

Keep Vercel and its database online. The Worker streams the court image, pose model, MediaPipe WASM and its notices from the public game. It does not receive camera data or need database credentials. Only the game handshake is forwarded to Vercel. Room and public QR links use the current site's origin.

The [Sites build](../sites/README.md) packages a copy of the game from this repository. After a new client release, rebuild and republish the Worker. Both commands below create temporary rooms on the public service. The second command checks eight players across both public domains.

```sh
BASE_URL=https://duel-pov.chauhanjai838.chatgpt.site node tests/hosted-continuity.js
node tests/sites-relay.js
```

## Team up

Tap **Play as guest**, choose **Drone co-op** or **Zombie survival**, set a room limit of 2–8 players and tap **Create room**. Friends can join with the same QR, invite link or room code from any location. Everyone taps **Set up game**, confirms a safe area, chooses the camera or virtual arena and gets ready. A full room starts automatically once everyone is ready. With open seats, the host can start once at least two have joined and everyone present is ready. See the [co-op guide](guide.md#co-op-with-friends) for revives, scaling and scoring.

## Play solo

Tap **Change** on the home screen to choose your weapon. Tap **Play as guest → Drone survival → Play solo**, confirm a safe space and choose a camera or virtual background. Turn your phone or swipe the Aim pad to find drones. Tap Recalibrate while facing forward to set a new aiming center. Hold **Cover** when a drone charges in orange. Solo play uses the same secure WebSocket as private matches. It needs a connection to track your wave, health, ammo and score.

## Invite a friend

1. Open the game on your phone in Safari or Chrome. Hold it sideways for the landscape layout. Fullscreen is optional. If automatic rotation is unavailable, unlock screen rotation and turn the phone manually. Choose your weapon and tap **Play as guest**.
2. Select **AR Laser Tag** for face-to-face play with just two phones, **Badge mode** for printed or on-screen markers, or **Remote duel** to play from different locations. Tap **Create room** and **Show QR**. Your friend can scan the code with their phone camera and tap **Play as guest**. You can also use **Copy invite link** or send the six-character code.
3. For AR Laser Tag, check that both players show **Connected**. Stay stationary in a safe, open space away from bystanders. Complete the safety and consent checks. Enable the rear camera and center your partner’s shield. Both players tap **Confirm & ready** once for the room. The same confirmation covers rematches with that partner.
4. Shots without a valid lock spend ammo and miss. Tap the counter above **Fire** to reload. Empty magazines reload automatically. The pistol holds 12 shots, the carbine 24 and the heavy pistol six. After a change in framing, cover or lighting, center the shield again. Tracking resumes automatically once your partner is clearly visible. Only confirmed hits take health. Stop play if a bystander enters. See [play instructions and tracking limits](guide.md#play-ar-laser-tag).

## Production architecture

The public game serves static files from `public/`. Vercel runs `api/ws.js` in Singapore. The WebSocket endpoint is `wss://rift-rush-ar.vercel.app/api/ws`. A dedicated PostgreSQL database in the same region stores shared game state.

The Node WebSocket handler in `server/cloud.js` uses the direct PostgreSQL connection string supplied through the production environment variable `DATABASE_URL_UNPOOLED`. It initializes two tables on first use. It serializes changes using a per-room row lock. PostgreSQL notifications reach all room members after a transaction commits, including when guests are on different server instances. Cross-instance session recovery uses a digest of the private guest token and a lease for the current connection. If a server instance times out, the browser reconnects automatically. A brief interruption or a new countdown is possible.

The database stores temporary guest identifiers, chosen display names, token digests, connection timestamps and match state. Abandoned records older than two minutes are cleaned on subsequent logins. An explicit departure clears the seat and deletes an empty room. Service limits apply, including one direct database connection per signed-in socket. A full co-op room uses eight connections. This configuration is intended for small private games. Check usage in the provider dashboards before scaling. Never include database credentials in the browser or source files.

The camera feed and coarse shirt-color check stay on each phone. The color check helps detect obstructions and cannot verify identity. DUEL POV does not use face recognition. The server validates each shot using the reported shield geometry, tracking quality, timing and room rules.

## Deploy a separate copy

Create your own Vercel project and a PostgreSQL database. Set `DATABASE_URL_UNPOOLED` in your project’s production environment using the direct connection URL. If you test a preview deployment, use a separate preview database. From the project root, sign in to Vercel, link your project and check the account before publishing.

```sh
npm ci
npm test
npx vercel whoami
npx vercel link
npx vercel deploy --prod
```

For a site that uses your own server, update the Worker upstream and its matching test fixture. Local play with `npm start` uses the in-memory server and requires no database.

## Verify your deployment

These tests create disposable guest sessions and rooms on the supplied origin. They use an actual secure WebSocket connection. The browser test uses simulated mobile profiles and a fake camera stream.

```sh
export BASE_URL=https://your-deployment.example
npx playwright install chromium
node tests/coop-browser.js
node tests/squad-browser.js
node tests/hosted-continuity.js
TEAM_MODE=coop LANDSCAPE=1 node tests/qr-browser.js
TEAM_MODE=zombies LANDSCAPE=1 node tests/qr-browser.js
node tests/solo-browser.js
node tests/hosted-rewards.js
node tests/combat-browser.js
TEAM_MODE=zombies node tests/combat-browser.js
node tests/loadout-browser.js
node tests/qr-browser.js
node tests/hosted-recovery.js
node tests/hosted.js
LANDSCAPE=1 DUO=1 node tests/tag-browser.js
DUO=1 node tests/tag-browser.js
node tests/tag-browser.js
```

The recovery test checks capacity, server-owned hits, health and rejoining. The browser test checks camera access, manual cover, ten synchronized hits through elimination and a rematch.

The Laser Tag scripts run the pose model on synthetic video. Use the badge-free scenarios to verify that shots spend ammunition and miss during tracking gaps or when two people are visible. Check that a lock returns automatically and that the pistol accepts both manual and automatic reloads. `LANDSCAPE=1` also checks the wide camera preview and in-game controls. The Badge mode scenario covers missing and incorrect markers. Check synchronized HP, a rematch and camera recovery after reload. Use actual phones to verify rear-camera behavior, lighting changes, fullscreen and manual rotation.

## Handling interrupted matches

The hosted handler uses [Vercel's waitUntil API](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#waituntil) to finish a disconnect transaction and close the database connection. It also sets a three-second idle transaction timeout in PostgreSQL and skips locked records when pruning old rooms. If a function stops before cleanup, another player's heartbeat can detect a stale seat. A reconnect with the original tab credential can restore the seat within 60 seconds. A full Laser Tag reload also requires restoring the camera.

For Drone co-op and Zombie survival runs that start with three or more players, the room records that choice for the whole run. Leaving, opening settings and reconnecting do not trigger a global pause or countdown. A connected player with health drives the simulation. Other sockets use staggered backup timers if updates stop arriving. A total outage freezes the wave until a standing player reconnects. Solo and two-player runs keep their resume countdown.
