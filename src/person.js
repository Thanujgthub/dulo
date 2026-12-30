// The model for the blur finds people, but does not know which one of them is in front. The faces tell.

/** In how many squares each way the mask of the model is looked at, which is enough to tell people apart. */
export const SQUARES = 64
const SURE = 0.7 // people who only touch are joined by squares that are less sure than this
const LIKE = 0.8 // whose face is at least this large, compared with the one in front, sits next to it and not behind it
const MAYBE = 0.05 // less than this is nobody
const REACH = 3 // so many squares around the one in front are theirs, also where the model is not sure

// How far a place is from the nearest of these faces, in widths of that face, squared. Bodies are below faces.
function far(faces, x, y) {
  let least = Infinity
  for (const face of faces) {
    const across = (x - face.x) / face.width
    const down = (y - face.y) / face.height / (y > face.y ? 3 : 1)
    least = Math.min(least, across * across + down * down)
  }
  return least
}

/**
 * Says which squares belong to somebody behind the one in front. `sure` says how much each belongs to anybody at all.
 * `faces` are { x, y, width, height } from 0 to 1, where y is the height of the eyes and the first one is in front.
 */
export function findOthers(sure, faces) {
  const others = new Uint8Array(sure.length)
  const front = faces.filter(({ width }) => width >= LIKE * faces[0].width)
  const behind = faces.filter((face) => !front.includes(face))
  const mine = new Uint8Array(sure.length)
  const found = [] // what is sure and hangs together with a face in front
  const add = (i) => {
    if (!(sure[i] >= SURE) || others[i] || mine[i]) return // outside of the picture, nothing is sure
    mine[i] = 1
    found.push(i)
  }
  const near = []
  for (let i = 0; i < sure.length; i++) {
    const [x, y] = [((i % SQUARES) + 0.5) / SQUARES, (Math.floor(i / SQUARES) + 0.5) / SQUARES]
    if (far(behind, x, y) < far(front, x, y)) others[i] = 1
    else if (front.some((face) => Math.abs(x - face.x) < face.width / 2 && y > face.y - face.height / 2 && y < face.y + 2 * face.height)) near.push(i)
  }
  near.forEach(add)
  if (!found.length) return others // the model does not see the one in front
  const beside = (i) => [i % SQUARES ? i - 1 : -1, (i + 1) % SQUARES ? i + 1 : -1, i - SQUARES, i + SQUARES]
  for (const i of found) beside(i).forEach(add) // more gets found on the way
  // What is less sure and not next to the one in front goes too: the rim of somebody behind, or somebody whom the model
  // half sees. In front of a new background it would stay as a shadow.
  const close = Uint8Array.from(mine)
  for (let far = 0, rim = found; far < REACH; far++) {
    rim = rim.flatMap(beside).filter((i) => close[i] === 0 && (close[i] = 1))
  }
  return others.map((other, i) => other || (!mine[i] && (sure[i] >= SURE || (sure[i] > MAYBE && !close[i]))))
}
