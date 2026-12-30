// Speaker notes, and the shortcuts somebody presses in the video. The keyboard is a pretended one: nothing that the person at this
// computer presses is ever asked for here.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { begin, button, child, finish, launch, locked, look, near, openTarget, until, videoIn, windowOf } from './fake-camera.js'
import { NOTES_LENGTH, SETTINGS } from '../src/settings.js'

const QUIET = { face: false, mic: false, sound: false, countdown: 0 }
const WINDOW = { ...QUIET, kind: 'window' }
const WORDS = Array.from({ length: 60 }, (_, i) => `This is sentence ${i + 1} of what I want to say.`).join('\n')
const onWindows = { skip: process.platform !== 'win32' && 'only Windows can do that' }

const stored = async (data) => JSON.parse(await readFile(path.join(data, 'settings.json'), 'utf8'))
const row = (panel, key) => panel.locator(`[data-in="record"] [data-key="${key}"]`)
const tab = (panel, name) => panel.getByRole('tab', { name, exact: true }).click()

describe('speaker notes', { concurrency: Number(process.env.DULO_TESTS) || 3, timeout: 600_000 }, () => {
  const scrolled = (notes) => notes.locator('.text').evaluate((text) => text.scrollTop)
  const gone = (app) => until(async () => !(await windowOf(app, 'Notes')), 'the notes are gone')

  test('are written beside the preview and kept', async (t) => {
    const { panel, data } = await launch(t, QUIET)
    await tab(panel, 'Recording')
    await row(panel, 'notes').locator('textarea').fill('First line\nSecond line')
    await row(panel, 'showNotes').locator('input').click()
    await until(async () => (await stored(data)).showNotes, 'the settings are stored')
    assert.equal((await stored(data)).notes, 'First line\nSecond line')
    assert.ok(SETTINGS.notes.fits('a'.repeat(NOTES_LENGTH)) && !SETTINGS.notes.fits('a'.repeat(NOTES_LENGTH + 1)) && !SETTINGS.notes.fits(1))
    await panel.getByRole('button', { name: 'Back to the first values' }).last().click()
    assert.equal(await row(panel, 'notes').locator('textarea').inputValue(), 'First line\nSecond line', 'the button for the first values took the words')
  })

  test('scroll by themselves on top of all windows, stand still in a pause, and never get the keyboard', async (t) => {
    const { app, panel } = await launch(t, { ...WINDOW, notes: WORDS, showNotes: true, notesSpeed: 240 })
    await openTarget(app, panel)
    const bar = await begin(app, panel)
    const notes = await child(panel, 'notes')
    await until(async () => (await scrolled(notes)) > 5, 'the notes scroll')
    const window = await windowOf(app, 'Notes')
    assert.ok(window.visible && !window.focusable)
    const [onTop, hasKeyboard] = await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find((window) => window.getTitle() === 'Notes')
      return [window.isAlwaysOnTop(), window.isFocused()]
    })
    assert.deepEqual([onTop, hasKeyboard], [true, false])

    await bar.locator('#pause').click()
    await wait(300)
    const before = await scrolled(notes)
    await wait(700)
    assert.equal(await scrolled(notes), before, 'they go on in a pause')
    await bar.locator('#pause').click()
    await until(async () => (await scrolled(notes)) > before + 5, 'they go on after the pause')

    await notes.getByRole('button', { name: 'Stop the scrolling' }).click()
    await wait(100)
    const held = await scrolled(notes)
    await wait(500)
    assert.equal(await scrolled(notes), held, 'they go on although they were stopped')
    await notes.locator('.text').hover()
    await notes.mouse.wheel(0, 200)
    await until(async () => (await scrolled(notes)) > held + 150, 'the wheel scrolls')
    await finish(panel)
    await gone(app)
  })

  test('with speed 0 only the wheel moves them', async (t) => {
    const { app, panel } = await launch(t, { ...WINDOW, notes: WORDS, showNotes: true, notesSpeed: 0 })
    await openTarget(app, panel)
    await begin(app, panel)
    const notes = await child(panel, 'notes')
    await notes.locator('.text').waitFor()
    await wait(1500)
    assert.equal(await scrolled(notes), 0)
    await notes.locator('.text').hover()
    await notes.mouse.wheel(0, 200)
    await until(async () => (await scrolled(notes)) > 150, 'the wheel scrolls')
    await finish(panel)
  })

  test('are moved, made larger, hidden and shown, and are there again after a restart', async (t) => {
    const options = { ...WINDOW, notes: WORDS }
    const first = await launch(t, options)
    await openTarget(first.app, first.panel)
    const bar = await begin(first.app, first.panel)
    assert.equal(await windowOf(first.app, 'Notes'), undefined, 'they are there without being asked for')
    await button(bar, 'Show my notes').click()
    const notes = await child(first.panel, 'notes')
    await notes.locator('header').waitFor()
    const at = async (app) => (await windowOf(app, 'Notes')).bounds
    const start = await at(first.app)
    const drag = async (x, y, right, down) => {
      await notes.mouse.move(x, y)
      await notes.mouse.down()
      await notes.mouse.move(x + right, y + down)
      await notes.mouse.up()
    }
    await drag(120, 15, 70, 90)
    await until(async () => (await at(first.app)).y > start.y + 50, 'the window has moved')
    const moved = await at(first.app)
    near(moved.x, start.x + 70, 3)
    near(moved.y, start.y + 90, 3)
    near(moved.width, start.width, 2)
    const inside = await notes.evaluate(() => [innerWidth, innerHeight])
    await drag(inside[0] - 6, inside[1] - 6, 60, 50)
    await until(async () => (await at(first.app)).width > start.width + 40, 'the window is larger')
    const larger = await at(first.app)
    near(larger.x, moved.x, 2)
    near(larger.width, start.width + 60, 3)
    near(larger.height, start.height + 50, 3)
    await button(bar, 'Hide my notes').click()
    await gone(first.app)
    await until(async () => (await stored(first.data)).notesAt?.width > 600, 'the place is stored')
    await finish(first.panel)
    const over = once(first.app, 'close')
    await first.app.evaluate(({ app }) => app.exit()).catch(() => {})
    await over

    const second = await launch(t, { data: first.data, reuse: true })
    await openTarget(second.app, second.panel)
    await button(await begin(second.app, second.panel), 'Show my notes').click()
    await child(second.panel, 'notes')
    const again = await at(second.app)
    for (const side of ['x', 'y', 'width', 'height']) near(again[side], larger[side], 2)
    await finish(second.panel)
  })

  test('are not in a video of the whole screen', onWindows, async (t) => {
    const { app, panel, folder } = await launch(t, { ...QUIET, notes: 'Only for me', showNotes: true, notesSpeed: 0 })
    if (await locked(t, app)) return
    await begin(app, panel)
    const notes = await child(panel, 'notes')
    await notes.locator('header').waitFor()
    // Both windows are pink. The second one is not protected: it shows that the video would have them.
    const { control, scale } = await app.evaluate(async ({ BrowserWindow, screen }) => {
      const mine = BrowserWindow.getAllWindows().find((window) => window.getTitle() === 'Notes')
      if (!mine.isContentProtected()) throw new Error('not protected')
      const { x, y, height } = mine.getBounds()
      const window = new BrowserWindow({ x, y: y + height + 40, width: 200, height: 200, frame: false, show: false, focusable: false, roundedCorners: false, alwaysOnTop: true })
      await window.loadURL('data:text/html,<body style="background:%23e93d9a">')
      window.setAlwaysOnTop(true, 'screen-saver')
      window.showInactive()
      return { control: window.getBounds(), scale: screen.getPrimaryDisplay().scaleFactor }
    })
    await notes.evaluate(() => document.querySelectorAll('main, main *').forEach((one) => (one.style.background = one.style.color = '#e93d9a')))
    const { bounds } = await windowOf(app, 'Notes')
    await wait(2000)
    await finish(panel)
    const file = await videoIn(folder)
    const middle = ({ x, y, width, height }) => ({ x: (x + width / 2) * scale, y: (y + height / 2) * scale, r: 80 * scale })
    const [there] = await look(panel, file, { times: [-0.4], colour: 'pink', circle: middle(control) })
    assert.ok(there.n > 10_000 * scale, `the other window is not in the video either: ${there.n}`)
    const seen = await look(panel, file, { step: 0.5, colour: 'pink', circle: middle(bounds) })
    assert.ok(seen.length > 2 && seen.every(({ n }) => n < 50), `the notes are in the video: ${seen.map(({ n }) => n)}`)
  })

  test('are only offered where they stay out of the video, and Dulo says why', async (t) => {
    const { app, panel } = await launch(t, { ...QUIET, as: 'mac', notes: WORDS, showNotes: true })
    await tab(panel, 'Recording')
    const why = panel.locator('[data-in="record"]').getByText('On this computer they would be in a video of the screen.')
    assert.ok(await why.isVisible())
    const bar = await begin(app, panel)
    assert.ok(await bar.locator('#notes').isHidden())
    assert.equal(await windowOf(app, 'Notes'), undefined)
    // Main.js does not open it either, whoever asks.
    assert.equal(await panel.evaluate(() => window.open('about:blank', 'notes')), null)
    await app.evaluate(() => fake.trays[0].items[0].click())
    await panel.locator('[data-in="video"]:not([hidden])').waitFor({ timeout: 60_000 })
    await panel.getByRole('button', { name: 'Record' }).first().click()
    await openTarget(app, panel)
    assert.ok(await why.isHidden())
    await begin(app, panel)
    await child(panel, 'notes')
    await finish(panel)
  })
})

