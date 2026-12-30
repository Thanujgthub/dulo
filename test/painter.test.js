// The stage of the video: its size, where the screen and the face are on it, and what the pointer means there.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutOf, faceBox, inCrop, onStage, placeOf, roomIn, shrink, videoSize } from '../src/painter.js'
import { firsts } from '../src/settings.js'

const shot = (width, height) => ({ displayWidth: width, displayHeight: height })
const size = (width, height, look) => Object.values(videoSize(shot(width, height), { ...firsts(), ...look })).join(' × ')
const look = { ...firsts(), back: '#336699' }
const HD = { width: 1920, height: 1080 }

test('the video has the size of the screen, in even numbers', () => {
  assert.equal(size(1920, 1080), '1920 × 1080')
  assert.equal(size(2560, 1440), '2560 × 1440')
  assert.equal(size(641, 401), '640 × 400')
  assert.equal(size(1366, 768), '1366 × 768')
  assert.equal(size(1200, 1920), '1200 × 1920')
})

test('another shape keeps the short side', () => {
  assert.equal(size(1920, 1080, { ratio: '1:1' }), '1080 × 1080')
  assert.equal(size(1920, 1080, { ratio: '4:3' }), '1440 × 1080')
  assert.equal(size(1920, 1080, { ratio: '4:5' }), '1080 × 1350')
  assert.equal(size(1920, 1080, { ratio: '9:16' }), '1080 × 1920')
  assert.equal(size(1200, 1920, { ratio: '16:9' }), '2132 × 1200')
})

test('the quality limits the short side, and nothing gets larger than it is', () => {
  assert.equal(size(3840, 2160, { quality: '1080' }), '1920 × 1080')
  assert.equal(size(2160, 3840, { quality: '720' }), '720 × 1280')
  assert.equal(size(3440, 1440, { quality: '1080' }), '2580 × 1080')
  assert.equal(size(800, 600, { quality: '1080' }), '800 × 600')
})

test('no side is longer than a graphics chip can encode', () => {
  assert.equal(size(5120, 1440), '3840 × 1080')
  assert.equal(size(3456, 2234, { ratio: '16:9' }), '3840 × 2160')
})

test('without a background the screen fills the video, with one there is space around it', () => {
  assert.deepEqual(placeOf(HD, HD, firsts()), { x: 0, y: 0, ...HD })
  assert.deepEqual(placeOf(HD, { width: 1080, height: 1920 }, firsts()), { x: 0, y: 656.25, width: 1080, height: 607.5 })
  const place = placeOf(HD, HD, { ...look, padding: 10 })
  assert.deepEqual(place, { x: 192, y: 108, width: 1536, height: 864 })
})

test('an area is cut out in whole and even pixels, and stays in the screen', () => {
  assert.deepEqual(cutOf(shot(1920, 1080), { x: 0.25, y: 0.1, width: 0.5, height: 0.3337 }), { x: 480, y: 108, width: 960, height: 360 })
  const { x, y, width, height } = cutOf(shot(1367, 769), { x: 0.9, y: 0.95, width: 0.1, height: 0.05 })
  assert.ok(x + width <= 1367 && y + height <= 769)
})

test('the pointer is told in parts of the area, and is not there outside of it', () => {
  const area = { x: 0.5, y: 0.25, width: 0.25, height: 0.5 }
  assert.deepEqual(inCrop({ x: 0.625, y: 0.5 }, area), { x: 0.5, y: 0.5 })
  assert.equal(inCrop({ x: 0.4, y: 0.5 }, area), undefined)
  assert.equal(inCrop(undefined, area), undefined)
  assert.deepEqual(inCrop({ x: 0.4, y: 0.5 }, undefined), { x: 0.4, y: 0.5 })
})

test('the zoom gets the pointer as a part of the whole stage', () => {
  const place = placeOf(HD, HD, { ...look, padding: 10 })
  assert.deepEqual(onStage({ x: 0, y: 0 }, place, HD), { x: 0.1, y: 0.1 })
  assert.deepEqual(onStage({ x: 0.5, y: 0.5 }, place, HD), { x: 0.5, y: 0.5 })
  assert.equal(onStage(undefined, place, HD), undefined)
})

test('the face goes from edge to edge with a margin, or exactly where its round window is', () => {
  const at = (faceX, faceY) => faceBox(undefined, { ...look, faceSize: 200, faceX, faceY }, HD, HD)
  const [first, last] = [at(0, 0), at(1, 1)]
  assert.equal(first.width, 216)
  assert.ok(Math.abs(first.x - 25.92) < 0.01 && Math.abs(first.y - 25.92) < 0.01)
  assert.ok(Math.abs(1920 - last.x - last.width - first.x) < 0.01 && Math.abs(1080 - last.y - last.height - first.y) < 0.01)
  const all = placeOf(HD, HD, firsts())
  assert.deepEqual(faceBox({ x: 0.5, y: 0.5, width: 0.1, height: 0.2 }, firsts(), all, HD), { x: 864, y: 432, width: 192, height: 216 })
})

test('while the picture is zoomed in the face is smaller, and stays at its corner or edge', () => {
  const at = (faceX, faceY, size) => {
    const box = faceBox(undefined, { ...look, faceX, faceY }, HD, HD)
    return { box, small: shrink(box, look, roomIn(HD, box), { size }) }
  }
  const near = (value, wanted) => assert.ok(Math.abs(value - wanted) < 1e-6, `${value} instead of ${wanted}`)
  const { box, small } = at(1, 1, 1 / 1.8)
  near(small.width, box.width * 0.6)
  near(small.x + small.width, box.x + box.width)
  near(small.y + small.height, box.y + box.height)
  const first = at(0, 0.5, 1 / 1.8)
  near(first.small.x, first.box.x)
  near(first.small.y + first.small.height / 2, first.box.y + first.box.height / 2)
  const sizes = [1, 0.95, 0.8, 0.7, 0.6, 1 / 1.8, 0.5].map((size) => at(1, 1, size).small.width)
  near(sizes[0], box.width)
  assert.ok(sizes.every((size, i) => !i || size <= sizes[i - 1]))
  near(sizes[6], sizes[5])
})

test('when the screen does not fill the video, the face stands on the whole stage, in the corner of its round window', () => {
  const spot = { x: 0.9, y: 0.85, width: 0.1, height: 0.178 }
  const at = (ratio, faceX, faceY, news) => {
    const look = { ...firsts(), back: '#336699', ratio, faceSize: 400, faceX, faceY, ...news }
    const video = videoSize(shot(1920, 1080), look)
    return Object.values(faceBox(spot, look, placeOf(HD, video, look), video)).map((value) => Math.round(value * 10) / 10)
  }
  assert.deepEqual(at('9:16', 0.5, 1), [324, 1462.1, 432, 432]) // of 1080 x 1920: below the screen, which ends at 1264 or before
  assert.deepEqual(at('9:16', 1, 1), [622.1, 1462.1, 432, 432])
  assert.deepEqual(at('1:1', 1, 1), [622.1, 622.1, 432, 432])
  assert.deepEqual(at('16:9', 0, 1), [25.9, 622.1, 432, 432])
  assert.deepEqual(at('9:16', 0.5, 1, { back: 'none' }), [324, 1462.1, 432, 432])
  assert.deepEqual(at('16:9', 1, 1, { back: 'none' }), [1632, 821.9, 192, 192.2]) // nothing but the screen: exactly at its window
})
