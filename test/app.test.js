// Drives the real app: the first start, drawing, the keys, the countdown, throwing away, the floating bar, your videos,
// the links, and what is different on a Mac. Google is a pretend one on this computer.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { describe, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { FilePathSource, Input, MP4 } from 'mediabunny'
import { FOLDER, fakeGoogle } from './fake-google.js'
import { faceBox, placeOf } from '../src/painter.js'
import { firsts } from '../src/settings.js'
import {
  begin, button, child, countdownOf, finish, flip, folderFor, keys, launch as launchWith, locked, movingFace, near, note, openTarget, press, root,
  saved, says, started, titles, until, videoIn, look as pictures, windowOf as look
} from './fake-camera.js'

const HOUR = 3600
const MAIN = 'Dulo'
const BAR = 'Dulo bar'
const FACE = 'Your face'
const several = { concurrency: Number(process.env.DULO_TESTS) || 3, timeout: 600_000 }

async function start(t, options) {
  const dulo = await launchWith(t, options)
  dulo.panel.context().setDefaultTimeout(15_000)
  const { stderr } = dulo.app.process()
  const quit = new Promise((done) => stderr.on('data', (text) => String(text).includes('Dulo has quit') && done(true)))
  const pid = await dulo.app.evaluate(({ app }) => (app.on('quit', () => console.error('Dulo has quit')), process.pid))
  quits.set(dulo.app, { quit, pid, data: dulo.data })
  return dulo
}

// After an app has quit, Windows can keep its process for half a minute, also that of an empty one. Nobody has to wait for that here.
const quits = new WeakMap()
async function hasQuit(app, seconds = 20) {
  const { quit, pid, data } = quits.get(app)
  assert.ok(await Promise.race([quit, wait(seconds * 1000)]), 'Dulo does not quit')
  const gone = app.waitForEvent('close').catch(() => {}) // it may be gone by now
  // Chromium writes Local State (the key for safeStorage) right after 'quit', before its process lingers on Windows.
  const flushed = async () => {
    const state = path.join(data, 'Local State')
    for (const end = Date.now() + 3000; Date.now() < end; await wait(50)) {
      try {
        if (JSON.parse(await readFile(state, 'utf8')).os_crypt) return
      } catch {}
    }
  }
  await Promise.race([gone, existsSync(path.join(data, 'google-login')) ? flushed() : wait(200)])
  try {
    process.kill(pid)
  } catch {}
  await Promise.race([gone, wait(5000)]) // A0: what is left of it may linger, but Dulo itself has quit
}

// Most of these tests need neither a face nor sound.
const launch = (t, options) => start(t, { face: false, mic: false, sound: false, ...options })

// With DULO_AS=mac, Dulo does on Windows what it does on a Mac: a menu next to the clock can hide the bar while the whole screen is
// recorded, see 'on a Mac' at the end. Where the windows are is tried in windows.test.js.
const mac = process.platform === 'darwin' || process.env.DULO_AS === 'mac'
// The system draws the buttons of the window, so no test can press them.
const main = (app, does) =>
  app.evaluate(({ BrowserWindow }, does) => void BrowserWindow.getAllWindows().find((window) => window.getTitle() === 'Dulo')[does](), does)

async function close(app) {
  await main(app, 'close').catch(() => {}) // Dulo may be gone before it can answer
  await hasQuit(app)
}

/** Starts Dulo again with nothing but what it has stored itself. */
const launchAgain = (t, data, options) => start(t, { data, reuse: true, ...options })

async function googleFor(t) {
  const google = await fakeGoogle()
  t.after(() => {
    google.close()
    assert.deepEqual(google.wrong, [])
  })
  return google
}

const go = (panel, page) => panel.getByRole('navigation', { name: 'Pages' }).getByRole('button', { name: page, exact: true }).click()
const recordButton = (panel) => panel.locator('[data-in="record"] .record')
const canRecord = (panel) => until(() => recordButton(panel).isEnabled(), 'the screens are listed')
const settingsOf = (panel) => panel.evaluate(async () => (await dulo.init()).settings)
/** Answers a question that the page asks. */
const answer = (panel, name) => panel.getByRole('dialog').getByRole('button', { name, exact: true }).click()

const timeOf = (bar) => bar.locator('#time').textContent()
const isRunning = (bar, since) => until(async () => (await timeOf(bar)) !== since, 'the clock goes on')
// Gives the time it stands at. The clock is drawn ten times a second, so its last change can come after the pause.
async function standsStill(bar, why) {
  await wait(200)
  const time = await timeOf(bar)
  await wait(1500)
  assert.equal(await timeOf(bar), time, why)
  return time
}
const isOn = (bar, name, on) => until(async () => (await button(bar, name).getAttribute('aria-pressed')) === String(on), `"${name}" is ${on ? 'on' : 'off'}`)
const barBounds = async (app) => (await look(app, BAR)).bounds
const isSeen = async (app, title = MAIN) => Boolean((await look(app, title))?.visible)
const mainShows = (app) => until(() => isSeen(app), 'the main window shows')
const isMinimized = (app) => until(async () => (await look(app, MAIN)).minimized, 'the main window is minimised')

async function recordOne(app, panel) {
  await go(panel, 'Record')
  await begin(app, panel)
  await wait(1000)
  await finish(panel)
}

const IDLE = ['Alt+Shift+V']
// Without a face and a microphone. In one window, only Windows tells Dulo where to zoom.
const IN_WINDOW = ['Alt+Shift+P', 'Alt+Shift+V', ...(mac ? [] : ['Alt+Shift+Z'])]
const RECORDING = ['Alt+Shift+D', 'Alt+Shift+P', 'Alt+Shift+V', 'Alt+Shift+Z']
const DRAWING = [...RECORDING, 'CommandOrControl+Z', 'Escape']

async function paperOf(app) {
  const find = () => app.windows().find((page) => page.url().endsWith('draw.html'))
  await until(find, 'the drawing page is there')
  return find()
}

async function stroke(paper, ...points) {
  await paper.mouse.move(...points[0])
  await paper.mouse.down()
  for (const point of points.slice(1)) await paper.mouse.move(...point, { steps: 4 })
  await paper.mouse.up()
}

// [red, green, blue, alpha] at a spot of the finished drawing
const inkAt = (paper, x, y) =>
  paper.evaluate(([x, y]) => [...document.getElementById('ink').getContext('2d').getImageData(x * devicePixelRatio, y * devicePixelRatio, 1, 1).data], [x, y])
const isEmpty = (paper) =>
  paper.evaluate(() => {
    const ink = document.getElementById('ink')
    return new Uint32Array(ink.getContext('2d').getImageData(0, 0, ink.width, ink.height).data.buffer).every((pixel) => !pixel)
  })

test('the first start asks for Google, camera and microphone, shows the home guide, and goes on where it was after a restart', { timeout: 600_000 }, async (t) => {
  const google = await googleFor(t)
  const { app, panel, data, folder } = await start(t, { google, welcome: undefined, face: undefined, mic: undefined })
  const switchOf = (panel, name) => panel.locator('[data-in="hello"]').getByRole('switch', { name, exact: true })
  const headline = (panel, name) => panel.getByRole('heading', { name, exact: true }).waitFor()
  const guideSteps = [
    'What to record',
    'Camera, mic & computer sound',
    'Looks, zoom & speaker notes',
    'Countdown & Record',
    'Floating bar',
    'Videos & temporary links'
  ]
  await headline(panel, 'Dulo records your screen, your face and your voice.')
  await button(panel, 'Sign in with Google').waitFor()
  await press(app, 'Alt+Shift+V') // nobody has seen yet what would be recorded
  await wait(300)
  assert.equal(await look(app, BAR), undefined)
  await button(panel, 'Not now').click()
  await headline(panel, 'This is how you look and sound.')
  for (const name of ['Camera', 'Microphone']) {
    assert.equal(await switchOf(panel, name).isChecked(), false, `${name} is on before anybody asked`)
    await switchOf(panel, name).click()
    await until(() => switchOf(panel, name).isChecked(), `${name} is on`)
  }
  await panel.getByText('Switch the camera on to see yourself').waitFor({ state: 'hidden' })
  await panel.evaluate(() => dulo.save({})) // what was changed is stored a moment later
  await wait(200)
  await close(app)

  const half = await launchAgain(t, data, { google })
  await headline(half.panel, 'This is how you look and sound.')
  for (const name of ['Camera', 'Microphone']) assert.ok(await switchOf(half.panel, name).isChecked(), `${name} is off again`)
  await button(half.panel, 'Start').click()
  await half.panel.locator('#tour').getByText('1 of 6', { exact: true }).waitFor()
  await half.panel.locator('#tour').getByRole('heading', { name: guideSteps[0], exact: true }).waitFor()
  await half.panel.locator('#tour-next').click()
  await half.panel.locator('#tour').getByRole('heading', { name: guideSteps[1], exact: true }).waitFor()
  await half.panel.evaluate(() => dulo.save({}))
  await wait(200)
  await close(half.app)

  const tourHalf = await launchAgain(t, data, { google })
  await recordButton(tourHalf.panel).waitFor()
  assert.equal((await settingsOf(tourHalf.panel)).welcome, 'tour')
  for (const title of guideSteps) {
    await tourHalf.panel.locator('#tour').getByRole('heading', { name: title, exact: true }).waitFor()
    await tourHalf.panel.locator('#tour-next').click()
  }
  await tourHalf.panel.locator('#tour').waitFor({ state: 'hidden' })
  await until(async () => (await settingsOf(tourHalf.panel)).welcome === 'done', 'the guide is over')
  assert.deepEqual(await readdir(folder).catch(() => []), [])
  await wait(200)
  await close(tourHalf.app)

  const next = await launchAgain(t, data, { google })
  await recordButton(next.panel).waitFor()
  assert.equal(await next.panel.locator('#tour').isVisible(), false)
  assert.equal(await button(next.panel, 'Not now').isVisible(), false)

  // "Show it again" changes nothing, unless the person does.
  const before = await settingsOf(next.panel)
  const again = async () => {
    await go(next.panel, 'Settings')
    await button(next.panel, 'Show it again').click()
    await headline(next.panel, 'Dulo records your screen, your face and your voice.')
  }
  await again()
  await button(next.panel, 'Not now').click()
  await button(next.panel, 'Start').click()
  await recordButton(next.panel).waitFor()
  assert.equal(await next.panel.locator('#tour').isVisible(), false)
  assert.deepEqual(await settingsOf(next.panel), before)
  assert.deepEqual(await next.app.evaluate(() => fake.opened), [], 'the browser opened by itself')

  // The Guide button opens the home spotlight guide without altering settings.
  await button(next.panel, 'Guide').click()
  await next.panel.locator('#tour').getByText('1 of 6', { exact: true }).waitFor()
  await next.panel.locator('#tour-close').click()
  await next.panel.locator('#tour').waitFor({ state: 'hidden' })
  assert.deepEqual(await settingsOf(next.panel), before)

  await again()
  await button(next.panel, 'Sign in with Google').click()
  await headline(next.panel, 'This is how you look and sound.') // the sign-in worked, so it goes on by itself
  assert.equal((await next.app.evaluate(() => fake.opened)).length, 1)
  await button(next.panel, 'Start').click()
  await next.panel.getByRole('button', { name: `Your account, ${google.who}` }).waitFor()
})

