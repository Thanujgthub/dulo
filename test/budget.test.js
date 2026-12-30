import assert from 'node:assert/strict'
import test from 'node:test'
import { createBudget, detailOf, FINE } from '../src/budget.js'

const BITRATE = 7e6

// Films 30 pictures a second. `size` tells how many bytes a picture has, for its number and how exact it is.
function film(seconds, size, budget = createBudget(BITRATE), from = 0) {
  const pictures = []
  for (let i = 0; i < seconds * 30; i++) {
    const exact = budget.at((from + i / 30) * 1000)
    const bytes = size(i, exact)
    budget.spend(bytes)
    pictures.push({ exact, bytes })
  }
  return { pictures, budget }
}

test('keeps the best quality for a desk with a new page every second', () => {
  const { pictures } = film(60, (i) => (i % 30 ? 2000 : 250_000))
  assert.ok(pictures.every(({ exact }) => exact === FINE))
})

test('makes a film on the screen coarser, down to the planned size, and is back soon after it', () => {
  // 48 Mbit/s at first. Six steps coarser is half the size.
  const { pictures, budget } = film(20, (_i, exact) => 200_000 * 2 ** ((FINE - exact) / 6))
  const later = pictures.slice(5 * 30)
  const rate = (later.reduce((sum, { bytes }) => sum + bytes, 0) * 8) / 15
  assert.ok(rate < BITRATE * 1.05, `${rate / 1e6} Mbit/s`)
  assert.ok(rate > BITRATE * 0.9, `${rate / 1e6} Mbit/s, coarser than necessary`)
  const steps = later.map(({ exact }) => exact)
  assert.ok(Math.max(...steps) - Math.min(...steps) <= 2, 'the quality goes up and down')
  const after = film(4, () => 2000, budget, 20).pictures
  assert.equal(after[3 * 30].exact, FINE)
})

test('the detail decides how exact pictures are and how much data they may take', () => {
  const of = (detail, fps = 30) => detailOf({ width: 1920, height: 1080 }, { detail, fps })
  assert.ok(of('small').fine > FINE && of('best').fine < FINE && of('normal').fine === FINE)
  assert.ok(of('small').bitrate < of('normal').bitrate && of('normal').bitrate < of('best').bitrate)
  assert.ok(of('normal', 60).bitrate > of('normal').bitrate)
  assert.equal(createBudget(7e6, 19).at(0), 19)
  for (const detail of ['small', 'normal', 'best']) {
    for (const fps of [30, 60]) {
      assert.equal(Number.isInteger(detailOf({ width: 1922, height: 1082 }, { detail, fps }).bitrate), true)
    }
  }
})
