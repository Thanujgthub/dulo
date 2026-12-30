import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findOthers, SQUARES } from '../src/person.js'

const grid = () => new Float32Array(SQUARES * SQUARES)
const at = (i, j) => j * SQUARES + i
const fill = (sure, x0, y0, x1, y1, value = 0.95) => {
  for (let j = Math.floor(y0 * SQUARES); j < Math.ceil(y1 * SQUARES); j++) {
    for (let i = Math.floor(x0 * SQUARES); i < Math.ceil(x1 * SQUARES); i++) {
      if (i >= 0 && i < SQUARES && j >= 0 && j < SQUARES) sure[at(i, j)] = value
    }
  }
}

test('a lone person in front keeps every square of their mask', () => {
  const sure = grid()
  fill(sure, 0.35, 0.25, 0.65, 0.95)
  const others = findOthers(sure, [{ x: 0.5, y: 0.35, width: 0.2, height: 0.2 }])
  assert.ok(others.every((value) => !value))
})

test('a smaller person behind is marked as other, whether separate or weakly touching', () => {
  for (const bridge of [0, 0.5]) {
    const sure = grid()
    fill(sure, 0.55, 0.2, 0.85, 0.95, 0.95) // front person
    fill(sure, 0.1, 0.35, 0.35, 0.85, 0.95) // person behind
    if (bridge) fill(sure, 0.35, 0.6, 0.55, 0.7, bridge) // bridge below 0.7
    const others = findOthers(sure, [
      { x: 0.7, y: 0.3, width: 0.2, height: 0.2 },
      { x: 0.22, y: 0.42, width: 0.1, height: 0.1 }
    ])
    assert.equal(others[at(Math.floor(0.7 * SQUARES), Math.floor(0.3 * SQUARES))], 0)
    assert.equal(others[at(Math.floor(0.7 * SQUARES), Math.floor(0.75 * SQUARES))], 0)
    assert.equal(others[at(Math.floor(0.22 * SQUARES), Math.floor(0.45 * SQUARES))], 1)
    assert.equal(others[at(Math.floor(0.22 * SQUARES), Math.floor(0.7 * SQUARES))], 1)
  }
})

test('two people about as near stay both unblurred', () => {
  const sure = grid()
  fill(sure, 0.15, 0.25, 0.45, 0.95, 0.95)
  fill(sure, 0.55, 0.25, 0.85, 0.95, 0.95)
  const others = findOthers(sure, [
    { x: 0.3, y: 0.35, width: 0.2, height: 0.2 },
    { x: 0.7, y: 0.35, width: 0.18, height: 0.18 }
  ])
  assert.equal(others[at(Math.floor(0.3 * SQUARES), Math.floor(0.4 * SQUARES))], 0)
  assert.equal(others[at(Math.floor(0.7 * SQUARES), Math.floor(0.4 * SQUARES))], 0)
})

test('a separate sure blob without a detected face is marked as other', () => {
  const sure = grid()
  fill(sure, 0.55, 0.2, 0.85, 0.95, 0.95)
  fill(sure, 0.05, 0.35, 0.22, 0.8, 0.95)
  const others = findOthers(sure, [{ x: 0.7, y: 0.3, width: 0.2, height: 0.2 }])
  assert.equal(others[at(Math.floor(0.7 * SQUARES), Math.floor(0.45 * SQUARES))], 0)
  assert.equal(others[at(Math.floor(0.12 * SQUARES), Math.floor(0.55 * SQUARES))], 1)
})

test('when the model does not see the front person, unrelated parts are not wiped indiscriminately', () => {
  const sure = grid()
  fill(sure, 0.55, 0.2, 0.85, 0.95, 0.4) // below 0.7 around front face
  fill(sure, 0.1, 0.35, 0.3, 0.85, 0.95) // only separate blob is sure
  const others = findOthers(sure, [{ x: 0.7, y: 0.3, width: 0.2, height: 0.2 }])
  assert.ok(others.every((value) => !value))
})

test('somebody whom the model half sees is other, the unsure rim of the one in front is not', () => {
  const sure = grid()
  fill(sure, 0.5, 0.2, 0.8, 0.95, 0.4) // the rim
  fill(sure, 0.55, 0.25, 0.75, 0.95, 0.95) // the one in front
  fill(sure, 0.05, 0.3, 0.25, 0.8, 0.5) // somebody behind, in the dark
  const others = findOthers(sure, [{ x: 0.65, y: 0.35, width: 0.15, height: 0.15 }])
  assert.equal(others[at(Math.floor(0.52 * SQUARES), Math.floor(0.5 * SQUARES))], 0)
  assert.equal(others[at(Math.floor(0.65 * SQUARES), Math.floor(0.5 * SQUARES))], 0)
  assert.equal(others[at(Math.floor(0.15 * SQUARES), Math.floor(0.5 * SQUARES))], 1)
  assert.equal(others[at(Math.floor(0.4 * SQUARES), Math.floor(0.5 * SQUARES))], 0) // nobody there
})
