// Drives the real app and looks into the videos. The screen is real; Chromium simulates the camera and microphone.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, open, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { describe, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import electron from 'electron'
import { EncodedPacketSink, FilePathSource, Input, MP4 } from 'mediabunny'
import { chromium } from 'playwright-core'
import { cutVideo, finalize, keyTimes } from '../src/finalize.js'
import { firsts } from '../src/settings.js'
import { fakeGoogle } from './fake-google.js'
import {
  begin, button, finish, flip, folderFor, launch, look, movingFace, near, note, openTarget, press, quietThenLoud, root, saved, says, started,
  until, videoIn
} from './fake-camera.js'

const closeWindow = (app, title) =>
  app.evaluate(({ BrowserWindow }, title) => BrowserWindow.getAllWindows().find((window) => window.getTitle() === title).close(), title)

const stored = async (data) => JSON.parse(await readFile(path.join(data, 'settings.json'), 'utf8'))

const isBlue = ([red, green, blue]) => blue > 200 && red < 60 && green < 60

async function onlyVideo(folder) {
  const files = await readdir(folder)
  assert.equal(files.length, 1, `expected one video, found ${files}`)
  assert.match(files[0], /^Dulo \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.mp4$/)
  return path.join(folder, files[0])
}

async function boxes(path) {
  const file = await open(path)
  const names = []
  const { size } = await file.stat()
  for (let at = 0; at < size; ) {
    const { buffer } = await file.read(Buffer.alloc(16), 0, 16, at)
    names.push(buffer.toString('latin1', 4, 8))
    at += buffer.readUInt32BE(0) === 1 ? Number(buffer.readBigUInt64BE(8)) : buffer.readUInt32BE(0) || size
  }
  await file.close()
  return names
}

async function inspect(path) {
  const input = new Input({ source: new FilePathSource(path), formats: [MP4] })
  const tracks = await input.getTracks()
  const video = await input.getPrimaryVideoTrack()
  const times = []
  for await (const { timestamp } of new EncodedPacketSink(video).packets()) times.push(timestamp)
  const result = {
    times,
    longestGap: Math.max(...times.slice(1).map((time, i) => time - times[i])), // between two pictures
    codecs: await Promise.all(tracks.map((track) => track.getCodec())),
    size: [await video.getDisplayWidth(), await video.getDisplayHeight()],
    seconds: await Promise.all(tracks.map((track) => track.computeDuration())),
    boxes: await boxes(path)
  }
  input.dispose()
  return result
}

// Records and keeps the newest time Dulo shows on the floating bar, which closes as soon as the recording ends.
async function start(app, panel) {
  const bar = await begin(app, panel)
  await bar.evaluate(() => {
    const time = document.getElementById('time')
    const keep = () => {
      if (/^\d+:\d\d$/.test(time.textContent)) opener.__shownTime = time.textContent
    }
    keep()
    new MutationObserver(keep).observe(time, { childList: true, characterData: true, subtree: true })
  })
  return bar
}

// Picks an area in logical pixels of the primary screen through the real area picker.
async function pickArea(app, panel, rect) {
  const { id: displayId, bounds } = await app.evaluate(({ screen }) => {
    const { id, bounds } = screen.getPrimaryDisplay()
    return { id: String(id), bounds }
  })
  await panel.evaluate((id) => { window.choice = dulo.pickArea(id) }, displayId)
  let page
  await until(() => (page = app.windows().find((w) => !w.isClosed() && w.url().includes('area.html'))), 'the area picker opens')
  await page.locator('#selection').waitFor({ timeout: 10_000 })
  await until(async () => {
    const [w, h] = await page.evaluate(() => [innerWidth, innerHeight]).catch(() => [0, 0])
    return Math.abs(w - bounds.width) <= 2 && Math.abs(h - bounds.height) <= 2
  }, 'the area picker fills the screen')
  const box = await page.locator('#selection').boundingBox()
  // If our start point lands inside the default box, drag a tiny box in the top-left corner first so the next drag draws fresh.
  if (box && rect.x >= box.x && rect.x <= box.x + box.width && rect.y >= box.y && rect.y <= box.y + box.height) {
    await page.mouse.move(4, 4)
    await page.mouse.down()
    await page.mouse.move(40, 40, { steps: 2 })
    await page.mouse.up()
    await wait(50)
  }
  await page.mouse.move(rect.x, rect.y)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width, rect.y + rect.height, { steps: 3 })
  await page.mouse.up()
  await page.locator('button').evaluate((button) => button.click())
  return panel.evaluate(() => window.choice)
}

// The whole recording is in the video when the video is as long as the time Dulo shows. Not when it is as long as
// the test has waited: on a busy computer the test itself is late.
async function isWhole(panel, folder) {
  const video = await inspect(await onlyVideo(folder))
  const [, mins, secs] = (await panel.evaluate(() => window.__shownTime)).match(/^(\d+):(\d\d)$/)
  const shown = Number(mins) * 60 + Number(secs)
  for (const seconds of video.seconds) near(seconds, shown + 0.5, 0.8) // that clock rounds down
  assert.ok(video.seconds[0] > 2)
  return video
}

// Colour of one spot in the finished video at a time, as [red, green, blue]. x and y go from 0 to 1.
const colour = (panel, x, y, time = 0) =>
  panel.locator('[data-in="video"] video').evaluate(async (video, [x, y, time]) => {
    const once = (name) => new Promise((done) => video.addEventListener(name, done, { once: true }))
    if (video.readyState < 2) await once('loadeddata')
    if (Math.abs(video.currentTime - time) > 0.001) {
      video.currentTime = time
      await once('seeked')
    }
    const pen = new OffscreenCanvas(1, 1).getContext('2d')
    pen.drawImage(video, x * video.videoWidth, y * video.videoHeight, 1, 1, 0, 0, 1, 1)
    return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)]
  }, [x, y, time])

// Decodes the audio track of a finished video at 48 kHz and measures loudness, peak, tone energy and the first loud moment.
async function audioStats(panel, file, { from = 0, to, beepThreshold = 0.04, freqs = [] } = {}) {
  const bytes = (await readFile(file)).toString('base64')
  return panel.evaluate(async ({ bytes, from, to, beepThreshold, freqs }) => {
    const { buffer } = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))
    const decoded = await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(buffer)
    const rate = decoded.sampleRate
    const samples = decoded.getChannelData(0)
    const start = Math.max(0, Math.floor(from * rate))
    const end = Math.min(samples.length, to === undefined ? samples.length : Math.floor(to * rate))
    let sumSq = 0
    let peak = 0
    let clipped = 0
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i])
      if (a > peak) peak = a
      if (a >= 0.999) clipped++
    }
    for (let i = start; i < end; i++) sumSq += samples[i] * samples[i]
    const rms = end > start ? Math.sqrt(sumSq / (end - start)) : 0

    // First 10 ms window whose RMS crosses beepThreshold.
    let beepAt = -1
    const win = Math.round(rate * 0.01)
    for (let i = start; i + win <= end; i += Math.round(win / 2)) {
      let sq = 0
      for (let j = i; j < i + win; j++) sq += samples[j] * samples[j]
      if (Math.sqrt(sq / win) >= beepThreshold) {
        beepAt = i / rate
        break
      }
    }

    // DFT magnitude at requested frequencies inside [start, end).
    const tone = {}
    const n = Math.min(end - start, rate * 2)
    for (const hz of freqs) {
      let re = 0
      let im = 0
      const step = (2 * Math.PI * hz) / rate
      for (let i = 0; i < n; i++) {
        const s = samples[start + i]
        re += s * Math.cos(step * i)
        im += s * Math.sin(step * i)
      }
      tone[hz] = n ? (2 * Math.hypot(re, im)) / n : 0
    }
    return { rms, peak, clipped, beepAt, tone, duration: samples.length / rate }
  }, { bytes, from, to, beepThreshold, freqs })
}

// Writes a mono 48 kHz 16-bit WAV file from sample(t) returning values in [-1, 1].
async function writeWav(file, seconds, sampleAt, rate = 48_000) {
  const count = Math.round(seconds * rate)
  const wav = Buffer.alloc(44 + count * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  for (const [value, at, bytes] of [[16, 16, 4], [1, 20, 2], [1, 22, 2], [rate, 24, 4], [rate * 2, 28, 4], [2, 32, 2], [16, 34, 2]]) wav.writeUIntLE(value, at, bytes)
  wav.write('data', 36)
  wav.writeUInt32LE(count * 2, 40)
  for (let i = 0; i < count; i++) wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sampleAt(i / rate, i))) * 32_767), 44 + i * 2)
  await writeFile(file, wav)
}

// Decodes one frame at `time` inside the page and returns { width, height, data } (RGBA Buffer) in Node.
async function readFrame(panel, file, time) {
  const bytes = (await readFile(file)).toString('base64')
  const { width, height, rgba } = await panel.evaluate(async ({ bytes, time }) => {
    const { Input, BufferSource, MP4, VideoSampleSink } = await import('../node_modules/mediabunny/dist/bundles/mediabunny.min.mjs')
    const input = new Input({ source: new BufferSource(Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))), formats: [MP4] })
    const track = await input.getPrimaryVideoTrack()
    const [width, height] = [await track.getDisplayWidth(), await track.getDisplayHeight()]
    const pen = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
    let out
    for await (const sample of new VideoSampleSink(track).samplesAtTimestamps([time])) {
      sample.draw(pen, 0, 0, width, height)
      sample.close()
      const pixels = pen.getImageData(0, 0, width, height).data
      let bin = ''
      for (let i = 0; i < pixels.length; i += 32_768) bin += String.fromCharCode(...pixels.subarray(i, i + 32_768))
      out = btoa(bin)
    }
    input.dispose()
    return { width, height, rgba: out }
  }, { bytes, time })
  return { width, height, data: Buffer.from(rgba, 'base64') }
}

const pixelAt = ({ data, width, height }, x, y) => {
  const cx = Math.max(0, Math.min(width - 1, Math.round(x)))
  const cy = Math.max(0, Math.min(height - 1, Math.round(y)))
  const i = 4 * (cy * width + cx)
  return [data[i], data[i + 1], data[i + 2]]
}

