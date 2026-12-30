import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createZoom } from '../src/zoom.js'

// Plays a film with 30 pictures a second. `events` are [seconds, what to do]. Returns what was shown.
function play(seconds, events, zoom = createZoom()) {
  const shown = []
  const rest = [...events]
  for (let now = 0; now < seconds * 1000; now += 1000 / 30) {
    while (rest.length && rest[0][0] * 1000 <= now) rest.shift()[1](zoom, now)
    const area = zoom.step(now)
    assert.ok(area.x >= -1e-9 && area.y >= -1e-9 && area.x + area.size <= 1 + 1e-9 && area.y + area.size <= 1 + 1e-9, 'inside the picture')
    shown.push({ now: now / 1000, ...area, closer: zoom.closer, moving: zoom.moving })
  }
  shown.at = (time) => shown.find(({ now }) => now >= time - 1e-6)
  return shown
}
const point = (x, y) => (zoom) => zoom.point({ x, y })
const click = (x, y) => (zoom, now) => (zoom.point({ x, y }), zoom.click(now))
const near = (value, wanted, by = 0.02) => assert.ok(Math.abs(value - wanted) < by, `${value} instead of ${wanted}`)

test('one click alone changes nothing', () => {
  assert.ok(play(5, [[1, click(0.3, 0.3)]]).every(({ x, y, size }) => x === 0 && y === 0 && size === 1))
})

test('two clicks close together move closer, and out again after a while', () => {
  const shown = play(9, [[1, click(0.3, 0.3)], [2, click(0.35, 0.32)]])
  const { x, y, size } = shown.at(4)
  near(size, 1 / 1.8)
  near(x + size / 2, 0.35)
  near(y + size / 2, 0.32)
  assert.equal(shown.at(4.4).closer, true)
  assert.equal(shown.at(4.6).closer, false)
  assert.deepEqual([shown.at(8.5).size, shown.at(8.5).x, shown.at(8.5).moving], [1, 0, false])
})

test('two clicks far apart, or late, change nothing', () => {
  assert.ok(play(6, [[1, click(0.2, 0.2)], [2, click(0.8, 0.8)]]).every(({ size }) => size === 1))
  assert.ok(play(8, [[1, click(0.2, 0.2)], [4.5, click(0.2, 0.2)]]).every(({ size }) => size === 1))
})

test('a click and then typing moves closer, and stays while there is typing', () => {
  const keys = Array.from({ length: 30 }, (_, i) => [1.5 + i * 0.2, (zoom, now) => zoom.typed(now)])
  const shown = play(14, [[1, click(0.5, 0.2)], ...keys])
  assert.equal(shown.at(1.8).closer, false)
  assert.equal(shown.at(2.3).closer, true)
  assert.equal(shown.at(9.5).closer, true)
  assert.equal(shown.at(10.2).closer, false)
  assert.ok(play(6, keys).every(({ size }) => size === 1), 'typing without a click')
})

test('the view rests while the pointer is in its middle, and goes along beyond that', () => {
  const zoomed = [[1, click(0.5, 0.5)], [1.5, click(0.5, 0.5)]]
  const rests = play(5, [...zoomed, [3, point(0.6, 0.45)]])
  near(rests.at(3.9).x, rests.at(3).x, 0.005)
  const goes = play(5, [...zoomed, [3, point(0.75, 0.5)]])
  assert.ok(goes.at(3.95).x > goes.at(3).x + 0.08)
  assert.ok(goes.at(3.95).x + goes.at(3.95).size > 0.75)
})

test('pointing at something there keeps it closer, a trembling hand or moving on does not', () => {
  const zoomed = [[1, click(0.5, 0.5)], [1.5, click(0.5, 0.5)]]
  const moves = (count, place) => Array.from({ length: count }, (_, i) => [2 + i * 0.1, point(...place(i))])
  const points = play(12, [...zoomed, ...moves(61, (i) => [0.5 + 0.06 * Math.cos(i), 0.5 + 0.06 * Math.sin(i)])])
  assert.equal(points.at(10.4).closer, true)
  assert.equal(points.at(10.6).closer, false)
  const trembles = play(6, [...zoomed, ...moves(40, (i) => [0.5 + (i % 2) * 0.002, 0.5])])
  assert.equal(trembles.at(4.1).closer, false)
  const leaves = play(8, [[1, click(0.3, 0.5)], [1.5, click(0.3, 0.5)], ...moves(30, (i) => [0.3 + i * 0.018, 0.5])])
  assert.ok(leaves.find(({ now, closer }) => now > 2 && !closer).now < 5.6)
})

