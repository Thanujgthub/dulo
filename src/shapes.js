// The four shapes of the face: how large they are on the screen, and which part of the camera picture they show.
// Only numbers, so main.js can use it as well.

const EYES = 0.42 // where the eyes are in the square of follow.js, from its top. They stay there in every shape
const SIDES = { wide: [1.34, 0.75375], tall: [0.86, 1.1467] } // 16:9 and 3:4, about as much room as the circle takes

const within = (low, value, high) => Math.min(Math.max(value, low), high)

/** How large a shape is on the screen: { width, height }. `size` is the side of the circle and of the square. */
export function sidesOf(shape, size) {
  const [across, down] = SIDES[shape] ?? [1, 1]
  return { width: size * across, height: size * down }
}

/** The radius of its corners. `faceRound` is in hundredths of the short side. A circle is round all the way. */
export const cornersOf = (shape, { width, height }, faceRound) => (shape === 'circle' ? width / 2 : (Math.min(width, height) * faceRound) / 100)

/**
 * What a shape with width / height = `aspect` shows of a picture of camera.js: { x, y, width, height } in pixels of its frame,
 * never outside of it. A wide shape shows more to both sides, a tall one a little more above and below, so that the head
 * fits into all of them. `closer` is in hundredths: 200 shows half as much, around the eyes.
 */
export function partOf({ frame, x, y, size }, aspect, closer = 100) {
  const [wide, tall] = [frame.displayWidth, frame.displayHeight]
  const high = ((size / Math.sqrt(Math.min(1, aspect))) * 100) / closer
  const fits = Math.min(1, wide / (high * aspect), tall / high)
  const [width, height] = [high * aspect * fits, high * fits]
  return { x: within(0, x + (size - width) / 2, wide - width), y: within(0, y + EYES * (size - height), tall - height), width, height }
}
