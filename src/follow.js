// Shows the person in front. Hold the square still while they fidget, glide after them when they move.
// Lengths are in shorter sides of the camera picture, so it works the same for every camera. Times are in milliseconds.

const EYES = 0.42 // where the eyes are in the shown part, from its top
const FACE = 0.45 // how much of its width the face takes
const NEAREST = 0.5 // a smaller part of the camera picture would look soft
const REACH = 0.35 // how far to aim at once: nobody moves faster than that, and changing to somebody else must not whip
const LOST = 2000 // how long to wait for a face that is gone
const SETTLED = 1300 // how long somebody nearer has to stay in one place. Who only walks past does not
const SURE = 0.5 // from here on the model takes something for a face. Below, it only counts where a face was before
const DOUBTFUL = 0.6 // what never got further than this is often no face at all, but a lamp or a pattern
const NEARER = 1.2 // a face so many times as wide is clearly nearer. Anything less can be a matter of measuring
const FAR = 0.18 // a narrower face belongs to somebody more than about a metre away
const SMALL = 0.25 // in a look at everything, a face that takes less of it is found by chance and seems up to twice as wide

export const within = (low, value, high) => Math.min(Math.max(value, low), high)

// The "One Euro" filter: calm while a value only trembles, quick when it really moves (Casiez and others, 2012).
function steady() {
  let value
  let before
  let speed = 0 // slow to change: how far a new value can be trusted
  let pace = 0 // quick to change: where the value will be in a moment
  let last
  return (next, now) => {
    const time = Math.max((now - last) / 1000, 0.001)
    const share = (hertz) => 1 / (1 + 1 / (2 * Math.PI * hertz * time))
    if (value === undefined) value = next
    else {
      speed += share(1) * ((next - value) / time - speed)
      pace += share(6) * ((next - before) / time - pace)
      value += share(1.5 + 4 * Math.abs(speed)) * (next - value)
    }
    before = next
    last = now
    return { value, pace }
  }
}

// Pulls `it` to a goal as fast as possible without swinging past it, however long a step takes.
// `speed` is that of the goal: without it, the picture would trail behind somebody who walks.
export function pull(it, goal, strength, seconds, speed = 0) {
  const away = it.at - goal
  const push = it.speed - speed + strength * away
  const fade = Math.exp(-strength * seconds)
  it.speed = speed + (it.speed - speed - strength * push * seconds) * fade
  it.at = goal + speed * seconds + (away + push * seconds) * fade
}

