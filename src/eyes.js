// What the workers that look at camera pictures have in common.

/** Sets up a MediaPipe task. It needs { wasm, model } from main.js, because a page from a file may not read files. */
export const wakeUp = ({ wasm, model }) => ({
  files: {
    wasmLoaderPath: new URL('../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.js', import.meta.url).href,
    wasmBinaryPath: URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }))
  },
  options: { baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate: 'CPU' }, runningMode: 'VIDEO' }
})

// Otherwise the page never hears of what goes wrong in a worker while it waits for something.
addEventListener('unhandledrejection', ({ reason }) => {
  throw reason
})

const within = (low, value, high) => Math.min(Math.max(value, low), high)

/**
 * Makes the small pictures that the models look at, from parts of camera pictures. A canvas can do that too, but takes
 * about seven times as long as adding up the bytes of the camera.
 */
export function createShrink() {
  let bytes = new Uint8Array(0)
  let pen

  // For cameras with other bytes than the two usual sorts.
  function draw(frame, { x, y, width, height }, across, down) {
    if (!pen) {
      pen = new OffscreenCanvas(across, down).getContext('2d', { willReadFrequently: true })
      pen.imageSmoothingQuality = 'medium' // without it, a still face seems to tremble
    } else if (pen.canvas.width !== across || pen.canvas.height !== down) {
      Object.assign(pen.canvas, { width: across, height: down })
      pen.imageSmoothingQuality = 'medium'
    }
    pen.drawImage(frame, x, y, width, height, 0, 0, across, down)
    return pen.getImageData(0, 0, across, down)
  }

  // Gives that part of the picture as `across` times `down` points.
  return async (frame, part, across, down) => {
    across = Math.max(1, across)
    down = Math.max(1, down)
    // The bytes are as the camera sent them, not turned or stretched yet.
    const { width: w, height: h, x: vx, y: vy } = frame.visibleRect
    const plain = ['I420', 'NV12'].includes(frame.format) && frame.displayWidth === w && frame.displayHeight === h && !vx && !vy && !frame.rotation && !frame.flip
    if (!plain) return draw(frame, part, across, down)
    const small = new ImageData(across, down)
    const edges = Array.from({ length: across + 1 }, (_, i) => within(0, Math.floor(part.x + (i * part.width) / across), w))
    const size = frame.allocationSize()
    if (bytes.length < size) bytes = new Uint8Array(size)
    // First how bright each point is, then its blue and its red: one plane each, or both in one, taking turns. There are
    // half as many colours as points, each way.
    const [light, blue, red] = await frame.copyTo(bytes)
    const every = red ? 1 : 2
    const [blueFrom, redFrom] = [blue.offset, red ? red.offset : blue.offset + 1]
    const [black, gain] = frame.colorSpace.fullRange ? [0, 1] : [16, 1.164]

    for (let j = 0, to = 0; j < down; j++) {
      const top = within(0, Math.floor(part.y + (j * part.height) / down), h - 1)
      const bottom = within(top + 1, Math.floor(part.y + ((j + 1) * part.height) / down), h)
      for (let i = 0; i < across; i++, to += 4) {
        const left = Math.min(edges[i], w - 1)
        const right = Math.max(left + 1, edges[i + 1])
        let sum = 0
        for (let row = top; row < bottom; row++) {
          const start = light.offset + row * light.stride
          for (let at = start + left; at < start + right; at++) sum += bytes[at]
        }
        // All of them, not only the one in the middle: in the dark, single ones are far off, and faces would not be found.
        let [blues, reds, many] = [0, 0, 0]
        for (let row = top >> 1; row === top >> 1 || row < bottom >> 1; row++) {
          for (let at = left >> 1; at === left >> 1 || at < right >> 1; at++, many++) {
            const colour = row * blue.stride + at * every
            blues += bytes[blueFrom + colour]
            reds += bytes[redFrom + colour]
          }
        }
        const bright = (sum / ((bottom - top) * (right - left)) - black) * gain
        const b = (blues / many - 128) * gain
        const r = (reds / many - 128) * gain
        small.data[to] = bright + 1.402 * r
        small.data[to + 1] = bright - 0.344 * b - 0.714 * r
        small.data[to + 2] = bright + 1.772 * b
        small.data[to + 3] = 255
      }
    }
    return small
  }
}