test('the first start on a Mac also asks for the screen, and is over after the restart that a Mac wants', { timeout: 600_000 }, async (t) => {
  const where = (screen) => `
electron.systemPreferences.getMediaAccessStatus = (kind) => (kind === 'screen' ? '${screen}' : 'granted')
app.relaunch = () => {}
`
  const fresh = { welcome: undefined, face: undefined, mic: undefined }
  const { app, panel, data } = await start(t, { as: 'mac', stubsExtra: where('denied'), ...fresh })
  await button(panel, 'Continue').or(button(panel, 'Not now')).click() // there is nothing to sign in to without a registration
  await panel.getByRole('heading', { name: 'This is how you look and sound.' }).waitFor()
  await button(panel, 'Continue').click()
  await panel.getByRole('heading', { name: 'Allow Dulo to record your screen.' }).waitFor()
  await button(panel, 'Open System Settings').click()
  await until(() => app.evaluate(() => fake.opened.some((address) => /privacy/i.test(address))), 'the settings of the system open')
  await wait(200)
  await button(panel, 'Restart Dulo').click()
  await hasQuit(app)

  const next = await launchAgain(t, data, { as: 'mac', stubsExtra: where('granted') })
  await recordButton(next.panel).waitFor()
  await next.panel.locator('#tour').waitFor({ state: 'visible' })
  await next.panel.getByRole('button', { name: 'Close guide', exact: true }).click()
  await next.panel.locator('#tour').waitFor({ state: 'hidden' })
  await until(async () => (await settingsOf(next.panel)).welcome === 'done', 'the first start is over')
})

describe('drawing', several, () => {
  test('draws with the chosen tool and colour, undoes, and clears up', async (t) => {
    const { app, panel } = await launch(t)
    const bar = await begin(app, panel)
    const small = await barBounds(app)

    await button(bar, 'Draw on the screen').click()
    await bar.getByTitle('Marker').waitFor()
    await until(async () => (await look(app, 'draw.html'))?.visible, 'the drawing window shows')
    await until(async () => (await barBounds(app)).height > small.height + 30, 'the bar has room for the tools')
    const grown = await barBounds(app)
    near(grown.y + grown.height, small.y + small.height)
    const window = await look(app, 'draw.html')
    assert.deepEqual(window.bounds, window.screen)
    assert.equal(window.focusable, false)

    const paper = await paperOf(app)
    await stroke(paper, [200, 500], [400, 500])
    assert.deepEqual(await inkAt(paper, 300, 500), [0xe9, 0x3d, 0x9a, 255])

    await bar.getByTitle('Marker').click()
    await bar.getByTitle('Blue').click()
    await stroke(paper, [200, 600], [400, 600])
    const [red, green, blue, alpha] = await inkAt(paper, 300, 600)
    assert.ok(blue > 200 && red < 80 && green > 90 && green < 150, `not blue: ${[red, green, blue]}`)
    near(alpha, 102, 2) // a marker lets through what is under it

    await button(bar, 'Undo').click()
    await until(async () => (await inkAt(paper, 300, 600))[3] === 0, 'the marker is undone')
    assert.equal((await inkAt(paper, 300, 500))[3], 255)
    await stroke(paper, [200, 600], [400, 600])
    await button(bar, 'Clear').click()
    await until(() => isEmpty(paper), 'both lines are gone')

    await stroke(paper, [200, 500], [400, 500])
    await button(bar, 'Draw on the screen').click()
    await bar.getByTitle('Marker').waitFor({ state: 'hidden' })
    await until(() => isEmpty(paper), 'the drawing is gone')
    await until(async () => !(await look(app, 'draw.html')).visible, 'the drawing window hides')
    await until(async () => Math.abs((await barBounds(app)).height - small.height) <= 1, 'the bar is small again')

    await finish(panel)
    assert.equal(await look(app, 'draw.html'), undefined)
  })

  test('leaves the bar where it was, however often it is switched', async (t) => {
    const { app, panel } = await launch(t)
    await begin(app, panel)
    const before = await barBounds(app)
    for (let i = 0; i < 10; i++) await press(app, 'Alt+Shift+D')
    await until(async () => Math.abs((await barBounds(app)).height - before.height) <= 1, 'the bar is small again')
    const after = await barBounds(app)
    near(after.y + after.height, before.y + before.height)
    near(after.x + after.width / 2, before.x + before.width / 2)
  })

  test('does not keep Dulo from saving when it quits', async (t) => {
    const { app, panel, folder } = await launch(t)
    await panel.evaluate(() => {
      const { flush } = VideoEncoder.prototype
      VideoEncoder.prototype.flush = function () { // a slow computer
        return new Promise((resolve) => setTimeout(resolve, 500)).then(() => flush.call(this))
      }
    })
    await begin(app, panel)
    await press(app, 'Alt+Shift+D')
    await wait(500)
    app.evaluate(({ app }) => {
      fake.keys['Alt+Shift+D']()
      app.quit()
    }).catch(() => {})
    await hasQuit(app)
    assert.match((await readdir(folder)).join(), /^Dulo [\d-]+ [\d.]+\.mp4$/)
  })

  test('is in the video', async (t) => {
    const { app, panel, folder } = await launch(t)
    if (await locked(t, app)) return
    const bar = await begin(app, panel)
    await wait(1000)
    await button(bar, 'Draw on the screen').click()
    await until(async () => (await look(app, 'draw.html'))?.visible, 'the drawing window shows')
    const paper = await paperOf(app)
    const lines = Array.from({ length: 31 }, (_, i) => [i % 2 ? 500 : 400, 240 + i * 2])
    await stroke(paper, ...lines) // up and down, so that it fills a patch
    assert.deepEqual(await inkAt(paper, 450, 270), [0xe9, 0x3d, 0x9a, 255])
    const [x, y] = await paper.evaluate(() => [450 / innerWidth, 270 / innerHeight])
    await wait(2000)
    await finish(panel)

    const film = panel.getByLabel('Your video', { exact: true })
    await until(() => film.evaluate((video) => video.videoWidth > 0), 'the video is open')
    const size = await film.evaluate((video) => [video.videoWidth, video.videoHeight])
    const circle = { x: x * size[0], y: y * size[1], r: 8 }
    const [first, last] = await pictures(panel, await videoIn(folder), { times: [0.05, -0.5], colour: 'pink', circle })
    assert.ok(last.n > 100, `the drawing is not in the video: ${last.n} points`)
    assert.ok(first.n < 20, 'it was there before it was drawn')
  })

  test('is not offered when one window is recorded', async (t) => {
    const { app, panel } = await launch(t, { kind: 'window' })
    await openTarget(app, panel)
    const bar = await begin(app, panel)
    assert.equal(await button(bar, 'Draw on the screen').isVisible(), false)
    const { height } = await barBounds(app)
    await press(app, 'Alt+Shift+D')
    await wait(300)
    assert.equal(await look(app, 'draw.html'), undefined)
    assert.equal(await bar.getByTitle('Marker').isVisible(), false)
    near((await barBounds(app)).height, height)
    assert.deepEqual(await keys(app), IN_WINDOW)
  })
})