// How loud the finished video is, in each half of a second: 1 with sound, 0 when it is silent, and ? for something in between.
async function loudness(panel, file) {
  const bytes = (await readFile(file)).toString('base64')
  const peaks = await panel.evaluate(async (bytes) => {
    const { buffer } = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))
    const samples = (await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(buffer)).getChannelData(0)
    return Array.from({ length: Math.floor(samples.length / 24_000) }, (_, i) => samples.subarray(i * 24_000, (i + 1) * 24_000).reduce((peak, one) => Math.max(peak, Math.abs(one)), 0))
  }, bytes)
  return peaks.map((peak) => (peak > 0.02 ? 1 : peak < 0.001 ? 0 : '?')).join('')
}

// Stands in for the graphics chip, so that a test is the same on every computer: the processor does its work. A 'broken' chip
// refuses each picture, a 'hung' one takes it and never answers.
const chipIs = (panel, state) =>
  panel.evaluate((state) => {
    const known = window.chip
    window.chip = state
    if (known) return
    const Real = VideoEncoder
    const plain = (config) => ({ ...config, hardwareAcceleration: 'no-preference' })
    window.VideoEncoder = class extends Real {
      static isConfigSupported = (config) => Real.isConfigSupported(plain(config))
      taken = 0
      get encodeQueueSize() {
        return super.encodeQueueSize + this.taken
      }
      configure(config) {
        this.onChip = config.hardwareAcceleration === 'prefer-hardware'
        super.configure(plain(config))
      }
      encode(...picture) {
        if (this.onChip && window.chip === 'broken') throw new DOMException('broken', 'EncodingError')
        if (this.onChip && window.chip === 'hung') this.taken++
        else super.encode(...picture)
      }
      flush() {
        return this.onChip && window.chip === 'hung' ? new Promise(() => {}) : super.flush()
      }
    }
  }, state)

const WINDOW = { kind: 'window', face: false, mic: false, sound: false }