// Windows with a keyboard of its own: fake.down has the keys that are held. With AltGr, Q writes something on it, as on a German one.
const KEYBOARD = `
fake.down = new Set()
fake.asked = new Set()
fake.shown = []
fake.numlock = 1
const windows = {
  GetAsyncKeyState: (key) => (fake.asked.add(key), fake.down.has(key) ? -32768 : 0),
  GetKeyState: () => fake.numlock,
  GetKeyboardLayoutList: () => 1,
  MapVirtualKeyW: () => 220,
  ToUnicodeEx: (key, _scan, state) => Number(key === 81 && state[17] > 0 && state[18] > 0),
  DwmGetWindowAttribute: () => 1
}
globalThis.fakeKoffi = { load: () => ({ func: (words) => windows[/(\\w+)\\(/.exec(words)[1]] ?? (() => 0) }) }
require('node:module').registerHooks({
  resolve: (name, context, next) => (name === 'koffi' ? { url: 'fake:koffi', shortCircuit: true } : next(name, context)),
  load: (url, context, next) => (url === 'fake:koffi' ? { format: 'module', shortCircuit: true, source: 'export default globalThis.fakeKoffi' } : next(url, context))
})
fake.news.push = ({ keys }) => {
  if (!keys) return
  fake.shown.push(keys.join('+'))
  fake.when = Date.now()
  fake.point({ keys })
}
`
const [SHIFT, CONTROL, ALT, WINDOWS, LEFT_CONTROL, ALT_GR] = [16, 17, 18, 91, 162, 165]
const code = (letter) => letter.charCodeAt(0)

