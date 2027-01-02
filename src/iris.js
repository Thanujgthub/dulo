// The shutter in front of the camera picture: nine metal blades that turn out of the way when the camera has its picture.
const BLADES = 9
const TURN = 1.15 // how far the blades turn while they open, in radians
const STEP = (2 * Math.PI) / BLADES
export const OPENING = 420 // how long that takes, in milliseconds

/** Draws the blades over a round picture of `size` pixels at the top left. `part` of the opening is over: 0 is closed, 1 is out of sight. */
export function drawIris(pen, size, part) {
  if (part >= 1) return
  const open = 1 - (1 - part) ** 3 // quick at first, then it settles
  const r = size / 2
  const hole = open * r * 1.08 // from the middle to the edge of a blade
  const from = -0.4 + open * TURN
  // Edge `i` touches the hole at its own angle and runs on, a little bent, to the rim of the picture.
  const edge = (i) => {
    const angle = from + i * STEP
    const [ax, ay] = [Math.cos(angle), Math.sin(angle)]
    const back = hole * Math.tan(STEP / 2)
    const far = Math.sqrt(Math.max(0, r * r * 1.02 - hole * hole))
    const at = (along, out = 0) => [r + ax * (hole + out) - ay * along, r + ay * (hole + out) + ax * along]
    return { angle, start: at(-back), bend: at((far - back) / 2, r * 0.07), end: at(far) }
  }
  pen.save()
  pen.beginPath()
  pen.arc(r, r, r, 0, 2 * Math.PI)
  pen.clip()
  for (let i = 0; i < BLADES; i++) {
    const [mine, next] = [edge(i), edge(i + 1)]
    pen.beginPath()
    pen.moveTo(...next.start)
    pen.quadraticCurveTo(...next.bend, ...next.end)
    pen.arc(r, r, r * 1.02, Math.atan2(next.end[1] - r, next.end[0] - r), Math.atan2(mine.end[1] - r, mine.end[0] - r), true)
    pen.quadraticCurveTo(...mine.bend, ...mine.start)
    pen.closePath()
    // The light comes from the top left. Under the next blade there is shadow.
    const light = 0.5 + 0.5 * Math.cos(mine.angle + STEP - 0.4 * Math.PI)
    const shade = pen.createLinearGradient(...mine.bend, ...next.bend)
    const grey = (value) => `rgb(${value} ${value + 2} ${value + 7})`
    shade.addColorStop(0, grey(Math.round(46 + 62 * light)))
    shade.addColorStop(0.35, grey(Math.round(32 + 30 * light)))
    shade.addColorStop(1, grey(Math.round(13 + 8 * light)))
    pen.fillStyle = shade
    pen.fill()
    pen.lineWidth = Math.max(1, size / 170)
    pen.strokeStyle = `rgb(255 255 255 / ${0.1 + 0.3 * light})`
    pen.beginPath()
    pen.moveTo(...mine.start)
    pen.quadraticCurveTo(...mine.bend, ...mine.end)
    pen.stroke()
  }
  pen.restore()
}
