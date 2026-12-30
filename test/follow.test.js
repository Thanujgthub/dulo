import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFollow } from '../src/follow.js'

const WIDE = 1280 / 720
const FRAME = 1000 / 30

// What the model finds in one part of the picture: faces that are nearly whole in it, and neither too small nor too large.
// How sure it is does not matter here, unless a test says so.
const finds = (area) => ({ x, y, width, sure }) => {
  const share = width / Math.max(area.width, area.height)
  const inside = (at, from, long) => at - 0.35 * width > from && at + 0.35 * width < from + long
  return sure > 0 && share > 0.13 && share < 1.2 && inside(x, area.x, area.width) && inside(y, area.y, area.height)
}

// Plays a film: `at(seconds)` gives the people that the camera sees then, and `sure: 0` is one whom the model does not
// recognise. It looks where follow.js wants it to, as camera.js does: a look takes `long`, there is one every 80 ms, or in
// every picture while the view moves, and what it finds trembles a little. Returns what was shown for each camera picture.
function play(seconds, at, { width = 1280, height = 720, long = 25, follow = createFollow({ width, height }) } = {}) {
  let seed = 1
  const tremble = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.008
  const shown = []
  let found
  let next = 0
  for (let now = 0; now < seconds * 1000; now += FRAME) {
    if (found?.when + long <= now) {
      follow.see(found.faces, found.when)
      found = undefined
    }
    const area = follow.step(now)
    if (!found && (now >= next || follow.moving)) {
      next = now + 80
      const people = at(now / 1000).map((one) => ({ y: 0.42, width: 0.27, sure: 0.9, ...one }))
      const faces = people.filter(finds(follow.area())).map(({ x, y, width, sure }) => ({ x: x + tremble(), y: y + tremble(), width: width * (1 + tremble()), sure }))
      found = { faces, when: now }
    }
    const [wide, tall] = [width / Math.min(width, height), height / Math.min(width, height)]
    assert.ok(area.x >= 0 && area.y >= 0 && area.x + area.size <= wide + 1e-9 && area.y + area.size <= tall + 1e-9, 'inside the camera picture')
    shown.push({ now: now / 1000, ...area, middle: area.x + area.size / 2 })
  }
  return shown
}
const travel = (shown) => shown.slice(1).reduce((sum, { middle }, i) => sum + Math.abs(middle - shown[i].middle), 0)
const near = (value, wanted, by = 0.03) => assert.ok(Math.abs(value - wanted) < by, `${value} instead of ${wanted}`)
const from = (shown, time) => shown.filter(({ now }) => now >= time)
const stays = (shown, x) => shown.forEach(({ now, middle }) => assert.ok(Math.abs(middle - x) < 0.06, `${middle} instead of ${x} at ${now} s`))

test('starts at the face, with the eyes above the middle', () => {
  const { x, y, size } = play(0.4, () => [{ x: 0.7 }]).at(-1)
  near(size, 0.6)
  near(x + size / 2, 0.7)
  near((0.42 - y) / size, 0.42)
})

test('stays completely still while a person sits, sways and nods', () => {
  const sits = play(10, () => [{ x: 0.9 }]).slice(30)
  const sways = play(10, (t) => [{ x: 0.9 + 0.04 * Math.sin(2 * t) }]).slice(30)
  const nods = play(10, (t) => [{ x: 0.9, y: 0.42 + 0.025 * Math.sin(5 * t) }]).slice(30)
  for (const shown of [sits, sways, nods]) assert.equal(travel(shown), 0)
})

test('goes along with somebody who walks: the face stays in the circle, and nothing swings past', () => {
  const walk = (t) => (t < 1 ? 0.45 : t < 3 ? 0.45 + (t - 1) * 0.45 : 1.35)
  const shown = from(play(6, (t) => [{ x: walk(t) }]), 0.5)
  for (const { now, middle, size } of shown) assert.ok(Math.abs(walk(now) - middle) / size < 0.25, `${((walk(now) - middle) / size).toFixed(3)} at ${now} s`)
  assert.ok(Math.max(...shown.map(({ middle }) => middle)) < 1.35 + 0.02)
  near(shown.at(-1).middle, 1.35)
})