describe('recording', { concurrency: Number(process.env.DULO_TESTS) || 3, timeout: 600_000 }, () => {
  test('the whole screen, without the paused part, as a normal MP4', async (t) => {
    const { app, panel, folder } = await launch(t)
    const size = await app.evaluate(({ screen }) => {
      const { size, scaleFactor } = screen.getPrimaryDisplay()
      return [Math.round(size.width * scaleFactor), Math.round(size.height * scaleFactor)]
    })
    const bar = await start(app, panel)
    const began = Date.now()
    await wait(3000)
    await bar.getByRole('button', { name: 'Pause' }).click()
    await wait(4000)
    await bar.getByRole('button', { name: 'Resume' }).click()
    await wait(2000)
    await bar.getByRole('button', { name: 'Stop' }).click()
    const took = (Date.now() - began) / 1000
    await saved(panel)

    const video = await isWhole(panel, folder)
    assert.deepEqual(video.codecs.sort(), ['aac', 'avc'])
    assert.deepEqual(video.size, size)
    assert.ok(video.seconds[0] < took - 2, `${video.seconds[0]} of ${took} seconds, so the pause is in the video`)
    assert.ok(!video.boxes.includes('moof'), 'still fragmented')
    assert.ok(video.boxes.indexOf('moov') < video.boxes.indexOf('mdat'), 'index is not at the front')
  })

  test('one window, with the face where the settings put it', async (t) => {
    const { app, panel, folder } = await launch(t, { kind: 'window', faceX: 0, faceY: 0 })
    await openTarget(app, panel)
    const scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)
    await start(app, panel)
    await wait(2500)
    await finish(panel)

    const video = await inspect(await onlyVideo(folder))
    near(video.size[0], 640 * scale, 2)
    near(video.size[1], 400 * scale, 2)
    assert.ok(isBlue(await colour(panel, 0.5, 0.5)), 'the window is not in the picture')
    assert.ok(!isBlue(await colour(panel, 0.09, 0.144)), 'no face at the top left')
    assert.ok(isBlue(await colour(panel, 0.91, 0.144)), 'a face at the top right too')
  })

  test('a window on a background, square, with space around it and the face', async (t) => {
    const { app, panel, folder } = await launch(t, { ...WINDOW, face: true, back: '#ff8800', padding: 10, ratio: '1:1', faceX: 0, faceY: 0, faceShape: 'square', shade: 0 })
    await openTarget(app, panel)
    const scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)
    await start(app, panel)
    await wait(2000)
    await finish(panel)
    const { size } = await inspect(await onlyVideo(folder))
    near(size[0], 400 * scale, 2)
    assert.equal(size[0], size[1])
    const isOrange = ([red, green, blue]) => red > 220 && Math.abs(green - 0x88) < 25 && blue < 50
    const at = (x, y) => colour(panel, x, y, 0.5)
    // The window is 640 by 400 in a square with a tenth of space: from 0.1 to 0.9, and from 0.25 to 0.75.
    assert.ok(isBlue(await at(0.5, 0.5)) && isBlue(await at(0.12, 0.7)) && isBlue(await at(0.88, 0.3)), 'the window is not in its place')
    for (const [x, y] of [[0.05, 0.5], [0.95, 0.5], [0.5, 0.2], [0.5, 0.8]]) assert.ok(isOrange(await at(x, y)), `no background at ${x}, ${y}`)
    assert.ok(!isOrange(await at(0.14, 0.14)), 'no face at the top left')
  })

  test('an area of the screen, with clicks and the zoom only inside of it', async (t) => {
    const { app, panel, folder, data } = await launch(t, { ...WINDOW, kind: 'area', countdown: 0 })
    // Only our own window is looked at: the area lies in the middle of it.
    const rect = await app.evaluate(async ({ BrowserWindow, screen }) => {
      const target = new BrowserWindow({ title: 'Dulo test area', width: 800, height: 600, frame: false, show: false, alwaysOnTop: true, webPreferences: { backgroundThrottling: false } })
      const half = 'position:fixed;inset:0 50% 0 0;background:#00ff00'
      await target.loadURL(`data:text/html,${encodeURIComponent(`<body style="margin:0;background:white"><i style="${half}">`)}`)
      target.showInactive()
      const [{ x, y }, { bounds }] = [target.getBounds(), screen.getPrimaryDisplay()]
      return { x: x + 200 - bounds.x, y: y + 150 - bounds.y, width: 400, height: 300 }
    })
    const area = await pickArea(app, panel, rect)
    const bar = await start(app, panel)
    await wait(1200)
    const inside = (x, y) => ({ x: area.x + x * area.width, y: area.y + y * area.height })
    await point(app, { at: inside(0.75, 0.25), clicked: true })
    await wait(1000)
    for (let i = 0; i < 2; i++) await point(app, { at: { x: area.x / 2, y: 0.5 }, clicked: true })
    await wait(1000)
    assert.equal(await closer(bar), 'false', 'a click outside of the area zooms')
    await finish(panel)
    const file = await videoIn(folder)
    const { size: [width, height] } = await inspect(file)
    const scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)
    near(width, 400 * scale, 2)
    near(height, 300 * scale, 2)
    const [left, right] = [await colour(panel, 0.4, 0.5, 0.5), await colour(panel, 0.6, 0.5, 0.5)]
    assert.ok(left[1] > 230 && left[0] < 60 && Math.min(...right) > 230, `not our area: ${left} and ${right}`)
    const half = { x: 0.75 * width, y: 0.5 * height, r: 0.2 * width }
    const ringed = (await look(panel, file, { step: 0.05, colour: 'ring', circle: half })).filter(({ n }) => n > 40)
    assert.ok(ringed.length, 'no ring')
    near(ringed[0].x, 0.75 * width, 6)
    near(ringed[0].y, 0.25 * height, 6)
    assert.ok(ringed.at(-1).time - ringed[0].time < 0.6, 'a ring for the clicks outside')
    assert.ok(data)
  })

  test('only the person, upright, with the sound of the computer', async (t) => {
    const film = path.join(await folderFor('film'), 'face.y4m')
    await movingFace(film, { width: 1280, height: 720, seconds: 1, at: () => [640, 330, 124] })
    const { app, panel, folder } = await launch(t, { kind: 'camera', mic: false, ratio: '9:16', film })
    await panel.evaluate(() => {
      window.asked = []
      const ask = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getDisplayMedia = async (wish) => {
        const stream = await ask(wish)
        window.asked.push(stream)
        return stream
      }
    })
    await start(app, panel)
    await wait(2500)
    const seen = await panel.evaluate(() => window.asked.map((stream) => stream.getTracks().map(({ kind, readyState, label }) => `${kind} ${readyState}`)))
    assert.deepEqual(seen, [['audio live', 'video ended']], 'a screen is filmed as well')
    await finish(panel)
    const file = await onlyVideo(folder)
    const video = await isWhole(panel, folder)
    assert.deepEqual(video.size, [720, 1280])
    assert.deepEqual(video.codecs.sort(), ['aac', 'avc'])
    assert.ok(video.times.length > 20 * video.seconds[0], `only ${video.times.length} pictures`)
    const [face] = await look(panel, file, { times: [2], colour: 'skin' })
    near(face.x, 360, 40)
    assert.equal(await note(panel), '')
  })

  test('only the person, without computer sound or microphone, filling the picture', async (t) => {
    const film = path.join(await folderFor('film'), 'face.y4m')
    await movingFace(film, { width: 1280, height: 720, seconds: 1, at: () => [640, 330, 124] })
    const { app, panel, folder } = await launch(t, { kind: 'camera', mic: false, sound: false, film, countdown: 0 })
    await panel.evaluate(() => {
      window.asked = 0
      const ask = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getDisplayMedia = async (wish) => {
        window.asked++
        return ask(wish)
      }
    })
    await start(app, panel)
    await wait(2500)
    assert.equal(await panel.evaluate(() => window.asked), 0, 'getDisplayMedia was called without computer sound')
    await finish(panel)
    const file = await onlyVideo(folder)
    const video = await isWhole(panel, folder)
    assert.deepEqual(video.size, [1280, 720])
    assert.deepEqual(video.codecs, ['avc'])
    const [face] = await look(panel, file, { times: [1.5], colour: 'skin' })
    near(face.x, 640, 50)
    assert.ok(face.wide > 150 && face.high > 200, `face did not fill the picture: ${face.wide}x${face.high}`)
    const corner = await colour(panel, 0.05, 0.05, 1.5)
    assert.ok(corner[0] > 70 && corner[1] > 80 && corner[2] > 100, `unexpected corner colour (not camera background): ${corner}`)
    assert.equal(await note(panel), '')
  })

  test('an area of the screen at 125 % scale captures the exact chosen pixels', async (t) => {
    const { app, panel, folder } = await launch(t, { ...WINDOW, kind: 'area', countdown: 0 })
    const { rect, scale } = await app.evaluate(async ({ BrowserWindow, screen }) => {
      const { bounds, scaleFactor } = screen.getPrimaryDisplay()
      const target = new BrowserWindow({
        title: 'Dulo test area 125', x: bounds.x + 40, y: bounds.y + 40, width: 520, height: 420,
        frame: false, show: false, alwaysOnTop: true, webPreferences: { backgroundThrottling: false }
      })
      const html = '<body style="margin:0;background:#ff0000">' +
        '<div style="position:fixed;left:60px;top:60px;width:200px;height:300px;background:#00ff00"></div>' +
        '<div style="position:fixed;left:260px;top:60px;width:200px;height:300px;background:#0000ff"></div>'
      await target.loadURL(`data:text/html,${encodeURIComponent(html)}`)
      target.showInactive()
      const { x, y } = target.getBounds()
      return { rect: { x: x + 60 - bounds.x, y: y + 60 - bounds.y, width: 400, height: 300 }, scale: scaleFactor }
    })
    await pickArea(app, panel, rect)
    await start(app, panel)
    await wait(1500)
    await finish(panel)
    const file = await videoIn(folder)
    const { size: [width, height] } = await inspect(file)
    assert.equal(width % 2, 0)
    assert.equal(height % 2, 0)
    near(width, 400 * scale, 4)
    near(height, 300 * scale, 4)
    // Every edge inside the crop must be green (left) or blue (right), with zero red border leaking in.
    const frame = await readFrame(panel, file, 0.5)
    const px = (fx, fy) => pixelAt(frame, fx * (frame.width - 1), fy * (frame.height - 1))
    const check = {
      leftEdge: px(0.03, 0.5), leftTop: px(0.25, 0.04), leftBottom: px(0.25, 0.96),
      rightEdge: px(0.97, 0.5), rightTop: px(0.75, 0.04), rightBottom: px(0.75, 0.96)
    }
    for (const key of ['leftEdge', 'leftTop', 'leftBottom']) {
      const [r, g, b] = check[key]
      assert.ok(g > 220 && r < 60 && b < 60, `${key} was not green: ${check[key]}`)
    }
    for (const key of ['rightEdge', 'rightTop', 'rightBottom']) {
      const [r, g, b] = check[key]
      assert.ok(b > 220 && r < 60 && g < 60, `${key} was not blue: ${check[key]}`)
    }
  })

  test('a colour background with padding, round corners and shadow', async (t) => {
    const { app, panel, folder } = await launch(t, { ...WINDOW, back: '#2f7bf0', padding: 12, corners: 40, shade: 100, ratio: '16:9', countdown: 0 })
    await openTarget(app, panel, { body: '<body style="margin:0;background:#ffffff">' })
    await start(app, panel)
    await wait(1500)
    await finish(panel)
    const file = await onlyVideo(folder)
    const { size: [width, height] } = await inspect(file)
    assert.equal(width % 2, 0)
    assert.equal(height % 2, 0)
    near(width / height, 16 / 9, 0.015)

    const frame = await readFrame(panel, file, 0.5)
    const px = (x, y) => pixelAt(frame, x, y)
    const isWhite = ([r, g, b]) => r > 235 && g > 235 && b > 235
    let [left, right, top, bottom] = [width, 0, height, 0]
    const [midX, midY] = [Math.floor(width / 2), Math.floor(height / 2)]
    for (let x = 0; x < width; x++) if (isWhite(px(x, midY))) { left = Math.min(left, x); right = Math.max(right, x) }
    for (let y = 0; y < height; y++) if (isWhite(px(midX, y))) { top = Math.min(top, y); bottom = Math.max(bottom, y) }
    const measured = {
      left, right, top, bottom,
      stageLeft: px(width * 0.03, midY),
      stageTop: px(midX, 4),
      belowWindow: px(midX, Math.min(height - 2, bottom + 6)),
      cornerPixel: px(left + 2, top + 2),
      insideCorner: px(left + 24, top + 24)
    }
    near((measured.left + measured.right) / 2, width / 2, 3)
    near((measured.top + measured.bottom) / 2, height / 2, 3)
    near((measured.right - measured.left) / (measured.bottom - measured.top), 640 / 400, 0.05)
    near(measured.top, Math.round(height * 0.12), 4)
    // Stage colour is #2f7bf0 (47, 123, 240).
    near(measured.stageLeft[0], 0x2f, 25)
    near(measured.stageLeft[1], 0x7b, 25)
    near(measured.stageLeft[2], 0xf0, 25)
    // Round corner clips the outer corner pixel of the white box, while inside is white.
    assert.ok(measured.cornerPixel[0] < 200, `corner was not rounded: ${measured.cornerPixel}`)
    assert.ok(measured.insideCorner[0] > 235 && measured.insideCorner[1] > 235 && measured.insideCorner[2] > 235, `inside corner not white: ${measured.insideCorner}`)
    // Shadow darkens the background below the window compared to pure stage background at the top edge.
    const bright = ([r, g, b]) => r + g + b
    assert.ok(bright(measured.belowWindow) < bright(measured.stageTop) - 25, `no shadow below window: below=${measured.belowWindow} top=${measured.stageTop}`)
  })

  test('a wallpaper background across all video shapes keeps the window centered, even and with the face on the stage', async (t) => {
    const film = path.join(await folderFor('film'), 'face.y4m')
    await movingFace(film, { width: 640, height: 360, seconds: 1 })
    const { app, panel, folder } = await launch(t, {
      ...WINDOW, face: true, back: 'blue-silk', padding: 10, corners: 14, shade: 50, faceX: 1, faceY: 1, faceSize: 232, countdown: 0, film
    })
    await openTarget(app, panel, { body: '<body style="margin:0;background:#00ff00">' })
    const shapes = [['16:9', 16 / 9], ['4:3', 4 / 3], ['1:1', 1], ['4:5', 4 / 5], ['9:16', 9 / 16]]
    for (const [ratio, expected] of shapes) {
      await panel.getByRole('radio', { name: ratio, exact: true }).check()
      await start(app, panel)
      await wait(1200)
      await finish(panel)
      const file = await videoIn(folder)
      const { size: [width, height] } = await inspect(file)
      assert.equal(width % 2, 0, `${ratio} width not even: ${width}`)
      assert.equal(height % 2, 0, `${ratio} height not even: ${height}`)
      near(width / height, expected, 0.02)

      const frame = await readFrame(panel, file, 0.5)
      const px = (x, y) => pixelAt(frame, x, y)
      const isGreen = ([r, g, b]) => g > 200 && r < 80 && b < 80
      let [left, right, top, bottom] = [width, 0, height, 0]
      const [midX, midY] = [Math.floor(width / 2), Math.floor(height / 2)]
      for (let x = 0; x < width; x++) if (isGreen(px(x, midY))) { left = Math.min(left, x); right = Math.max(right, x) }
      for (let y = 0; y < height; y++) if (isGreen(px(midX, y))) { top = Math.min(top, y); bottom = Math.max(bottom, y) }
      // Expected center of face at faceX=1, faceY=1 with faceSize=232 and MARGIN=0.024.
      const short = Math.min(width, height)
      const side = 0.232 * short
      const margin = 0.024 * short
      const fx = Math.round(width - margin - side / 2)
      const fy = Math.round(height - margin - side / 2)
      let skin = 0
      const rad = Math.round(side * 0.4)
      for (let dy = -rad; dy <= rad; dy += 2) {
        for (let dx = -rad; dx <= rad; dx += 2) {
          const [r, g, b] = px(fx + dx, fy + dy)
          if (r > 130 && r - g > 20 && g - b > 10) skin++
        }
      }
      const measured = { left, right, top, bottom, topLeftStage: px(8, 8), skin }
      near((measured.left + measured.right) / 2, width / 2, 4)
      near((measured.top + measured.bottom) / 2, height / 2, 4)
      near((measured.right - measured.left) / (measured.bottom - measured.top), 640 / 400, 0.06)
      assert.ok(measured.topLeftStage[0] + measured.topLeftStage[1] + measured.topLeftStage[2] > 20, `${ratio} wallpaper is black: ${measured.topLeftStage}`)
      assert.ok(measured.skin > 20, `${ratio} face not found on stage at bottom-right (skin=${measured.skin})`)
      if (ratio !== shapes.at(-1)[0]) await button(panel, 'Record again').click()
    }
  })

  test('60 pictures a second for who wants them', async (t) => {
    const { app, panel, folder } = await launch(t, { ...WINDOW, fps: 60 })
    const box = '<div style="width:100px;height:100px;background:red;animation:go 4s linear infinite alternate">'
    await openTarget(app, panel, { body: `<style>@keyframes go { to { translate: 540px } }</style><body style="margin:0;background:white">${box}` })
    await start(app, panel)
    await wait(3000)
    await finish(panel)
    const { times, seconds } = await inspect(await onlyVideo(folder))
    t.diagnostic(`${(times.length / seconds[0]).toFixed(1)} pictures a second`)
    assert.ok(times.length / seconds[0] > 40, `${times.length} pictures in ${seconds[0]} s`)
  })

  // The screen and the camera both send pictures. At the wrong moments, some of the screen would be there twice, others not at all.
  test('a moving window as smoothly as without the face', async (t) => {
    const { app, panel, folder } = await launch(t, { kind: 'window', mic: false, sound: false })
    const box = '<div style="width:100px;height:100px;background:red;animation:go 4s linear infinite alternate">'
    await openTarget(app, panel, { body: `<style>@keyframes go { to { translate: 540px } }</style><body style="margin:0;background:white">${box}` })
    await start(app, panel)
    await wait(4000)
    await finish(panel)
    const file = await onlyVideo(folder)
    const places = (await look(panel, file, { times: (await inspect(file)).times })).map(({ x }) => x)
    const still = places.filter((x, i) => Math.abs(x - places[i - 1]) < 0.5).length
    assert.ok(still < places.length / 8, `${still} of ${places.length} pictures show what the one before them shows`)
  })

  test('goes first on a busy computer, but not when it is done', { skip: process.platform !== 'win32' && 'only Windows lets Dulo ask for that' }, async (t) => {
    const { app, panel } = await launch(t, WINDOW)
    // Without the part for the graphics chip: that one always goes first.
    const levels = () =>
      app.evaluate(({ app }) => {
        const { getPriority } = process.getBuiltinModule('node:os')
        return [...new Set(app.getAppMetrics().filter(({ type }) => type !== 'GPU').map(({ pid }) => getPriority(pid)))]
      })
    await openTarget(app, panel)
    assert.deepEqual(await levels(), [0])
    await start(app, panel)
    assert.deepEqual(await levels(), [-7])
    await finish(panel)
    assert.deepEqual(await levels(), [0])
  })

  test('a still window, even if its only picture gets lost at first', async (t) => {
    const { app, panel, folder } = await launch(t, { kind: 'window', face: false, mic: false })
    await openTarget(app, panel)
    await panel.evaluate(() => {
      const { mediaDevices } = navigator
      const ask = mediaDevices.getDisplayMedia.bind(mediaDevices)
      mediaDevices.getDisplayMedia = async (wish) => {
        mediaDevices.getDisplayMedia = ask
        const stream = await ask(wish)
        const [track] = stream.getVideoTracks()
        track.stop()
        stream.removeTrack(track)
        stream.addTrack(new MediaStreamTrackGenerator({ kind: 'video' })) // sends nothing
        return stream
      }
    })
    await start(app, panel)
    await wait(2500)
    await finish(panel)
    const video = await isWhole(panel, folder)
    assert.deepEqual(video.codecs.sort(), ['aac', 'avc'])
    assert.ok(isBlue(await colour(panel, 0.5, 0.5)), 'the window is not in the picture')
    assert.equal(await note(panel), '')
  })

  test('only the picture, when everything else is switched off', async (t) => {
    const { app, panel, folder } = await launch(t, { face: false, mic: false, sound: false })
    await start(app, panel)
    await wait(2500)
    await finish(panel)
    const video = await isWhole(panel, folder)
    assert.deepEqual(video.codecs, ['avc'])
    assert.equal(await note(panel), '')
  })

  test('has sound on a Windows that cannot make AAC', async (t) => {
    const { app, panel, folder } = await launch(t, { face: false })
    await panel.evaluate(() => {
      const { configure } = AudioEncoder.prototype
      AudioEncoder.prototype.configure = function (config) {
        configure.call(this, config)
        if (config.codec.startsWith('mp4a')) setTimeout(() => this.close())
      }
    })
    await start(app, panel)
    await wait(2500)
    await finish(panel)
    assert.deepEqual((await isWhole(panel, folder)).codecs.sort(), ['avc', 'opus'])
    assert.equal(await note(panel), '')
  })

  test('loses nothing when the video encoder is slow to start', async (t) => {
    const { app, panel, folder, data } = await launch(t, { face: false, mic: false, sound: false })
    await panel.evaluate(() => {
      const ask = VideoEncoder.isConfigSupported.bind(VideoEncoder)
      VideoEncoder.isConfigSupported = (config) => new Promise((done) => setTimeout(done, 2500)).then(() => ask(config))
    })
    await start(app, panel)
    await wait(2500)
    await finish(panel)
    const { longestGap } = await isWhole(panel, folder)
    assert.ok(longestGap < 1.5, `the picture stood still for ${longestGap} s`)
    assert.notEqual((await stored(data)).encoder, 'software')
  })

  test('goes on without a camera and microphone, and says so', async (t) => {
    const { app, panel, folder } = await launch(t, { kind: 'window', face: false })
    await openTarget(app, panel)
    await panel.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('busy', 'NotReadableError'))
    })
    await flip(panel, 'Camera')
    await panel.locator('.facts', { hasText: 'The camera does not start.' }).waitFor()
    const bar = await start(app, panel)
    await bar.getByText('No microphone', { exact: true }).waitFor()
    await wait(1500)
    await finish(panel)
    await says(panel, /^Recorded without your (face|microphone) and your (face|microphone)\./)
    await inspect(await onlyVideo(folder))
  })

  test('goes on when the sound system of the computer goes away, and says so', async (t) => {
    const { app, panel, folder } = await launch(t, { face: false, sound: false })
    await panel.evaluate(() => {
      window.AudioContext = class extends AudioContext {
        constructor(options) {
          window.audio = super(options)
        }
      }
    })
    const bar = await start(app, panel)
    await wait(1500)
    await panel.evaluate(() => window.audio.suspend())
    await wait(1000)
    const written = async () => (await stat(path.join(folder, (await readdir(folder))[0]))).size
    let before = await written()
    await bar.getByText('No microphone', { exact: true }).waitFor()
    for (const pause of [500, 3500]) {
      await wait(pause)
      const now = await written()
      assert.ok(now > before, `nothing written in the last ${pause} ms`)
      before = now
    }
    await finish(panel)
    await says(panel, /^Recorded without your microphone\./)
    for (const seconds of (await inspect(await onlyVideo(folder))).seconds) assert.ok(seconds > 5, `${seconds}`)
  })

  test('saves by itself when the recorded window is closed', async (t) => {
    const { app, panel, folder } = await launch(t, { kind: 'window' })
    const title = await openTarget(app, panel)
    await start(app, panel)
    await wait(2500)
    await closeWindow(app, title)
    await saved(panel)
    await says(panel, 'The window was closed, so Dulo stopped and saved the video.')
    await isWhole(panel, folder)
  })

  // Chromium ends the capture then, and can be the first to say so.
  test('saves by itself when the computer gets locked, and says so', async (t) => {
    const { app, panel, folder } = await launch(t, { ...WINDOW, face: true })
    await openTarget(app, panel)
    await panel.evaluate(() => {
      const ask = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getDisplayMedia = async (wish) => (window.capture = await ask(wish))
    })
    await start(app, panel)
    await wait(2500)
    await panel.evaluate(() => window.capture.getVideoTracks()[0].stop())
    await app.evaluate(({ powerMonitor }) => powerMonitor.emit('lock-screen'))
    await saved(panel)
    await says(panel, 'The computer was locked, so Dulo stopped and saved the video.')
    await isWhole(panel, folder)
  })

  test('gives the video back after a crash', async (t) => {
    const { app, panel, folder, data } = await launch(t)
    await start(app, panel)
    await wait(5000)
    // Until the first piece is written there is nothing to give back. It takes two seconds, on a busy computer longer.
    await until(async () => (await stat(path.join(folder, (await readdir(folder))[0]))).size > 1000, 'the first piece is written')
    process.kill(await app.evaluate(() => process.pid)) // app.process() is only the shell around it
    await wait(1500)
    assert.match((await readdir(folder)).join(), /\.part\.mp4$/)

    const again = await launch(t, { data })
    await again.panel.getByText('Dulo stopped during your last recording. The video is saved.').waitFor()
    near((await inspect(await onlyVideo(folder))).seconds[0], 5, 3)
    await button(again.panel, 'Show it').click()
    await until(async () => (await again.panel.locator('[data-in="videos"] ul.grid li').count()) === 1, 'the video is in the list')
  })

  test('is left alone when Dulo is started a second time', async (t) => {
    const { app, panel, folder, data } = await launch(t)
    await start(app, panel)
    await wait(1500)
    await once(spawn(electron, ['.', `--user-data-dir=${data}`], { cwd: root }), 'exit')
    assert.match((await readdir(folder)).join(), /\.part\.mp4$/)
    await wait(1500)
    await finish(panel)
    assert.ok((await inspect(await onlyVideo(folder))).seconds[0] > 2.5)
  })

  test('saves first when Dulo is closed while recording', async (t) => {
    const { app, panel, folder } = await launch(t)
    await start(app, panel)
    await wait(2500)
    const closed = app.waitForEvent('close')
    await closeWindow(app, 'Dulo')
    await closed
    assert.ok((await inspect(await onlyVideo(folder))).seconds[0] > 2)
  })

  test('keeps what was written when the disk is full', async (t) => {
    const { app, panel, folder } = await launch(t)
    await start(app, panel)
    await wait(5500)
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('write')
      ipcMain.handle('write', () => {
        throw new Error('ENOSPC')
      })
    })
    await saved(panel)
    await says(panel, /^Dulo could not write any more\./)
    assert.ok((await inspect(await onlyVideo(folder))).seconds[0] > 1)
  })

  test('waits for a disk that is slow for some seconds', async (t) => {
    const { app, panel, folder, data } = await launch(t, WINDOW)
    await openTarget(app, panel)
    await chipIs(panel, 'fine')
    await start(app, panel)
    await wait(1500)
    await app.evaluate(async () => {
      const file = await process.getBuiltinModule('node:fs/promises').open(process.execPath)
      const kind = Object.getPrototypeOf(file)
      await file.close()
      const { appendFile } = kind
      const awake = new Promise((done) => (fake.wakeDisk = done))
      kind.appendFile = async function (...bytes) {
        fake.asleep = true
        await awake
        return appendFile.apply(this, bytes)
      }
    })
    await until(() => app.evaluate(() => fake.asleep), 'something has to be written')
    await wait(7000)
    await app.evaluate(() => fake.wakeDisk())
    await wait(1500)
    await finish(panel)
    await isWhole(panel, folder)
    assert.equal(await note(panel), '')
    assert.ok(!(await stored(data)).chipFailed, 'Dulo blames the graphics chip')
  })

  test('ends by itself when the video encoder does not answer any more, and says so', async (t) => {
    const { app, panel, folder, data } = await launch(t, WINDOW)
    await openTarget(app, panel)
    await chipIs(panel, 'fine')
    await start(app, panel)
    await wait(4000)
    await chipIs(panel, 'hung')
    await saved(panel)
    await says(panel, 'The recording stopped by itself. Everything up to that point is saved.')
    const [seconds] = (await inspect(await onlyVideo(folder))).seconds
    assert.ok(seconds > 2, `only ${seconds} s are saved`)
    assert.equal((await stored(data)).chipFailed, true)
  })

  // What the settings say about the graphics chip before and after: [it failed the last time, Dulo leaves it alone for good].
  for (const [name, state, failed, after] of [
    ['remembers that the graphics chip has failed, and asks it no more until the next start', 'broken', false, [true, false]],
    ['forgets that the graphics chip has failed when it works again', 'fine', true, [false, false]],
    ['leaves the graphics chip alone when it has failed twice in a row', 'broken', true, [true, true]]
  ]) {
    test(name, async (t) => {
      const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')) // a newer Dulo would ask the chip again
      const { app, panel, folder, data } = await launch(t, { ...WINDOW, chipFailed: failed, version })
      await openTarget(app, panel)
      await chipIs(panel, state)
      for (let time = 1; time <= 2; time++) {
        await start(app, panel)
        await wait(1000)
        await finish(panel)
        assert.ok((await inspect(await videoIn(folder))).seconds[0] > 0.7, 'the processor does not step in')
        assert.equal(await note(panel), '')
        const { chipFailed, encoder } = await stored(data)
        assert.deepEqual([chipFailed, encoder === 'software'], after, `after recording ${time}`)
        await button(panel, 'Record again').click()
      }
    })
  }

  test('is silent while the microphone is muted, with the keys or the button, and only then', async (t) => {
    const voice = path.join(await folderFor('voice'), 'voice.wav')
    await quietThenLoud(voice, { quiet: 0 })
    const { app, panel, folder } = await launch(t, { ...WINDOW, mic: true, voice })
    const muted = (on) => until(async () => (await bar.locator('#voice').getAttribute('aria-pressed')) === String(on), `muted: ${on}`)
    await openTarget(app, panel)
    const bar = await start(app, panel)
    await wait(2000)
    await press(app, 'Alt+Shift+M')
    await muted(true)
    await wait(2500)
    await button(bar, 'Mute my microphone').click()
    await muted(false)
    await wait(2000)
    await finish(panel)
    const heard = await loudness(panel, await onlyVideo(folder))
    assert.match(heard, /^1{3,}\??0{3,}\??1{3,}\??$/, 'loud, silent and loud again')
    assert.equal(await note(panel), '')
  })

  test('after "Start over", whoever was muted and hidden still is', async (t) => {
    const voice = path.join(await folderFor('voice'), 'voice.wav')
    await quietThenLoud(voice, { quiet: 0 })
    const { app, panel, folder } = await launch(t, { ...WINDOW, face: true, mic: true, voice })
    const pressed = () => Promise.all(['#voice', '#hide'].map((id) => bar.locator(id).getAttribute('aria-pressed')))
    const both = async () => {
      for (const key of ['Alt+Shift+M', 'Alt+Shift+H']) await press(app, key)
    }
    await openTarget(app, panel)
    let bar = await start(app, panel)
    await both()
    await button(bar, 'Throw away').click()
    await button(bar, 'Start over').click()
    bar = await started(app, panel)
    assert.deepEqual(await pressed(), ['true', 'true'])
    await wait(2000)
    await both()
    await wait(2000)
    await finish(panel)
    const file = await onlyVideo(folder)
    assert.match(await loudness(panel, file), /^0{3,}\??1{3,}\??$/, 'silent, then loud')
    const seconds = (await inspect(file)).seconds[0]
    const covered = async (time) => !isBlue(await colour(panel, 0.91, 0.856, time)) // the corner where the face goes
    assert.deepEqual([await covered(0), await covered(1), await covered(seconds - 0.5)], [false, false, true])
  })
})