test('at an edge the view stops there', () => {
  const { x, y, size } = play(4, [[1, click(0.99, 0.01)], [1.3, click(0.99, 0.01)]]).at(3.5)
  near(x + size, 1, 1e-6)
  near(y, 0, 1e-6)
})

test('goes out when the pointer leaves for another screen or window', () => {
  const shown = play(4, [[1, click(0.5, 0.5)], [1.2, click(0.5, 0.5)], [2, (zoom) => zoom.point(undefined)]])
  assert.equal(shown.at(2.5).closer, true)
  assert.equal(shown.at(2.7).closer, false)
})

test('by hand it stays until it is switched off by hand', () => {
  const toggle = (zoom, now) => zoom.toggle(now)
  const shown = play(16, [[0.5, point(0.7, 0.6)], [1, toggle], [12, toggle]])
  assert.equal(shown.at(11.9).closer, true)
  near(shown.at(11.9).size, 1 / 1.8)
  assert.equal(shown.at(12.1).closer, false)
  assert.equal(shown.at(15.5).size, 1)
})

test('by hand it also ends a zoom that came by itself, and can start at once again', () => {
  const toggle = (zoom, now) => zoom.toggle(now)
  const shown = play(6, [[1, click(0.5, 0.5)], [1.2, click(0.5, 0.5)], [2, toggle], [2.5, toggle]])
  assert.equal(shown.at(2.1).closer, false)
  assert.equal(shown.at(2.6).closer, true)
  assert.equal(shown.at(5.9).closer, true)
})

test('does not go in and out all the time', () => {
  const clicks = Array.from({ length: 60 }, (_, i) => [1 + i * 0.5, click(i % 8 < 4 ? 0.2 : 0.8, 0.5)])
  const shown = play(32, clicks)
  const starts = shown.filter(({ closer }, i) => closer && !shown[i - 1]?.closer)
  for (const [i, { now }] of starts.entries()) if (i) assert.ok(now - starts[i - 1].now >= 3)
})

test('glides: no jump from one picture to the next', () => {
  const shown = play(9, [[1, click(0.9, 0.9)], [1.2, click(0.9, 0.9)], [3, point(0.1, 0.1)], [3.4, click(0.1, 0.1)]])
  for (const [i, { x, y, size }] of shown.entries()) {
    if (!i) continue
    const before = shown[i - 1]
    assert.ok(Math.max(Math.abs(x - before.x), Math.abs(y - before.y), Math.abs(size - before.size)) < 0.05, `at ${shown[i].now} s`)
  }
})

test('how close, how fast and how long come from the settings', () => {
  const clicks = [[1, click(0.5, 0.5)], [1.5, click(0.5, 0.5)]]
  const film = (settings) => play(14, clicks, createZoom(settings))
  near(film({ zoomBy: 300 }).at(3.9).size, 1 / 3)
  near(film({ zoomBy: 120 }).at(3.9).size, 1 / 1.2)
  const stays = film({ zoomStay: 6 })
  assert.deepEqual([stays.at(7.4).closer, stays.at(7.6).closer], [true, false])
  const [slow, normal, fast] = ['slow', 'normal', 'fast'].map((zoomSpeed) => film({ zoomSpeed }).at(2).size)
  assert.ok(slow > normal + 0.05 && normal > fast + 0.03, `${slow} ${normal} ${fast}`)
})

test('each click moves closer, or no click at all, when the settings say so', () => {
  const film = (zoomAt, events) => play(8, events, createZoom({ zoomAt, zoomStay: 1 }))
  const one = film('click', [[1, click(0.3, 0.3)], [2.5, click(0.7, 0.7)]])
  assert.deepEqual([0.9, 1.1, 2.3, 2.6, 3.7].map((time) => one.at(time).closer), [false, true, false, true, false])
  const typing = Array.from({ length: 20 }, (_, i) => [1.3 + i * 0.1, (zoom, now) => zoom.typed(now)])
  const clicks = [[1, click(0.3, 0.3)], [1.2, click(0.3, 0.3)]]
  assert.ok(film('keys', [...clicks, ...typing]).every(({ size }) => size === 1))
  assert.equal(film('keys', [...clicks, [4, (zoom, now) => zoom.toggle(now)]]).at(4.1).closer, true)
})