test('a quick step to the side: the whole face stays in the circle, and nothing swings past', () => {
  const step = (t) => (t < 1 ? 0.45 : Math.min(0.45 + (t - 1) * 0.9, 1.3))
  const shown = from(play(4, (t) => [{ x: step(t) }]), 0.5)
  for (const { now, middle, size } of shown) assert.ok(Math.abs(step(now) - middle) / size + 0.225 < 0.5, `${((step(now) - middle) / size).toFixed(3)} at ${now} s`) // 0.225: half of the face
  assert.ok(Math.max(...shown.map(({ middle }) => middle)) < 1.3 + 0.03)
})

test('walking up and down for a while: the face is never at the edge', () => {
  const walk = (t) => 0.889 + 0.5 * Math.sin((2 * Math.PI * t) / 8)
  for (const { now, middle, size } of from(play(20, (t) => [{ x: walk(t) }]), 0.5)) assert.ok(Math.abs(walk(now) - middle) / size < 0.25, `${((walk(now) - middle) / size).toFixed(3)} at ${now} s`)
})

test('sitting down: the whole face stays in the circle', () => {
  const sit = (t) => (t < 2 ? 0.35 : Math.min(0.35 + (t - 2) * 0.6, 0.65))
  for (const { now, y, size } of from(play(4, (t) => [{ x: 0.9, y: sit(t), width: 0.24 }]), 0.5)) {
    const at = (sit(now) - y) / size
    assert.ok(at > 0.2 && at < 0.8, `${at.toFixed(3)} at ${now} s`)
  }
})

test('glides: no jump from one picture to the next', () => {
  const steps = (shown) => shown.slice(1).map(({ middle }, i) => Math.abs(middle - shown[i].middle))
  const shown = play(6, (t) => [{ x: t < 2 ? 0.5 : 1.3 }])
  assert.ok(Math.max(...steps(from(shown, 0.5))) < 0.12)
  near(shown.at(-1).middle, 1.3)
  // Nor when somebody only comes after a while.
  assert.ok(Math.max(...steps(play(6, (t) => (t < 3 ? [] : [{ x: 1.3 }])))) < 0.12)
})

test('nearer to the camera shows more, and leaning back for a moment changes nothing', () => {
  const nearer = play(8, (t) => [{ x: 0.9, width: t < 2 ? 0.27 : 0.4 }])
  near(nearer.at(-1).size, 0.4 / 0.45, 0.04)
  const leans = play(8, (t) => [{ x: 0.9, width: t > 2 && t < 2.8 ? 0.21 : 0.27 }]).slice(30)
  assert.equal(travel(leans), 0)
  assert.ok(leans.every(({ size }) => size === leans[0].size))
})

test('never shows less than half of the camera picture, even of a small face far away', () => {
  near(play(9, () => [{ x: 0.9, width: 0.14 }]).at(-1).size, 0.5, 0.01)
})

test('a face that is gone: waits 2 seconds, then shows the middle, and finds the person again', () => {
  const shown = play(14, (t) => (t < 3 || t > 9 ? [{ x: 0.5 }] : []))
  const at = (time) => shown.find(({ now }) => now >= time)
  near(at(4.8).middle, 0.5)
  near(at(8.8).middle, WIDE / 2)
  near(at(8.8).size, 1)
  near(at(13).middle, 0.5)
})

// People behind.
const you = { x: 1.05, width: 0.3 }
const behind = { x: 0.3, y: 0.35, width: 0.15 }

test('shows the one in front, wherever the others are', () => {
  for (const x of [0.2, 0.5, 1.45, 1.6]) stays(from(play(8, () => [{ ...behind, x }, you]), 0.5), you.x)
  stays(from(play(8, () => [behind, { ...behind, x: 0.6 }, { ...behind, x: 1.6 }, you]), 0.5), you.x)
})

test('stays with the one in front who looks down, turns away or is not recognised now and then', () => {
  const shown = (missed) => from(play(12, (t) => [behind, { ...behind, x: 1.4 }, { ...you, sure: missed(t) ? 0 : 0.9 }]), 0.5)
  stays(shown((t) => t > 3 && t < 3.1), you.x)
  stays(shown((t) => t > 3 && t < 4.8), you.x)
  stays(shown((t) => (t * 10) % 3 < 1), you.x)
  // For longer it shows the middle, where most people sit, instead of somebody further back.
  for (const { middle } of shown((t) => t > 3 && t < 9)) assert.ok(middle > WIDE / 2 - 0.03, `${middle}`)
})

