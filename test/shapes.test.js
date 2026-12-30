import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cornersOf, partOf, sidesOf } from '../src/shapes.js'

const about = (value, wanted, by = 0.01) => assert.ok(Math.abs(value - wanted) <= by, `${value} is not ${wanted}`)
const frame = { displayWidth: 1280, displayHeight: 720 }
const ASPECTS = { circle: 1, square: 1, wide: 16 / 9, tall: 3 / 4 }

test('the four shapes are as large on the screen as the contract says', () => {
  assert.deepEqual(sidesOf('circle', 232), { width: 232, height: 232 })
  assert.deepEqual(sidesOf('square', 232), { width: 232, height: 232 })
  for (const [shape, aspect] of Object.entries(ASPECTS)) {
    const { width, height } = sidesOf(shape, 200)
    about(width / height, aspect, 0.005)
  }
  about(sidesOf('wide', 200).width, 268)
  about(sidesOf('tall', 200).height, 229.34)
})

test('the corners: half of the side for the circle, hundredths of the short side for the others', () => {
  assert.equal(cornersOf('circle', sidesOf('circle', 232), 22), 116)
  assert.equal(cornersOf('square', { width: 200, height: 200 }, 22), 44)
  assert.equal(cornersOf('wide', { width: 268, height: 150 }, 50), 75)
  assert.equal(cornersOf('tall', { width: 172, height: 229 }, 0), 0)
})

test('a round shape shows the square around the person', () => {
  assert.deepEqual(partOf({ frame, x: 400, y: 100, size: 480 }, 1), { x: 400, y: 100, width: 480, height: 480 })
})

test('every shape keeps its form, stays in the picture and keeps the eyes at their height', () => {
  for (const aspect of Object.values(ASPECTS)) {
    for (const closer of [100, 150, 250]) {
      for (const square of [{ x: 400, y: 100, size: 480 }, { x: 0, y: 0, size: 720 }, { x: 900, y: 300, size: 380 }]) {
        const part = partOf({ frame, ...square }, aspect, closer)
        about(part.width / part.height, aspect, 0.001)
        assert.ok(part.x >= 0 && part.y >= 0 && part.x + part.width <= 1280.001 && part.y + part.height <= 720.001, JSON.stringify(part))
        const [free, eyes] = [part.y > 0.001 && part.y + part.height < 719.999, square.y + 0.42 * square.size]
        if (free) about((eyes - part.y) / part.height, 0.42, 0.001)
      }
    }
  }
})

test('closer shows less, around the same middle', () => {
  const square = { frame, x: 400, y: 100, size: 480 }
  const [all, half] = [partOf(square, 1, 100), partOf(square, 1, 200)]
  about(half.width, all.width / 2)
  about(half.x + half.width / 2, all.x + all.width / 2)
})

test('a wide shape shows more to both sides, a tall one more above and below', () => {
  const square = { frame, x: 500, y: 200, size: 300 }
  const [wide, tall] = [partOf(square, 16 / 9), partOf(square, 3 / 4)]
  assert.ok(wide.width > 300 && wide.height === 300)
  assert.ok(tall.height > 300 && tall.width < 300 && tall.width > 0.45 * 300) // the face is 0.45 of the square wide
})
