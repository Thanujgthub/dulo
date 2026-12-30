// Decides which part of the recorded picture to show: closer where you click twice or type, and all of it again soon after.
// Places are parts of the picture, from 0 to 1. Times are in milliseconds.
import { pull, within } from './follow.js'

const SPEED = { slow: 0.62, normal: 1, fast: 1.6 }
const SOON = 3000 // one click alone asks for nothing: a second one or keys have to follow within this time
const NEAR = 0.2 // how close together the two clicks are
const KEYS = 4 // how many keys after a click
const POINTS = 0.01 // how far the pointer goes when somebody points; less is a trembling hand
const REST = 3000 // the least time from one start to the next, or watching gets restless
const GONE = 600 // how long the pointer may be out of sight

/**
 * `zoomBy` is how close it gets, in hundredths. `zoomStay` is how long it stays after the last click or key, or after pointing there, in seconds.
 * `zoomAt` is what starts it, see settings.js. */
export function createZoom({ zoomBy = 180, zoomSpeed = 'normal', zoomStay = 2.5, zoomAt = 'smart' } = {}) {
  const closest = Math.log(zoomBy / 100) // the logarithm, so that moving in and out feel the same
  const pace = SPEED[zoomSpeed]
  const x = { at: 0.5, speed: 0 }
  const y = { at: 0.5, speed: 0 }
  const size = { at: 0, speed: 0 }
  let goal = { x: 0.5, y: 0.5 }
  let closer = false
  let byHand = false // then it stays until it is switched off by hand
  let pointer // undefined while it is somewhere else
  let clicked // the newest click: { x, y, when }
  let keys = 0 // since that click
  let active = 0 // when somebody last did something there
  let rested // where the pointer was when it last went further than POINTS
  let began = -Infinity
  let hidden // since when the pointer has been out of sight
  let last

  const half = () => Math.exp(-size.at) / 2 // of the length of the part that is shown now
  const inside = (at, room) => within(room, at, 1 - room)

  function start(now, wanted = byHand) {
    if (closer || (!wanted && now - began < REST)) return
    closer = true
    began = active = now
    hidden = undefined
    goal = { ...(pointer ?? { x: 0.5, y: 0.5 }) }
    rested = pointer
    if (size.at > 0.01) return // still on the way out from the last one: move over
    Object.assign(x, { at: goal.x, speed: 0 })
    Object.assign(y, { at: goal.y, speed: 0 })
  }

  return {
    get closer() {
      return closer
    },
    get moving() {
      return Math.max(Math.abs(size.speed), Math.abs(x.speed), Math.abs(y.speed)) > 0.002 || size.at > 0 !== closer
    },

    /** Where the pointer is, or undefined when it is not on the recorded picture. */
    point(at) {
      pointer = at
    },
    click(now) {
      if (!pointer) return
      const again = clicked && now - clicked.when < SOON && Math.hypot(pointer.x - clicked.x, pointer.y - clicked.y) < NEAR
      clicked = { ...pointer, when: now }
      keys = 0
      active = now
      if (zoomAt === 'click') start(now, true)
      else if (zoomAt === 'smart' && again) start(now)
    },
    typed(now) {
      active = now
      if (zoomAt === 'smart' && clicked && now - clicked.when < SOON && ++keys >= KEYS) start(now)
    },
    toggle(now) {
      byHand = !closer
      if (closer) closer = false
      else start(now)
    },

    /** The part to show now, as { x, y, size } from the top left corner. */
    step(now) {
      const seconds = within(0, (now - last) / 1000, 0.1) || 0
      last = now
      if (closer) {
        const room = Math.exp(-closest) / 2
        const before = { ...goal }
        if (pointer) {
          // In the middle half the pointer moves freely, beyond that it takes the view along.
          goal.x = within(pointer.x - room / 2, goal.x, pointer.x + room / 2)
          goal.y = within(pointer.y - room / 2, goal.y, pointer.y + room / 2)
        }
        goal.x = inside(goal.x, room)
        goal.y = inside(goal.y, room)
        if (pointer && !(Math.hypot(pointer.x - rested?.x, pointer.y - rested?.y) < POINTS)) {
          // Who points at things here still needs them closer. Who moves on, and takes the view along, does not.
          if (goal.x === before.x && goal.y === before.y) active = now
          rested = pointer
        }
        const seen = pointer && Math.max(Math.abs(pointer.x - x.at), Math.abs(pointer.y - y.at)) < half()
        hidden = seen ? undefined : (hidden ?? now)
        if (!byHand && (now - active > zoomStay * 1000 || now - hidden > GONE)) closer = false
      }
      pull(size, closer ? closest : 0, (closer ? 4 : 3.5) * pace, seconds)
      pull(x, goal.x, 4 * pace, seconds)
      pull(y, goal.y, 4 * pace, seconds)
      if (!closer && size.at < 0.001) Object.assign(size, { at: 0, speed: 0 }) // all of it, exactly
      const room = half()
      return { x: inside(x.at, room) - room, y: inside(y.at, room) - room, size: 2 * room }
    }
  }
}