describe('the keys', several, () => {
  test('start, pause, draw, undo and stop, and are taken only while they are needed', async (t) => {
    const { app, panel, folder } = await launch(t)
    assert.deepEqual(await keys(app), IDLE)
    await canRecord(panel)
    await main(app, 'minimize')
    await isMinimized(app)

    await press(app, 'Alt+Shift+V')
    const bar = await started(app, panel)
    await until(() => isSeen(app, BAR), 'the bar shows')
    assert.equal(await isSeen(app), false, 'the main window is in the way')
    assert.deepEqual(await keys(app), RECORDING)

    await press(app, 'Alt+Shift+P')
    await button(bar, 'Resume').waitFor()
    await press(app, 'Alt+Shift+P')
    await button(bar, 'Pause').waitFor()

    await press(app, 'Alt+Shift+D')
    await bar.getByTitle('Marker').waitFor()
    assert.deepEqual(await keys(app), DRAWING)
    const paper = await paperOf(app)
    await stroke(paper, [200, 700], [400, 700])
    assert.equal(await isEmpty(paper), false)
    await press(app, 'CommandOrControl+Z')
    await until(() => isEmpty(paper), 'the stroke is undone')
    await press(app, 'Escape')
    await bar.getByTitle('Marker').waitFor({ state: 'hidden' })
    assert.deepEqual(await keys(app), RECORDING)

    await press(app, 'Alt+Shift+D') // still drawing at the end
    await bar.getByTitle('Marker').waitFor()
    await press(app, 'Alt+Shift+V')
    await saved(panel)
    assert.deepEqual(await keys(app), IDLE)
    assert.equal((await readdir(folder)).length, 1)
  })

  test('mute the microphone, hide the face and show it big when there are a microphone and a face', async (t) => {
    const { app, panel } = await start(t, { sound: false })
    const bar = await begin(app, panel)
    assert.deepEqual(await keys(app), ['Alt+Shift+D', 'Alt+Shift+F', 'Alt+Shift+H', 'Alt+Shift+M', 'Alt+Shift+P', 'Alt+Shift+V', 'Alt+Shift+Z'])
    const faceShows = async () => (await titles(app)).includes(FACE)
    await until(faceShows, 'the round window is there')
    for (const [key, name] of [['M', 'Mute my microphone'], ['F', 'Show my face big'], ['Z', 'Zoom in'], ['H', 'Hide my face']]) {
      await isOn(bar, name, false)
      await press(app, `Alt+Shift+${key}`)
      await isOn(bar, name, true)
      const next = { M: 'Unmute my microphone', H: 'Show my face' }[key]
      if (next) assert.ok((await button(bar, name).getAttribute('title')).startsWith(next), next)
      if (key === 'H') await until(async () => !(await faceShows()), 'the round window goes')
      await press(app, `Alt+Shift+${key}`)
      await isOn(bar, name, false)
    }
    await until(faceShows, 'the round window comes back')
  })

  test('are given back when a recording cannot start', async (t) => {
    const { app, panel, folder } = await launch(t)
    await panel.evaluate(() => {
      navigator.mediaDevices.getDisplayMedia = () => new Promise(() => {}) // so it is when the capture service of Windows has crashed
    })
    await recordButton(panel).click()
    await panel.getByText('Dulo could not record the screen. Try again.').waitFor({ timeout: 30_000 })
    await mainShows(app)
    assert.deepEqual(await keys(app), IDLE)
    assert.equal(await look(app, 'draw.html'), undefined)
    assert.deepEqual(await readdir(folder), [])
  })

  test('do not record a window nobody picked, nor the screen right after "One window" is chosen', async (t) => {
    const { app, panel, folder } = await launch(t)
    await canRecord(panel)
    await panel.getByRole('radio', { name: 'One window' }).check()
    await press(app, 'Alt+Shift+V') // the list of windows is still being made
    await says(panel, 'Choose a window first.')
    await panel.getByRole('heading', { name: 'Which window?' }).waitFor()
    assert.equal(await recordButton(panel).isEnabled(), false)
    await press(app, 'Alt+Shift+V')
    await wait(500)
    assert.equal(await look(app, BAR), undefined)
    assert.deepEqual(await keys(app), IDLE)
    assert.deepEqual(await readdir(folder).catch(() => []), [])
  })

  test('start one recording when pressed twice, without a word about it', async (t) => {
    const { app, panel, folder } = await launch(t, { kind: 'window' })
    await app.evaluate(({ desktopCapturer, ipcMain, screen }) => {
      ipcMain.removeHandler('sources')
      ipcMain.handle('sources', async (_event, kind) => {
        await new Promise((resolve) => setTimeout(resolve, 500)) // a slow computer
        const found = await desktopCapturer.getSources({ types: [kind], thumbnailSize: { width: 0, height: 0 } })
        return found.map(({ id, name, display_id }) => ({ id, name, displayId: display_id || String(screen.getPrimaryDisplay().id) }))
      })
    })
    await panel.evaluate(() => {
      window.told = []
      new MutationObserver(() => told.push(document.querySelector('#note p').textContent)).observe(document.querySelector('#note p'), { childList: true })
    })
    await panel.getByRole('radio', { name: 'Whole screen' }).check()
    await app.evaluate(() => {
      for (let i = 0; i < 2; i++) fake.keys['Alt+Shift+V']() // the list of screens is still being made
    })
    await started(app, panel)
    assert.deepEqual((await panel.evaluate(() => told)).filter(Boolean), [])
    await wait(1000)
    await finish(panel)
    assert.equal((await readdir(folder)).length, 1)
  })

  test('can be other ones, for all that they do, also after a restart', async (t) => {
    const { app, panel, data, folder } = await launch(t)
    const [mine, pause] = ['Control+Shift+F9', 'Control+Shift+F8']
    const taken = (wanted) => until(async () => String(await keys(app)) === String(wanted), `the keys are ${wanted}`)
    const line = (name) => panel.locator(`[data-key="${name}"]`)
    const change = (name) => line(name).locator('.set')
    await go(panel, 'Settings')
    await panel.getByRole('tab', { name: 'Shortcuts' }).click()
    await change('keys').click()
    await line('keys').getByText('Press the new keys').waitFor()
    await taken([]) // so that the old ones can be pressed too
    await panel.keyboard.press('Escape')
    await taken(IDLE)
    await change('keys').click()
    await panel.keyboard.press('Alt+Shift+P')
    await line('keys').getByText('Dulo already uses these keys. Try others.').waitFor() // to pause
    await panel.keyboard.press(mine)
    await line('keys').getByRole('button', { name: /Start and stop: (Ctrl|Control) Shift F9\. Change/ }).waitFor()
    await taken([mine])
    await change('keyPause').click()
    await panel.keyboard.press(pause)
    await line('keyPause').getByRole('button', { name: /Pause and resume: (Ctrl|Control) Shift F8\. Change/ }).waitFor()

    await press(app, mine)
    const bar = await started(app, panel)
    assert.ok(!(await keys(app)).includes('Alt+Shift+P'))
    await press(app, pause)
    await button(bar, 'Resume').waitFor()
    await press(app, pause)
    await button(bar, 'Pause').waitFor()
    await wait(1000)
    await press(app, mine)
    await saved(panel)
    assert.equal((await readdir(folder)).length, 1)
    await close(app)

    const next = await launchAgain(t, data)
    assert.deepEqual(await keys(next.app), [mine])
    await next.panel.locator('[data-in="record"] .keys').getByText('F9').waitFor()
    assert.equal((await settingsOf(next.panel)).keyPause, pause)
  })
})

test('a picked window stays picked while its program is busy, and goes when it is closed', async (t) => {
  const { app, panel } = await launch(t, { kind: 'window' })
  // What Windows answers from now on, one list after the other. The last one is repeated.
  const ids = { Letter: 'window:1:0', Table: 'window:2:0', Photo: 'window:3:0' }
  const answers = async (...lists) => {
    await app.evaluate(({ ipcMain }, lists) => {
      for (const name of ['sources', 'still']) ipcMain.removeHandler(name)
      ipcMain.handle('still', () => {})
      ipcMain.handle('sources', () => (lists.length > 1 ? lists.shift() : lists[0]))
    }, lists.map((list) => list.map((name) => ({ id: ids[name], name }))))
    await panel.evaluate(() => void dispatchEvent(new Event('focus')))
  }
  const tile = (name) => panel.locator('.sources label', { hasText: name })
  await answers(['Letter', 'Table'])
  await tile('Table').click()
  const chosen = panel.getByTitle('Table. Choose another one')
  await chosen.click()
  await answers(['Letter'], ['Letter', 'Table', 'Photo'])
  await tile('Photo').waitFor()
  assert.ok(await panel.getByRole('radio', { name: 'Table' }).isChecked())
  await tile('Table').click()
  await chosen.waitFor()
  assert.ok(await recordButton(panel).isEnabled())
  await answers(['Letter', 'Photo'])
  await panel.getByRole('heading', { name: 'Which window?' }).waitFor()
  assert.equal(await recordButton(panel).isEnabled(), false)
})