// A white page with a red square of 100 points in the middle of its 640 by 400.
const SQUARE = '<body style="margin:0;background:white"><i style="position:fixed;left:270px;top:150px;width:100px;height:100px;background:#e00">'
const MIDDLE = { x: 0.5, y: 0.5 }

// What pointer.js would tell. The real mouse does not reach the app in tests.
const point = (app, ...news) => app.evaluate((_electron, news) => news.forEach((one) => fake.point(one)), news)
const twoClicks = async (app) => {
  await point(app, { at: MIDDLE }, { at: MIDDLE, clicked: true })
  await wait(200)
  await point(app, { at: MIDDLE, clicked: true })
}

const closer = (bar) => bar.locator('#zoom').getAttribute('aria-pressed')
const isCloser = (bar, on) => until(async () => (await closer(bar)) === String(on), `closer: ${on}`)

async function onSquare(t, settings) {
  const dulo = await launch(t, { ...WINDOW, ...settings })
  await openTarget(dulo.app, dulo.panel, { body: SQUARE })
  const bar = await start(dulo.app, dulo.panel)
  return { ...dulo, bar }
}

// How wide the square is in pictures of the video: its own size at first and at the end, 1.8 times that in between.
// Gives how often it moved closer.
async function zooms(panel, folder) {
  await finish(panel)
  const file = await videoIn(folder)
  const [width] = (await inspect(file)).size
  const own = (100 * width) / 640
  const widths = (await look(panel, file)).map(({ wide }) => wide)
  const is = (wide, times) => Math.abs(wide / own - times) < 0.08
  const shown = widths.map((wide) => Math.round(wide)).join()
  assert.ok(is(widths[0], 1) && is(widths.at(-1), 1), `not at its own size at the start and the end: ${shown}`)
  assert.ok(widths.some((wide) => is(wide, 1.8)), `never 1.8 times closer: ${shown}`)
  assert.ok(widths.every((wide) => wide < own * 1.9), `too close: ${shown}`)
  return widths.filter((wide, i) => wide > own * 1.4 && !(widths[i - 1] > own * 1.4)).length
}

