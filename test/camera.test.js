// Drives the real app with a film of a drawn face for a camera, and looks for that face in the round window and in the videos.
// The round window is there while Dulo floats or records, never in the main window: so these tests let the bar float first.
import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import {
  begin, button, child, countdownOf, finish, flip, folderFor, launch, locked, look, move, movingFace, near, note, openTarget, press, quietThenLoud,
  says, started, until, videoIn, windowOf
} from './fake-camera.js'

const SECONDS = 4
const filmed = async (name, wishes) => {
  const file = path.join(await folderFor('film'), `${name}.y4m`)
  await movingFace(file, wishes)
  return file
}

async function got(check, what, seconds = 30) {
  let value
  await until(async () => (value = await check()), what, seconds)
  return value
}

// The page of the round window. The bar is a page of about:blank as well, but this one still has its name.
const room = async (app) => {
  for (const page of app.windows()) {
    if (page.url() === 'about:blank' && !page.isClosed() && (await page.evaluate(() => window.name).catch(() => '')) === 'face') return page
  }
}
const roundWindow = (app) => until(() => windowOf(app, 'Your face'), 'the round window is there')

// Dulo floats: the main window is out of the way, the bar is ready on the screen, and the camera is in its round window.
// Answers with the page of the bar.
async function float(app, panel) {
  await button(panel, 'Floating bar').click()
  const bar = await child(panel, 'bar')
  await until(async () => (await windowOf(app, 'Dulo bar'))?.visible, 'the bar shows')
  return bar
}

// Records what is chosen, with the button of the bar that floats. Answers with the bar of the recording.
async function go(app, panel, bar) {
  await bar.locator('#record').evaluate((record) => record.click())
  return started(app, panel)
}

// Until the shutter of the round window is open: the first picture takes a while, with blur longer. The blades are gone from the
// rim last. They are grey, and what is behind the person in the films is blue.
const faceShows = (app) =>
  until(async () => (await room(app))?.evaluate(() => {
    const canvas = document.querySelector('canvas')
    if (!canvas?.clientWidth || !canvas.width || !canvas.height) return false
    const [red, , blue] = canvas.getContext('2d').getImageData(0.03 * canvas.width, canvas.height / 2, 1, 1).data
    return blue - red > 12
  }).catch(() => false), 'the camera shows', 60)

// Each camera that is opened is kept in the page, which can also keep it from opening again.
const keepCameras = (panel) =>
  panel.evaluate(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    window.cameras = []
    navigator.mediaDevices.getUserMedia = async (wish) => {
      if (window.gone) throw new DOMException('unplugged', 'NotFoundError')
      const stream = await open(wish)
      window.cameras.push(stream)
      return stream
    }
  })

// What the settings of the camera say about what is behind you: the same radios as the page Record -> Camera, clicked in the page.
// The window of the page may be out of sight, so nothing here needs it to be seen.
const behindYou = (panel, name) =>
  panel.evaluate((name) => {
    const label = [...document.querySelectorAll('#panel-camera .behind label')].find((one) => one.textContent.trim() === name)
    label.querySelector('input').click()
    return window.seen?.length
  }, name)

// The circle of the face in a video of one window: in the corner nearest to the round window, here the bottom right.
const corner = ([width, height]) => {
  const r = 0.12 * Math.min(width, height)
  return { x: width - 1.2 * r, y: height - 1.2 * r, r }
}
const sizeOf = async (panel) => {
  const film = panel.locator('video[aria-label="Your video"]')
  await until(() => film.evaluate((video) => video.videoWidth > 0), 'the video is open')
  return film.evaluate((video) => [video.videoWidth, video.videoHeight])
}
const part = ({ n }, { r }) => n / (Math.PI * r * r) // of the circle that is skin

// Dulo floats with its camera on and a window chosen, and the face shows in the round window (the grey of a picture without
// colour is not found by faceShows(), so a test of that waits for itself).
async function inWindow(t, settings, shows = true) {
  const dulo = await launch(t, { kind: 'window', mic: false, sound: false, ...settings })
  await openTarget(dulo.app, dulo.panel)
  const bar = await float(dulo.app, dulo.panel)
  if (shows) await faceShows(dulo.app)
  return { ...dulo, bar }
}

