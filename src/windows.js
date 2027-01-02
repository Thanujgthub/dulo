// Sizes and places of Dulo's windows, in the logical pixels of Electron.
import { screen } from 'electron'
import path from 'node:path'

import { sidesOf } from './shapes.js'

const COUNTER = { width: 240, height: 260 } // see countdown.css
const RIM = 10 // transparent space around the face, see face.css
const EDGE = 20
const SHADOW = 10 // transparent space around the bar, for its shadow
const NOTES = { width: 560, height: 240 } // at first

/** What all windows have in common. */
export const page = (options) => ({
  frame: false,
  resizable: false,
  maximizable: false,
  fullscreenable: false,
  acceptFirstMouse: true, // on a Mac, the first click on a window behind others would only bring it to the front
  show: false,
  icon: path.join(import.meta.dirname, '../assets/icon.ico'),
  ...options,
  webPreferences: { sandbox: true, backgroundThrottling: false, ...options.webPreferences }
})

/** One that lies over all others without a frame or a shadow. */
export const overlay = (options) => page({ transparent: true, hasShadow: false, roundedCorners: false, skipTaskbar: true, ...options })

// By the bounds of the content: those of the window have a border that nobody sees, and are rounded up on a scaled screen.
const isAt = (window, bounds) => Object.entries(window.getContentBounds()).every(([side, value]) => Math.abs(value - bounds[side]) <= 1)

/**
 * Moves a window, if it is not there already. A new window needs it too: on a scaled screen, Windows makes it some pixels
 * too large. Twice at most: the first time, Windows may use the scale of the screen the window comes from.
 */
export function place(window, bounds) {
  for (let i = 0; i < 2 && !isAt(window, bounds); i++) window.setBounds(bounds)
}

export const inside = ({ x, y, width, height }, point) => point.x >= x && point.x < x + width && point.y >= y && point.y < y + height

const within = (low, value, high) => Math.max(low, Math.min(value, high))

// Moves a rectangle into an area. One that is larger starts at the top left.
const into = (area, { x, y, width, height }) => ({
  x: within(area.x, x, area.x + area.width - width),
  y: within(area.y, y, area.y + area.height - height),
  width,
  height
})

const inMiddle = (area, { width, height }) => ({
  x: Math.round(area.x + (area.width - width) / 2),
  y: Math.round(area.y + (area.height - height) / 2),
  width,
  height
})

export const counterBounds = ({ workArea }) => inMiddle(workArea, COUNTER)

export const displayOf = (key) => screen.getAllDisplays().find(({ id }) => String(id) === String(key))

/** In the real pixels of a screen. */
export const realSize = ({ size, scaleFactor }) => ({ width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor) })

export const minimum = ({ workArea }) => ({ minWidth: Math.min(980, workArea.width), minHeight: Math.min(640, workArea.height) })

/** Keep the title bar and all four corners within reach after a screen disappears or changes size. */
export function studio(saved) {
  const found = displayOf(saved?.displayId)
  const display = found ?? screen.getPrimaryDisplay()
  const { workArea } = display
  const { minWidth, minHeight } = minimum(display)
  const { x, y, width, height } = saved ?? {}
  const size = {
    width: within(minWidth, Number.isInteger(width) ? width : 1240, workArea.width),
    height: within(minHeight, Number.isInteger(height) ? height : 800, workArea.height)
  }
  const at = found && Number.isInteger(x) && Number.isInteger(y) ? into(workArea, { x, y, ...size }) : inMiddle(workArea, size)
  return { displayId: String(display.id), ...at, maximized: saved?.maximized === true }
}

/** Whether the title bar is within reach, and the window no larger than its screen. The rim of a snapped one is outside of it. */
export const reachable = ({ x, y, width, height }, { workArea }) =>
  width <= workArea.width + 20 && height <= workArea.height + 20 &&
  screen.getAllDisplays().some(({ workArea: area }) =>
    Math.min(x + width, area.x + area.width) - Math.max(x, area.x) >= 200 && y >= area.y - 12 && y <= area.y + area.height - 48)

