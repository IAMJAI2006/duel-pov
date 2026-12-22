// Classic worker for the WASM loader and the original ArUco scripts.
importScripts('/vendor/cv.js','/vendor/aruco.js','/vendor/vision_bundle.js')
async function start() {
  const {openVision} = await import('./tag-vision.js')
  const engine = await openVision()
  self.onmessage = ({data}) => {
    const {image,badge,time,epoch} = data
    try {
      const result = engine.analyze(image,badge,time)
      self.postMessage({...result,time,epoch})
    } catch (e) { self.postMessage({status:'error',reason:String(e)}) }
  }
  self.postMessage({status:'ready'})
}
start().catch(e=>self.postMessage({status:'error',reason:String(e)}))
