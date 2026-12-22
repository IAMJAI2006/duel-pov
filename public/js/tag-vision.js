import { clearShield, fitShield, torsoColor, spansShield } from './tag-math.js'

// Self-hosted model and WASM. No frames, landmarks or face data leave the device.
export async function openVision() {
  let detector
  function findBadge(image,badge) {
    if (!detector) {
      detector = new globalThis.AR.Detector({dictionaryName:'ARUCO',maxHammingDistance:1})
      // Merge only nearly coincident ink edges at the 800px analysis size.
      const filterContours = detector.notTooNear.bind(detector)
      detector.notTooNear = candidates => filterContours(candidates,2.5)
    }
    const matches = detector.detect(image).filter(mark=>mark.id===badge)
    // Reject separate copies, but allow two contours of the same ink edge.
    if (matches.slice(1).some(m=>m.corners.some(({x,y},i)=>{
      const p = matches[0].corners[i]
      return Math.hypot(x-p.x,y-p.y)>6
    }))) return
    return matches[0]
  }
  const {FilesetResolver,PoseLandmarker} = globalThis.Vision
  const fileset = await FilesetResolver.forVisionTasks('/vendor')
  const model = await PoseLandmarker.createFromOptions(fileset,{
    baseOptions:{modelAssetPath:'/models/pose_lite.task',delegate:'CPU'},
    runningMode:'VIDEO',numPoses:2,
    minPoseDetectionConfidence:.55,minPosePresenceConfidence:.55,
    minTrackingConfidence:.55,outputSegmentationMasks:true
  })
  return {
    close() { model.close() },
    analyze(image,badge,time) {
      const {width,height} = image
      const duo = badge === null
      const marker = duo ? null : findBadge(image,badge)
      if (!duo && !marker) return {status:'badge'}
      const result = model.detectForVideo(image,time)
      try {
        if (result.landmarks.length > 1) return {status:'crowd'}
        const fit = fitShield(result.landmarks,marker,width,height)
        if (!fit) return {status:'pose'}
        if (!clearShield(fit.quad,result.segmentationMasks?.[0],duo)) return {status:'cover'}
        if (duo && spansShield(image,fit.quad)) return {status:'cover'}
        const color = duo ? torsoColor(image,fit.quad) : undefined
        return {status:'found',...fit,badge,width,height,color}
      } finally { result.close() }
    }
  }
}