describe('smart zoom', { concurrency: Number(process.env.DULO_TESTS) || 3, timeout: 600_000 }, () => {
  test('moves closer after two clicks, and out again by itself', async (t) => {
    const { app, panel, bar, folder } = await onSquare(t)
    await wait(1500)
    await twoClicks(app)
    await isCloser(bar, true)
    await isCloser(bar, false) // 2.5 s after the last click
    await wait(2000)
    assert.equal(await zooms(panel, folder), 1)
  })

  test('moves closer with Alt+Shift+Z and stays until it is pressed again', async (t) => {
    const { app, panel, bar, folder } = await onSquare(t)
    await wait(1500)
    await press(app, 'Alt+Shift+Z')
    await isCloser(bar, true)
    await wait(3500)
    assert.equal(await closer(bar), 'true', 'it moved out by itself')
    await press(app, 'Alt+Shift+Z')
    await isCloser(bar, false)
    await wait(2000)
    assert.equal(await zooms(panel, folder), 1)
  })

  test('ignores clicks when it is switched off, but not the key', async (t) => {
    const { app, panel, bar, folder } = await onSquare(t, { zoom: false })
    await wait(1500)
    await twoClicks(app)
    await wait(2000)
    assert.equal(await closer(bar), 'false')
    await press(app, 'Alt+Shift+Z')
    await isCloser(bar, true)
    await wait(1500)
    await press(app, 'Alt+Shift+Z')
    await isCloser(bar, false)
    await wait(2000)
    assert.equal(await zooms(panel, folder), 1)
  })

  test('draws a ring at a click, which is gone half a second later', async (t) => {
    const { app, panel, folder } = await launch(t, WINDOW)
    await openTarget(app, panel, { body: '<body style="background:white">' })
    await start(app, panel)
    await wait(1500)
    await point(app, { at: { x: 0.25, y: 0.25 }, clicked: true })
    await wait(2000)
    await finish(panel)
    const file = await videoIn(folder)
    const [width, height] = (await inspect(file)).size
    const pictures = await look(panel, file, { step: 0.05, colour: 'ring' })
    const ringed = pictures.filter(({ n }) => n > 40) // fewer can be noise of the video
    assert.ok(ringed.length, 'no ring')
    const most = Math.max(...ringed.map(({ n }) => n))
    for (const { n, x, y } of ringed) {
      if (n < most / 2) continue // so faint that only pieces of it are left
      near(x, width / 4, 4)
      near(y, height / 4, 4)
    }
    const lasted = ringed.at(-1).time - ringed[0].time
    assert.ok(lasted > 0.1 && lasted < 0.6, `the ring was there for ${lasted} s`)
    assert.ok(pictures[0].n === 0 && pictures.at(-1).n === 0, 'a ring at the start or the end')
  })

  test('keeps colours steady when a click ring appears', async (t) => {
    const { app, panel, folder } = await launch(t, WINDOW)
    await openTarget(app, panel, { body: '<body style="margin:0;background:#00ff00">' })
    await start(app, panel)
    await wait(1000)
    await point(app, { at: { x: 0.75, y: 0.75 }, clicked: true })
    await wait(1500)
    await finish(panel)
    const file = await videoIn(folder)
    const ringed = (await look(panel, file, { step: 0.05, colour: 'ring' })).filter(({ n }) => n > 40)
    assert.ok(ringed.length, 'no ring')
    const plain = await colour(panel, 0.25, 0.25, 0.3)
    const withRing = await colour(panel, 0.25, 0.25, ringed[0].time)
    assert.ok(plain[1] > 240 && withRing[1] > 240, `green shifted: plain=${plain} ring=${withRing}`)
    for (let i = 0; i < 3; i++) near(withRing[i], plain[i], 6)
  })

  test('hears from the pointer where it is on the recorded screen', async (t) => {
    const { app, panel } = await launch(t, { face: false, mic: false, sound: false })
    await start(app, panel)
    await app.evaluate(({ screen }) => {
      const { x, y, width, height } = screen.getPrimaryDisplay().bounds
      fake.cursor = { x: x + width / 4, y: y + height / 2 }
    })
    // A click of the person at this computer can come along; where the pointer is stays the same.
    await until(() => app.evaluate(() => fake.news.some(({ at }) => at && Math.abs(at.x - 0.25) < 0.01 && Math.abs(at.y - 0.5) < 0.01)), 'the news of the pointer')
    await finish(panel)
  })

  test('moves closer when typing after a click in smart mode', async (t) => {
    const { app, panel, bar, folder } = await onSquare(t, { zoomAt: 'smart', zoomStay: 1.5, countdown: 0 })
    await wait(1000)
    await point(app, { at: MIDDLE }, { at: MIDDLE, clicked: true })
    await wait(250)
    assert.equal(await closer(bar), 'false', 'a single click zoomed in smart mode')
    for (let i = 0; i < 5; i++) {
      await point(app, { at: MIDDLE, typed: true })
      await wait(80)
    }
    await isCloser(bar, true)
    await isCloser(bar, false)
    await wait(1500)
    assert.equal(await zooms(panel, folder), 1)
  })

  test('zooms on every click in click mode, and only with keys in keys mode', async (t) => {
    const { app, panel, folder } = await launch(t, { ...WINDOW, zoomAt: 'click', zoomStay: 1.5, countdown: 0 })
    await openTarget(app, panel, { body: SQUARE })
    let bar = await start(app, panel)
    await wait(1000)
    await point(app, { at: MIDDLE }, { at: MIDDLE, clicked: true })
    await isCloser(bar, true)
    await isCloser(bar, false)
    await wait(1500)
    assert.equal(await zooms(panel, folder), 1)

    await button(panel, 'Record again').click()
    await panel.getByRole('tab', { name: 'Zoom' }).click()
    await panel.getByLabel('Zooms in').selectOption('keys')
    bar = await start(app, panel)
    await wait(1000)
    await twoClicks(app)
    for (let i = 0; i < 5; i++) {
      await point(app, { at: MIDDLE, typed: true })
      await wait(60)
    }
    await wait(800)
    assert.equal(await closer(bar), 'false', 'zoomed without keys in keys mode')
    await press(app, 'Alt+Shift+Z')
    await isCloser(bar, true)
    await wait(1200)
    await press(app, 'Alt+Shift+Z')
    await isCloser(bar, false)
    await wait(1500)
    assert.equal(await zooms(panel, folder), 1)
  })

  test('shrinks the face while zoomed in, unless faceShrink is off', async (t) => {
    const { app, panel, folder } = await launch(t, {
      ...WINDOW, face: true, faceShrink: true, faceX: 1, faceY: 1, faceSize: 280, faceShape: 'square',
      faceRing: 8, faceRingColour: '#ffffff', faceShade: 0, countdown: 0
    })
    await openTarget(app, panel)

    const measureFaceWidth = async (file, time) => {
      const { data, width, height } = await readFrame(panel, file, time)
      // Measure the outer span of the white face ring in the bottom-right quadrant.
      let [left, right] = [width, -1]
      for (let y = Math.floor(height * 0.55); y < height; y++) {
        for (let x = Math.floor(width * 0.55); x < width; x++) {
          const i = 4 * (y * width + x)
          if (data[i] > 220 && data[i + 1] > 220 && data[i + 2] > 220) {
            left = Math.min(left, x)
            right = Math.max(right, x)
          }
        }
      }
      return right >= left ? right - left + 1 : 0
    }

    for (const shrinkOn of [true, false]) {
      if (!shrinkOn) {
        await button(panel, 'Record again').click()
        await panel.getByRole('tab', { name: 'Camera' }).click()
        await panel.getByLabel('Smaller while zoomed in').uncheck()
      }
      const bar = await start(app, panel)
      await wait(900)
      await press(app, 'Alt+Shift+Z')
      await isCloser(bar, true)
      await wait(1600)
      await finish(panel)
      const file = await videoIn(folder)
      const [seconds] = (await inspect(file)).seconds
      const normal = await measureFaceWidth(file, 0.3)
      const zoomed = await measureFaceWidth(file, seconds - 0.3)
      assert.ok(normal > 40, `face not found unzoomed: ${normal}`)
      if (shrinkOn) near(zoomed / normal, 0.6, 0.08)
      else near(zoomed / normal, 1, 0.06)
    }
  })

  test('draws a halo around the pointer and respects the clicks switch', async (t) => {
    const { app, panel, folder } = await launch(t, { ...WINDOW, halo: true, haloColour: '#ffd54a', clicks: false, countdown: 0 })
    await openTarget(app, panel, { body: '<body style="margin:0;background:#ffffff">' })
    await start(app, panel)
    await wait(700)
    await point(app, { at: { x: 0.25, y: 0.25 }, clicked: true })
    await wait(1200)
    await point(app, { at: { x: 0.75, y: 0.75 } })
    await wait(1200)
    await finish(panel)
    const file = await videoIn(folder)
    const { size: [width, height], seconds: [seconds] } = await inspect(file)
    const findHalo = async (time) => {
      const { data, width, height } = await readFrame(panel, file, time)
      let [n, sx, sy] = [0, 0, 0]
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = 4 * (y * width + x)
          if (data[i] > 230 && data[i + 1] > 200 && data[i] - data[i + 2] > 20) {
            n++
            sx += x
            sy += y
          }
        }
      }
      return { n, x: n ? sx / n : -1, y: n ? sy / n : -1 }
    }
    const before = await findHalo(0.2)
    const first = await findHalo(Math.max(0.5, seconds - 1.6))
    const second = await findHalo(seconds - 0.3)
    assert.equal(before.n, 0, 'halo appeared before pointer moved')
    assert.ok(first.n > 150, `halo too small at first spot: ${first.n}`)
    near(first.x, width * 0.25, 10)
    near(first.y, height * 0.25, 10)
    assert.ok(second.n > 150, `halo too small at second spot: ${second.n}`)
    near(second.x, width * 0.75, 10)
    near(second.y, height * 0.75, 10)
    const rings = (await look(panel, file, { step: 0.05, colour: 'ring' })).filter(({ n }) => n > 40)
    assert.equal(rings.length, 0, 'click ring appeared while clicks was off')
  })
})

