// Watches the mouse during a recording, for the zoom and the rings around clicks. Nothing of it is stored.
// Of the keyboard Dulo only learns that something was typed, never what. Only when the person wants their shortcuts in the video
// it asks which key goes down while Ctrl, Alt or the Windows key is held, and never for one that writes something.
import { screen } from 'electron'

const EVERY = 16 // milliseconds
const LATE = 60 // after a longer time nobody knows what was pressed first
// The keys that a shortcut can have, by their numbers in Windows, with the names of Electron.
const SPECIAL = {
  8: 'Backspace', 9: 'Tab', 13: 'Enter', 27: 'Escape', 32: 'Space', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home', 37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down',
  44: 'PrintScreen', 45: 'Insert', 46: 'Delete', 106: '*', 107: '+', 109: '-', 110: '.', 111: '/'
}
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const [LETTERS, PAD, F_KEYS, MARKS] = [[...range(48, 57), ...range(65, 90)], range(96, 105), range(112, 135), [...range(186, 192), ...range(219, 223), 226]]
const SHORTCUT_KEYS = [...Object.keys(SPECIAL).map(Number), ...LETTERS, ...PAD, ...F_KEYS, ...MARKS]
let windowsSystem // for windowWidth()

// Each system gives: `clicked()` and `typed()` since the last time, and `find(id)` for the place of a window. `pressed()` is the
// shortcut that was pressed since the last time, ['Control', 'C'].
const systems = {
  win32(koffi) {
    const user32 = koffi.load('user32.dll')
    const keyState = user32.func('int16_t __stdcall GetAsyncKeyState(int key)')
    const metric = user32.func('int __stdcall GetSystemMetrics(int index)')
    const lastInput = user32.func('bool __stdcall GetLastInputInfo(_Inout_ uint32_t *info)')
    const cursor = user32.func('bool __stdcall GetCursorPos(_Out_ int32_t *point)')
    const attribute = koffi.load('dwmapi.dll').func('int32_t __stdcall DwmGetWindowAttribute(intptr_t window, uint32_t name, _Out_ int32_t *value, uint32_t size)')
    const toggled = user32.func('int16_t __stdcall GetKeyState(int key)')
    const layoutList = user32.func('int __stdcall GetKeyboardLayoutList(int count, _Out_ intptr_t *layouts)')
    const markOn = user32.func('uint32_t __stdcall MapVirtualKeyW(uint32_t key, uint32_t type)')
    const written = user32.func('int __stdcall ToUnicodeEx(uint32_t key, uint32_t scan, const uint8_t *state, _Out_ uint16_t *text, int size, uint32_t flags, intptr_t layout)')
    let down = true
    let input = 0
    let hold // what was held the last time: { held, keys, when }

    /** Whether a key writes something together with AltGr, which is Ctrl and Alt, on any keyboard that this person has. */
    function writes(key) {
      const layouts = new BigInt64Array(layoutList(0, null))
      layoutList(layouts.length, layouts)
      return [...layouts].some((layout) => [0, 128].some((shift) => {
        const state = new Uint8Array(256)
        state[16] = shift
        state[17] = state[18] = 128
        return written(key, 0, state, new Uint16Array(8), 8, 4, layout) !== 0 // 4: leaves alone what the person is typing
      }))
    }

    /** Whether a key can be a digit of a letter that is written by its number: Alt and 0233 on the number pad. */
    const dials = (key) => (key >= 96 && key <= 111) || (!(toggled(144) & 1) && ((key >= 33 && key <= 40) || key === 45))

    const nameOf = (key) =>
      SPECIAL[key] ??
      (LETTERS.includes(key) ? String.fromCharCode(key) : PAD.includes(key) ? `num${key - 96}` : F_KEYS.includes(key) ? `F${key - 111}` : String.fromCharCode(markOn(key, 2) & 0x7fff))

    return {
      clicked() {
        const state = keyState(metric(23) ? 2 : 1) // of the buttons as they are on the mouse; 23: they are swapped
        const pressed = state < 0
        const clicked = !down && (pressed || Boolean(state & 1)) // the last bit: a tap so short that it is over already
        down = pressed
        return clicked
      },
      pressed() {
        const isDown = (key) => keyState(key) < 0
        const held = [91, 92, 17, 18].map(isDown) // both Windows keys, Ctrl and Alt
        const before = hold
        hold = undefined
        if (!held.includes(true)) return // then no other key is even looked at
        hold = { held: String(held), keys: SHORTCUT_KEYS.filter(isDown), when: performance.now() }
        // Whoever types quickly holds a letter still, or again, when Ctrl goes down or up. Only what comes while it is held is a shortcut.
        if (before?.held !== hold.held || hold.when - before.when > LATE) return
        const key = hold.keys.find((one) => !before.keys.includes(one))
        if (!key) return
        const [left, right, control, alt] = held
        const windows = left || right
        if (control && alt && (isDown(165) || writes(key))) return // 165: AltGr
        if (alt && !control && !windows && dials(key)) return
        return [windows && 'Super', control && 'Control', alt && 'Alt', isDown(16) && 'Shift', nameOf(key)].filter(Boolean)
      },
      typed() {
        const info = new Uint32Array([8, 0])
        lastInput(info)
        const fresh = input !== 0 && info[1] !== input
        input = info[1]
        if (!fresh) return false
        for (let key = 8; key < 255; key++) if (keyState(key) < 0) return true
        return false
      },
      // In real pixels, because that is what Windows tells about the windows of other apps.
      find(id) {
        const frame = new Int32Array(4)
        const at = new Int32Array(2)
        if (attribute(id, 9, frame, 16) !== 0 || !cursor(at)) return
        const [left, top, right, bottom] = frame
        return { x: (at[0] - left) / (right - left), y: (at[1] - top) / (bottom - top) }
      },
      width(id) {
        const frame = new Int32Array(4)
        return attribute(id, 9, frame, 16) === 0 ? frame[2] - frame[0] : 0
      }
    }
  },

  darwin(koffi) {
    const graphics = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
    const isDown = graphics.func('bool CGEventSourceButtonState(int32_t state, uint32_t button)')
    const since = graphics.func('double CGEventSourceSecondsSinceLastEventType(int32_t state, uint32_t type)')
    let down = true
    let quiet = 0
    return {
      clicked() {
        const pressed = isDown(0, 0)
        const clicked = !down && pressed
        down = pressed
        return clicked
      },
      typed() {
        const before = quiet
        quiet = since(0, 10) // 10: a key goes down
        return quiet < before
      }
    }
  }
}