test('somebody clearly further back only gets the picture once the one in front has been gone for long, and gives it back', () => {
  const shown = play(26, (t) => [behind, ...(t < 3 || t > 20 ? [you] : [])])
  assert.ok(from(shown, 5.5).filter(({ now }) => now < 12.5).every(({ middle }) => middle > WIDE / 2 - 0.03))
  near(shown.find(({ now }) => now >= 19).middle, behind.x, 0.06)
  stays(from(shown, 23), you.x)
})

test('changes to somebody who sits down in front, but not to one who only walks past or is about as near', () => {
  stays(from(play(8, (t) => [behind, ...(t > 2 ? [you] : [])]), 5), you.x)
  stays(from(play(8, (t) => [{ x: 0.5 }, ...(t > 3 ? [{ x: 1.3, width: 0.3 }] : [])]), 0.5), 0.5)
  stays(from(play(8, (t) => [{ x: 0.5 }, { x: 0.4 + (t - 3) * 0.9, y: 0.3, width: 0.45, sure: t > 3 && t < 4.2 ? 0.9 : 0 }]), 0.5), 0.5)
})

test('changes to somebody nearer although their size seems to swing between two values', () => {
  let look = 0
  const shown = play(8, (t) => [{ x: 1.3, width: 0.18 }, ...(t < 2 ? [] : [{ x: 0.5, width: look++ % 4 < 2 ? 0.17 : 0.26 }])])
  near(shown.at(-1).middle, 0.5, 0.06)
})

test('gives way to a face when what it shows may be none, but never leaves a person who was seen well once', () => {
  const person = { x: 1.2, width: 0.24 }
  near(play(8, (t) => [{ x: 0.5, width: 0.25, sure: 0.55 }, ...(t < 2 ? [] : [person])]).at(-1).middle, 1.2)
  stays(from(play(8, (t) => [{ x: 0.5, width: 0.25, sure: t < 2 ? 0.9 : 0.52 }, person]), 0.5), 0.5)
})

test('somebody alone far away is shown as well', () => {
  stays(from(play(8, () => [{ x: 1.4, width: 0.15 }]), 4), WIDE - 0.25 - 0.13)
})

test('faces that the model invents for a moment, or is not sure of, change nothing', () => {
  const ghost = { x: 0.3, width: 0.4 }
  stays(from(play(8, (t) => [you, { ...ghost, sure: Math.floor(t * 30) % 7 === 0 ? 0.9 : 0 }]), 0.5), you.x)
  stays(from(play(8, () => [you, { ...ghost, sure: 0.4 }]), 0.5), you.x)
})

test('switched off, it shows the middle, and on again the face', () => {
  const follow = createFollow({ width: 1280, height: 720 })
  play(2, () => [{ x: 0.5 }], { follow })
  follow.on = false
  const off = play(4, () => [{ x: 0.5 }], { follow }).at(-1)
  near(off.middle, WIDE / 2)
  near(off.size, 1)
  follow.on = true
  near(play(4, () => [{ x: 0.5 }], { follow }).at(-1).middle, 0.5)
})

test('a camera that stands upright, such as a phone', () => {
  const { x, y, size } = play(3, () => [{ x: 0.4, y: 1.2 }], { width: 720, height: 1280 }).at(-1)
  near(x + size / 2, 0.4)
  near((1.2 - y) / size, 0.42)
})

// All three coordinates count. A stopped glide must never start again to tidy up.
const changed = (a, b) => a.x !== b.x || a.y !== b.y || a.size !== b.size
function glides(shown) {
  const starts = []
  let moving = false
  for (let i = 1; i < shown.length; i++) {
    const next = changed(shown[i - 1], shown[i])
    if (next && !moving) starts.push(shown[i].now)
    moving = next
  }
  return starts
}

const guide = (view) => createFollow({ width: 1280, height: 720, view })
const face = { x: 1.2, y: 0.4, width: 0.27, sure: 0.9 }