describe('the countdown', several, () => {
  const choose = async (panel, now, next) => {
    await button(panel, now).click()
    await panel.getByRole('menuitemradio', { name: next, exact: true }).click()
  }

  test('counts 3, 2, 1 over the recorded screen, and the recording begins after it', async (t) => {
    const { app, panel } = await launch(t)
    await canRecord(panel)
    const clicked = Date.now()
    await recordButton(panel).click()
    await until(() => countdownOf(app), 'the countdown opens')
    const page = countdownOf(app)
    const digits = (async () => {
      for (const digit of ['3', '2', '1']) await page.getByRole('timer').getByText(digit).waitFor()
    })()
    digits.catch(() => {})
    await page.getByRole('button', { name: 'Click to start now · Esc to cancel' }).waitFor()
    await until(async () => (await look(app, 'Countdown'))?.visible, 'the countdown can be seen')
    const { focusable, workArea, bounds } = await look(app, 'Countdown')
    assert.equal(focusable, false)
    near(bounds.width, 240)
    assert.ok(await page.evaluate(() => document.getElementById('now').getBoundingClientRect().bottom <= innerHeight), 'the label is cut off')
    near(bounds.x + bounds.width / 2, workArea.x + workArea.width / 2, 2)
    near(bounds.y + bounds.height / 2, workArea.y + workArea.height / 2, 2)
    const bar = await child(panel)
    await button(bar, 'Cancel').waitFor()
    assert.equal(await timeOf(bar), 'Get ready…')
    assert.deepEqual(await keys(app), [...RECORDING, 'Escape'].sort())

    await digits
    await button(bar, 'Stop').waitFor()
    await isRunning(bar, '0:00')
    assert.ok(Date.now() - clicked >= 2900, 'the clock started before the countdown was over')
    assert.equal(countdownOf(app), undefined)
    assert.deepEqual(await keys(app), RECORDING)
  })

  test('can be 5 or 10 seconds, and is cut short by a click on the disc or on "Click to start now"', async (t) => {
    const { app, panel } = await launch(t)
    // Timed in the page of the panel, so that a slow answer to the test does not count.
    await panel.evaluate(() => dulo.on('counted', () => (window.counted = Date.now())))
    let now = 'Countdown: 3 seconds'
    for (const [seconds, id] of [['5', '#disc'], ['10', '#now']]) {
      await go(panel, 'Record')
      await canRecord(panel)
      await choose(panel, now, `${seconds} seconds`)
      now = `Countdown: ${seconds} seconds`
      await button(panel, now).waitFor()
      await recordButton(panel).click()
      await until(() => countdownOf(app), 'the countdown opens')
      const page = countdownOf(app)
      await page.getByRole('timer').getByText(seconds, { exact: true }).waitFor()
      const clicked = Date.now()
      await page.locator(id).click().catch(() => {}) // the window may be gone before it can answer
      const bar = await child(panel)
      await button(bar, 'Stop').waitFor()
      const took = (await panel.evaluate(() => window.counted)) - clicked
      assert.ok(took < 2000, `${took} ms`)
      assert.equal(countdownOf(app), undefined)
      await finish(panel)
    }
  })

  test('can be switched off', async (t) => {
    const { app, panel } = await launch(t)
    await canRecord(panel)
    await choose(panel, 'Countdown: 3 seconds', 'No countdown')
    await button(panel, 'No countdown').waitFor()
    const opened = []
    app.on('window', (page) => opened.push(page))
    await recordButton(panel).click()
    const bar = await child(panel)
    await button(bar, 'Stop').waitFor()
    await isRunning(bar, '0:00')
    assert.ok(!opened.some((page) => page.url().includes('countdown.html')), 'it counts down')
    assert.deepEqual(await keys(app), RECORDING)
  })

  test('can be cancelled with Esc, "Cancel" or Alt+Shift+V, at once or later, and nothing is left', async (t) => {
    const { app, panel, folder } = await start(t) // with face and sound, which have most to put away
    await canRecord(panel)
    const home = (await look(app, MAIN)).bounds
    // In the main process, the moment the countdown takes its key: that is within its first milliseconds.
    const pressAtOnce = (key) =>
      app.evaluate((_electron, key) => new Promise((resolve) => {
        const look = () => (fake.keys.Escape ? resolve(void fake.keys[key]()) : setTimeout(look, 1))
        look()
      }), key)
    const shown = async () => {
      await until(() => countdownOf(app), 'the countdown opens')
      await countdownOf(app).getByRole('timer').getByText('2').waitFor()
    }
    const ways = {
      'Esc at once': () => pressAtOnce('Escape'),
      'Alt+Shift+V at once': () => pressAtOnce('Alt+Shift+V'),
      'Esc later': () => shown().then(() => press(app, 'Escape')),
      '"Cancel" later': () => shown().then(async () => button(await child(panel), 'Cancel').click()),
      '"Cancel" at once': async () => (await child(panel)).locator('#stop').evaluate((stop) => stop.click())
    }
    for (const [name, cancel] of Object.entries(ways)) {
      await recordButton(panel).click()
      await cancel()
      await until(async () => (await recordButton(panel).isVisible()) && String(await keys(app)) === String(IDLE), `${name}: back to the page Record`)
      await until(async () => String(await titles(app)) === MAIN, `${name}: no other window left`)
      await until(async () => (await readdir(folder)).length === 0, `${name}: no file left`)
      assert.equal(await note(panel), '', name)
      await until(async () => {
        const { visible, bounds } = await look(app, MAIN)
        return visible && Object.keys(home).every((side) => Math.abs(bounds[side] - home[side]) <= 2)
      }, `${name}: the main window is as it was`)
    }
    // Longer than the countdown: nothing comes back by itself.
    await wait(4000)
    assert.deepEqual([await titles(app), await keys(app), await readdir(folder)], [[MAIN], IDLE, []])
    await recordOne(app, panel)
    assert.equal((await readdir(folder)).length, 1)
  })
})

describe('"Throw this away?"', several, () => {
  const throwAway = async (bar) => {
    await button(bar, 'Throw away').click()
    await bar.getByText('Throw this away?').waitFor()
  }

  test('"Keep going" goes on, and leaves a paused recording paused', async (t) => {
    const { app, panel, folder } = await launch(t)
    const bar = await begin(app, panel)
    await button(bar, 'Throw away').dblclick() // the second click lands on what comes up under the mouse
    await bar.getByText('Throw this away?').waitFor()
    const asked = await standsStill(bar, 'it goes on recording while Dulo asks')
    await button(bar, 'Keep going').dblclick() // here too
    await button(bar, 'Pause').waitFor()
    await isRunning(bar, asked)
    await isOn(bar, 'Zoom in', false)

    await button(bar, 'Pause').click()
    await throwAway(bar)
    await bar.keyboard.press('Escape') // the same as "Keep going"
    await button(bar, 'Resume').waitFor()
    const paused = await standsStill(bar, 'the pause is over')
    await button(bar, 'Resume').click()
    await isRunning(bar, paused)
    await finish(panel)
    assert.equal((await readdir(folder)).length, 1)
  })

  test('"Start over" counts down again, leaves only the new video, and whoever was muted and hidden stays so', async (t) => {
    const { app, panel, folder } = await start(t, { sound: false })
    const bar = await begin(app, panel)
    const [first] = await readdir(folder)
    const before = await keys(app)
    const off = ['Mute my microphone', 'Hide my face']
    for (const name of off) await button(bar, name).click()
    await button(bar, 'Pause').click()
    await wait(1100) // the name of the next one has another second
    await throwAway(bar)
    await button(bar, 'Start over').click()
    await until(() => countdownOf(app), 'the countdown opens again')
    await countdownOf(app).getByRole('timer').getByText('2').waitFor()
    assert.ok(!(await titles(app)).includes(FACE), 'the round window came back for the countdown')
    await started(app, panel)
    assert.deepEqual(await keys(app), before)
    for (const name of off) await isOn(bar, name, true)
    await button(bar, 'Pause').waitFor() // the new one is not paused
    assert.ok(!(await titles(app)).includes(FACE), 'the round window is back')
    await wait(1000)
    await finish(panel)
    const files = await readdir(folder)
    assert.equal(files.length, 1)
    assert.notEqual(files[0].slice(0, 24), first.slice(0, 24), 'this is the first one')
  })

  test('"Throw away" leaves nothing, also when it was paused, muted and hidden', async (t) => {
    const { app, panel, folder } = await start(t, { sound: false })
    await canRecord(panel)
    const { bounds } = await look(app, MAIN)
    const bar = await begin(app, panel)
    const off = ['Mute my microphone', 'Hide my face']
    for (const name of off) await button(bar, name).click()
    await button(bar, 'Pause').click()
    await throwAway(bar)
    await button(bar, 'Throw away').click()
    await says(panel, 'Thrown away. Nothing was saved.')
    await mainShows(app)
    assert.deepEqual(await readdir(folder), [])
    assert.deepEqual(await keys(app), IDLE)
    assert.ok(await recordButton(panel).isEnabled())
    await until(async () => String(await titles(app)) === MAIN, 'no other window is left')
    assert.deepEqual((await look(app, MAIN)).bounds, bounds)

    const next = await begin(app, panel) // starts with everything on
    for (const name of off) await isOn(next, name, false)
    await until(async () => (await titles(app)).includes(FACE), 'the round window is there')
    await finish(panel)
  })
})

describe('the floating bar', several, () => {
  const float = async (app, panel) => {
    await button(panel, 'Floating bar').click()
    const bar = await child(panel)
    await until(() => isSeen(app, BAR), 'the bar shows')
    await isMinimized(app)
    return bar
  }

  test('comes from the main window, switches camera, microphone and sound, and goes back', async (t) => {
    const { app, panel } = await launch(t)
    await canRecord(panel)
    const bar = await float(app, panel)
    for (const [name, key] of [['Camera', 'face'], ['Microphone', 'mic'], ['Computer sound', 'sound']]) {
      await button(bar, `${name}: off`).click()
      await button(bar, `${name}: on`).waitFor()
      await until(async () => (await settingsOf(panel))[key], `${name} is stored`)
      if (key === 'face') await until(() => isSeen(app, FACE), 'the round window comes')
    }
    await button(bar, 'Camera: on').click()
    await until(async () => !(await titles(app)).includes(FACE), 'the round window goes')
    await button(bar, 'Open Dulo').click()
    await mainShows(app)
    await until(async () => String(await titles(app)) === MAIN, 'the bar goes')
    const mic = panel.locator('[data-in="record"]').getByRole('group', { name: 'Mic', exact: true }).getByRole('button').first()
    assert.equal(await mic.getAttribute('aria-pressed'), 'true', 'the main window does not know')
  })

  test('chooses what to record, records it, and the main window shows the video', async (t) => {
    const { app, panel, folder } = await launch(t, { countdown: 0 })
    const title = await openTarget(app, panel, { width: 640, height: 400 })
    await panel.getByRole('radio', { name: 'Whole screen' }).check()
    await canRecord(panel)
    const bar = await float(app, panel)
    const list = bar.getByLabel('What to record')
    await list.hover()
    await until(() => list.evaluate((list, title) => [...list.options].some(({ text }) => text === title), title), 'the window is listed')
    await list.selectOption({ label: 'Only me' })
    await bar.locator('.what').getByText('Only me').first().waitFor()
    await until(async () => (await settingsOf(panel)).kind === 'camera', 'only the camera is recorded')
    assert.equal(await button(bar, 'Camera: on').isEnabled(), false, 'there is no video without it')
    await list.selectOption({ label: title })
    await until(async () => (await settingsOf(panel)).kind === 'window', 'a window is recorded')
    await until(() => bar.locator('.what > span').last().textContent().then((name) => name === title), 'its name is in the bar')
    await button(bar, 'Record').click()
    await started(app, panel)
    assert.equal(await button(bar, 'Draw on the screen').isVisible(), false)
    await wait(1000)
    await finish(panel)
    await mainShows(app)
    const film = panel.getByLabel('Your video', { exact: true })
    await until(() => film.evaluate((video) => video.videoWidth > 0), 'the video is open')
    const [width, height] = await film.evaluate((video) => [video.videoWidth, video.videoHeight])
    near(width / height, 1.6, 0.02) // it is the window
    assert.equal((await readdir(folder)).length, 1)
  })

  test('stays ready for the next recording when that is chosen', async (t) => {
    const { app, panel, folder } = await launch(t, { after: 'stay', countdown: 0 })
    await canRecord(panel)
    const bar = await float(app, panel)
    for (let i = 1; i <= 2; i++) {
      await button(bar, 'Record').click()
      await started(app, panel)
      await wait(1000)
      await button(bar, 'Stop').click()
      await button(bar, 'Record').waitFor()
      await until(() => isSeen(app, BAR), 'the bar is still there')
      assert.ok((await look(app, MAIN)).minimized)
      assert.equal((await readdir(folder)).length, i)
    }
    assert.deepEqual(await keys(app), IDLE)
    await button(bar, 'Open Dulo').click()
    await mainShows(app)
    // From the main window, the same setting comes back to the page Record and says where the video is.
    await begin(app, panel)
    await wait(1000)
    await (await child(panel)).locator('#stop').click()
    await says(panel, 'Your video is saved.')
    await button(panel, 'Show it').click()
    await saved(panel)
  })
})