// Always compare with the original request. Rounding pixels to and from a fractional scale must not grow a window on every start.
export const sameBounds = (a, b) => ['x', 'y', 'width', 'height'].every((key) => Math.abs(a[key] - b[key]) <= 2)

export const footOf = ({ x, y, width, height }) => ({ x: Math.round(x + width / 2), bottom: y + height })
export const barFoot = ({ workArea: area }) => ({ x: Math.round(area.x + area.width / 2), bottom: area.y + area.height - EDGE + SHADOW })

export function barBounds({ x, bottom }, size) {
  const { workArea } = screen.getDisplayNearestPoint({ x, y: bottom - 1 })
  const width = Math.min(size.width, workArea.width)
  const height = Math.min(size.height, workArea.height)
  return into(workArea, { x: x - Math.round(width / 2), y: bottom - height, width, height })
}

export const validBounds = (bounds) => ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(bounds?.[key]))

/** Where the notes are: as the person left them, or at the top in the middle. Who reads there looks nearly into the camera. */
export function notesBounds(display, saved) {
  const { x, y, width, height } = Object.fromEntries(Object.entries(saved ?? { x: 0, y: 0, ...NOTES }).map(([key, value]) => [key, Math.round(value)]))
  const { workArea } = saved ? screen.getDisplayMatching({ x, y, width, height }) : display
  const size = { width: within(280, width, workArea.width), height: within(140, height, workArea.height) }
  return saved ? into(workArea, { x, y, ...size }) : { ...inMiddle(workArea, size), y: workArea.y + EDGE }
}

export function validArea(area) {
  if (!area || typeof area.displayId !== 'string') return false
  const { x, y, width, height } = area
  return [x, y, width, height].every(Number.isFinite) && x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1.000001 && y + height <= 1.000001
}

function track(display, { kind, area, faceShape, faceSize }) {
  const { bounds } = display
  const box = kind === 'area' && area?.displayId === String(display.id) ? {
    x: bounds.x + area.x * bounds.width, y: bounds.y + area.y * bounds.height,
    width: bounds.width * area.width, height: bounds.height * area.height
  } : display.workArea
  const sides = sidesOf(faceShape, faceSize)
  // A small selection must still contain the face. Keep its proportions.
  const edge = Math.min(EDGE, box.width / 4, box.height / 4)
  const scale = Math.min(1, (box.width - 2 * edge) / sides.width, (box.height - 2 * edge) / sides.height)
  const width = Math.max(1, Math.round(sides.width * scale))
  const height = Math.max(1, Math.round(sides.height * scale))
  return {
    x: box.x + edge - RIM, y: box.y + edge - RIM, width: width + 2 * RIM, height: height + 2 * RIM,
    across: Math.max(0, box.width - 2 * edge - width), down: Math.max(0, box.height - 2 * edge - height)
  }
}

export function faceBounds(display, settings) {
  const { x, y, width, height, across, down } = track(display, settings)
  return { x: Math.round(x + settings.faceX * across), y: Math.round(y + settings.faceY * down), width, height }
}

export function dragged(display, settings, bounds) {
  const { x, y, across, down } = track(display, settings)
  return {
    faceX: across > 1 ? within(0, (bounds.x - x) / across, 1) : settings.faceX,
    faceY: down > 1 ? within(0, (bounds.y - y) / down, 1) : settings.faceY
  }
}

/** The visible face, in parts of the whole screen, even for a recording of an area. */
export const spotOn = ({ bounds }, { x, y, width, height }) => ({
  x: (x + width / 2 - bounds.x) / bounds.width,
  y: (y + height / 2 - bounds.y) / bounds.height,
  width: (width - 2 * RIM) / bounds.width,
  height: (height - 2 * RIM) / bounds.height
})