test('a slow first result spends no search time loading the model', () => {
  const follow = guide()
  follow.step(0)
  follow.area()
  follow.step(4000)
  follow.see([], 0)
  assert.equal(follow.ready, false)
  let first
  for (let t = 4050; t < 9000; t += 50) {
    const area = follow.area()
    follow.see([face].filter(finds(area)).map(f => ({ ...f, width: area.width > 1 ? 0.54 : 0.27 })), t)
    const shown = follow.step(t + 25)
    if (!follow.ready) continue
    first ??= shown
    assert.deepEqual(shown, first)
  }
  near(first.size, 0.6)
  near(first.x + first.size / 2, face.x)
})

test('no faces, no worker and follow off each have a way out', () => {
  const centre = { x: WIDE / 2 - 0.5, y: 0, size: 1 }
  const empty = guide()
  for (let t = 0; t <= 1400; t += 100) {
    empty.area()
    empty.see([], t)
    assert.deepEqual(empty.step(t), centre)
    if (t < 1100) assert.equal(empty.ready, false)
  }
  assert.equal(empty.ready, true)
  const silent = guide()
  silent.step(50)
  assert.deepEqual(silent.step(6050), centre)
  assert.equal(silent.ready, true)
  const off = guide()
  off.on = false
  assert.equal(off.ready, true)
  assert.deepEqual(off.step(0), centre)
})

test('the first matching answer on reopening restores the exact square, a different face starts a fresh search', () => {
  const view = { x: 0.9, y: 0.15, size: 0.6 }
  const follow = guide(view)
  follow.step(0)
  follow.area()
  follow.see([face], 0)
  assert.equal(follow.ready, true)
  for (const shown of play(6, () => [face], { follow })) assert.ok(!changed(view, shown))
  const other = guide(view)
  other.area()
  other.see([{ ...face, x: 1.42 }], 0)
  assert.equal(other.ready, false)
  near(play(4, () => [{ x: 0.45 }], { follow: other }).at(-1).middle, 0.45)
})

test('alternating measurements, turning, small leans, gestures and missing looks do not move any coordinate', () => {
  const follow = guide()
  let first
  for (let t = 0; t < 15000; t += 80) {
    const area = follow.area()
    const person = { ...face, sure: 0.9, x: face.x + 0.04 * Math.sin(t / 450), y: face.y + 0.035 * Math.sin(t / 300) }
    const faces = [person].filter(finds(area))
    person.width *= area.width > 1 ? 2 : t % 400 === 0 ? 1.3 : 1 + 0.1 * Math.sin(t / 800)
    if (t > 4000 && t < 5100) faces.length = 0
    if (t === 8000) faces.splice(0, 1, { ...face, x: 0.99, y: 0.51 })
    follow.see(faces, t)
    const shown = follow.step(t + 50)
    if (!follow.ready) continue
    first ??= shown
    assert.deepEqual(shown, first)
  }
  assert.ok(first)
})

test('one glide for a chair move, standing up, or arriving after five seconds', () => {
  for (const [at, x, eyes] of [
    [(t) => [{ x: Math.min(1.25, 0.65 + Math.max(0, t - 2) * 0.5) }], 1.25, 0.42],
    [(t) => [{ x: 0.9, y: Math.max(0.3, 0.6 - Math.max(0, t - 2) * 0.55) }], 0.9, 0.3],
    [(t) => t < 5 ? [] : [face], face.x, face.y]
  ]) {
    const shown = from(play(13, at), 0.6)
    assert.equal(glides(shown).length, 1)
    assert.deepEqual(glides(from(shown, 10)), [])
    near(shown.at(-1).middle, x)
    near(shown.at(-1).y + 0.42 * shown.at(-1).size, eyes)
  }
})

test('a moderate move must last before the view follows', () => {
  const shown = from(play(9, (t) => [{ x: t < 2 ? 0.7 : 0.81 }]), 0.6)
  const starts = glides(shown)
  assert.equal(starts.length, 1)
  assert.ok(starts[0] >= 2.5)
  near(shown.at(-1).middle, 0.81)
})

