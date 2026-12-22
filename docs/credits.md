# Assets and credits

## Tracking and rendering

- [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) runs in the phone browser through `@mediapipe/tasks-vision`. The repository includes the [Pose Landmarker Lite float16 model, version 1](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) in [public/models](../public/models/). Its SHA-256 digest is `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`. See the [MediaPipe license](mediapipe-LICENSE.txt). The install script also copies the runtime's bundled notices to `public/vendor/mediapipe-NOTICE.txt`.
- [js-aruco2](https://www.npmjs.com/package/js-aruco2) detects the optional room marker. [Three.js](https://threejs.org/) renders the remote arena. Their license files are copied to `public/vendor/` during installation.
- [qrcode-generator](https://www.npmjs.com/package/qrcode-generator) by Kazuhiko Arase generates invitations in the browser. [MIT notice](qrcode-LICENSE.txt).
- [Fontsource](https://fontsource.org/) supplies Barlow, Space Grotesk and IBM Plex Mono. The font packages and their license notices are prepared by [scripts/assets.js](../scripts/assets.js).

## Project media

The [artwork guide](artwork.md) records how the virtual court and generated camera test portrait were made. The [sound credits](sounds.md) list the original recordings and edits. The images in [replay](replay/) are stills from the project's [two-player co-op demo](coop.mp4). That demo shows a previous build in the virtual arena and contains no live camera footage or audio track.

See [package-lock.json](../package-lock.json) for dependency versions and [the build script](../sites/scripts/assemble.mjs) for the browser files packaged with the Sites relay.
