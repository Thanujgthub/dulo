// What blur.js draws, as numbers: the colour or picture behind the person, and the light and colours of the person.

const BRIGHT = [0.2126, 0.7152, 0.0722] // how much red, green and blue count for the eye

/** '#rrggbb' as red, green and blue from 0 to 1. */
export const rgbOf = (colour) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16) / 255)

/** What kind of thing `faceBack` is: 'none', 'blur', 'colour' or 'picture'. */
export const kindOf = (back) => (back === 'none' || back === 'blur' ? back : back.startsWith('#') ? 'colour' : 'picture')

/**
 * How a picture lies behind a part of the camera picture: it fills the part and keeps its shape, so something is cut off at
 * two sides. Gives [x, y] of how much of it is seen each way, from 0 to 1. The page turns the whole camera picture round
 * when `mirror` is on, so the picture goes in the other way round, and writing in it can still be read: x is below 0 then.
 */
export function coverOf(picture, part, mirror) {
  const shape = part.width / part.height / (picture.width / picture.height)
  return [Math.min(1, shape) * (mirror ? -1 : 1), Math.min(1, 1 / shape)]
}

/**
 * The look of the person, from the four settings that go from -100 to 100. With all of them at 0, `on` is false and nothing
 * is changed at all.
 * - light: brightness is b * light / (b * (light - 1) + 1), which never makes white grey or burns it out
 * - contrast: the power of a curve around middle grey that keeps black and white where they are
 * - warm: what red, green and blue are multiplied by. Grey stays as bright as it is
 * - vivid: -1 is black and white. Above 0, pale colours gain more than strong ones, so skin does not turn orange
 */
export function toneOf({ faceLight = 0, faceContrast = 0, faceWarmth = 0, faceVivid = 0 }) {
  const warmth = faceWarmth / 100
  const warm = [1 + 0.16 * warmth, 1 + 0.03 * warmth, 1 - 0.22 * warmth]
  const bright = warm.reduce((sum, value, i) => sum + value * BRIGHT[i], 0)
  return {
    on: Boolean(faceLight || faceContrast || faceWarmth || faceVivid),
    light: 2 ** (faceLight / 100),
    contrast: 2 ** ((0.8 * faceContrast) / 100),
    warm: warm.map((value) => value / bright),
    vivid: (faceVivid / 100) * (faceVivid > 0 ? 0.8 : 1)
  }
}

/** How far a blur of `faceBlur` (10 to 100) reaches, in heights of the picture: from a soft lens to a room nobody can read. */
export const reachOf = (faceBlur) => 0.004 + 0.046 * (faceBlur / 100) ** 1.5