test('a small face is framed before the first reveal, with no later zoom', () => {
  const follow = guide()
  let first
  for (let t = 0; t < 6000; t += 50) {
    const area = follow.area()
    follow.see([{ ...face, width: 0.15 }].filter(finds(area)), t)
    const shown = follow.step(t + 25)
    if (t >= 2000) assert.equal(follow.ready, true)
    if (!follow.ready) continue
    first ??= shown
    assert.deepEqual(shown, first)
  }
  near(first.size, 0.5)
  near(first.x + first.size / 2, face.x)
})

test('an isolated wrong face and a brief sideways lean leave the framing alone', () => {
  const shown = from(play(8, (t) => [{ x: t > 2 && t < 2.3 ? 0.81 : t > 5 && t < 5.06 ? 0.88 : 0.7 }]), 0.5)
  assert.deepEqual(glides(shown), [])
})

test('a lasting change of scale produces only one glide, even with measurement noise', () => {
  const shown = from(play(12, (t) => [{ x: 0.9, width: t < 3 ? 0.27 : 0.4 }]), 0.5)
  const starts = glides(shown)
  assert.equal(starts.length, 1)
  assert.ok(starts[0] > 4.2)
  near(shown.at(-1).size, 0.4 / 0.45)
  assert.deepEqual(glides(from(shown, 9)), [])
})

test('a computer that is too busy to look for some seconds moves nothing', () => {
  const follow = guide()
  let first
  for (let t = 0; t < 14_000; t += 40) {
    if (t < 4000 || t > 8000) follow.see([face].filter(finds(follow.area())), t)
    const shown = follow.step(t + 25)
    if (!follow.ready) continue
    first ??= shown
    assert.deepEqual(shown, first, `at ${t} ms`)
  }
})

test('a look takes long on a busy computer: the person is framed all the same before anything is shown', () => {
  for (const x of [0.4, 0.7, 0.89, 1.3]) for (const long of [400, 700]) {
    const follow = guide()
    let asked
    let first
    for (let t = 0; t < 14_000; t += 40) {
      if (asked && t >= asked.when + long) {
        follow.see([{ ...face, x }].filter(finds(asked.area)), asked.when)
        asked = undefined
      }
      const shown = follow.step(t)
      asked ??= { when: t, area: follow.area() }
      if (!follow.ready) continue
      first ??= shown
      assert.deepEqual(shown, first, `somebody at ${x}, a look takes ${long} ms, after ${t} ms`)
    }
    near(first.x + first.size / 2, x)
  }
})

// How far the face is from the middle of the circle, in radii.
const aside = ({ middle, size }, x) => Math.abs(x - middle) / (size / 2)

test('two sit there, one leaves, and who moves after that is not taken for the one who left', () => {
  for (const start of [4, 4.5, 5, 5.5]) for (const turned of [0, 0.5]) { // some turn the head while they move
    const at = (t) => 0.9 + 0.45 * Math.min(1, Math.max(0, t - start))
    const shown = from(play(9, (t) => [{ x: at(t), width: 0.2, sure: t > start && t < start + turned ? 0 : 0.9 }, ...(t < 3 ? [{ x: 1.3, width: 0.2 }] : [])]), 1)
    for (const one of from(shown, turned ? start + turned + 1 : 0)) assert.ok(aside(one, at(one.now)) < 1, `out of the circle at ${one.now} s`)
  }
})

test('who looks away for a moment is not mixed up with somebody next to them', () => {
  for (const away of [1, 1.5]) {
    let look = 0
    const at = (t) => [{ x: 0.85, width: 0.24, sure: t > 4 && t < 4 + away ? 0 : 0.9 }, { x: 1.2, width: 0.2, sure: ++look % 5 ? 0 : 0.9 }]
    stays(from(play(9, at), 3), 0.85)
  }
})

test('who walks to and fro is followed on a slow computer too', () => {
  // A second on one side, a second to the other, a second there, a second back.
  const at = (t) => 0.89 + 0.33 * Math.max(-1, Math.min(1, 2 * Math.abs(((t + 2.5) % 4) - 2) - 2))
  const off = from(play(12, (t) => [{ x: at(t) }], { long: 100 }), 2.5).map((one) => aside(one, at(one.now)))
  const mean = off.reduce((sum, one) => sum + one, 0) / off.length
  assert.ok(mean < 0.4, `${mean} from the middle of the circle on the whole`)
})
