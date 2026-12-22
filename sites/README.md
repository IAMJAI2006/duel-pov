# DUEL POV on ChatGPT Sites

This companion packages the [browser game](../public/) as a single Cloudflare Worker module. It shares multiplayer rooms with the [original game](https://rift-rush-ar.vercel.app/). The build reads the client directly from this repository, so changes to the game reach both hosts from the same source.

## Build and test locally

Use Node.js 22.13 or newer. From the repository root, install the locked dependencies once. The root postinstall script prepares the fonts and browser libraries.

```sh
npm ci
npm --prefix sites run build
npm --prefix sites run validate
npm --prefix sites test
```

The companion has no extra npm dependencies. The tests rebuild the Worker, check invite and asset responses, reject untrusted requests, and verify the WebSocket handshake with a mock upstream. These steps work without a Sites account or project ID.

The ignored output folder contains two files.

- `sites/dist/server/index.js` contains the Worker, the game and its embedded assets.
- `sites/dist/.openai/hosting.json` contains the hosting settings. A local build omits `project_id`.

## Prepare a Sites build

After testing, supply the project ID assigned to your own ChatGPT Sites project for the final build. In a shell with `SITES_PROJECT_ID` set, run these commands from the repository root.

```sh
: "${SITES_PROJECT_ID:?Set SITES_PROJECT_ID to your Sites project ID}"
npm --prefix sites run build
npm --prefix sites run validate
```

The build writes the ID only to the ignored hosting manifest. Use the contents of `sites/dist/`, including its hidden `.openai/` directory, as the deployment artifact. Running the build or tests again without that environment variable produces a local manifest again. None of these commands deploys the project.

## Runtime dependencies

[The relay](worker/relay.js) serves the client at the root of the Sites origin. It checks the browser origin for `/api/ws` upgrades and forwards the game connection to the existing authoritative server. It excludes query parameters, cookies, authorization and account headers. The Worker needs no database URL or game secret.

The court image, pose model, vision WebAssembly and MediaPipe notice stream from four fixed paths on the same upstream. Keep those files and the game service available. Camera processing stays on the player's device. When adding browser assets, review the file selection in [the build script](scripts/assemble.mjs) and the four paths in the relay. Source credits are in [the artwork guide](../docs/artwork.md).

To verify a published copy with temporary guest rooms, set `BASE_URL` to the public Sites origin and run `node tests/hosted-continuity.js` from the repository root.