// Everything that was recorded in the corner, and the size of the video.
async function inCorner(panel, folder, wishes) {
  await finish(panel)
  const file = await videoIn(folder)
  const circle = corner(await sizeOf(panel))
  return { circle, pictures: await look(panel, file, { circle, colour: 'skin', ...wishes }) }
}

// Starts without the camera, and keeps in window.seen what people see of it in the round window, from the first moment on.
async function watched(t, settings) {
  const dulo = await launch(t, { kind: 'window', face: false, mic: false, sound: false, ...settings })
  await dulo.panel.evaluate(() => {
    window.wakeUp = () => new Promise((resolve) => setTimeout(resolve, 1000)) // about as long as a real camera needs
    window.camera = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (wish) => window.wakeUp().then(() => window.camera(wish))
    // A camera that sees nothing but a colour, which may change with the milliseconds since its start.
    window.paint = (colour) => {
      window.camera = () => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 })
        const pen = canvas.getContext('2d')
        const start = performance.now()
        setInterval(() => {
          pen.fillStyle = colour(performance.now() - start)
          pen.fillRect(0, 0, 640, 360)
        }, 30)
        return (window.stream = canvas.captureStream(30))
      }
    }

    const openWindow = window.open.bind(window)
    const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
    let side // of the picture, in points
    let far // how far each point is from the middle, where 1 is the rim
    window.open = (...address) => {
      const room = openWindow(...address)
      if (address[1] !== 'face') return room // the bar
      const seen = (window.seen = [])
      // Timed by the round window: the main window is hidden while Dulo floats, and its timers would only run once a second.
      const timer = room.setInterval(() => {
        if (room.closed) return room.clearInterval(timer)
        const canvas = room.document.querySelector('canvas')
        const time = performance.now()
        if (!canvas?.clientWidth || canvas.width !== canvas.height) return seen.push({ time }) // nothing is drawn yet
        if (side !== canvas.width) {
          side = pen.canvas.width = pen.canvas.height = canvas.width
          far = Float32Array.from({ length: side * side }, (_, i) => Math.hypot((i % side) + 0.5 - side / 2, Math.floor(i / side) + 0.5 - side / 2) / (side / 2))
        }
        pen.drawImage(canvas, 0, 0)
        const { data } = pen.getImageData(0, 0, side, side)
        const before = seen.at(-1)?.data
        const words = Boolean(room.document.querySelector('p')?.checkVisibility())
        seen.push({ time, words, data: before?.every((value, i) => value === data[i]) ? before : data })
      }, 20)
      return room
    }

    // How far the shutter is open, from 0 to 1: up to where a third of the points around the middle have the grey of its blades,
    // see iris.js. Nothing else here has that.
    function opening(data) {
      const rings = Array.from({ length: 98 }, () => ({ all: 0, grey: 0 })) // without the rim
      for (let i = 0; i < far.length; i++) {
        const ring = rings[Math.floor(far[i] * 100)]
        if (!ring) continue
        const [r, g, b] = [data[4 * i], data[4 * i + 1], data[4 * i + 2]]
        ring.all++
        if (r > 8 && r < 200 && Math.abs(g - r - 1.5) < 4 && b - r > -1 && b - r < 10) ring.grey++
      }
      const edge = rings.findIndex(({ all, grey }) => grey > all / 3)
      return edge < 0 ? 1 : edge / rings.length
    }
    window.isOpen = () => Boolean(window.seen.at(-1)?.data) && opening(window.seen.at(-1).data) === 1

    // Only what the shutter leaves free counts. See tell() for the rest.
    function measure(data, shut, soft) {
      const shown = soft ? 1 : opening(data)
      const free = shown === 1 ? 0.98 : 0.94 * shown - 0.02 // without the edges of the blades
      if (free < 0.05) return { shown: 0 }
      let [n, sumX, sumY, left, right, all, light, steps, rough, wall, along, long, change] = [0, 0, 0, side, 0, 0, 0, 0, 0, 0, 0, 0, 0]
      for (let i = 0; i < far.length; i++) {
        if (far[i] > free) continue
        const [x, y] = [i % side, Math.floor(i / side)]
        const [r, g, b] = [data[4 * i], data[4 * i + 1], data[4 * i + 2]]
        all++
        light += (r + g + b) / 3
        for (let k = 4 * i; k < 4 * i + 3; k++) (along += (data[k] - shut[k]) * (window.last[k] - shut[k])), (long += (window.last[k] - shut[k]) ** 2)
        if (Math.abs(y / side - 0.5) < 0.08 && x > 0.04 * side && x < 0.16 * side) {
          rough += Math.abs(g - data[4 * i - 3])
          wall += Math.abs(g - window.last[4 * i + 1])
          steps++
        }
        if (r < 140 || r > 250 || r - g < 25 || g - b < 15) continue
        n++
        sumX += x
        sumY += y
        left = Math.min(left, x)
        right = Math.max(right, x)
      }
      const part = soft ? along / long : 1
      for (let i = 0; i < data.length; i++) if (far[i >> 2] <= free && i % 4 < 3) change += Math.abs(data[i] - shut[i] - part * (window.last[i] - shut[i]))
      return {
        shown: soft ? Math.round(100 * part) / 100 : shown, change: change / all / 3,
        x: sumX / n / side, y: sumY / n / side, wide: (right - left) / side, light: light / all, rough: steps && rough / steps, wall: steps && wall / steps
      }
    }
    // What was seen, in numbers: how much of the picture is `shown`, by how many shades it differs from the one at the end of the
    // first time (`change`), also only on the left, where nothing but the `wall` is, how `rough` that is, where the skin is, and
    // how `light` it all is. With `soft`, for people who want less motion, the shutter stays closed and the picture comes through
    // it, so each is a mix of the two. `words` says whether there are any on it.
    window.tell = (soft) => {
      const { seen } = window
      window.last ??= seen.at(-1).data
      const shut = seen.find(({ data }) => data).data
      const known = new Map([[undefined, { shown: 0 }]])
      return seen.map(({ time, words, data }) => {
        if (!known.has(data)) known.set(data, measure(data, shut, soft))
        return { time, words, ...known.get(data) }
      })
    }
  })
  return dulo
}

