// Serve only the required browser files. No CDN or runtime bundler needed.
import { mkdirSync, copyFileSync } from 'node:fs'
for (const folder of ['vendor','fonts']) mkdirSync('public/' + folder, { recursive: true })
for (const file of ['three.module.js', 'three.core.js']) {
  copyFileSync('node_modules/three/build/' + file, 'public/vendor/' + file)
}
copyFileSync('node_modules/three/LICENSE', 'public/vendor/three-LICENSE.txt')
for (const [name, weights] of Object.entries({
  anton:['400-normal'], 'ibm-plex-mono':['500-normal'],
  barlow: ['500-normal','700-normal','800-italic'],
  'barlow-condensed': ['700-normal','800-italic'],
  'space-grotesk': ['700-normal']
})) {
  const dir = 'node_modules/@fontsource/' + name
  for (const style of weights) {
    const file = name + '-latin-' + style + '.woff2'
    copyFileSync(dir + '/files/' + file, 'public/fonts/' + file)
  }
  copyFileSync(dir + '/LICENSE','public/fonts/' + name + '-LICENSE.txt')
}

for (const file of ['cv.js','aruco.js']) {
  copyFileSync('node_modules/js-aruco2/src/' + file, 'public/vendor/' + file)
}
copyFileSync('node_modules/js-aruco2/LICENSE.txt','public/vendor/aruco-LICENSE.txt')
const vision = 'node_modules/@mediapipe/tasks-vision/'
for (const file of ['vision_bundle.js','wasm/vision_wasm_internal.js','wasm/vision_wasm_internal.wasm']) {
  copyFileSync(vision + file, 'public/vendor/' + file.split('/').pop())
}
for (const file of ['NOTICE','LICENSE']) {
  copyFileSync(vision + file,'public/vendor/mediapipe-' + file + '.txt')
}
copyFileSync('node_modules/qrcode-generator/dist/qrcode.mjs','public/vendor/qrcode.js')