// Your videos

const cards = (panel) => panel.getByRole('list', { name: 'Videos' }).getByRole('listitem')
const filmOf = (panel) => panel.getByLabel('Your video', { exact: true })
const isOpen = (panel) => until(() => filmOf(panel).evaluate((video) => video.readyState > 0 && !video.error), 'the video is open')

/** Puts finished videos into the folder, the oldest first. Each is a little longer than the one before, so that no two are the same file. */
async function store(folder, ...names) {
  await mkdir(folder, { recursive: true })
  for (const name of names) await copyFile(path.join(root, 'test/video.mp4'), path.join(folder, name))
  return names
}
const OLD = 'Dulo 2025-12-24 18.30.00.mp4'
const OLD_TITLE = '24 December 2025, 18:30'
const NEWER = 'Dulo 2026-01-05 09.05.00.mp4'
const NAMED = 'How to bake bread.mp4'

async function openVideo(panel, at = 0) {
  await go(panel, 'Videos')
  await cards(panel).nth(at).locator('.frame').click()
  await isOpen(panel)
}

async function lengthOf(file) {
  const input = new Input({ source: new FilePathSource(file), formats: [MP4] })
  const length = await input.computeDuration()
  input.dispose()
  return length
}

describe('your videos', several, () => {
  const count = (panel, number) => until(async () => (await cards(panel).count()) === number, `${number} videos in the list`)

  test('are listed with the newest first, found, opened and played, and can be deleted here or outside of Dulo', async (t) => {
    const { app, panel, folder } = await launch(t)
    await go(panel, 'Videos')
    await panel.getByText('No videos yet. Your recordings appear here.').waitFor()
    await store(folder, OLD, NEWER)
    await recordOne(app, panel)
    await go(panel, 'Videos')
    await count(panel, 3)
    const names = () => cards(panel).locator('b').allTextContents()
    const [newest, ...others] = (await names()).filter(Boolean)
    assert.match(newest, /^(Today|Yesterday), \d\d:\d\d$/)
    assert.equal(others.length, 2)
    assert.equal(others[1], OLD_TITLE)

    const search = panel.getByRole('searchbox', { name: 'Search videos by name or day' })
    await search.fill('december 18:30')
    await count(panel, 1)
    await panel.getByText('1 of 3 videos').waitFor()
    await search.fill('nothing like that')
    await panel.getByText('No video with “nothing like that” in its name or day.').waitFor()
    await button(panel, 'Show all videos').click()
    await count(panel, 3)

    await openVideo(panel, 0)
    await button(panel, 'Play').click()
    await until(() => filmOf(panel).evaluate((video) => video.currentTime > 0.3), 'it plays')
    await button(panel, 'Delete video').click()
    await answer(panel, 'Delete video')
    await panel.getByText(/^Moved to the (Recycle Bin|Trash)\.$/).waitFor()
    await count(panel, 2)
    assert.deepEqual((await readdir(folder)).sort(), [OLD, NEWER])

    await cards(panel).first().hover()
    await cards(panel).first().getByRole('button', { name: 'More' }).click()
    await panel.getByRole('menuitem', { name: 'Delete video' }).click()
    await answer(panel, 'Cancel')
    await cards(panel).first().getByRole('button', { name: 'More' }).click()
    await panel.getByRole('menuitem', { name: 'Delete video' }).click()
    await answer(panel, 'Delete video')
    await count(panel, 1)
    assert.deepEqual(await readdir(folder), [OLD])

    await rm(path.join(folder, OLD)) // from the folder of the system, and then back to Dulo
    await panel.evaluate(() => void dispatchEvent(new Event('focus')))
    await panel.getByText('No videos yet. Your recordings appear here.').waitFor()
    assert.equal(await app.evaluate(() => fake.asked), 0, 'the system asked something')
  })

  test('get another name in the list or on their page, but not that of another video', async (t) => {
    const { panel, folder } = await launch(t)
    await store(folder, OLD, NEWER)
    await go(panel, 'Videos')
    await count(panel, 2)
    await cards(panel).first().hover()
    await cards(panel).first().getByRole('button', { name: 'More' }).click()
    await panel.getByRole('menuitem', { name: 'Rename' }).click()
    const field = panel.getByLabel('Name of the video')
    await field.fill('How to bake bread')
    await field.press('Enter')
    await cards(panel).getByText('How to bake bread', { exact: true }).waitFor()
    assert.deepEqual((await readdir(folder)).sort(), [OLD, NAMED])

    await cards(panel).filter({ hasText: '24 December' }).locator('.frame').click()
    await isOpen(panel)
    await button(panel, OLD_TITLE).click()
    await field.fill('How to bake bread')
    await field.press('Enter')
    await until(async () => (await note(panel)) !== '' || (await readdir(folder)).length === 2, 'Dulo has answered')
    await wait(300)
    assert.equal((await readdir(folder)).length, 2, 'one video took the place of the other')
    await field.press('Escape').catch(() => {})
  })

  test('are cut at the start and the end into a new video that has the right length and plays', async (t) => {
    const { panel, folder } = await launch(t)
    await store(folder, OLD)
    await openVideo(panel)
    const whole = await lengthOf(path.join(folder, OLD))
    await panel.getByRole('slider', { name: 'Start of the video' }).focus()
    await panel.keyboard.press('ArrowRight') // to the next place where a cut can start: every 2 seconds in this video
    await panel.getByRole('slider', { name: 'End of the video' }).focus()
    for (let i = 0; i < 3; i++) await panel.keyboard.press('Shift+ArrowLeft')
    await panel.getByText(/· 0:15\.\d stays$/).waitFor()
    await button(panel, 'Save as new video').click()
    await panel.getByText('Saved as a new video, the long one stays').waitFor()
    const files = await readdir(folder)
    assert.equal(files.length, 2)
    const cut = files.find((name) => name !== OLD)
    near(await lengthOf(path.join(folder, cut)), whole - 5, 0.15)
    near(await lengthOf(path.join(folder, OLD)), whole, 0.01)
    await isOpen(panel)
    near(await filmOf(panel).evaluate((video) => video.duration), whole - 5, 0.15)
    await button(panel, 'Play').click()
    await until(() => filmOf(panel).evaluate((video) => video.currentTime > 0.3), 'it plays')
  })

  test('can be dragged into another app, and shown in their folder', async (t) => {
    const { app, panel, folder } = await launch(t)
    await store(folder, OLD)
    await app.evaluate(({ BrowserWindow, shell }) => {
      Object.assign(fake, { dragged: [], places: [] })
      BrowserWindow.getAllWindows()[0].webContents.startDrag = ({ file }) => fake.dragged.push(file)
      shell.openPath = async (place) => (fake.places.push(place), '')
      shell.showItemInFolder = (place) => fake.places.push(place)
    })
    const file = path.join(folder, OLD)
    await go(panel, 'Videos')
    await button(panel, mac ? 'Show in Finder' : 'Open folder').click()
    await cards(panel).first().locator('.frame').dispatchEvent('dragstart')
    await openVideo(panel)
    await panel.getByText('Drag it into another app').dispatchEvent('dragstart')
    await button(panel, mac ? 'Show in Finder' : 'Show in folder').click()
    await until(() => app.evaluate(() => fake.places.length === 2 && fake.dragged.length === 2), 'all of it has arrived')
    assert.deepEqual(await app.evaluate(() => [fake.dragged, fake.places]), [[file, file], [folder, file]])
  })
})

// Links

const linkOf = (panel) => panel.getByLabel('Link to your video')

/** Signs in without a click. That a click is enough has its own test. */
async function connect(panel) {
  assert.ok((await panel.evaluate(() => dulo.connect())).ok)
  await panel.getByRole('button', { name: /^Your account/ }).waitFor()
}

// Asks for a link that closes after this time, or for another time when there is one.
async function ask(panel, time) {
  const open = await linkOf(panel).isVisible()
  if (open) await button(panel, 'Change time').click()
  await panel.getByRole('radiogroup', { name: 'When the link closes' }).getByText(time, { exact: true }).click()
  await button(panel, open ? 'Change time' : 'Create link').click()
}

// The same, and gives the link.
async function pick(panel, time) {
  const before = (await linkOf(panel).isVisible()) ? await linkOf(panel).inputValue() : ''
  await ask(panel, time)
  await until(async () => (await linkOf(panel).isVisible()) && (await linkOf(panel).inputValue()) !== before, `a link for ${time}`)
  return linkOf(panel).inputValue()
}

async function closeLink(panel, then = 'The video is still on this computer.') {
  await button(panel, 'Close link').click()
  await answer(panel, 'Close link')
  await says(panel, `Link closed. ${then}`)
}

/** Dulo with one video whose page is open, signed in. */
async function withVideo(t, { google, names = [OLD], ...options } = {}) {
  google ??= await googleFor(t)
  const dulo = await launch(t, { google, ...options })
  await store(dulo.folder, ...names)
  await connect(dulo.panel)
  await openVideo(dulo.panel)
  return { google, ...dulo }
}

