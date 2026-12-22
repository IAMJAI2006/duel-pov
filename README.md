# Motion Arcade

**[Open Motion Arcade ↗](https://iamjai2006.github.io/duel-pov/)** · Aim with your phone or step into a virtual boxing ring. Both games run in your browser with no installation. Each opens its own session, so share the invite from the game you choose.

| Play | What you need | Start a round |
| --- | --- | --- |
| **[DUEL POV](https://rift-rush-ar.vercel.app/)** | Two phones for AR Laser Tag | Play as guests, create a room and share the code. Hold each phone sideways, allow the rear camera and frame your partner. Playing solo? Try **Drone survival**. [Game guide](docs/guide.md) |
| **[Paper Boxing](https://paper-boxing.vercel.app/)** by [mehmetdedeler](https://github.com/mehmetdedeler/paper-boxing) | Two computers with webcams | Choose **Create fight**, complete the camera check and send your friend the link. Try **Copy me** while you wait, then both select **I am ready**. [Controls and keyboard mode](https://github.com/mehmetdedeler/paper-boxing#play) |

## Why movement feels real

In **DUEL POV**, a small turn of your phone can move the reticle off the shield. The shield follows your partner’s shoulders and hips, so turning sideways makes it a narrower target. In **Paper Boxing**, keep your face, shoulders and waist in view. Watch your fighter mirror your arms. Raise your hands to guard, then lean back and see how a glove that was within reach falls short.

## Where GPT-6.3 Astra fits

[GPT-6.3 Astra](https://openai.com/index/introducing-gpt-6-3-astra/) can follow **motion and sound together** in a recording. In a DUEL POV replay, you can ask whether the warning growl starts as the robot raises its arm, early enough to take cover. The [replay walkthrough](#reviewing-hit-timing-with-gpt-63-astra) shows which frames to check and how to review a clip with audio.

The [Paper Boxing development notes](https://github.com/mehmetdedeler/paper-boxing#work-on-it) credit Codex with GPT-6.3 Astra for the arena and animations, and Astra for Blender scripts that build details such as gloves and clothing. During a match, each game uses its own tracking code to read your movement and its own rules to decide which hits count.

GitHub Pages serves the [arcade launcher](docs/index.html) from `/docs` on `main`. This repository also contains the DUEL POV game and server. For Paper Boxing, see [the original project](https://github.com/mehmetdedeler/paper-boxing).

---

## DUEL POV guide

**Two phones, one room code, no printed targets.** DUEL POV is a landscape mobile web game. In AR Laser Tag, the rear camera finds your consenting partner’s shoulders and hips and draws a virtual shield on their torso. Turn the phone to line up a shot. If your partner leaves the frame, the shield disappears and the shot misses.

**[Play on ChatGPT Sites](https://duel-pov.chauhanjai838.chatgpt.site/)** · [Play on Vercel](https://rift-rush-ar.vercel.app/) · [Scan a QR code](docs/play-sites.png) · [Watch co-op](docs/coop.mp4) · [Astra walkthrough](#reviewing-hit-timing-with-gpt-63-astra) · [Run locally](#run-locally)

<img src="docs/duo.png" width="800" alt="A green four-corner shield follows the player's torso. The reticle is inside it, and a confirmed hit shows minus ten.">

*The badge-free mode running against a simulated camera feed. The test uses the same pose model, shield projection and multiplayer server as a match.*

### Try it with a friend

1. Stand still in separate, safe spots with a clear view of each other. Use an open area away from roads, stairs, fragile objects and bystanders. Never play while walking or driving. Stop if anyone else enters.
2. Open either link on both phones. Choose **Play as guest**. One player selects **AR Laser Tag → Create room → Show QR**. The other scans it or enters the six-character code.
3. Hold both phones horizontally. Complete the safety check, allow the rear camera, frame your partner’s shoulders and hips, then tap **Confirm & ready** on each phone.
4. Center the green shield and tap **Fire**. Try aiming away and firing again. Both shots spend ammunition. Only a valid hit reduces health. Hold **Cover** to block shots in both directions.

For remote play, choose **Remote duel** or team up in **Drone co-op** or **Zombie survival**. Both team modes support 2–8 players. **Drone survival** is playable solo. All modes need a network connection.

### How we built the AR

We started with a virtual target and a shared health counter. The harder design question was how to turn a moving camera image into a fair target. We built two ways to place game objects in the camera view.

#### A shield that moves with your partner

| Step | What happens on the phone | Why it matters |
| --- | --- | --- |
| Find one player | [MediaPipe Pose Landmarker](public/js/tag-vision.js) estimates body landmarks and a person mask. The tracker looks for up to two people and accepts exactly one. | A second detected person breaks the lock. |
| Fit the shield | [The geometry code](public/js/tag-math.js) uses shoulders 11 and 12 and hips 23 and 24 to build a four-sided target. It projects those corners through the same crop used to fill the screen. | The shield follows the torso as its angle and apparent size change. The center dot stays aligned on different screen shapes. |
| Check visibility | [The tracker](public/js/tag-camera.js) waits for a stable track for 250 ms. It checks the person mask at the reticle and samples the torso for possible obstructions. | A guessed joint behind an obstacle is weak evidence for a hit. If tracking drops, the game can reacquire the shield without another confirmation. |
| Resolve a shot | [The client](public/js/controls.js) sends the observed shield corners, confidence, age and tracking details with a locked shot. [The server](server/combat.js) checks the reported geometry and timing. [Room rules](server/duel.js) enforce consent, cover, ammunition and damage. | Both phones receive the same health and result. A client cannot set its own score by declaring a hit. |

**Why two timing limits?** A stable track must have lasted at least 250 ms, but the newest observation must be recent. The phone discards observations older than 220 ms. The server rejects a reported age plus server queue time above 250 ms. A long-lived lock can still become stale when you turn away.

Camera frames, pose landmarks, shirt-color samples and masks stay on the phone. The tracker cannot identify a person or measure the depth of a wall. Occlusion checks are estimates, and a modified client could invent observations. Use **Cover** for reliable in-game protection. [Badge mode](docs/guide.md#optional-badge-mode) adds a room-specific marker for players who want one.

#### Enemies that stay in a direction

In survival, the [server](server/waves.js) places each enemy at a horizontal and vertical angle. [Phone motion](public/js/camera.js) supplies the player’s viewing direction. [The renderer](public/js/swarm.js) subtracts the two angles and smooths updates between server messages.

If a drone is 20° to your right, turning the phone 20° right brings it to the center. The blaster stays in your view. **Recalibrate** resets your forward direction. Friends share enemy positions relative to their own starting direction, so they can play from different rooms. The game does not build a shared 3D map. A touch Aim pad and virtual arena let you play without motion sensors or camera access.

### Reviewing hit timing with GPT-6.3 Astra

The [GPT-6.3 Astra feature](https://openai.com/index/introducing-gpt-6-3-astra/) most relevant to this game is its ability to interpret **motion and sound together over time**. A useful question for reviewing AR gameplay is whether a player gets a warning early enough to react, and whether the sound and screen feedback agree about when contact happened.

For this walkthrough we sampled the [co-op recording](docs/coop.mp4) at quarter-second intervals around one attack. Look at the raised arm, the health display in the upper left and the color of the targeting brackets.

| 16.25 s · Warning | 16.50 s · Impact | 17.25 s · Next threat |
| --- | --- | --- |
| ![The front robot raises an arm inside orange brackets. Health is 100.](docs/replay/16.25.jpg) | ![Red edges flash, minus twelve appears and health falls to 88.](docs/replay/16.50.jpg) | ![Blue brackets mark the second robot as a threat to a teammate.](docs/replay/17.25.jpg) |
| The robot raises its arm. The player still has 100 HP and can take cover. | The server registers 12 damage. The screen edges flash red and health drops to 88. | The warning turns blue. The threatened player is now a teammate. |

The demo is silent, so we checked the sound cues in the code. [The warning logic](public/js/swarm.js) plays a growl when a zombie threatens you. [The damage handler](public/js/game.js) plays the impact cue when health falls. To review a recording with audio, compare the growl with the wind-up and the impact sound with the first frame showing 88 HP. An impact sound during the warning would make a blockable attack feel unavoidable.

To try this with Astra, record a virtual arena round with game audio and ask the following question.

> Compare the first attack warning, the raised arm, the impact sound and the health change. Give each a timestamp. Could the player still block after the warning? Flag anything the recording cannot establish.

**This is a review workflow.** During play, MediaPipe runs locally and the server resolves hits. The game makes no Astra API calls, needs no OpenAI key and never streams a player’s camera to an AI service.

### Multiplayer and hosting

The [ChatGPT Sites Cloudflare Worker](sites/worker/relay.js) serves the client and relays WebSockets to the same [Vercel endpoint](api/ws.js) used by the original site. Both links can join one room. The [hosted server](server/cloud.js) shares state through PostgreSQL. The local server keeps rooms in memory.

In co-op runs that start with at least three players, a guest or host can leave without stopping the wave. The remaining players keep their points and can keep playing down to one survivor. A dropped player has up to 60 seconds to reconnect. [The cross-site test](tests/sites-relay.js) checks eight players across the two domains, including scoring after the host leaves.

### Run locally

Install Node.js 22.13 or newer and npm. No database or API key is required for local play.

```sh
git clone https://github.com/IAMJAI2006/duel-pov.git
cd duel-pov
npm ci
npm test
npm start
```

Open [localhost:3000](http://localhost:3000) in two separate windows. Pick **Remote duel → Use virtual arena** to test without cameras. For real phones, use one of the public links or [set up HTTPS](docs/guide.md#play-on-phones).

To reproduce the badge-free camera test, run these commands from the project root. The test starts an isolated server and two Chromium sessions using simulated video.

```sh
npx playwright install chromium
DUO=1 LANDSCAPE=1 node tests/tag-browser.js
```

[Controls, weapons and game modes](docs/guide.md) · [Test suite](docs/guide.md#tests) · [Hosting](docs/hosting.md) · [Build the Sites relay](sites/README.md) · [Assets and credits](docs/credits.md)