// What was seen since the camera was switched on with `act`, until `seconds` after its shutter is open.
async function seenAfter(panel, act, seconds, soft = false) {
  await panel.evaluate(() => (window.seen = []))
  await act()
  await until(() => panel.evaluate(() => window.isOpen()), 'the camera shows')
  await wait(seconds * 1000)
  return panel.evaluate((soft) => window.tell(soft), soft)
}
const visible = (seen) => seen.filter(({ shown }) => shown)

describe('the face', { concurrency: 1, timeout: 600_000 }, () => {
  test('is shown once it is framed, comes softly and stands still from then on', async (t) => {
    const { app, panel } = await watched(t, { film: await filmed('aside', { at: () => [200, 150, 45] }) })
    // A slow computer: the light is right long before the face is found.
    await panel.evaluate(() => {
      window.Worker = class extends Worker {
        postMessage(...question) {
          setTimeout(() => super.postMessage(...question), 150)
        }
      }
    })
    const lock = async () => {
      await app.evaluate(({ powerMonitor }) => powerMonitor.emit('lock-screen'))
      await until(async () => !(await windowOf(app, 'Your face')), 'the camera is off while the computer is locked')
    }
    const unlock = () => app.evaluate(({ powerMonitor }) => powerMonitor.emit('unlock-screen'))
    const bar = await float(app, panel)
    const first = await seenAfter(panel, () => bar.locator('#face').click(), 5.5)
    await lock()
    const again = await seenAfter(panel, unlock, 1)
    await lock()
    await panel.emulateMedia({ reducedMotion: 'reduce' })
    const calm = await seenAfter(panel, unlock, 1, true)

    const home = first.at(-1)
    t.diagnostic(`the face: ${JSON.stringify(home)}`)
    near(home.x, 0.5, 0.05)
    near(home.y, 0.5, 0.1)
    near(home.wide, 0.5, 0.12)
    for (const [name, seen] of Object.entries({ first, again, calm })) {
      const there = visible(seen)
      assert.equal(seen[0].shown, 0, `${name}: a picture at once`)
      assert.ok(seen.every(({ shown }, i) => !i || shown >= seen[i - 1].shown), `${name}: it goes away again`)
      assert.ok(there.some(({ shown }) => shown < 1), `${name}: it comes hard`)
      assert.ok(!there.some(({ words }) => words), `${name}: there are words on it`)
      const moved = Math.max(...there.filter(({ shown }) => shown === 1).map(({ x, y, wide }) => Math.hypot(x - home.x, y - home.y, wide - home.wide)))
      const change = Math.max(...there.map(({ change }) => change))
      t.diagnostic(`${name}: seen after ${Math.round(there[0].time - seen[0].time)} ms, moves by ${moved}, changes by ${change} shades`)
      assert.ok(moved < 0.01, `${name}: it moves by ${moved}`)
      assert.ok(change < 1, `${name}: it changes by ${change} shades`) // a move of 0.01 makes 4 to 12, also through a shutter that is half open
    }
    assert.ok(visible(first).at(-1).time - visible(first)[0].time > 5000)
  })

  test('stands still while you fidget', async (t) => {
    // The stripes on the wall tell whether the picture goes along with the head.
    const at = (time) => [320 + 8 * Math.sin(Math.PI * time), 165 + 5 * Math.sin(2 * Math.PI * time), 62]
    const { app, panel } = await watched(t, { film: await filmed('fidget', { at, stripes: true, fps: 15 }) })
    const bar = await float(app, panel)
    const seen = visible(await seenAfter(panel, () => bar.locator('#face').click(), 6))
    const most = (what) => Math.max(...seen.map((one) => one[what]))
    t.diagnostic(`the wall changes by ${most('wall')} shades, and all of it by ${most('change')}`)
    assert.ok(most('rough') > 5 && most('change') > 1, 'no stripes, or the head does not move')
    assert.ok(most('wall') < 1, `the wall moves: it changes by ${most('wall')} shades`) // a move of 0.01 makes about 20
  })

  test('never has the stripes behind you with "Blur" chosen behind you, not even at first', async (t) => {
    const { app, panel } = await watched(t, { film: await filmed('stripes', { stripes: true }), faceBack: 'blur' })
    await panel.getByRole('tab', { name: 'Camera', exact: true }).click() // makes the radios that the test clicks later
    const roughest = (seen) => Math.max(...visible(seen).map(({ rough }) => rough))
    const bar = await float(app, panel)
    const first = await seenAfter(panel, () => bar.locator('#face').click(), 2)
    await behindYou(panel, 'Normal')
    await wait(1000)
    const from = await behindYou(panel, 'Blur')
    await wait(3000)
    const seen = await panel.evaluate(() => window.tell())
    const [sharp, again] = [seen[from - 1].rough, seen.slice(from)]
    t.diagnostic(`roughness of the wall: ${roughest(first)} and ${roughest(again)} with blur, ${sharp} without`)
    assert.ok(sharp > 5, `no stripes to begin with: ${sharp}`)
    assert.equal(again.at(-1).shown, 1, 'you are gone')
    assert.ok(roughest(first) < 0.3 * sharp && roughest(again) < 0.3 * sharp, 'the stripes are there at first')
  })

  test('waits for the light, and says in words why there is no picture', async (t) => {
    const { app, panel } = await watched(t, { follow: false })
    // It starts black, and needs a second to get used to the light.
    await panel.evaluate(() => {
      window.wakeUp = async () => {}
      window.paint((time) => `rgb(0 ${Math.min(180, Math.max(0, time - 300) * 0.25)} 0)`)
    })
    const bar = await float(app, panel)
    const light = visible(await seenAfter(panel, () => bar.locator('#face').click(), 1)).map(({ light }) => light)
    t.diagnostic(`light of the first picture ${light[0]}, of the last ${light.at(-1)}`)
    assert.ok(light[0] > 0.9 * light.at(-1), 'the first pictures are dark')

    const label = (page, selector) => page.locator(selector).evaluate((on) => on.ariaLabel)
    let blocked
    for (const [name, message, words, long, short] of [
      ['NotFoundError', 'Requested device not found', 'No camera found', /^No camera found\. Plug one in/, 'Not found'],
      ['NotReadableError', 'Could not start video source', 'Does not start', /^The camera does not start\./, 'In use'],
      ['AbortError', 'Timeout starting video source', 'No picture', /^The camera sends no picture\./, 'No picture'],
      ['NotAllowedError', 'Permission denied by system', 'Not allowed', /^(Windows|macOS) blocks the camera\. Allow Dulo to use it/, 'Not allowed']
    ]) {
      await panel.evaluate(([name, message]) => {
        window.camera = () => {
          throw new DOMException(message, name)
        }
        window.stream.getTracks().forEach((track) => track.stop())
      }, [name, message])
      const face = await got(() => room(app), 'the round window is there')
      await face.getByText(words, { exact: true }).waitFor()
      await until(async () => long.test(await label(bar, '#face')), `the bar says: ${name}`)
      blocked = name === 'NotAllowedError'
      // The page Record has the short words under the preview, with the camera.
      const group = panel.locator('[data-in="record"]').getByRole('group', { name: 'Camera', exact: true }).getByRole('button').first()
      assert.equal((await group.textContent()).trim(), short)
    }
    assert.ok(blocked)
    await button(bar, 'Open Dulo').click()
    await panel.getByText(/^(Windows|macOS) blocks the camera\. Allow Dulo to use it/).first().waitFor()
    await panel.getByRole('button', { name: /^Open (Windows settings|System Settings)$/ }).click()
    await until(() => app.evaluate(() => fake.opened.some((address) => /privacy/i.test(address))), 'the settings open')
  })

  test('is behind a closed shutter in a video that begins before the camera is ready', async (t) => {
    const { app, panel, folder } = await watched(t, { follow: false })
    await openTarget(app, panel)
    // The light never stays the same, so Dulo waits as long as it does at the most.
    await panel.evaluate(() => {
      window.wakeUp = () => new Promise((resolve) => (window.goOn = resolve))
      window.paint((time) => (time % 200 < 100 ? 'rgb(222 172 134)' : 'rgb(202 152 114)'))
    })
    await flip(panel, 'Camera')
    await panel.locator('.record').click()
    await until(() => countdownOf(app), 'the countdown opens')
    await until(() => panel.evaluate(() => Boolean(window.goOn)), 'the camera is asked') // on a Mac after the countdown has come
    await panel.evaluate(() => window.goOn())
    await started(app, panel)
    await wait(4000)
    await finish(panel)
    const file = await videoIn(folder)
    const circle = corner(await sizeOf(panel))
    const [blades, skin] = await Promise.all(['blades', 'skin'].map(async (colour) => (await look(panel, file, { circle, colour })).map((picture) => part(picture, circle))))
    const story = blades.map((one, i) => (one > 0.8 && skin[i] < 0.01 ? 'closed ' : skin[i] > 0.8 && one < 0.01 ? 'open ' : '? ')).join('')
    t.diagnostic(story)
    assert.match(story, /^(closed )+(\? ){0,3}(open )+$/)
  })

  test('is on the screen and in the video when it is switched on and "Record" is pressed at once', async (t) => {
    const { app, panel, folder } = await launch(t, { kind: 'window', face: false, mic: false, sound: false, film: await filmed('still') })
    await openTarget(app, panel)
    const bar = await float(app, panel)
    await bar.evaluate(() => ['face', 'record'].forEach((id) => document.getElementById(id).click())) // faster than a test can click
    await started(app, panel)
    await wait(3000)
    assert.ok(await windowOf(app, 'Your face'), 'not on the screen')
    const { circle, pictures } = await inCorner(panel, folder)
    assert.ok(part(pictures.at(-1), circle) > 0.1, 'not in the video')
  })

  test('comes each time it is switched on, also on a busy computer', async (t) => {
    // Not with watched(): its many pictures make Chromium clean up the memory, and that would bring back a camera that stands still.
    const { app, panel } = await launch(t, { face: false, mic: false, film: await filmed('still'), follow: false })
    await keepCameras(panel)
    const bar = await float(app, panel)
    for (let time = 1; time <= 6; time++) {
      await bar.locator('#face').click()
      await faceShows(app)
      assert.equal(await panel.evaluate(() => window.cameras.length), time, 'it stood still, and Dulo had to open it again')
      // Switched off just when a picture of it is on its way.
      await bar.evaluate((soon) => {
        setTimeout(() => document.getElementById('face').click(), soon)
        for (const end = performance.now() + 80; performance.now() < end; );
      }, 7 * time)
      await until(async () => !(await room(app)), 'it is off')
    }
  })

  test('is drawn at the place of the round window, and goes where that goes', async (t) => {
    const { app, panel, folder } = await launch(t, { mic: false, sound: false, film: await filmed('still') })
    if (await locked(t, app)) return
    // Something plain behind the two places, so that nothing on the screen looks like a face.
    await app.evaluate(async ({ BrowserWindow }) => {
      const back = new BrowserWindow({ x: 0, y: 0, width: 900, height: 420, frame: false, focusable: false, show: false, alwaysOnTop: true })
      await back.loadURL('data:text/html,<body style="background:blue">')
      back.showInactive()
    })
    // Started with the keys while Dulo is minimized, when the camera is off: the way most recordings begin.
    await until(() => panel.locator('.record').isEnabled(), 'the screens are listed')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.getTitle() === 'Dulo').minimize())
    await press(app, 'Alt+Shift+V')
    await until(() => countdownOf(app), 'the countdown opens')
    await roundWindow(app)
    await move(app, 'Your face', 30, 30)
    const bar = await child(panel, 'bar')
    await bar.locator('#time', { hasText: /^0:0\d$/ }).waitFor()
    await wait(2000)
    await move(app, 'Your face', 500, 60)
    await wait(2000)
    const { screen } = await windowOf(app, 'Your face')
    await finish(panel)

    const file = await videoIn(folder)
    const scale = (await sizeOf(panel))[0] / screen.width
    const at = (x, y) => ({ x: (x + 116 - screen.x) * scale, y: (y + 116 - screen.y) * scale, r: 106 * scale })
    for (const [circle, when, is] of [[at(30, 30), 0.5, true], [at(500, 60), 0.5, false], [at(30, 30), -0.3, false], [at(500, 60), -0.3, true]]) {
      const [picture] = await look(panel, file, { times: [when], circle, colour: 'skin' })
      assert.equal(part(picture, circle) > 0.1, is, `at ${Math.round(circle.x)}, ${Math.round(circle.y)}, second ${when}: ${part(picture, circle)}`)
    }
  })

  test('stays in the middle of its circle while you walk, unless "Keep me in the middle" is off', async (t) => {
    // A second on the left, a second to the right, a second there, a second back.
    const side = (time) => Math.max(-1, Math.min(1, 2 * Math.abs(((time + 2.5) % SECONDS) - 2) - 2))
    const film = await filmed('walk', { seconds: SECONDS, at: (time) => [320 + 120 * side(time), 165, 62] })
    // How far the middle of the face is from the middle of the circle, at most and on the whole, in radii.
    async function aside(follow) {
      const { panel, folder, app, bar } = await inWindow(t, { film, follow })
      await go(app, panel, bar)
      await wait(2 * SECONDS * 1000)
      const { circle, pictures } = await inCorner(panel, folder, { step: 0.25 })
      await app.close() // makes room for the next one
      const off = pictures.slice(6).map((picture) => Math.abs(picture.x - circle.x) / circle.r) // after it has found you
      assert.ok(pictures.every((picture) => part(picture, circle) > 0.03), 'the face is gone at times') // half of it at the least
      return { most: Math.max(...off), mean: off.reduce((sum, one) => sum + one, 0) / off.length }
    }
    const still = await aside(false)
    const following = await aside(true)
    t.diagnostic(`without following ${JSON.stringify(still)}, with ${JSON.stringify(following)}`)
    assert.ok(still.most > 0.5, `the film does not walk far enough: ${still.most}`)
    assert.ok(following.mean < 0.3 && following.mean < 0.6 * still.mean, `${JSON.stringify(following)} against ${JSON.stringify(still)}`)
  })

  test('fills the picture with Alt+Shift+F, and goes back', async (t) => {
    const { app, panel, folder, bar: ready } = await inWindow(t, { film: await filmed('still') })
    const bar = await go(app, panel, ready)
    const pressed = () => bar.locator('#big').getAttribute('aria-pressed')
    await wait(1500)
    await press(app, 'Alt+Shift+F')
    await until(async () => (await pressed()) === 'true', 'big')
    await wait(1500)
    await press(app, 'Alt+Shift+F')
    await until(async () => (await pressed()) === 'false', 'small again')
    await wait(1500)
    await finish(panel)
    const [width, height] = await sizeOf(panel)
    const blue = (await look(panel, await videoIn(folder), { colour: 'blue' })).map(({ n }) => n / (width * height))
    const shown = blue.map((one) => one.toFixed(2)).join()
    assert.ok(blue[0] > 0.9 && blue.at(-1) > 0.9, `the window is not there before and after: ${shown}`)
    assert.ok(blue.some((one) => one < 0.01), `the camera never fills the picture: ${shown}`)
  })

  test('is the whole camera picture in a video of "Only me" from the floating bar, also with a colour behind you', async (t) => {
    const film = await filmed('alone')
    const { app, panel } = await launch(t, { film, faceBack: '#204060', mic: false, sound: false, countdown: 0 })
    const bar = await float(app, panel)
    await faceShows(app)
    const list = bar.getByLabel('What to record')
    await list.dispatchEvent('pointerenter')
    await until(() => list.evaluate((list) => list.options.length > 0), 'it can be chosen')
    await list.selectOption({ label: 'Only me' })
    await bar.locator('.what').getByText('Only me').first().waitFor()
    await wait(500)
    await go(app, panel, bar)
    await wait(1500)
    await finish(panel)
    const [width, height] = await sizeOf(panel)
    near(width / height, 16 / 9, 0.02)
  })

  test('is not in the video while it is hidden, with the keys or the button, and there again afterwards', async (t) => {
    const { app, panel, folder, bar: ready } = await inWindow(t, { film: await filmed('still') })
    const bar = await go(app, panel, ready)
    const hidden = (on) => until(async () => (await bar.locator('#hide').getAttribute('aria-pressed')) === String(on), `hidden: ${on}`)
    await wait(1500)
    await press(app, 'Alt+Shift+H')
    await hidden(true)
    await until(async () => !(await windowOf(app, 'Your face')), 'the round window is gone')
    await press(app, 'Alt+Shift+F') // nor may it fill the picture now
    await wait(1500)
    await button(bar, 'Hide my face').click()
    await hidden(false)
    await faceShows(app)
    await wait(1500)
    const { circle, pictures } = await inCorner(panel, folder)
    assert.equal(await note(panel), '')
    const there = pictures.map((picture) => (part(picture, circle) > 0.1 ? 1 : 0)).join('')
    assert.match(there, /^1{3,}0{3,}1{3,}$/, 'there, gone and there again')
    const [width, height] = await sizeOf(panel)
    const blue = (await look(panel, await videoIn(folder), { colour: 'blue' })).map(({ n }) => n / (width * height))
    assert.ok(blue.every((one, i) => there[i] === '1' || one > 0.99), `something of it is left: ${blue}`)
  })

  for (const blur of [true, false]) {
    test(`has ${blur ? 'nothing' : 'all'} of the stripes behind you with "Behind you" ${blur ? 'blurred' : 'normal'}`, async (t) => {
      // Without following, so that both show the same part of the camera picture.
      const film = await filmed('stripes', { stripes: true })
      const { app, panel, folder, bar: ready } = await inWindow(t, { film, faceBack: blur ? 'blur' : 'none', follow: false })
      await go(app, panel, ready)
      await wait(2000)
      await finish(panel)
      const file = await videoIn(folder)
      const circle = corner(await sizeOf(panel))
      const [person] = await look(panel, file, { times: [-0.5], circle, colour: 'skin' })
      assert.ok(part(person, circle) > 0.04, `you are gone: ${part(person, circle)}`)
      // Left of the head, where only the wall is.
      const wall = { x: circle.x - 0.65 * circle.r, y: circle.y - 0.1 * circle.r, r: 0.22 * circle.r }
      const [{ rough }] = await look(panel, file, { times: [-0.5], circle: wall })
      t.diagnostic(`roughness of the wall: ${rough}`)
      if (blur) assert.ok(rough < 5, `the stripes are still there: ${rough}`)
      else assert.ok(rough > 12, `no stripes to begin with: ${rough}`)
    })
  }

  async function unpluggable(t) {
    const dulo = await launch(t, { kind: 'window', face: false, mic: false, sound: false, film: await filmed('still') })
    await openTarget(dulo.app, dulo.panel)
    await keepCameras(dulo.panel)
    const bar = await float(dulo.app, dulo.panel)
    await bar.locator('#face').click()
    await faceShows(dulo.app)
    await go(dulo.app, dulo.panel, bar)
    await wait(1500)
    return dulo
  }
  const unplug = (panel) => panel.evaluate(() => window.cameras.at(-1).getVideoTracks()[0].stop())

  test('comes back by itself after the camera was unplugged', async (t) => {
    const { panel, folder } = await unpluggable(t)
    await unplug(panel)
    await until(() => panel.evaluate(() => window.cameras.length === 2), 'the camera is opened again')
    await wait(3000) // on a busy computer it takes a while until its picture is worth showing
    const { circle, pictures } = await inCorner(panel, folder)
    assert.equal(await note(panel), '')
    const there = pictures.map((picture) => (part(picture, circle) > 0.1 ? 1 : 0)).join('')
    assert.match(there, /^1+0+1+$/, 'there, gone and there again')
  })

  test('is missing from the end of a recording without the camera, and Dulo says so', async (t) => {
    const { panel, folder } = await unpluggable(t)
    await panel.evaluate(() => (window.gone = true))
    await unplug(panel)
    await wait(3000)
    const { circle, pictures } = await inCorner(panel, folder)
    await says(panel, /^Recorded without your face\./)
    assert.ok(part(pictures[0], circle) > 0.1, 'no face at the start')
    near(part(pictures.at(-1), circle), 0, 0.01) // not the last picture that the camera sent
  })
})