// Dulo next to the clock of the computer
const icons = (app) => app.evaluate(() => fake.trays.filter((tray) => !tray.destroyed).map(({ tip, menu }) => ({ tip, menu })))

const videosOn = (google) => [...google.files.values()].filter((file) => file.mimeType !== FOLDER)
const isPublic = (google, number = 1) => until(() => videosOn(google).filter((file) => file.permissions?.length).length === number, `${number} open on the Drive`)
const hold = (google) => (google.trouble = (what) => (what === 'part' ? { status: 503 } : undefined)) // the upload goes on without getting anywhere
const letGo = (google) => (google.trouble = () => {})
const linkLater = (panel, ...words) => panel.locator('[data-in="video"]').getByText(words.join(' '), { exact: true }).waitFor()

// The video with that name on the disk, as the Drive has it.
async function isWhole(google, folder, name) {
  const data = await readFile(path.join(folder, name ?? (await readdir(folder)).sort().at(-1)))
  const file = videosOn(google).find((file) => file.data?.equals(data))
  assert.ok(file, 'the video is not on the Drive as it is on the disk')
  return file
}

describe('links', several, () => {
  test('need one click on "Sign in with Google", and nothing else is asked', async (t) => {
    const google = await googleFor(t)
    const { app, panel, folder } = await launch(t, { google })
    await recordOne(app, panel)
    await panel.locator('[data-in="video"]').getByText('Sign in to send your videos as links. Only those go to your own Google Drive.').waitFor()
    await button(panel, 'Sign in with Google').click()
    await button(panel, 'Create link').waitFor()
    assert.equal((await app.evaluate(() => fake.opened)).length, 1, 'more than one page was opened')
    assert.equal(await app.evaluate(() => fake.asked), 0)
    await until(() => [...google.files.values()].some(({ name, mimeType }) => name === 'Dulo' && mimeType === FOLDER), 'the folder is made by itself')
    assert.equal(google.files.size, 1)
    await panel.getByRole('button', { name: `Your account, ${google.who}` }).click()
    await panel.locator('.account:popover-open').getByText('Your videos with a link are in the folder Dulo in your Google Drive.').waitFor()
    await panel.keyboard.press('Escape')
    await wait(500)
    assert.equal(videosOn(google).length, 0, 'sent before anybody asked')
    await pick(panel, '1 hour')
    await isPublic(google)
    await isWhole(google, folder)
  })

  test('are not offered where Dulo has no registration at Google, and Dulo says so', { skip: existsSync(path.join(root, 'src/google.json')) }, async (t) => {
    const { app, panel, folder } = await launch(t)
    const sentence = 'Google sign-in is not available in this copy of Dulo yet.'
    await store(folder, OLD)
    await openVideo(panel)
    const nowhere = async (part) => {
      await part.getByText(sentence, { exact: true }).waitFor()
      assert.equal(await button(panel, 'Sign in with Google').isVisible(), false)
    }
    await nowhere(panel.locator('[data-in="video"]'))
    await go(panel, 'Videos')
    await cards(panel).first().hover()
    await button(cards(panel).first(), 'Create link').click() // leads to the page that says why there is none
    await nowhere(panel.locator('[data-in="video"]'))
    await button(panel, 'Sign in').click()
    await nowhere(panel.locator('.account:popover-open'))
    await panel.keyboard.press('Escape')
    await go(panel, 'Settings')
    await panel.getByRole('tab', { name: 'Google Drive and links' }).click()
    await nowhere(panel.locator('#part-drive'))
    await panel.evaluate(() => dulo.connect()).then(({ ok, message }) => assert.deepEqual([ok, message], [false, sentence]))
    assert.deepEqual(await app.evaluate(() => fake.opened), [])
  })

  test('for 1, 24 hours, 7 days or never, with the time changed and the link closed', async (t) => {
    const { google, app, panel, folder } = await withVideo(t)
    await panel.getByText('The video goes to your Google Drive. Anyone with the link can watch it, and Google may show them your name.').waitFor()
    const links = []
    for (const [time, hours] of [['1 hour', 1], ['24 hours', 24], ['7 days', 168], ['Never', 0]]) {
      const before = Math.floor(Date.now() / 1000)
      const link = await pick(panel, time)
      links.push(link)
      await linkLater(panel, links.length > 1 ? 'The time is changed and the link is copied. Send it again, so your friend sees the new time.' : 'The link is copied.')
      const parts = link.match(/^https:\/\/thanujgthub\.github\.io\/dulo\/v\/#(id-[\w-]+)\.([0-9a-z]+)\.([0-9a-z]+)$/)
      assert.ok(parts, link)
      const [id, end, made] = [parts[1], parseInt(parts[2], 36), parseInt(parts[3], 36)]
      const now = Date.now() / 1000 + 1
      if (links.length === 1) assert.ok(made >= before - 1 && made <= now, 'the time of the click is not in the link')
      if (hours) assert.ok(end >= before - 1 + hours * HOUR && end <= now + hours * HOUR, `${end - now} seconds are not ${time}`)
      else assert.equal(end, 0)
      await panel.getByText(hours ? /^Closes (today|tomorrow|\w+day \d+ \w+), \d\d:\d\d$/ : 'Stays open until you close it', { exact: true }).waitFor()
      // The same file every time, open to anybody with the link, with the end that the link says.
      await until(() => {
        const [file] = videosOn(google)
        const ends = file?.appProperties.until
        return file?.permissions.length && (hours ? Math.abs(Number(ends) / 1000 - end) <= 1 : ends === 'never')
      }, `the Drive knows the end of ${time}`)
      assert.deepEqual([...google.files.keys()].slice(1), [id])
      await isWhole(google, folder)
    }
    assert.deepEqual(await app.evaluate(() => fake.copied), links)
    await button(panel, 'Copy link').click()
    await button(panel, 'Copied').waitFor()
    assert.deepEqual(await app.evaluate(() => fake.copied), [...links, links.at(-1)])

    await button(panel, 'Change time').click()
    await button(panel, 'Keep the time').click()
    await button(panel, 'Close link').click()
    await answer(panel, 'Keep link')
    assert.equal(await linkOf(panel).inputValue(), links.at(-1))
    assert.equal(videosOn(google).length, 1)
    await closeLink(panel)
    assert.deepEqual(videosOn(google), [])
    assert.equal((await readdir(folder)).length, 1)
    await pick(panel, '1 hour') // and a new one can be had
    await isPublic(google)
  })

  test('send a new video ahead in private when that is chosen, and take it back when no link is created', async (t) => {
    const google = await googleFor(t)
    const { app, panel, folder } = await launch(t, { google, preupload: true })
    await connect(panel)
    await recordOne(app, panel)
    await panel.getByText(/^The video is (on its way to|already in) your Google Drive\. Only you can see it until you create a link\.$/).waitFor()
    await until(() => videosOn(google).length === 1, 'it is sent ahead')
    assert.deepEqual((await isWhole(google, folder)).permissions, [])
    await button(panel, 'Record again').click()
    await until(() => videosOn(google).length === 0, 'the private copy is deleted')

    await recordOne(app, panel)
    await until(() => videosOn(google).length === 1, 'the next one is sent ahead')
    await pick(panel, 'Never')
    await isPublic(google)
    await go(panel, 'Record')
    await wait(500)
    assert.equal((await isWhole(google, folder)).permissions.length, 1, 'a link that somebody has was taken back')
  })

  test('are made and copied right after a recording when that is chosen, and only then', async (t) => {
    const google = await googleFor(t)
    const { app, panel, folder } = await launch(t, { google, hours: 1 })
    await connect(panel)
    await recordOne(app, panel)
    await wait(1000)
    assert.equal(videosOn(google).length, 0)
    assert.deepEqual(await app.evaluate(() => fake.copied), [])
    await go(panel, 'Settings')
    await panel.getByRole('tab', { name: 'Google Drive and links' }).click()
    await panel.locator('[data-key="autoLink"]').getByRole('switch').click()
    await recordOne(app, panel)
    await linkLater(panel, 'The link is copied.')
    assert.deepEqual(await app.evaluate(() => fake.copied), [await linkOf(panel).inputValue()])
    await panel.getByText(/^Closes (today|tomorrow), \d\d:\d\d$/).waitFor()
    await isPublic(google)
    await isWhole(google, folder)
  })

  test('stay with their video when it gets another name, also after a restart', async (t) => {
    const { google, app, panel, data, folder } = await withVideo(t)
    const link = await pick(panel, 'Never')
    await isPublic(google)
    await button(panel, OLD_TITLE).click()
    await panel.getByLabel('Name of the video').fill('How to bake bread')
    await panel.getByLabel('Name of the video').press('Enter')
    await button(panel, 'How to bake bread').waitFor()
    assert.deepEqual(await readdir(folder), [NAMED])
    assert.equal(await linkOf(panel).inputValue(), link)
    const alone = async (panel) => {
      await go(panel, 'Videos')
      const card = cards(panel).filter({ hasText: 'How to bake bread' })
      await card.getByText('Link stays open').waitFor()
      assert.equal(await cards(panel).count(), 1)
      assert.equal(await panel.getByRole('heading', { name: 'Links without their video' }).isVisible(), false)
    }
    await alone(panel)
    await close(app)

    const next = await launchAgain(t, data, { google })
    await alone(next.panel)
    await openVideo(next.panel)
    assert.equal((await linkOf(next.panel).inputValue()).replace(/\.\w+$/, ''), link.replace(/\.\w+$/, ''))
    await closeLink(next.panel)
    assert.deepEqual(videosOn(google), [])
  })

  test('are listed with their videos, copied and extended there, and "Sign out" asks in the page', async (t) => {
    const { google, app, panel, data } = await withVideo(t, { names: [OLD] })
    const timed = await pick(panel, '24 hours')
    await isPublic(google)
    await go(panel, 'Videos')
    const card = cards(panel).first()
    await card.getByText(/^Link closes (today|tomorrow), \d\d:\d\d$/).waitFor()
    await card.hover()
    await button(card, 'Copy link').click()
    const untilMade = (link) => link.replace(/\.\w+$/, '') // the list has the time of the upload, the page that of the click
    const copied = () => app.evaluate(() => fake.copied)
    await until(async () => (await copied()).length === 2, 'it is copied again')
    assert.equal(untilMade((await copied())[1]), untilMade(timed))
    await openVideo(panel)
    const longer = await pick(panel, '7 days')
    assert.equal((await copied()).at(-1), longer)
    const end = parseInt(longer.split('.').at(-2), 36)
    assert.ok(end - Date.now() / 1000 >= 167 * HOUR, 'not 7 days from now')
    await until(() => videosOn(google).some((file) => Math.abs(Number(file.appProperties.until) / 1000 - end) <= 1), 'the Drive knows the longer time')
    await go(panel, 'Videos')
    await card.getByText(/^Link closes \w+day \d+ \w+, \d\d:\d\d$/).waitFor()

    await go(panel, 'Settings')
    await panel.getByRole('tab', { name: 'Google Drive and links' }).click()
    const part = panel.locator('#part-drive')
    await part.getByText(google.who).waitFor()
    await button(part, 'Sign out').click()
    const warning = 'Dulo can then no longer close links you sent. Close them first, or delete their videos in your Google Drive.'
    await panel.getByRole('dialog').getByText(warning).waitFor()
    await answer(panel, 'Cancel')
    assert.ok(await button(part, 'Sign out').isVisible())
    assert.ok(existsSync(path.join(data, 'google-login')))
    await button(part, 'Sign out').click()
    await answer(panel, 'Sign out')
    await button(part, 'Sign in with Google').waitFor()
    await button(panel, 'Sign in').waitFor()
    assert.equal(await app.evaluate(() => fake.asked), 0, 'the system asked as well')
    assert.equal(existsSync(path.join(data, 'google-login')), false)
    assert.equal(google.refresh.size, 0)
    assert.equal(await part.getByText('Google has signed you out').isVisible(), false)
  })

  test('say so when Google has signed the person out, and one click signs in again', async (t) => {
    const { google, panel } = await withVideo(t)
    google.withdraw()
    await ask(panel, 'Never')
    await panel.locator('[data-in="video"]').getByText(/^Google has signed you out\. Sign in again\./).first().waitFor()
    await button(panel, 'Sign in with Google').click()
    await button(panel, 'Create link').or(button(panel, 'Try again')).click()
    await linkOf(panel).waitFor()
    await isPublic(google)
  })

  test('that are open stay in the list when their video is deleted, and can be closed there', async (t) => {
    const { google, panel, folder } = await withVideo(t)
    await pick(panel, 'Never')
    await isPublic(google)
    await button(panel, 'Delete video').click()
    await panel.getByRole('dialog').getByText(/Its link still works until you close it\.$/).waitFor()
    await answer(panel, 'Delete video')
    await panel.getByText(/^Moved to the (Recycle Bin|Trash)\. Its link still works until you close it\.$/).waitFor()
    assert.deepEqual(await readdir(folder), [])
    assert.equal(videosOn(google).length, 1)
    const without = panel.getByRole('region', { name: 'Links without their video' }).or(panel.locator('.without'))
    await without.getByText('Link stays open').waitFor()
    await without.getByRole('button', { name: 'More' }).click()
    await panel.getByRole('menuitem', { name: 'Close link' }).click()
    await answer(panel, 'Close link')
    await says(panel, 'Link closed. Its video is deleted.')
    await panel.getByText('No videos yet. Your recordings appear here.').waitFor()
    assert.deepEqual(videosOn(google), [])
  })

  test('that close keep Dulo in the tray until they are gone, and a recording starts from there too', async (t) => {
    const { google, app, panel, folder } = await withVideo(t)
    await pick(panel, '1 hour')
    await isPublic(google)
    const goesToTray = async () => {
      await main(app, 'close')
      await until(async () => !(await isSeen(app)) && (await icons(app))[0]?.menu, 'Dulo waits in the tray')
    }
    await goesToTray()
    const [{ tip, menu }, ...others] = await icons(app)
    assert.deepEqual(others, [])
    assert.match(tip, /^Dulo closes a link at /)
    assert.match(menu.join(), /^Closes a link at .*, then quits,Open Dulo,Quit now$/)
    if (mac) await app.evaluate(() => fake.trays.at(-1).items.find(({ label }) => label === 'Open Dulo').click())
    else await app.evaluate(() => fake.trays.at(-1).click())
    await mainShows(app)
    assert.deepEqual(await icons(app), [])

    await goesToTray()
    await press(app, 'Alt+Shift+V')
    await started(app, panel)
    await wait(1000)
    await press(app, 'Alt+Shift+V')
    await saved(panel)
    await mainShows(app)
    assert.deepEqual(await icons(app), [])
    assert.equal((await readdir(folder)).length, 2)

    await openVideo(panel, 1) // the one with the link
    await closeLink(panel)
    await close(app)
  })

  test('are closed on time, and then Dulo in the tray quits. The sign-in stays', async (t) => {
    const first = await withVideo(t)
    const { google } = first
    await pick(first.panel, 'Never')
    await isPublic(google)
    await close(first.app) // "Never" does not keep Dulo
    const kept = await readFile(path.join(first.data, 'google-login'))
    for (const token of [...google.refresh, 'refresh']) assert.ok(!kept.includes(token), 'the sign-in can be read')

    // The end is counted from the moment Dulo asks for it, however long its start takes.
    const add = (id, time) => {
      let end
      google.files.set(id, {
        name: `${id}.mp4`,
        createdTime: new Date().toISOString(),
        permissions: [{ type: 'anyone', role: 'reader' }],
        appProperties: { dulo: '1', get until() { return (end ??= String(Date.now() + time)) } }
      })
    }
    add('due', -1000)
    add('soon', 12_000)
    const { app, panel } = await launchAgain(t, first.data, { google })
    assert.equal(await panel.evaluate(async () => (await dulo.init()).drive), 'signed-in')
    await until(() => !google.files.has('due'), 'the old video is deleted')
    await main(app, 'close')
    await until(async () => !(await isSeen(app)), 'Dulo hides')
    assert.ok(google.files.has('soon'), 'closed before its time')
    await hasQuit(app, 40)
    assert.equal(google.files.has('soon'), false)
  })

  test('say so when Google Drive is full or the network is gone, and can be tried again', async (t) => {
    const { google, panel, folder } = await withVideo(t, { giveUp: 500 })
    google.quota = 10
    await ask(panel, 'Never')
    await linkLater(panel, 'Your Google Drive is full. Make room there, then try again. The link does not work yet.')

    google.quota = Infinity
    let gone = false
    google.trouble = (what) => ((gone ||= what === 'part') ? 'drop' : undefined)
    await button(panel, 'Try again').click()
    await linkLater(panel, 'Dulo could not reach Google Drive. Check your internet connection. The link does not work yet.')

    letGo(google)
    await button(panel, 'Try again').click()
    await linkLater(panel, 'Stays open until you close it')
    await isPublic(google)
    await isWhole(google, folder)
  })

  test('are made after each recording when that is chosen, also when Dulo stays ready for the next one, and Dulo says so or why not', async (t) => {
    const google = await googleFor(t)
    const { app, panel } = await launch(t, { google, giveUp: 500, kind: 'camera', after: 'stay', autoLink: true, countdown: 0 })
    await connect(panel)
    await button(panel, 'Floating bar').click()
    const bar = await child(panel)
    const record = async () => {
      await button(bar, 'Record').click()
      await started(app, panel)
      await wait(1200)
      await button(bar, 'Stop').click()
    }
    await record()
    await bar.getByText('Link copied', { exact: true }).waitFor()
    assert.ok((await look(app, MAIN)).minimized)
    assert.equal((await app.evaluate(() => fake.copied)).length, 1)
    await isPublic(google)

    google.trouble = () => 'drop'
    await record()
    await panel.locator('#note').getByText(/^Your video is saved\. There is no link\. ./).waitFor()
    await mainShows(app)
    assert.equal((await app.evaluate(() => fake.copied)).length, 1)

    letGo(google)
    await panel.locator('#note-close').click()
    await begin(app, panel)
    await wait(1200)
    await (await child(panel)).locator('#stop').click()
    await says(panel, 'Your video is saved. The link is copied.')
    await isPublic(google, 2)
  })

  // With the upload held back, so that there is time to close Dulo.
  async function uploading(t, options) {
    const google = await googleFor(t)
    hold(google)
    const dulo = await withVideo(t, { google, ...options })
    await pick(dulo.panel, 'Never')
    return dulo
  }

  test('keep Dulo open until the upload is done, if you like', async (t) => {
    const { google, app, folder } = await uploading(t)
    await app.evaluate(() => (fake.answer = 2)) // Cancel
    await main(app, 'close')
    await until(() => app.evaluate(() => fake.asked === 1), 'Dulo asks')
    await wait(500)
    assert.ok(await isSeen(app))

    await app.evaluate(() => (fake.answer = 0)) // Close when it is done
    await main(app, 'close')
    await isMinimized(app)
    await wait(500)
    letGo(google)
    await hasQuit(app)
    assert.equal((await isWhole(google, folder)).permissions.length, 1)
  })

  test('that close still keep Dulo in the tray after "Close when it is done"', async (t) => {
    const google = await googleFor(t)
    hold(google)
    const { app, panel } = await withVideo(t, { google })
    await pick(panel, '1 hour')
    await app.evaluate(() => (fake.answer = 0))
    await main(app, 'close')
    await isMinimized(app)
    letGo(google)
    await until(async () => (await icons(app)).length === 1, 'the icon is in the tray')
    await until(async () => !(await isSeen(app)), 'Dulo hides')
  })

  test('are given up with "Close now", but the sign-in is not', async (t) => {
    const { google, app, data } = await uploading(t)
    await close(app)
    assert.deepEqual(videosOn(google), [])
    const again = await launchAgain(t, data, { google })
    assert.equal(await again.panel.evaluate(async () => (await dulo.init()).drive), 'signed-in')
  })

  test('that failed while Dulo asked bring it back instead of closing it', async (t) => {
    const { app, panel } = await uploading(t, { giveUp: 1500 })
    await app.evaluate(() => void (fake.answer = new Promise((resolve) => (fake.choose = resolve))))
    await main(app, 'close')
    await panel.getByText('The link does not work yet.').waitFor()
    await app.evaluate(() => fake.choose(0)) // Close when it is done
    await wait(1000)
    assert.ok(await isSeen(app))
  })

  test('closed after "Close when it is done" do not close Dulo later', async (t) => {
    const { google, app, panel } = await uploading(t)
    await app.evaluate(() => (fake.answer = 0))
    await main(app, 'close')
    await isMinimized(app)
    await panel.evaluate(() => dulo.front())
    await closeLink(panel)

    letGo(google)
    await pick(panel, 'Never')
    await isPublic(google)
    await wait(1000)
    assert.ok(await isSeen(app))
  })

  test('go on uploading while the next video is recorded, and the list says how far they are', async (t) => {
    const { google, app, panel, folder } = await uploading(t, { preupload: true })
    await panel.getByText(/^Uploading \d+%\. Anyone can watch it when the upload is done\. Keep Dulo open until then\.$/).waitFor()
    await recordOne(app, panel)
    assert.equal((await readdir(folder)).length, 2)
    await go(panel, 'Videos')
    const card = cards(panel).filter({ hasText: '24 December' })
    await card.getByText(/^Uploading \d+%$/).waitFor()
    letGo(google)
    await card.getByText('Link stays open').waitFor()
    assert.equal((await isWhole(google, folder, OLD)).permissions.length, 1)
  })

  test('say wherever you are that the upload of the last one failed', async (t) => {
    const { google, app, panel } = await uploading(t, { giveUp: 1500 })
    await go(panel, 'Record')
    await panel.getByText(`The link for “${OLD_TITLE}” could not be made.`).waitFor()
    await button(panel, 'Show it').click()
    await panel.locator('[data-in="video"]').getByText(/The link does not work yet\.$/).waitFor()
    letGo(google)
    await button(panel, 'Try again').click()
    await linkOf(panel).waitFor()
    await isPublic(google)
    assert.equal((await app.evaluate(() => fake.copied)).at(-1), await linkOf(panel).inputValue())
  })
})

test('Dulo stays ready in the tray when that is chosen, and saves first when it quits while it records', { timeout: 600_000 }, async (t) => {
  const { app, panel, folder } = await launch(t, { countdown: 0 })
  await go(panel, 'Settings')
  await panel.getByRole('radio', { name: 'Stay ready' }).check()
  await until(async () => (await settingsOf(panel)).closeTo === 'tray', 'it is stored')
  await main(app, 'close')
  await until(async () => !(await isSeen(app)) && (await icons(app)).length === 1, 'Dulo waits in the tray')
  assert.deepEqual((await icons(app))[0].menu, ['Open Dulo', 'Record', 'Quit'])
  await app.evaluate(() => fake.trays.at(-1).items.find(({ label }) => label === 'Record').click())
  await started(app, panel)
  await wait(1000)
  await app.evaluate(({ app }) => void setTimeout(() => app.quit())).catch(() => {})
  await hasQuit(app)
  const [name, ...others] = await readdir(folder)
  assert.deepEqual(others, [])
  assert.ok((await lengthOf(path.join(folder, name))) > 0.8)
})

describe('on a Mac', several, () => {
  // The menu next to the clock: what can be chosen, with a * after what has a tick. Undefined when there is none.
  const menuOf = (app) =>
    app.evaluate(() => {
      const tray = fake.trays.at(-1)
      if (tray && !tray.destroyed) return tray.items.filter(({ visible, type }) => visible && type !== 'separator').map(({ label, checked }) => (checked ? `${label} *` : label))
    })
  const choose = (app, label) => app.evaluate((_electron, label) => fake.trays.at(-1).items.find((item) => item.label === label).click(), label)
  const SHOWS = 'Show the bar (it can be in the video)'
  const offers = (app, label) => until(async () => (await menuOf(app)).includes(label), `the menu says "${label}"`)
  const barShows = (app) => until(() => isSeen(app, BAR), 'the bar shows')
  const barGoes = (app) => until(async () => !(await isSeen(app, BAR)), 'the bar goes')

  test('a menu does the work of the bar as well, and hides it when it should not be in the video of the whole screen', async (t) => {
    const { app, panel, folder } = await start(t, { as: 'mac', sound: false })
    await recordButton(panel).click()
    await until(() => countdownOf(app), 'the countdown opens')
    await barShows(app)
    assert.equal(await menuOf(app), undefined)
    const bar = await started(app, panel)
    await until(() => menuOf(app), 'the menu is there')
    await barShows(app)
    await until(() => isSeen(app, FACE), 'the face is on the screen, or it is not in the video')
    assert.deepEqual(await menuOf(app), ['Stop', 'Pause', 'Mute my microphone', 'Hide my face', 'Zoom in', 'Show my face big', 'Draw on the screen', 'Throw away…', `${SHOWS} *`])
    await choose(app, SHOWS)
    await offers(app, SHOWS)
    await barGoes(app)

    await choose(app, 'Pause')
    await offers(app, 'Resume')
    const time = await standsStill(bar, 'the pause is over')
    assert.equal(await app.evaluate(() => fake.trays.at(-1).title), time)
    await choose(app, 'Resume')
    await offers(app, 'Pause')
    await isRunning(bar, time)
    await choose(app, 'Mute my microphone')
    await offers(app, 'Mute my microphone *')
    await choose(app, 'Mute my microphone')
    await offers(app, 'Mute my microphone')

    await choose(app, 'Draw on the screen') // not without the tools
    await until(async () => (await isSeen(app, BAR)) && (await bar.getByTitle('Marker').isVisible()), 'the drawing tools show')
    await press(app, 'Escape')
    await barGoes(app)

    await choose(app, 'Stop')
    await saved(panel)
    await mainShows(app)
    assert.equal(await menuOf(app), undefined)
    assert.equal((await readdir(folder)).length, 1)
  })

  test('"Throw away…" in the menu brings the bar to ask', async (t) => {
    const { app, panel, folder } = await launch(t, { as: 'mac' })
    const bar = await begin(app, panel)
    const hide = async () => {
      await until(() => menuOf(app), 'the menu is there')
      await choose(app, SHOWS)
      await barGoes(app)
    }
    await hide()
    const asks = async () => {
      await choose(app, 'Throw away…')
      await until(async () => (await isSeen(app, BAR)) && (await bar.getByText('Throw this away?').isVisible()), 'Dulo asks')
    }
    await asks()
    await button(bar, 'Keep going').click()
    await barGoes(app)
    await offers(app, 'Pause')
    await asks()
    await button(bar, 'Start over').click()
    await until(() => countdownOf(app), 'the countdown opens again')
    await barShows(app)
    await started(app, panel)
    await barShows(app) // it is another recording
    await hide()
    assert.equal((await readdir(folder)).length, 1)
    await asks()
    await button(bar, 'Throw away').click()
    await says(panel, 'Thrown away. Nothing was saved.')
    await mainShows(app)
    assert.equal(await menuOf(app), undefined)
    assert.deepEqual(await readdir(folder), [])
  })

  // The screen is a blue picture here, so that all that looks like skin is the face.
  const blueScreen = (panel) =>
    panel.evaluate(() => {
      const canvas = new OffscreenCanvas(1920, 1080)
      const pen = canvas.getContext('2d')
      navigator.mediaDevices.getDisplayMedia = async () => {
        const track = new MediaStreamTrackGenerator({ kind: 'video' })
        const film = track.writable.getWriter()
        const timer = setInterval(() => {
          if (track.readyState === 'ended') return clearInterval(timer)
          pen.fillStyle = 'blue'
          pen.fillRect(0, 0, 1920, 1080)
          const frame = new VideoFrame(canvas, { timestamp: performance.now() * 1000 })
          film.write(frame).catch(() => frame.close())
        }, 1000 / 30)
        return new MediaStream([track])
      }
    })

  for (const [what, look, size] of [
    ['a background', { back: '#204060' }, { width: 1920, height: 1080 }],
    ['another shape', { ratio: '1:1' }, { width: 1080, height: 1080 }]
  ]) {
    test(`with ${what} there is no round window, and the face is in the video at its place`, async (t) => {
      const film = path.join(await folderFor('film'), 'face.y4m')
      await movingFace(film)
      const { app, panel, folder } = await start(t, { as: 'mac', film, mic: false, sound: false, countdown: 0, ...look })
      await blueScreen(panel)
      const opened = []
      app.on('window', (page) => page.evaluate(() => window.name).then((name) => opened.push(name), () => {}))
      const bar = await begin(app, panel)
      await wait(2500)
      assert.ok(!(await titles(app)).includes(FACE), 'the round window is in the picture')
      for (const on of [true, false]) { // and it does not come back later
        await press(app, 'Alt+Shift+H')
        await isOn(bar, 'Hide my face', on)
      }
      await wait(500)
      assert.ok(!(await titles(app)).includes(FACE), 'the round window came back')
      await press(app, 'Alt+Shift+V')
      await saved(panel)
      const [seen] = await pictures(panel, await videoIn(folder), { times: [2], colour: 'skin' })
      const settings = { ...firsts(), ...look }
      const place = placeOf({ width: 1920, height: 1080 }, size, settings)
      const box = faceBox(undefined, settings, place, size)
      assert.ok(seen.n > 500, `no face in the video: ${seen.n} points`)
      near(seen.x, box.x + box.width / 2, box.width / 4)
      near(seen.y, box.y + box.height / 2, box.height / 4)
      assert.ok(seen.wide <= box.width + 4 && seen.high <= box.height + 4, 'it is there twice')
    })
  }
})