describe('sound settings', { concurrency: Number(process.env.DULO_TESTS) || 3, timeout: 600_000 }, () => {
  test('micLevel, soundLevel and clearer voice change loudness and tone without clipping or delaying a beep', async (t) => {
    const { app, panel, folder } = await launch(t, { ...WINDOW, mic: true, sound: true, micAuto: false, noise: false, countdown: 0 })
    const title = await openTarget(app, panel, { body: '<body style="margin:0;background:#000000">' })
    // Synthetic mic and computer sound streams so we control exact amplitude, tone and beep start without speaker noise.
    await panel.evaluate(() => {
      const makeStream = (spec) => {
        const audio = new AudioContext({ sampleRate: 48_000 })
        const dest = audio.createMediaStreamDestination()
        const gain = audio.createGain()
        gain.gain.value = 0
        gain.connect(dest)
        for (const [hz, amp] of spec.tones) {
          const osc = audio.createOscillator()
          const g = audio.createGain()
          osc.frequency.value = hz
          g.gain.value = amp
          osc.connect(g).connect(gain)
          osc.start()
        }
        const [track] = dest.stream.getAudioTracks()
        track.addEventListener('ended', () => audio.close().catch(() => {}))
        return { stream: dest.stream, gain, audio }
      }
      window.__audioSpec = { mic: { tones: [[440, 0.25]] }, sound: { tones: [[660, 0.25]] } }
      window.__live = {}
      navigator.mediaDevices.getUserMedia = async () => {
        const made = makeStream(window.__audioSpec.mic)
        window.__live.mic = made
        return made.stream
      }
      const askDisplay = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getDisplayMedia = async (wish) => {
        const stream = await askDisplay({ video: wish.video, audio: false })
        if (wish.audio) {
          const made = makeStream(window.__audioSpec.sound)
          window.__live.sound = made
          stream.addTrack(made.stream.getAudioTracks()[0])
        }
        return stream
      }
      window.__gate = (which, level) => {
        const live = window.__live[which]
        if (live) live.gain.gain.setValueAtTime(level, live.audio.currentTime)
      }
    })

    const runCase = async (settings, spec, { flashAt = 0.8, micOn = true, soundOn = false } = {}) => {
      await panel.evaluate(async ({ settings, spec }) => {
        window.__audioSpec = spec
        await dulo.save(settings)
      }, { settings, spec })
      await app.evaluate(({ BrowserWindow }, settings) => {
        BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Dulo').webContents.send('settings', settings)
      }, settings)
      await app.evaluate(({ BrowserWindow }, title) => {
        BrowserWindow.getAllWindows().find((w) => w.getTitle() === title).webContents.executeJavaScript('document.body.style.background = "#000000"')
      }, title)
      await start(app, panel)
      await wait(flashAt * 1000)
      await Promise.all([
        app.evaluate(({ BrowserWindow }, title) => {
          BrowserWindow.getAllWindows().find((w) => w.getTitle() === title).webContents.executeJavaScript('document.body.style.background = "#ff0000"')
        }, title),
        panel.evaluate(({ micOn, soundOn }) => {
          if (micOn) window.__gate('mic', 1)
          if (soundOn) window.__gate('sound', 1)
        }, { micOn, soundOn })
      ])
      await wait(1200)
      await finish(panel)
      const file = await videoIn(folder)
      await button(panel, 'Record again').click()
      return file
    }

    const flashTime = async (file) => {
      const frames = await look(panel, file, { step: 0.04, colour: 'red' })
      const hit = frames.find(({ n }) => n > 10_000)
      return hit ? hit.time : -1
    }

    // 1. micLevel: 0 vs 50 vs 200 (and peak stays bounded on loud input).
    const mic0 = await runCase({ micLevel: 0, soundLevel: 0, voice: false }, { mic: { tones: [[440, 0.25]] }, sound: { tones: [[660, 0.25]] } }, { micOn: true })
    const mic50 = await runCase({ micLevel: 50, soundLevel: 0, voice: false }, { mic: { tones: [[440, 0.25]] }, sound: { tones: [[660, 0.25]] } }, { micOn: true })
    const mic200 = await runCase({ micLevel: 200, soundLevel: 0, voice: false }, { mic: { tones: [[440, 0.25]] }, sound: { tones: [[660, 0.25]] } }, { micOn: true })
    const [s0, s50, s200] = await Promise.all([mic0, mic50, mic200].map((f) => audioStats(panel, f, { from: 1.1 })))
    assert.ok(s0.rms < 0.002, `micLevel 0 was not silent: ${s0.rms}`)
    assert.ok(s50.rms > 0.04 && s200.rms > s50.rms * 2.2, `micLevel did not scale loudness: 50=${s50.rms} 200=${s200.rms}`)
    assert.ok(s200.peak <= 1, `micLevel 200 clipped: peak=${s200.peak}`)

    // 2. soundLevel: 0 vs 50 vs 200 + loud dual-source limiter check (no clipping).
    const snd0 = await runCase({ micLevel: 0, soundLevel: 0, voice: false }, { mic: { tones: [[440, 0.25]] }, sound: { tones: [[660, 0.25]] } }, { micOn: false, soundOn: true })
    const snd50 = await runCase({ micLevel: 0, soundLevel: 50, voice: false }, { mic: { tones: [[440, 0.25]] }, sound: { tones: [[660, 0.25]] } }, { micOn: false, soundOn: true })
    const snd200 = await runCase({ micLevel: 200, soundLevel: 200, voice: false }, { mic: { tones: [[440, 0.8]] }, sound: { tones: [[660, 0.8]] } }, { micOn: true, soundOn: true })
    const [c0, c50, c200] = await Promise.all([snd0, snd50, snd200].map((f) => audioStats(panel, f, { from: 1.1 })))
    assert.ok(c0.rms < 0.002, `soundLevel 0 was not silent: ${c0.rms}`)
    assert.ok(c50.rms > 0.04 && c200.rms > c50.rms * 1.8, `soundLevel did not scale loudness: 50=${c50.rms} 200=${c200.rms}`)
    assert.ok(c200.clipped < 10, `loud mix at 200%+200% clipped heavily: clipped=${c200.clipped} peak=${c200.peak}`)

    // 3. voice (clearVoice): cuts 50 Hz rumble, boosts 3400 Hz presence, and does not delay the start of a beep.
    const twoTones = { mic: { tones: [[50, 0.22], [3400, 0.22]] }, sound: { tones: [[660, 0.1]] } }
    const plain = await runCase({ micLevel: 100, soundLevel: 0, voice: false }, twoTones, { micOn: true })
    const clear = await runCase({ micLevel: 100, soundLevel: 0, voice: true }, twoTones, { micOn: true })
    const [plainAudio, clearAudio, plainTone, clearTone, plainFlash, clearFlash] = await Promise.all([
      audioStats(panel, plain, { from: 0.2 }),
      audioStats(panel, clear, { from: 0.2 }),
      audioStats(panel, plain, { from: 1.0, freqs: [50, 3400] }),
      audioStats(panel, clear, { from: 1.0, freqs: [50, 3400] }),
      flashTime(plain),
      flashTime(clear)
    ])
    const plainRatio = plainTone.tone[3400] / Math.max(1e-6, plainTone.tone[50])
    const clearRatio = clearTone.tone[3400] / Math.max(1e-6, clearTone.tone[50])
    assert.ok(clearRatio > plainRatio * 1.8, `clearVoice did not shift 3400/50 Hz ratio: plain=${plainRatio.toFixed(2)} clear=${clearRatio.toFixed(2)}`)
    assert.ok(plainFlash > 0 && clearFlash > 0 && plainAudio.beepAt > 0 && clearAudio.beepAt > 0, 'flash or beep not detected')
    const plainLag = plainAudio.beepAt - plainFlash
    const clearLag = clearAudio.beepAt - clearFlash
    near(clearLag, plainLag, 0.12)
    assert.ok(Math.abs(clearLag) < 0.25, `clearVoice made sound late: lag=${clearLag.toFixed(3)}s`)
  })

  test('micAuto lifts a quiet voice and noise reduction lowers steady background noise', async (t) => {
    const dir = await folderFor('audio')
    const quietVoice = path.join(dir, 'quiet-voice.wav')
    const steadyNoise = path.join(dir, 'steady-noise.wav')
    // Quiet voice-like buzz (peak ~0.06, above WebRTC AGC2's -40 dBFS speech threshold) so autoGainControl lifts it clearly.
    await writeWav(quietVoice, 5, (t) => {
      const buzz = [180, 360, 540, 900, 1400].reduce((sum, hz) => sum + Math.sin(2 * Math.PI * hz * t), 0) / 5
      return 0.06 * buzz * (Math.sin(2 * Math.PI * 3 * t) > 0 ? 1 : 0.05)
    })
    // Steady pseudo-random hiss (deterministic LCG) so noiseSuppression attenuates it.
    let seed = 1234567
    await writeWav(steadyNoise, 5, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return ((seed / 0xffffffff) * 2 - 1) * 0.25
    })

    const measurePair = async (voiceFile, initial, toggleLabel) => {
      const { app, panel, folder } = await launch(t, { ...WINDOW, mic: true, sound: false, countdown: 0, voice: voiceFile, ...initial })
      const pid = await app.evaluate(() => process.pid)
      try {
        await openTarget(app, panel)
        const results = []
        for (let i = 0; i < 2; i++) {
          if (i > 0) {
            await button(panel, 'Record again').click()
            await panel.getByRole('tab', { name: 'Sound' }).click()
            await panel.getByLabel(toggleLabel).check()
          }
          await start(app, panel)
          await wait(3000)
          await finish(panel)
          results.push(await audioStats(panel, await videoIn(folder), { from: 1.0, to: 2.5 }))
        }
        return results
      } finally {
        try { process.kill(pid) } catch {}
        await app.close().catch(() => {})
      }
    }

    const [autoOff, autoOn] = await measurePair(quietVoice, { micAuto: false, noise: false }, 'Even out my voice')
    assert.ok(autoOn.rms > autoOff.rms * 1.5, `micAuto did not lift quiet voice: off=${autoOff.rms.toFixed(4)} on=${autoOn.rms.toFixed(4)}`)
    assert.ok(autoOn.peak <= 1, `micAuto clipped: peak=${autoOn.peak}`)

    const [noiseOff, noiseOn] = await measurePair(steadyNoise, { micAuto: false, noise: false }, 'Less noise')
    assert.ok(noiseOn.rms < noiseOff.rms * 0.7, `noise reduction did not quiet steady noise: off=${noiseOff.rms.toFixed(4)} on=${noiseOn.rms.toFixed(4)}`)
  })
})

