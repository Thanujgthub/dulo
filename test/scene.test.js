import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coverOf, kindOf, reachOf, rgbOf, toneOf } from '../src/scene.js'

const about = (value, wanted, by = 1e-6) => assert.ok(Math.abs(value - wanted) <= by, `${value} is not ${wanted}`)

test('colours', () => {
  assert.deepEqual(rgbOf('#ff0080'), [1, 0, 128 / 255])
  assert.deepEqual(rgbOf('#000000'), [0, 0, 0])
})

test('what faceBack is', () => {
  assert.equal(kindOf('none'), 'none')
  assert.equal(kindOf('blur'), 'blur')
  assert.equal(kindOf('#1c2230'), 'colour')
  assert.equal(kindOf('quiet-room'), 'picture')
  assert.equal(kindOf('own:0123456789abcdef.jpg'), 'picture')
})

test('a picture behind the person fills the part and keeps its shape', () => {
  const picture = { width: 2560, height: 1440 }
  assert.deepEqual(coverOf(picture, { width: 1280, height: 720 }, false), [1, 1])
  const [x, y] = coverOf(picture, { width: 500, height: 500 }, false)
  about(x, 9 / 16)
  assert.equal(y, 1)
  const [across, down] = coverOf(picture, { width: 1000, height: 250 }, false)
  assert.equal(across, 1)
  about(down, 4 / 9)
})

test('with the mirror on, the picture goes in the other way round, so the page turns it back', () => {
  const picture = { width: 2560, height: 1440 }
  const [plain] = coverOf(picture, { width: 500, height: 500 }, false)
  const [mirrored, down] = coverOf(picture, { width: 500, height: 500 }, true)
  assert.equal(mirrored, -plain)
  assert.equal(down, 1)
})

test('with every look at 0, nothing is changed at all', () => {
  const tone = toneOf({ faceLight: 0, faceContrast: 0, faceWarmth: 0, faceVivid: 0 })
  assert.equal(tone.on, false)
  assert.equal(tone.light, 1)
  assert.equal(tone.contrast, 1)
  assert.equal(tone.vivid, 0)
  tone.warm.forEach((gain) => about(gain, 1))
  assert.equal(toneOf({}).on, false)
})

test('the looks: -100 vivid is black and white, warmth keeps grey as bright as it is', () => {
  assert.equal(toneOf({ faceVivid: -100 }).vivid, -1)
  assert.ok(toneOf({ faceVivid: 100 }).vivid > 0)
  for (const faceWarmth of [-100, 100]) {
    const { warm, on } = toneOf({ faceWarmth })
    assert.ok(on)
    about(0.2126 * warm[0] + 0.7152 * warm[1] + 0.0722 * warm[2], 1)
    assert.equal(warm[0] > warm[2], faceWarmth > 0)
  }
  assert.ok(toneOf({ faceLight: 100 }).light > 1 && toneOf({ faceLight: -100 }).light < 1)
  assert.ok(toneOf({ faceContrast: 100 }).contrast > 1 && toneOf({ faceContrast: -100 }).contrast < 1)
})

test('more blur reaches further', () => {
  assert.ok(reachOf(10) > 0 && reachOf(10) < reachOf(50) && reachOf(50) < reachOf(100))
  about(reachOf(100), 0.05)
})