export function createFollow({ width, height, view }) {
  const wide = width / Math.min(width, height)
  const tall = height / Math.min(width, height) // more than 1 for a phone that stands upright
  const middle = { x: wide / 2, y: tall / 2, size: 1, speed: 0, when: 0 }
  // The shown part: its middle, and the logarithm of its size, so that getting nearer and further away feel the same.
  const x = { at: middle.x, speed: 0 }
  const y = { at: middle.y, speed: 0 }
  const size = { at: 0, speed: 0 }
  let on = true
  let people = [] // whom the camera has seen lately
  let me // the one of them who is shown
  let rival // the one of them who may be nearer, and gets a closer look
  let look // the part of the picture that was looked at last
  let looks = 0
  let surveys = 0 // those of them that were not at somebody
  let begun // when the search for somebody began
  let opened // when the first picture arrived
  let ready = false
  let checking = false
  let leaning
  let goal = middle
  let moving = false
  let away // since when the person has been away from the middle of the shown square
  let last
  let heard // when the newest answered look was made
  let searched = 0 // for how long it has really looked. A busy computer may not get to it for seconds, and nobody is gone then

  // A face in the same place may look larger. A moving one should keep its size.
  function unlike(one, other, now) {
    const { face, width, last } = one
    const apart = Math.hypot(other.x - face.x, other.y - face.y)
    const there = apart < width / 2
    if (there && !one.widths.length) return apart / width
    if (!there && other.sure < SURE) return Infinity
    if (one === me && !moving && goal.face && Math.hypot(other.x - goal.face.x, other.y - goal.face.y) < 0.11 &&
      Math.abs(Math.log(other.width / goal.face.width)) < 0.35) return apart * 0.1
    return Math.max(apart / (width / 2 + (now - last) * 0.0015), Math.abs(Math.log(other.width / width)) / (there ? 0.6 : 0.3))
  }

  // Whether the last look should have found this person.
  const visible = ({ face, width }) =>
    width > SMALL * Math.max(look.width, look.height) &&
    Math.abs(face.x - look.x - look.width / 2) + width / 2 < look.width / 2 &&
    Math.abs(face.y - look.y - look.height / 2) + width / 2 < look.height / 2

  function meet(faces, now) {
    const strangers = new Set(faces)
    const missing = new Set(people)
    const recognise = (one, face) => {
      // Size in a look at everything can be twice that in a square. Use it only to find where to look next.
      const [x, y] = ['x', 'y'].map((name) => (one.calm[name] ??= steady())(face[name], now))
      const { widths } = one
      if (!ready && one.face && Math.hypot(face.x - one.face.x, face.y - one.face.y) > 0.14) widths.length = 0
      if (look.width === look.height) {
        widths.push(face.width)
        if (widths.length > 5) widths.shift()
      }
      // Without the smallest and the largest. Not the middle one alone: a size that swings between two values would never settle.
      const usual = widths.length > 2 ? widths.toSorted((a, b) => a - b).slice(1, -1) : widths
      const width = usual.reduce((sum, value) => sum + value, 0) / usual.length || face.width
      // One stray answer must not start a glide: the next one is near it, or where the same steps lead to.
      const before = one.face ?? face
      const time = Math.max(now - (one.last ?? now), 1)
      const steps = { x: (face.x - before.x) / time, y: (face.y - before.y) / time }
      const near = ({ x, y }) => Math.hypot(steps.x - x, steps.y - y) * time < 0.08
      one.likely = near({ x: 0, y: 0 }) || near(one.steps)
      one.steps = steps
      one.certain = Math.max(one.certain ?? 0, face.sure)
      Object.assign(one, { face, x: x.value, pace: x.pace, y: y.value, rise: y.pace, width, last: now, seen: searched, trust: Math.min(one.trust + 1, 4) })
      const { place } = one
      if (!place || Math.hypot(one.x - place.x, one.y - place.y) > one.width / 2 || Math.abs(Math.log(one.width / place.width)) > 0.25) one.place = { x: one.x, y: one.y, width: one.width, since: now }
      strangers.delete(face)
      missing.delete(one)
    }
    // Who was not seen for long may be anywhere by now, so nearly every face would fit. That helps only the person who is shown.
    const pairs = people.flatMap((one) => faces.map((face) => ({ one, face, fits: unlike(one, face, now) < 1, by: unlike(one, face, one === me ? now : one.last) })))
    for (const { one, face, fits } of pairs.sort((a, b) => a.by - b.by)) if (fits && missing.has(one) && strangers.has(face)) recognise(one, face)
    for (const one of missing) if (visible(one)) one.trust -= ready ? 0.5 : 0.25
    people = people.filter((one) => one === me || (one.trust > 0 && now - one.last < 3000))
    for (const face of strangers) {
      if (face.sure < SURE) continue
      const one = { trust: 0, calm: {}, widths: [] }
      recognise(one, face)
      people.push(one)
    }
  }

  // Stay with the same person until somebody nearer settles, or they have been gone for long.
  function choose(now) {
    const front = (one) => one.width * (1 - 0.2 * Math.abs(one.x - middle.x)) // of two about as near, the one in the middle
    const others = people.filter((one) => one !== me && now - one.last < 1000).sort((a, b) => front(b) - front(a))
    const best = others.find(({ trust, widths }) => trust >= 2 && widths.length >= 3)
    if (!me) {
      rival = looks < 4 ? undefined : others[0] // not before every part of the picture was looked at
      if (!rival || !best || (rival !== best && now - rival.last <= 350)) return
      return best.width > FAR || now - begun >= 1800 ? best : undefined
    }
    rival = others[0]?.width > NEARER * me.width ? others[0] : undefined
    if (!best) return me
    const ratio = best.width / me.width
    const doubtful = me.certain < DOUBTFUL && best.certain > me.certain + 0.2
    if (ratio > (doubtful ? 0.7 : NEARER) && best.last - best.place.since > (me.width < FAR ? 900 : SETTLED)) return best
    return searched - me.seen > (ratio > 1 / NEARER ? LOST : 5 * LOST) ? best : me
  }

  return {
    shape: width / height,
    get ready() { return ready },
    /** Whether to look at the next picture already, instead of waiting a little. */
    get moving() {
      return moving || (on && (!ready || checking || (!me && looks < 60)))
    },
    set on(value) {
      if (value === on) return
      on = value
      ready = true
      view = undefined
      goal = middle
      moving = true
    },
    /** The faces it knows, the one in front first. None while it does not know which one that is. */
    get faces() {
      return me ? [me, ...people.filter((one) => one !== me && one.trust >= 2)].map(({ face }) => face) : []
    },

    // Survey the picture, confirm the likely face, then alternate close looks and searches for somebody nearer.
    area() {
      if (++looks === 1 && view) return (look = { x: view.x, y: view.y, width: view.size, height: view.size })
      const one = looks % 2 && (ready || !rival || rival.width < FAR) ? me : rival
      if (one) {
        const side = within(0.3, 3.5 * one.width, 1)
        return (look = { x: within(0, one.face.x - side / 2, wide - side), y: within(0, one.face.y - side / 2, tall - side), width: side, height: side })
      }
      const part = ++surveys % 4
      if (!part) return (look = { x: 0, y: 0, width: wide, height: tall })
      return (look = { x: ((part - 1) / 2) * (wide - 1), y: ((part - 1) / 2) * (tall - 1), width: 1, height: 1 })
    },

    // The faces in that part at that time: { x, y, width, sure }, where y is the height of the eyes and sure goes up to 1.
    see(faces, now) {
      if (!look) return // it was for the camera before this one
      checking = false
      if (begun === undefined) begun = now = Math.max(last ?? now, now) // the first look can predate model loading
      searched += Math.min(now - (heard ?? now), 300)
      heard = now
      const long = Math.max(look.width, look.height)
      faces = faces.map((face) => ({ sure: 1, ...face }))
      // Sometimes the model finds one face twice, in two sizes: then only the more certain one counts.
      const same = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < Math.max(a.width, b.width) / 2
      faces = faces.filter((face) => (long <= 1 || face.width > SMALL * long) && !faces.some((other) => other.sure > face.sure && same(face, other)))
      if (long > 1) for (const face of faces) {
        const known = people.find((one) => same(one.face, face))
        if (known) face.width = known.width
      }
      meet(faces, now)
      const old = me
      const match = !ready && looks === 1 && view && people.find(({ x, y, width }) =>
        Math.hypot(within(0, x - view.size / 2, wide - view.size) - view.x, within(0, y - EYES * view.size, tall - view.size) - view.y) < view.size * 0.15 &&
        Math.abs(Math.log(within(NEAREST, width / FACE, 1) / view.size)) < 0.3)
      if (looks === 1 && !match) view = undefined
      me = match || choose(now)
      if (old && me !== old) old.place.since = now // or it could swing back and forth
      if (!on || !me || (me === old && me.last !== now)) return
      const measured = within(NEAREST, me.width / FACE, 1)
      leaning = measured > 1.42 * goal.size || measured < 0.65 * goal.size ? leaning ?? now : undefined
      const keep = old === me && goal !== middle && (leaning === undefined || now - leaning < SETTLED)
      const side = match ? view.size : keep ? goal.size : measured
      const across = within(side / 2, me.x, wide - side / 2)
      const down = within(side / 2, me.y + (0.5 - EYES) * side, tall - side / 2)
      const apart = Math.max(Math.abs(across - goal.x), Math.abs(down - goal.y))
      if (keep) {
        const dx = me.face.x - goal.face.x
        const dy = me.face.y - goal.face.y
        const shift = Math.max(Math.abs(dx), Math.abs(dy))
        checking = !moving && shift > 0.05 && apart > 0.025 // ask again promptly
        const pace = Math.abs(dx) > Math.abs(dy) ? me.pace : me.rise
        const walking = shift > 0.12 && apart > 0.08 && me.likely && (shift > 0.15 || Math.abs(pace) > 0.2)
        if (!walking && apart < (moving ? 0.025 : Math.max(0.1, 0.14 * side))) {
          away = undefined
          goal.speed = 0
          return
        }
        away ??= now
        if (!moving && !walking && now - away < 600) return
      }
      checking = false
      away = undefined
      goal = {
        x: match ? view.x + side / 2 : across, y: match ? view.y + side / 2 : down, size: side,
        speed: Math.abs(me.pace) < 0.15 ? 0 : within(-1, me.pace / 2, 1),
        when: me.last, face: { x: me.x, y: me.y, width: me.width }
      }
      moving = ready
      if (moving) return
      x.at = goal.x
      y.at = goal.y
      size.at = Math.log(side)
      ready = true
    },

    // The square to show now: { x, y, size }.
    step(now) {
      const seconds = within(0, (now - last) / 1000, 0.1) || 0
      last = now
      opened ??= now
      // On a busy computer one look can take half a second. Who is not found after three of them can still be there.
      if (searched >= (people.length ? LOST : 1200) || now - opened >= (begun === undefined ? 6000 : 10_000)) ready = true
      const gone = !on || !me || searched - me.seen > LOST || now - heard > 5 * LOST
      if (gone && goal !== middle) {
        goal = middle
        moving = true
      }
      const side = Math.exp(size.at)
      const zoom = Math.log(goal.size) - size.at
      // Finding a face takes a moment, and it has moved on since then.
      const age = Math.min((now - goal.when) / 1000, 0.3)
      const goalX = within(goal.size / 2, goal.x + goal.speed * age, wide - goal.size / 2)
      const [across, up] = [Math.abs(goalX - x.at) / side, Math.abs(goal.y - y.at) / side]
      const aside = Math.max(across / 0.08, up / 0.06)
      if (moving && aside < 0.15 && Math.abs(zoom) < 0.01 && Math.hypot(x.speed, y.speed, size.speed) < 0.02) moving = false
      if (moving) {
        view = undefined
        const strength = gone ? 1.5 : within(5, 4 + 2 * aside, 12) // softly for a small way, quickly for a long one
        pull(x, within(x.at - REACH, goalX, x.at + REACH), strength, seconds, age < 0.3 ? goal.speed : 0)
        pull(y, goal.y, Math.min(strength, 7), seconds) // calmer: who walks also goes up and down
        pull(size, Math.log(goal.size), zoom < 0 || gone ? 1.5 : 3, seconds)
      }
      if (view && (!ready || goal !== middle)) return view
      const shown = Math.min(Math.exp(size.at), 1)
      return { x: within(0, x.at - shown / 2, wide - shown), y: within(0, y.at - shown / 2, tall - shown), size: shown }
    }
  }
}
