// Looks for faces in camera pictures, on this computer. A worker, because one look takes about as long as a picture lasts.
import { FaceDetector } from '../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs'
import { createShrink, wakeUp } from './eyes.js'

const LONG = 128 // the model looks at pictures of this size
const shrink = createShrink()
let detector
let last = 0

// Gets { wasm, model } once, then { picture, area, when }. Answers with the faces in it, in the lengths of follow.js.
onmessage = async ({ data }) => {
  if (data.wasm) {
    const { files, options } = wakeUp(data)
    return (detector = FaceDetector.createFromOptions(files, { ...options, minDetectionConfidence: 0.3 }))
  }
  const { picture, area, when } = data
  try {
    const unit = Math.min(picture.displayWidth, picture.displayHeight)
    const part = { x: area.x * unit, y: area.y * unit, width: area.width * unit, height: area.height * unit }
    const scale = LONG / Math.max(part.width, part.height)
    const small = await shrink(picture, part, Math.max(1, Math.round(part.width * scale)), Math.max(1, Math.round(part.height * scale)))
    // MediaPipe wants whole milliseconds that go up, or it never answers again. After a hitch, two pictures can share one.
    const { detections } = (await detector).detectForVideo(small, (last = Math.max(last + 1, Math.floor(when))))
    const faces = detections.map(({ boundingBox: box, keypoints: [one, other, , , ear, second], categories: [{ score }] }) => ({
      // MediaPipe cuts off what of a box is left of the part, but keeps its width. Its middle would be too far right then, and
      // the picture would swing to and fro.
      x: area.x + (box.originX > 0 ? (box.originX + box.width / 2) / small.width : (one.x + other.x + ear.x + second.x) / 4) * area.width,
      y: area.y + ((one.y + other.y) / 2) * area.height, // both eyes
      width: (box.width / small.width) * area.width,
      sure: score
    }))
    postMessage({ faces, when })
  } finally {
    picture.close()
  }
}