// recorder.js by itself in a browser. The "screen" is a drawn one, which sends a picture only when it changes, as a real one does.
async function drawnScreen(t, platform = 'Win32') {
  const server = http.createServer(async ({ url }, response) => {
    if (url === '/') return response.setHeader('content-type', 'text/html').end('<!doctype html><title>Test</title>')
    const file = path.join(root, path.normalize(url))
    if (!['src', 'node_modules'].some((name) => file.startsWith(path.join(root, name, path.sep)))) return response.writeHead(404).end()
    response.setHeader('content-type', 'text/javascript').end(await readFile(file))
  })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  t.after(() => server.close())
  const browser = await chromium.launch({
    channel: process.platform === 'win32' ? 'msedge' : 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required']
  })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.addInitScript((platform) => Object.defineProperty(Navigator.prototype, 'platform', { get: () => platform }), platform)
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  await page.evaluate((settings) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 })
    const pen = canvas.getContext('2d')
    const bytes = []
    const stop = new AbortController()
    let track
    let there
    const opened = new Promise((done) => (there = done))
    const show = (colour) => {
      pen.fillStyle = colour
      pen.fillRect(0, 0, 640, 360)
      track?.requestFrame()
    }
    window.dulo = {
      show, bytes, stop, opened, // the first picture was sent
      nap: (ms) => new Promise((done) => setTimeout(done, ms)),
      async record({ colour, sound, question, more }) {
        navigator.mediaDevices.getDisplayMedia = async () => {
          if (question) return new Promise(() => {}) // the person has not answered it yet
          const stream = canvas.captureStream(0)
          ;[track] = stream.getVideoTracks()
          if (sound) stream.addTrack(sound)
          setTimeout(() => (show(colour), there()), 200)
          return stream
        }
        const { record } = await import('/src/recorder.js')
        return record({
          kind: 'screen', scene: {}, picture() {}, encoder: 'software', ready: Promise.resolve(), signal: stop.signal, onEnd() {},
          settings: { ...settings, face: false, mic: false, sound: Boolean(sound), back: 'none', zoom: false },
          write: async (piece) => void bytes.push(new Uint8Array(piece)),
          ...more
        })
      },
      /** The colour of all pictures, and with `tones` how loud each of them is at its loudest, wherever that is in the file. */
      async look(text, tones = []) {
        const { AudioSampleSink, BufferSource, Input, MP4, VideoSampleSink } = await import('/node_modules/mediabunny/dist/bundles/mediabunny.min.mjs')
        const source = text ? Uint8Array.from(atob(text), (c) => c.charCodeAt(0)) : new Uint8Array(await new Blob(bytes).arrayBuffer())
        const input = new Input({ source: new BufferSource(source), formats: [MP4] })
        const small = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
        const pictures = []
        for await (const sample of new VideoSampleSink(await input.getPrimaryVideoTrack()).samples()) {
          sample.draw(small, 0, 0, 1, 1)
          const [r, g, b] = small.getImageData(0, 0, 1, 1).data
          const name = r > 200 && g > 200 ? 'yellow' : r > 200 ? 'red' : g > 200 ? 'lime' : b > 200 ? 'blue' : `${r} ${g} ${b}`
          pictures.push([sample.timestamp, name])
          sample.close()
        }
        const wave = []
        if (tones.length) {
          for await (const sample of new AudioSampleSink(await input.getPrimaryAudioTrack()).samples()) {
            const part = new Float32Array(sample.numberOfFrames)
            sample.copyTo(part, { planeIndex: 0, format: 'f32-planar' })
            wave.push(...part)
            sample.close()
          }
        }
        const size = 2048
        const loud = tones.map((hertz) => {
          let most = 0
          for (let at = 0; at + size <= wave.length; at += size / 2) {
            let [x, y] = [0, 0]
            for (let i = 0; i < size; i++) {
              const turn = (2 * Math.PI * hertz * i) / 48_000
              const near = wave[at + i] * (1 - Math.cos((2 * Math.PI * i) / size))
              x += near * Math.cos(turn)
              y += near * Math.sin(turn)
            }
            most = Math.max(most, (2 * Math.hypot(x, y)) / size)
          }
          return most
        })
        return { pictures, loud }
      }
    }
  }, firsts())
  return page
}