/** How many real pixels wide a window is, as far as the system tells. */
export async function windowWidth(sourceId) {
  if (process.platform !== 'win32') return
  try {
    const { default: koffi } = await import('koffi')
    return (windowsSystem ??= systems.win32(koffi)).width(BigInt(sourceId.split(':')[1]))
  } catch (error) {
    console.warn('Dulo cannot see how large a window is:', error.message)
  }
}

/**
 * Tells { at, clicked, typed, keys } whenever there is something new. `at` is where the pointer is on the recorded screen or
 * window, { x, y } from 0 to 1, or undefined. `display()` is that screen, which can change its size meanwhile. `busy(point)`
 * says when a click is for Dulo itself. With `shows(keys)` it also tells the shortcuts for which that is true, as `keys`.
 * Returns a function that ends it.
 */
export async function watchPointer({ sourceId, display, busy, shows, tell }) {
  let system
  try {
    const { default: koffi } = await import('koffi')
    system = systems[process.platform]?.(koffi)
  } catch (error) {
    console.warn('Dulo cannot see clicks:', error.message) // the zoom still works by hand
  }
  const [kind, id] = sourceId.split(':')
  const ofScreen = ({ x, y }) => {
    const { bounds } = display()
    return { x: (x - bounds.x) / bounds.width, y: (y - bounds.y) / bounds.height }
  }
  let before = {}
  let resting

  const timer = setInterval(() => {
    const point = screen.getCursorScreenPoint()
    const place = kind === 'screen' ? ofScreen(point) : system?.find?.(BigInt(id))
    const at = place && place.x >= 0 && place.x <= 1 && place.y >= 0 && place.y <= 1 ? place : undefined
    const moved = point.x !== resting?.x || point.y !== resting?.y
    resting = point
    const clicked = Boolean(system?.clicked()) && Boolean(at) && !busy(point)
    const typed = Boolean(system?.typed()) && !moved && !clicked
    const pressed = shows ? system?.pressed?.() : undefined
    const keys = pressed && shows(pressed) ? pressed : undefined
    if (!clicked && !typed && !keys && at?.x === before?.x && at?.y === before?.y) return
    before = at
    tell({ at, clicked, typed, ...(keys && { keys }) })
  }, EVERY)
  return () => clearInterval(timer)
}