describe('pressed shortcuts', { ...onWindows, concurrency: Number(process.env.DULO_TESTS) || 3, timeout: 600_000 }, () => {
  /** Presses keys one after another, as a person does, and lets go of all. */
  async function type(app, ...keys) {
    for (const key of keys) {
      await app.evaluate((_electron, key) => void fake.down.add(key), key)
      await wait(60)
    }
    await app.evaluate(() => fake.down.clear())
    await wait(60)
  }
  const shown = (app) => app.evaluate(() => fake.shown.splice(0))

  async function onWhite(t, settings) {
    const dulo = await launch(t, { ...WINDOW, showKeys: true, stubsExtra: KEYBOARD, ...settings })
    await openTarget(dulo.app, dulo.panel, { body: '<body style="background:white">' })
    return { ...dulo, bar: await begin(dulo.app, dulo.panel) }
  }
  // Everything that is not white: the signs and their shadows.
  const signs = async (panel, folder) => (await look(panel, await videoIn(folder), { step: 0.1, colour: 'blades' })).map((one) => ({ ...one, there: one.n > 60 }))

  test('are in the video for a moment, at the bottom in the middle', async (t) => {
    const { app, panel, folder, bar } = await onWhite(t)
    await wait(1500)
    // When Dulo is busy for longer than 60 ms between two looks, it does not know the order of the keys and shows nothing.
    let names = []
    for (let tries = 0; tries < 3 && !names.length; tries++) {
      await type(app, CONTROL, code('C'))
      names = await shown(app)
    }
    assert.deepEqual(names, ['Control+C'])
    await wait(3000)
    const pressed = await app.evaluate(() => fake.when)
    const stopped = await bar.locator('#stop').evaluate((button) => (button.click(), Date.now()))
    await panel.locator('[data-in="video"]:not([hidden])').waitFor({ timeout: 60_000 })
    const pictures = await signs(panel, folder)
    const seen = pictures.filter(({ there }) => there)
    assert.ok(seen.length, 'no sign')
    near(seen[0].time, pictures.at(-1).time + 0.1 - (stopped - pressed) / 1000, 0.5)
    const lasted = seen.at(-1).time - seen[0].time
    assert.ok(lasted > 1.2 && lasted < 2, `the sign was there for ${lasted} s`)
    const [width, height] = await panel.locator('[data-in="video"] video').first().evaluate((video) => [video.videoWidth, video.videoHeight])
    const short = Math.min(width, height)
    const best = seen[Math.floor(seen.length / 2)]
    near(best.x, width / 2, 6)
    near(best.y, height - (0.075 + 0.056 / 2) * short, 6)
    assert.ok(best.high < 0.12 * short && best.wide < 0.4 * width, `too large: ${best.wide} × ${best.high}`)
  })

  test('are never shown for what somebody types, nor for the keys of Dulo', async (t) => {
    const { app, panel, folder } = await onWhite(t)
    await wait(500)
    await type(app, code('A'))
    await type(app, SHIFT, code('A'))
    await type(app, 13)
    // No Ctrl, Alt or Windows key: then Dulo has not even looked at the letters.
    assert.deepEqual(await app.evaluate(() => [...fake.asked].filter((key) => key > 2).sort((a, b) => a - b)), [17, 18, 91, 92])
    await type(app, LEFT_CONTROL, CONTROL, ALT_GR, ALT, code('Q'))
    await type(app, LEFT_CONTROL, CONTROL, ALT_GR, ALT, code('S'))
    await type(app, CONTROL, ALT, code('Q'))
    await type(app, code('A'), CONTROL) // the letter is still held
    await type(app, ALT, 96, 50 + 48) // é is Alt and 0233 on the number pad
    await app.evaluate(() => (fake.numlock = 0))
    await type(app, ALT, 45)
    await app.evaluate(() => (fake.numlock = 1))
    await type(app, ALT, SHIFT, code('P'))
    await type(app, SHIFT, ALT, code('Z'))
    await wait(500)
    assert.deepEqual(await shown(app), [])
    await finish(panel)
    assert.ok((await signs(panel, folder)).every(({ there }) => !there), 'there is something in the video')
  })

  test('have their names, one after another', async (t) => {
    const { app, panel } = await onWhite(t)
    await type(app, ALT, 9)
    await type(app, WINDOWS, SHIFT, code('S'))
    await type(app, CONTROL, ALT, code('S')) // writes nothing on this keyboard
    await type(app, CONTROL, 220) // a key with another sign on each keyboard
    await type(app, CONTROL, 116)
    await type(app, ALT, 37)
    assert.deepEqual(await shown(app), ['Alt+Tab', 'Super+Shift+S', 'Control+Alt+S', 'Control+Ü', 'Control+F5', 'Alt+Left'])
    await app.evaluate(() => fake.down.add(17))
    for (const key of ['X', 'V']) {
      await wait(60)
      await app.evaluate((_electron, key) => void fake.down.add(key), code(key))
      await wait(60)
      await app.evaluate((_electron, key) => void fake.down.delete(key), code(key))
    }
    assert.deepEqual(await shown(app), ['Control+X', 'Control+V'])
    await finish(panel)
  })

  test('are not asked for while the setting is off, which it is at first', async (t) => {
    assert.equal(SETTINGS.showKeys.first, false)
    const { app, panel } = await onWhite(t, { showKeys: false })
    await type(app, CONTROL, code('C'))
    assert.deepEqual(await shown(app), [])
    assert.deepEqual(await app.evaluate(() => [...fake.asked].filter((key) => key > 2)), [])
    await finish(panel)
  })

  test('show a sample in the preview when they are switched on, and not on a Mac', async (t) => {
    const { app, panel } = await launch(t, { ...WINDOW, zoom: false })
    await openTarget(app, panel, { body: '<body style="background:white">' })
    const dark = () => panel.locator('.stage canvas').evaluate((canvas) => {
      const { width, height } = canvas
      const { data } = canvas.getContext('2d').getImageData(width * 0.3, height * 0.8, width * 0.4, height * 0.15)
      return data.filter((value, i) => i % 4 === 0 && value < 60).length
    })
    await tab(panel, 'Zoom')
    const white = () => panel.locator('.stage canvas').evaluate((canvas) => canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[0] > 240)
    await until(white, 'the window is in the preview')
    assert.equal(await dark(), 0)
    await row(panel, 'showKeys').locator('input').click()
    await until(async () => (await dark()) > 100, 'the sample is there', 2)
    await until(async () => (await dark()) === 0, 'the sample is gone', 4)
    const other = await launch(t, { ...WINDOW, as: 'mac' })
    await tab(other.panel, 'Zoom')
    await row(other.panel, 'clicks').waitFor()
    assert.equal(await row(other.panel, 'showKeys').count(), 0)
  })

  test('the real Windows answers what is asked', async (t) => {
    // Without the pretended keyboard. What the person here presses goes nowhere: see STUBS in fake-camera.js.
    const { app, panel } = await launch(t, { ...WINDOW, showKeys: true })
    let said = ''
    app.process().stderr.on('data', (data) => (said += data))
    await openTarget(app, panel)
    await begin(app, panel)
    await wait(1000)
    await finish(panel)
    assert.doesNotMatch(said, /cannot see clicks|Error/)
  })
})