describe('the recorder, with a drawn screen', { concurrency: 3, timeout: 120_000 }, () => {
  test('shows what is on a still screen after the countdown and after a pause, and nothing from before or in between', async (t) => {
    const page = await drawnScreen(t)
    const { pictures, resumed } = await page.evaluate(async () => {
      const { look, nap, opened, record, show } = window.dulo
      let go
      const ready = new Promise((done) => (go = done))
      const started = record({ colour: 'red', more: { ready } })
      await opened
      await nap(500)
      show('blue') // during the countdown, and then nothing moves any more
      await nap(200)
      go()
      const recording = await started
      await nap(700)
      recording.pause()
      for (const colour of ['yellow', 'red', 'yellow', 'red', 'yellow', 'lime']) {
        await nap(60)
        show(colour)
      }
      await nap(200)
      const resumed = recording.elapsed() / 1000
      recording.resume()
      await nap(700)
      await recording.stop()
      return { ...(await look()), resumed }
    })
    assert.deepEqual([...new Set(pictures.map(([, colour]) => colour))], ['blue', 'lime'])
    const [first] = pictures.find(([, colour]) => colour === 'lime')
    assert.ok(first > resumed - 0.01 && first < resumed + 0.3, `${first} after Resume at ${resumed}`)
  })

  test('a cut of a recording holds no picture and no tone from before or after it', async (t) => {
    const page = await drawnScreen(t)
    const { text, from, to } = await page.evaluate(async () => {
      const { bytes, nap, record, show } = window.dulo
      const audio = new AudioContext({ sampleRate: 48_000 })
      const tone = new OscillatorNode(audio, { frequency: 300 })
      const out = audio.createMediaStreamDestination()
      tone.connect(new GainNode(audio, { gain: 0.3 })).connect(out)
      tone.start()
      const recording = await record({ colour: 'red', sound: out.stream.getAudioTracks()[0] })
      const turn = (colour, hertz) => {
        show(colour)
        tone.frequency.value = hertz
        return recording.elapsed() / 1000
      }
      await nap(1500)
      const from = turn('lime', 1000) + 0.3
      await nap(3500)
      const to = turn('blue', 3000) - 0.1
      await nap(1200)
      await recording.stop()
      const all = new Uint8Array(await new Blob(bytes).arrayBuffer())
      return { text: all.toBase64?.() ?? btoa(Array.from(all, (byte) => String.fromCharCode(byte)).join('')), from, to }
    })
    const part = path.join(await folderFor('cut'), 'Dulo 2026-12-30 10.11.12.part.mp4')
    await writeFile(part, Buffer.from(text, 'base64'))
    const whole = await finalize(part)
    const cut = await cutVideo(whole, from, to)
    const tones = [300, 1000, 3000]
    const see = async (file) => page.evaluate(([text, tones]) => window.dulo.look(text, tones), [(await readFile(file)).toString('base64'), tones])
    const before = await see(whole)
    assert.deepEqual([...new Set(before.pictures.map(([, colour]) => colour))], ['red', 'lime', 'blue'])
    assert.ok(before.loud.every((loud) => loud > 0.05), `${before.loud}`)
    const { pictures, loud } = await see(cut)
    assert.deepEqual([...new Set(pictures.map(([, colour]) => colour))], ['lime'])
    assert.ok(loud[1] > 0.05 && Math.max(loud[0], loud[2]) < loud[1] / 100, `how loud 300, 1000 and 3000 hertz are: ${loud}`)
    const start = (await keyTimes(whole)).find((time) => time >= from)
    near((await inspect(cut)).seconds[0], to - start, 0.15)
  })

  test('a Mac may ask a question first, so Dulo waits a minute for the screen there, and can be stopped meanwhile', async (t) => {
    for (const [platform, seconds] of [['Win32', 10], ['MacIntel', 60]]) {
      const page = await drawnScreen(t, platform)
      await page.clock.install()
      await page.evaluate(() => {
        window.dulo.record({ question: true }).catch(({ message }) => (window.answer = message))
      })
      const answer = () => page.evaluate(() => window.answer)
      await wait(500) // until recorder.js has loaded
      await page.clock.runFor((seconds - 1) * 1000)
      assert.equal(await answer(), undefined, platform)
      if (platform === 'MacIntel') await page.evaluate(() => window.dulo.stop.abort(new Error('stopped')))
      else await page.clock.runFor(2000)
      await until(answer, `${platform}: it ends`, 5)
      assert.equal(await answer(), platform === 'MacIntel' ? 'stopped' : 'no answer')
    }
  })
})

describe('the page of a video', { concurrency: 1, timeout: 120_000 }, () => {
  const NAME = 'Dulo 2026-12-30 10.11.12.mp4' // a Wednesday
  const go = (panel, name) => panel.locator('header').getByRole('button', { name, exact: true }).click()
  const card = (panel) => panel.locator('[data-in="videos"] .grid:not(.wait) li')
  async function withVideo(t, options) {
    const dulo = await launch(t, options)
    await mkdir(dulo.folder, { recursive: true })
    await copyFile(path.join(root, 'test/video.mp4'), path.join(dulo.folder, NAME))
    await go(dulo.panel, 'Videos')
    await card(dulo.panel).first().waitFor()
    return dulo
  }

  test('shows before saving where a cut starts, asks before deleting, and is found by the year and the day of the week', async (t) => {
    const { panel, folder } = await withVideo(t, { face: false, mic: false })
    const search = panel.getByRole('searchbox', { name: 'Search videos by name or day' })
    for (const [words, found] of [['2026', 1], ['wednesday', 1], ['Wednesday 30 december 2026', 1], ['friday', 0], ['2025', 0], ['', 1]]) {
      await search.fill(words)
      await until(async () => (await card(panel).count()) === found, `${found} for "${words}"`, 5)
    }
    await card(panel).first().locator('.frame').click()
    const page = panel.locator('[data-in="video"]')
    await page.getByText('The start moves in steps.').waitFor()
    await until(async () => (await readdir(folder)).length && (await panel.evaluate((name) => dulo.keyTimes(name), NAME)).length === 10, 'the starts are known')
    await wait(300)
    const start = page.getByRole('slider', { name: 'Start of the video' })
    await start.press('ArrowRight')
    await page.getByText('0:02.0 to 0:20.0 · 0:18.0 stays', { exact: true }).waitFor()
    const { x, y, width, height } = await page.locator('.track').boundingBox()
    const handle = await start.boundingBox()
    const at = handle.x + handle.width / 2
    await panel.mouse.move(at, y + height / 2)
    await panel.mouse.down()
    await panel.mouse.move(at + (width * 3.3) / 20, y + height / 2, { steps: 5 }) // to 5.3 seconds, and it can only be 6
    await panel.mouse.up()
    await page.getByText('0:06.0 to 0:20.0 · 0:14.0 stays', { exact: true }).waitFor()
    near((await start.boundingBox()).x + handle.width, x + (width * 6) / 20, 2)
    await start.press('End')
    await page.getByText('0:18.0 to 0:20.0 · 0:02.0 stays', { exact: true }).waitFor()
    await start.press('Home')
    await page.getByText('The start moves in steps.').waitFor()

    const ask = panel.getByRole('dialog')
    await button(page, 'Delete video').click()
    await ask.getByText('Delete this video?').waitFor()
    await ask.getByRole('button', { name: 'Cancel' }).click()
    assert.deepEqual(await readdir(folder), [NAME])
    await button(page, 'Delete video').click()
    await ask.getByRole('button', { name: 'Delete video' }).click()
    await until(async () => !(await readdir(folder)).length, 'it is deleted', 10)
  })

  test('says it when Google has ended the sign-in and links have to be closed', async (t) => {
    const google = await fakeGoogle()
    t.after(() => (google.close(), assert.deepEqual(google.wrong, [])))
    const { panel } = await withVideo(t, { google, face: false, mic: false })
    assert.ok((await panel.evaluate(() => dulo.connect())).ok)
    const words = 'Sign in again so that Dulo can close your links on time.'
    const shared = await panel.evaluate((name) => dulo.share({ name, hours: 1 }), NAME)
    assert.ok(shared.link, shared.message)
    await until(() => google.files.get(shared.id)?.permissions?.length, 'the link works')
    google.withdraw()
    await panel.evaluate(() => dulo.links().catch(() => {}))
    await says(panel, words)
    await panel.locator('[data-in="videos"]').getByText(words, { exact: true }).waitFor()
    await panel.locator('#note').getByRole('button', { name: 'Sign in' }).click()
    const account = panel.locator('.account:popover-open')
    await account.getByText(words, { exact: true }).waitFor()
    await account.getByRole('button', { name: 'Sign in with Google' }).click()
    await panel.getByRole('button', { name: /^Your account/ }).waitFor()
    await panel.locator('[data-in="videos"]').getByText(words, { exact: true }).waitFor({ state: 'hidden' })
    assert.ok(google.files.has(shared.id), 'its time was not over')
  })
})
