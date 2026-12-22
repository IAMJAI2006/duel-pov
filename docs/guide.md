# DUEL POV player and developer guide

[Project overview](../README.md) · [AR setup](#play-ar-laser-tag) · [Multiplayer](#co-op-with-friends) · [Local setup](#start-on-a-computer) · [Test instructions](#tests)

**[Play online now](https://rift-rush-ar.vercel.app)** · [QR code](play.png) · [Production hosting and updates](hosting.md)

**[Play on ChatGPT Sites](https://duel-pov.chauhanjai838.chatgpt.site/)** · [Scan the Sites QR code](play-sites.png). Players on either link can join the same room by code.

DUEL POV is a mobile browser game for 1–8 players. Team up in **Drone co-op** or **Zombie survival** with up to seven friends in a private room. Play **Drone survival** solo. The three duel modes use private two-player rooms. **AR Laser Tag** tracks a virtual shield on your partner’s torso, **Badge mode** adds a room-specific marker and **Remote duel** lets your friend control a virtual drone over a camera feed or a rendered court.

**Hold the phone sideways.** The light menus and camera setup are designed for landscape. Fullscreen is optional. If the browser doesn’t rotate automatically, unlock screen rotation and turn the phone sideways yourself. You can keep playing in the browser tab.

**On iPhone**, choose **Hide Toolbar** in Safari’s Page Menu. It may be under **More**. To play without Safari’s toolbar, choose **Share → Add to Home Screen**, enable **Open as Web App** if offered, tap **Add**, and launch **DUEL POV** from that icon. Start or join a room after launching. The shortcut opens the game lobby flow without retaining a private room code. [Apple’s guide](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios) covers the shortcut steps.

<img src="sign-in.jpg" width="32%" alt="Guest sign-in"> <img src="duo.png" width="32%" alt="A shield tracked over a simulated camera feed without a badge"> <img src="duel.png" width="32%" alt="A drone and sci-fi blaster in the virtual court">

[Watch the Drone survival demo](survival.mp4) · [Compare weapons](weapons.png) · [Magazine swap](reload.png) · [Low health](low-health.png)

## Choose a weapon

Tap **Change** next to your weapon on the home screen or mode menu. Each player can choose separately, including before following a room invite through guest sign-in. Your device remembers your choice. Leave a match to change weapons.

| Weapon | Damage per hit | Rounds | Minimum shot interval | Reload |
| --- | ---: | ---: | ---: | ---: |
| Vector P12 · Pulse pistol | 10 | 12 | 300 ms | 1.60 s |
| Arc C24 · Rapid carbine | 6 | 24 | 165 ms | 2.05 s |
| Titan H6 · Heavy pistol | 20 | 6 | 550 ms | 1.90 s |

Tap or hold **Fire**. Tap the ammo counter to reload early, or empty the magazine to reload automatically. You can reload under cover. The server enforces the weapon stats and only confirms a hit if the target was exposed and on the firing line.

## Aiming, points and grenades

In Drone survival, Drone co-op, Zombie survival and Remote duel, hold your phone facing forward and tap **Recalibrate** to set that direction as the center of your view. Turn your phone to aim. If motion is off or unavailable, swipe the **Aim** pad toward the direction you want to look. Release and swipe again for a longer turn. Touching a robot or the weapon does not turn the view. Disable **Motion aiming** in Settings to use the pad.

In all three survival modes, each player has a separate points balance next to the wave and kill count.

- Earn **100 points** for finishing an enemy with a blaster. Each other player who damaged it gets **25 points** for an assist.
- Aim at a cluster and tap **Grenade** or press **G**. Each pulse costs **300 points**, including misses. The button lights up when ready. You can throw a grenade while reloading.
- The pulse deals **60 damage** to every robot within about 41° of the reticle. The cooldown lasts four seconds. Grenades cannot hurt players. Their kills count toward your score and earn no extra points.
- Your balance carries over between waves and survives reconnects. The results show your total earned before purchases. A new run resets the balance.

<img src="robot-blast.png" width="49%" alt="Robot blast and 100 points earned"> <img src="grenade.png" width="49%" alt="A pulse grenade taking out three drones">

The weapons use edited sound recordings. Adjust **Sound effects** or mute audio before starting a match. **Reduced flashing** replaces the full explosions with a faint ring and fewer particles. See [sound credits](sounds.md) for the source recordings and licenses.

## Co-op with friends

1. Open [DUEL POV](https://rift-rush-ar.vercel.app/) and select a weapon. Tap **Play as guest**. The host chooses **Drone co-op** or **Zombie survival**, sets a limit of 2–8 players including the host, then taps **Create room**. The default is eight.
2. Tap **Show QR**. Everyone can scan the same QR, open the same invite link or enter the six-character room code. The QR shows how many have joined and closes when the room fills. Each player can be in a different location.
3. On each phone, tap **Set up game**, confirm a safe area and choose the camera or virtual arena. Stay still in separate open spots away from roads, stairs, bystanders and breakable objects. Each player taps **I'm ready**.
4. A full room counts down automatically once everyone is ready. With open seats, the host marked by a crown can start with two or more players once everyone in the lobby is ready. New players can join only before countdown. Anyone already on the team can reconnect.
5. Turn your phone or swipe the Aim pad. To line up the virtual enemies when playing side by side, face the same direction during the countdown. Each phone uses its own starting direction. Everyone shares enemy positions relative to that direction, health, attacks and kills. The game does not stream cameras or scan a shared physical room. Friendly fire is off.
6. **Orange** brackets warn you of an incoming attack. **Blue** brackets mark a threat to the named teammate. Destroy the enemy before impact or hold **Cover** to protect yourself. On short screens tap **Squad** to see teammate health.
7. At zero HP you can watch while your team fights on. To help a downed player, release Cover, select their name if several are down and hold **Revive** for 2.5 seconds to restore 40 HP. You’re exposed and cannot fire during the hold. Releasing early, pausing or going down cancels the rescue. Several people can revive different teammates at the same time.
8. Finish a wave to restore up to 20 HP to each connected survivor and revive downed teammates who are online with 40 HP. Use the break to reload. If everyone goes down, compare kills and have each connected teammate tap **Play again** for a fresh run. A lone survivor can go **Back to lobby** after defeat to invite more players.

**If someone leaves** a Drone co-op or Zombie survival run that started with at least three players, the team continues the same wave without a pause or another countdown. This applies even if the host quits or only one player is left standing. The team keeps its kills and each player keeps their points. A disconnected player shows as **Offline** and has up to 60 seconds to reconnect during the run. Choosing **Leave room** gives up the seat immediately.

| Mode | Enemy behavior | With 2 players | With 8 players |
| --- | --- | --- | --- |
| Drone co-op | Drones change altitude and fire ranged pulses. | 3–9 per wave | 9–12 per wave |
| Zombie survival | Robotic zombies advance, lunge at close range and retreat. Aim for the glowing chest core. | 3–11 per wave | 9–14 per wave |

Wave size and enemy health scale with the number of players when the wave starts. Larger teams face faster, harder attacks. Enemies take turns targeting players who are still up. Attack warnings shorten through wave 9. The final hit earns an individual kill and everyone sees the team total.

<img src="squad-coop.png" width="49%" alt="Eight players fighting drones"> <img src="squad-zombies.png" width="49%" alt="An eight-player team fighting robotic zombies">

[See the room setup](modes.png) · [Watch a two-player run in both modes](coop.mp4)

## Drone survival

1. Stand still in a safe, open area away from other people, roads, stairs and fragile objects. Tap **Play as guest → Drone survival → Play solo**. You need an internet connection, even for solo play.
2. Confirm your play area. Choose the rear camera or virtual arena. Turn your phone with motion enabled, or swipe the Aim pad when motion is off. No partner, badge or body scan is needed.
3. Tap **Start wave 1**. The first two drones appear in front of you. Center a drone in the reticle and fire when it turns green. Later waves surround you. Follow the arrow when targets move out of view.
4. Orange brackets and the incoming warning signal an attack. Destroy the charging drone or hold **Cover** through impact. While covered you cannot fire. Watch your health in the upper left.
5. Clearing a wave restores up to 20 HP, capped at 100. Use the 2.5-second break to reload. Difficulty rises through wave 9 with up to seven drones, tougher armor, faster attacks, shorter warnings and higher damage. Waves continue at peak difficulty until you are eliminated. **Play again** resets the score and starts at wave 1.

<img src="survival.png" width="70%" alt="A drone charging an attack in the virtual arena">

## Play AR Laser Tag

1. Choose two stationary spots with an unobstructed view in a safe, open area. Never play while walking, driving, near roads, stairs or fragile objects, or around bystanders. Play only with a consenting partner. Stop if anyone else enters the play area.
2. Open the [game](https://rift-rush-ar.vercel.app) and tap **Play as guest**. Keep **AR Laser Tag** selected and tap **Create room**. Tap **Show QR** for your friend to scan with their phone camera. They can open the link and tap **Play as guest**. You can also share the invite link or six-character room code.
3. When both players show **Connected**, tap **Set up game** on each phone. Complete the safety and consent checks and enable the rear cameras. The tracking model may take a moment to load the first time. Hold your phone sideways, clear of your torso. Keep both of your partner’s shoulders and hips in view. Only your partner should appear on screen.
4. Center the shield and hold still. Check that the shield is on your partner, then tap **Confirm & ready**. Each player confirms once for the room, including rematches with the same partner. A three-second countdown starts when both are ready.
5. Aim by turning the phone. Tap **Aim** for a 1.4× zoom, or tap it again to return to the wide view. Tap or hold **Fire**. Each shot spends one round and launches a visible pulse, even when nobody is in view. You start with 100 HP. A confirmed hit costs 6, 10 or 20 HP depending on the weapon. Both screens show the damage, and red edges grow stronger as you lose HP.
6. Tap the ammo count above **Fire** to reload early. The default pistol starts with 12 rounds and reloads automatically at zero in 1.6 seconds. Spare magazines are unlimited. You can reload while holding **Cover**, which blocks shots both ways.
7. For a hit, center the reticle over the shield until it turns green. A lost or obstructed shield means a miss. The tracker automatically picks up a clear, stable view again. Stop playing if anyone else enters the area.
8. The round ends at zero HP. Both players can tap **Play again** for a rematch with full health and ammo. Leave the room to release the camera.

The game cannot verify who is in view. Stop play if a bystander enters. Partial obstructions can fool the tracker. Use **Cover** for reliable protection. For an unstable shield, check lighting, avoid glare, keep the phone clear of your torso and make sure both shoulders and hips fit in the frame.

## Optional badge mode

Choose **Badge mode** when creating the room. In the lobby, one player can tap **Print both badges**. Print at 100%, cut along the dashed line and keep the white margins. Check your number and badge ID against the lobby, then wear your own badge flat at mid-torso. Alternatively, **Copy badge link** lets each player display their own badge on a separate spare screen. The badge URL cannot join the room.

Complete the safety and consent checks. Keep the whole badge visible between shoulders and hips. Each player scans their partner and taps **I'm ready**. Hiding a badge interrupts tracking. Reuse the same badges for rematches within the room.

## Remote duel

Choose **Remote duel** when creating a room to play from separate locations or without a camera. Complete the safety check and choose **Enable camera** or **Use virtual arena**. Motion permission is optional. Each player taps **I'm ready** and faces a clear spot during the countdown. Turn the phone or swipe the Aim pad to keep the rival drone in the reticle. The drone changes height at 70, 40 and 10 HP. Use the arrows to dodge. Hold Cover or tilt down about 30° with motion and tilt cover enabled.

| Action | Touch or motion | Keyboard |
| --- | --- | --- |
| Aim in Laser Tag | Turn the phone | Requires a camera |
| Aim in Remote duel or survival | Turn the phone or swipe the Aim pad | Arrow keys with motion off |
| Shoot | Tap or hold Fire | Space |
| Reload | Tap the ammo count | R |
| Dodge in Remote duel | Hold left or right | A / D |
| Hide | Hold Cover | C |
| Revive a teammate | Hold Revive | Hold E |
| Recenter in Remote duel or survival | Tap Recalibrate | F |
| Pulse grenade in survival | Tap Grenade with 300 points | G |
| Settings | Gear in a squad, pause button otherwise | P |

**Settings** includes effects volume, reduced flashing, color-blind health indicators and vibration. In matches that started with three or more players the game stays live while settings are open. You can still take damage. Solo and two-player games pause for everyone. In Remote duel and all survival modes, settings also control motion, tilt cover and camera use. Reduced flashing starts enabled when the device requests reduced motion. Haptics and motion depend on browser support.

## Start on a computer

Use Node.js 22.13 or newer with npm. From the project folder, run

```sh
npm ci
npm start
```

Open [http://localhost:3000](http://localhost:3000) in **2–8 separate browser windows**. Pick different names, or leave the fields empty for random ones. On a computer without a camera, choose **Remote duel** and **Use virtual arena**. No account provider, database or third-party key is required.

The install script copies the required licensed fonts, Three.js, qrcode-generator, js-aruco2 and MediaPipe files from npm into the public folder. If install scripts were disabled, run `node scripts/assets.js` once. Use `npm run dev` to restart the server automatically when server code changes. A restart clears rooms.

## Play on phones

Every player needs a URL they can reach. A phone's `localhost` refers to that phone. **Scan to play** opens the game home page. **Show QR** in the lobby encodes the same invitation as **Copy invite link**. The browser creates the code locally using the current origin and room code. Only share it with the intended players.

- **Quick LAN test with the virtual arena.** Connect all phones and the computer to the same trusted Wi-Fi. Start the server with its default bind address and allow the port through the computer's firewall for that network. On macOS, `ipconfig getifaddr en0` often returns the Wi-Fi address. If the address is `192.168.1.20`, open `http://192.168.1.20:3000` on each phone. Use this LAN URL on the host too if copying an invite. A plain HTTP LAN page generally cannot use the camera.
- **Camera play.** Use one HTTPS URL with a certificate trusted by all devices. Open it directly in the mobile browser. Grant camera access to the site and keep the tab visible. Motion permission applies to Remote duel and all survival modes. If video is unavailable, check the browser's site permissions, close other camera users and retry, or create a Remote duel with the virtual arena.

### Alternative single-server HTTPS deployment

Deploy the project to one long-running Node web service that supports WebSocket upgrades. Put the app at the root path. The following works with managed TLS at the provider.

1. Use Node 24, build with `npm ci --omit=dev`, then start with `npm start`. Alternatively build the included Dockerfile with `docker build -t duel-pov .` and run the image with its port exposed to the hosting proxy. For a local container check use `docker run --rm -p 127.0.0.1:3000:3000 duel-pov`.
2. Set `HOST=0.0.0.0`. Use the service's supplied `PORT`. Generate a private value with `openssl rand -hex 32` and put it in the service's secret store as `AUTH_SECRET`. Set `ALLOWED_ORIGINS` to the exact public origin, for example `https://duel.example.org`.
3. Forward the root and `/config.json` over HTTP to the app and allow WebSocket upgrades at `/ws` on the same public host. Leave `BACKEND_URL`, `TLS_CERT_FILE` and `TLS_KEY_FILE` empty when the proxy handles HTTPS. The browser picks WSS automatically on HTTPS. `GET /config.json` is a lightweight health check.
4. Keep one replica running. Open the public URL on each phone and play one round. If **Reconnecting** persists, check the WebSocket upgrade, the exact origin including port, and whether the service is awake.

For example, a Caddy reverse proxy with a real domain pointed at the host can use this Caddyfile. Run the Node service on the same host with `HOST=127.0.0.1` and `PORT=3000`. Replace the sample domain and make the proxy reachable on ports 80 and 443.

```caddyfile
duel.example.org {
    reverse_proxy 127.0.0.1:3000
}
```

**Direct TLS** also works. Copy `.env.example` to `.env`, set both TLS file paths to a trusted certificate chain and its matching private key, then run `npm start`. The certificate must cover the exact hostname used by the phones. Keep keys outside the public directory. Use a LAN hostname with a certificate trusted on the phones for private-network camera play.

### Environment

The server reads process variables and the optional project-root `.env` file. Only the backend URL is returned to browsers.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Listen address. Use `127.0.0.1` for a computer-only test. |
| `PORT` | `3000` | Shared HTTP and WebSocket port |
| `AUTH_SECRET` | Random on startup | Private guest session signing secret |
| `BACKEND_URL` | Same origin at `/ws` | Optional public WebSocket endpoint, e.g. `wss://duel.example.org/ws`. Never put credentials in it. |
| `ALLOWED_ORIGINS` | Match request host and port | Comma-separated browser origins for WebSockets |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | Empty | Set both for built-in HTTPS/WSS |

## Tests

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
node tests/solo-browser.js
node tests/combat-browser.js
TEAM_MODE=zombies node tests/combat-browser.js
node tests/hosted-rewards.js
node tests/hosted-continuity.js
node tests/coop-browser.js
node tests/squad-browser.js
TEAM_MODE=coop LANDSCAPE=1 node tests/qr-browser.js
TEAM_MODE=zombies LANDSCAPE=1 node tests/qr-browser.js
node tests/loadout-browser.js
node tests/qr-browser.js
node tests/viewport.js
# Optional WebKit test
npx playwright install webkit
WEBKIT=1 node tests/viewport.js
LANDSCAPE=1 DUO=1 node tests/tag-browser.js
DUO=1 node tests/tag-browser.js
node tests/tag-browser.js
```

- `npm test` covers combat, fabricated hit and health messages, cooldowns, movement, cover, reconnects, scoring, guest tokens, origins, camera vectors and HTTPS/WSS. The certificate test uses a temporary certificate, trusts it only in the test clients and skips when compatible OpenSSL is unavailable.
- `npm run test:browser` starts an isolated server and two mobile Chromium sessions. It uses a simulated media stream and orientation events. It checks sign-in, invite and manual code join, both ready states, camera preview, virtual arena, cover, misses, touchpad aiming, damage, elimination, rematch, network loss, reload, pause and leave.
- `node tests/squad-browser.js` runs eight independent mobile browser sessions and verifies a ninth cannot join. It checks both modes, synchronized health and kills, wave two, live play during settings, reconnect and uninterrupted play down to the last player. Local runs also check team elimination, rematch votes, simultaneous fire, reviving the last player to join and starting a partially filled lobby. Set `WEBKIT=1` to use WebKit or `BASE_URL` to target a hosted game.
- `node tests/hosted-continuity.js` monitors every WebSocket snapshot across host disconnects, reconnection and explicit departures in both three-player modes. It checks that the last player can keep fighting, score and advance to the next wave. Set `BASE_URL` to test a hosted game.
- `node tests/coop-browser.js` runs both team modes with two independent mobile browsers, shared waves, a sustained revive, elimination and rematch. Set `TEAM_MODE=coop` or `TEAM_MODE=zombies` to test a single mode. Set `SMOKE=1` for a shorter run through the first damage in wave 2. The same mode flags with `node tests/qr-browser.js` check mixed camera and arena play, joint hits and reconnects through a QR invite.
- `node tests/combat-browser.js` checks two mobile sessions, the touch pad, motion isolation, recalibration, weapon stability, layout, earned points, effects, a three-target grenade and audio requests. The default mode is Drone co-op. Use `TEAM_MODE=zombies` for Zombie survival or `WEBKIT=1` for WebKit.
- `node tests/hosted-rewards.js` checks the server’s scoring and grenade behavior across all three survival modes using WebSockets. Both reward tests accept `BASE_URL` to use a running game.
- `node tests/solo-browser.js` selects the heavy weapon, clears the first wave with the Aim pad, then verifies reloading, damage, elimination and restarting.
- `node tests/loadout-browser.js` checks the weapon selector at five screen sizes, plays a mixed-weapon duel and simulates turning, a successful block and an unblocked drone hit. Use `WEBKIT=1` for WebKit or `USE_CAMERA=1 NO_WEBGL=1` for a simulated Chromium camera with canvas fallback.
- `node tests/qr-browser.js` decodes the game and invite QR images and joins the room in a second mobile session.
- `DUO=1 node tests/tag-browser.js` uses simulated video without a badge. It checks the initial partner confirmation, missing and multiple poses, an obstruction, automatic recovery, cover, missed shots, ammo, manual and automatic reloads, the red damage effect, synchronized health, elimination, rematch and camera recovery. Add `LANDSCAPE=1` to exercise a wide camera stream and check the positions of the shield and controls.
- `node tests/tag-browser.js` launches two mobile Chromium sessions. Each uses the generated test portrait and a room badge as a simulated camera source. The actual MediaPipe model and badge detector run in the browser. The test covers consent, wrong and missing badges, a smaller badge, cover, damage, elimination, rematch, camera recovery after reload and cleanup. `TAG_MAIN_THREAD=1` exercises the worker fallback on one phone. `BASE_URL` targets an existing deployment.
- Set `NO_WEBGL=1` for Remote duel to exercise Canvas 2D. Use `SCREENSHOTS=test-results` to save captures or `CHROME_PATH` to select an installed Chromium executable. With a server already running, `node tests/screens.js` checks mobile and desktop layouts, accessibility preferences, invalid codes and the camera fallback. Set `BASE_URL` if the local service uses a different URL.

For a physical-device check, use two phones with a trusted HTTPS endpoint. Try manual rotation and, where available, fullscreen. Confirm the rear cameras show a clear image. After both players confirm, aim away from the shield and back, use **Cover** and try a change in lighting. Check that firing without a lock uses a round without scoring. Confirm tracking returns without another prompt. Reload early, then empty the magazine to test the automatic swap. Play a rematch. In Badge mode, try a covered badge and an incorrect badge. Interrupt one phone’s network briefly and verify that score, ammo and HP survive. Check sound, vibration and performance on the actual hardware. Synthetic camera tests cannot validate physical distance, autofocus, illumination or device heating.

## How it works and limitations

- **Camera tracking.** [MediaPipe Pose Landmarker Lite](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) estimates shoulders, hips and a person mask. The included model is served at `/models/pose_lite.task`. AR Laser Tag requires a single torso with at least 70% visibility at both shoulders and hips for 250 ms. The tracker checks the mask inside the shield and at the reticle. A coarse shirt-color comparison helps flag possible obstructions. It cannot identify the person in view. In Badge mode, js-aruco2 checks the room marker inside the torso. The overlay accounts for how the camera image is cropped to fit the screen. The worker runs one frame at a time. A main-thread fallback handles browsers without worker support. Tracking needs WebAssembly and compatible graphics support.
- **Privacy.** Camera frames, full landmark data, shirt-color samples and masks stay on the phone. The temporary color reference clears when you leave the room. Only shots with a lock include four normalized shield corners, observation age and confidence. Untracked shots have no observation and cannot damage the opponent. Badge-free shots add a single-person count and tracking duration. Badge mode sends a badge ID instead. The server checks these inputs without storing or broadcasting the observation. Badge IDs are assigned and stored only in Badge mode. The game does not request a microphone, perform face recognition or build a physical world map.
- **Fair play.** The server owns match phases, manual cover, HP, wins, ammo, reload timing, cooldowns, grenade purchases, points and hit decisions. It rejects client health and hit claims. For Laser Tag, the server checks both players' consent, confidence, freshness, clockwise convex geometry and reticle intersection. It requires a reported stable single pose for AR Laser Tag or the assigned opponent badge for Badge mode. The client drops observations over 220 ms old. The server caps reported age plus its own queuing time at 250 ms. It cannot independently verify camera images, physical identity, network transit time or measurements supplied by a modified client. A copied badge or fabricated geometry could fool the game. Partial occlusion can be missed, so use Cover for explicit protection. This version is for private games between friends.
- **Remote play.** The server simulates a virtual lane with bounded movement, manual cover and circular hit tests. A transparent Three.js scene uses interpolated positions and device orientation. Touchpad aiming, a virtual background and a Canvas 2D renderer provide independent fallbacks.
- **Recovery.** The browser keeps a signed guest credential in tab storage. A reload can restore a disconnected seat within 60 seconds. In runs started with three or more players, the simulation keeps running for the remaining team. Offline seats are skipped for enemy attacks, rescues and rematch votes. If the whole squad disconnects, the game freezes until a standing player reconnects. Starting another run releases offline seats and uses the new player count. Solo and two-player sessions pause and count down on reconnect. In a two-player match, leaving or timing out returns the other player to the lobby. Laser Tag prompts to restore the camera. Remote duel and survival modes start with the virtual background after a reload and allow switching in settings. The local server keeps rooms in memory. The hosted version uses PostgreSQL to share game state across servers.

| Source | Responsibility |
| --- | --- |
| `api/ws.js`, `server/cloud.js`, `vercel.json` | Hosted WebSocket endpoint, shared rooms, PostgreSQL events and deployment configuration |
| `server/index.js`, `server/auth.js` | Static serving, TLS, runtime configuration and signed guests |
| `server/multiplayer.js`, `server/duel.js`, `server/combat.js` | WebSockets, rooms, round transitions, collision, movement, cover and damage |
| `public/index.html`, `public/*.css`, `public/js/app.js`, `lobby.js`, `icons.js` | Menus, setup, lobby, settings and interface |
| `public/js/connection.js`, `camera.js`, `landscape.js`, `controls.js` | Reconnects, local video, motion, touch and keyboard input |
| `public/badge.html`, `public/js/badge.js` | Printable badge pair and single-screen badge |
| `public/js/tag-camera.js`, `tag-worker.js`, `tag-vision.js`, `tag-math.js`, `shield.js`, `pistol.js`, `emitter.js` | Camera sampling, pose and marker detection, projection, shield overlay, pulse effects and animated pistol |
| `server/waves.js`, `server/solo.js`, `server/coop.js` | Shared wave progression, aim tests, enemy behavior, scoring and rescues |
| `public/js/rewards.js`, `combat-hud.js`, `blast.js`, `public/combat.css` | Shared reward rules, points and grenade display, bearing-based blast effects and touch layout |
| `public/js/modes.js`, `team.js`, `swarm.js`, `zombies.js`, `zombie-model.js` | Mode labels, teammate HUD, attack warnings, ally beams and animated robotic enemies |
| `public/js/weapons.js`, `armory.js`, `pulse-geometry.js`, `pulse-raster.js` | Shared weapon stats, selection, original 3D models and depth-buffered rendering |
| `public/js/game.js`, `renderer.js`, `models.js`, `fallback.js`, `audio.js` | Health display, interpolation, graphics, effects and sound |

The virtual court, test portrait and earlier artwork are documented in [docs/artwork.md](artwork.md). Font, Three.js, js-aruco2 and MediaPipe licenses are copied with the browser assets.