describe('what is behind you, your look and the shape', { concurrency: 1, timeout: 600_000 }, () => {
  // What the round window shows at its left rim, where only the wall is, once the shutter is open: [red, green, blue].
  const rim = (app) =>
    got(async () => (await room(app))?.evaluate(() => {
      const canvas = document.querySelector('canvas')
      if (!canvas?.clientWidth || !canvas.width || !canvas.height) return
      const [red, green, blue] = canvas.getContext('2d').getImageData(0.05 * canvas.width, canvas.height / 2, 1, 1).data
      return Math.max(red, green, blue) - Math.min(red, green, blue) > 12 ? [red, green, blue] : undefined // the blades of the shutter are grey
    }).catch(() => undefined), 'the camera shows', 60)

  test('a colour behind you is that colour, and none of the wall', async (t) => {
    const { app } = await inWindow(t, { film: await filmed('stripes', { stripes: true }), faceBack: '#00c040', follow: false })
    await rim(app)
    await wait(700) // until the shutter is open all the way
    const [red, green, blue] = await rim(app)
    t.diagnostic(`the rim: ${[red, green, blue]}`)
    near(red, 0, 6)
    near(green, 0xc0, 6)
    near(blue, 0x40, 6)
  })

  test('with "Colour" at -100 the picture is black and white', async (t) => {
    const { app } = await inWindow(t, { film: await filmed('still'), faceVivid: -100, faceLight: 40, follow: false }, false)
    const grey = await got(async () => (await room(app))?.evaluate(() => {
      const canvas = document.querySelector('canvas')
      if (!canvas?.clientWidth || !canvas.width || !canvas.height) return
      const { data } = canvas.getContext('2d').getImageData(0, canvas.height / 2, canvas.width, 1)
      let [most, light] = [0, 0]
      for (let i = 0; i < data.length; i += 4) [most, light] = [Math.max(most, Math.abs(data[i] - data[i + 2])), Math.max(light, data[i + 1])]
      return light > 150 ? [most] : undefined // the skin is there
    }).catch(() => undefined), 'the camera shows', 60)
    t.diagnostic(`red and blue differ by ${grey} at most`)
    assert.ok(grey[0] <= 3, `there is colour left: ${grey}`)
  })

  test('the window of a wide and of a tall face has that shape', async (t) => {
    for (const [faceShape, shape] of [['wide', 16 / 9], ['tall', 3 / 4]]) {
      const { app } = await inWindow(t, { film: await filmed('still'), faceShape })
      await roundWindow(app)
      const { width, height } = await got(async () => (await room(app))?.evaluate(() => {
        const disc = document.querySelector('main')
        if (!disc) return
        const { width, height } = disc.getBoundingClientRect()
        return width > 50 && { width, height }
      }).catch(() => undefined), 'the face has a size')
      t.diagnostic(`${faceShape}: ${width} x ${height}`)
      near(width / height, shape, 0.02)
      await app.close()
    }
  })
})

test('"Can’t hear you" comes after some seconds of silence, and goes with the first sound', { timeout: 600_000 }, async (t) => {
  const voice = path.join(await folderFor('voice'), 'voice.wav')
  await quietThenLoud(voice)
  const { app, panel } = await launch(t, { kind: 'window', face: false, sound: false, voice })
  await openTarget(app, panel)
  const bar = await begin(app, panel)
  const deaf = bar.getByText('Can’t hear you').or(bar.getByText("Can't hear you"))
  await wait(3000)
  assert.equal(await deaf.isVisible(), false, 'too soon')
  await deaf.waitFor({ timeout: 10_000 })
  assert.match(await bar.locator('#time').textContent(), /^0:(0[6-9]|1\d)$/)
  await deaf.waitFor({ state: 'hidden' })
  await finish(panel)
  assert.equal(await note(panel), '')
})
