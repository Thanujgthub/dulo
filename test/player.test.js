// Opens the real page in a headless browser. Google's answers are made up here, so nothing leaves this computer.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright-core'

const root = path.join(import.meta.dirname, '..')
const files = ['index.html', 'player.css', 'player.js']
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' }
const ID = '1aBcDeFgHiJkLmNo-PqRsTuV_wXyZ0123'
const NOW = new Date(2026, 11, 28, 10).getTime()
const HOUR = 3_600_000
const DAY = 24 * HOUR
const details = {
  name: 'Dulo 2026-12-27 23.50.33.mp4',
  mimeType: 'video/mp4',
  createdTime: '2026-12-28T04:00:00.000Z',
  videoMediaMetadata: { width: 640, height: 400 }
}
const SIGNED = 'https://bucket.example/recordings/Dulo%202026-12-27%2023.50.33.mp4?X-Amz-Expires=604800&X-Amz-Signature=0a~_-%2F%3D'
const LOCAL = '127.0.0.1:1'
const cors = { 'access-control-allow-origin': '*' }
const missing = (route) => route.fulfill({ status: 404, headers: cors, json: {} })
const refused = (route) => route.fulfill({ status: 403, headers: cors, json: {} })
const unplugged = (route) => route.abort('internetdisconnected')

let browser, server, origin, video

before(async () => {
  video = await readFile(path.join(import.meta.dirname, 'video.mp4')) // 20 s test picture

  // The page has no key yet. "/nokey/v/" is the page as it is, "/v/" is the page with one.
  server = http.createServer(async ({ url }, response) => {
    const { pathname } = new URL(url, 'http://localhost')
    const name = path.basename(pathname) === 'v' ? 'index.html' : path.basename(pathname)
    if (name === 'logo.png') return response.end(await readFile(path.join(root, 'site/logo.png')))
    if (!files.includes(name)) return response.writeHead(404).end()
    let body = await readFile(path.join(root, 'site/v', name), 'utf8')
    if (name === 'player.js') body = body.replace(/^const KEY = .*$/m, `const KEY = '${pathname.startsWith('/nokey') ? '' : 'test-key'}'`)
    response.writeHead(200, { 'content-type': types[path.extname(name)] }).end(body)
  })
  await once(server.listen(0, '127.0.0.1'), 'listening')
  origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ channel: 'msedge', headless: true })
})

after(async () => {
  await browser?.close()
  server?.close()
})

const seconds = (time) => Math.floor(time / 1000).toString(36)
// left: Infinity for a link that never ends
const link = (left = 7 * DAY, { id = ID, made = NOW } = {}) => `#${id}.${left === Infinity ? 0 : seconds(NOW + left)}.${seconds(made)}`
// A link to a video in a bucket
const bucket = (url = SIGNED, left, options) => link(left, { ...options, id: `s3.${Buffer.from(url).toString('base64url')}` })
const told = (until) => (route) => route.fulfill({ headers: cors, json: { ...details, properties: { until: String(until) } } })

// Like Google: any part of the file, but at most 200 kB at once, so that jumping needs a new request.
function send(route) {
  const [, from, to] = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range) ?? [0, 0, '']
  const end = Math.min(to === '' ? Infinity : +to, +from + 200_000, video.length - 1)
  return route.fulfill({
    status: 206,
    headers: { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${end}/${video.length}` },
    body: video.subarray(+from, end + 1)
  })
}

async function open(t, { address = link(), base = '/v/', ...options } = {}) {
  const context = await browser.newContext({ locale: 'en-GB', ...options })
  const close = () => context.close().catch(() => {})
  t.after(close)
  const page = await context.newPage()
  const google = { info: (route) => route.fulfill({ headers: cors, json: details }), media: send }
  const requests = []
  const problems = []
  page.on('console', (message) => /Content Security Policy|Uncaught/i.test(message.text()) && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
  t.after(() => assert.deepEqual(problems, []))
  await context.route('**/*', async (route) => {
    const request = route.request()
    const { host, searchParams } = new URL(request.url())
    if (request.url().startsWith(origin)) {
      assert.ok(!request.url().includes(ID), 'our own server must not see the ID')
      return route.continue()
    }
    requests.push({ url: request.url(), headers: request.headers() })
    if (host === 'www.googleapis.com') return searchParams.has('fields') ? google.info(route) : google.media(route)
    if (host === 'drive.google.com') return route.fulfill({ contentType: 'text/html', body: 'player' })
    if (host === 'drive.usercontent.google.com') {
      return route.fulfill({ headers: { 'content-type': 'video/mp4', 'content-disposition': 'attachment; filename="Dulo.mp4"' }, body: 'x' })
    }
    if (google.bucket && ['bucket.example', LOCAL].includes(host)) return google.bucket(route)
    problems.push(`unexpected request to ${host}`)
    route.abort()
  })
  await page.clock.install({ time: NOW })
  const visit = () => page.goto(origin + base + address)
  const heading = (name) => page.getByRole('heading', { name }).waitFor()
  return { page, google, requests, visit, heading, close, play: page.getByRole('button', { name: 'Play the video' }) }
}

const frame = (page) => page.locator('iframe')
const at = (page) => page.evaluate(() => document.querySelector('video').currentTime)
const reaches = (page, time) => page.waitForFunction((time) => document.querySelector('video').currentTime > time && !document.querySelector('video').seeking, time, { polling: 50 })
const works = (page) => page.locator('#until time').textContent()
const looks = (requests) => requests.filter(({ url }) => url.includes('fields')).length

// The seconds at which the page asked Google.
async function watch({ page, requests }, length) {
  const times = []
  for (let second = 0; second < length; second++) {
    const count = looks(requests)
    await page.clock.runFor(1000)
    await wait(15) // for the answers, which the clock of the page does not cover
    if (looks(requests) > count) times.push(second)
  }
  return { first: times[0], gaps: times.slice(1).map((time, i) => time - times[i]) }
}

describe('player page', { concurrency: 4, timeout: 240_000 }, () => {
  test('waits for a press on play, then plays with custom controls', async (t) => {
    const { page, visit, play } = await open(t)
    await visit()
    await play.waitFor()
    assert.deepEqual(await page.evaluate(() => [document.querySelector('video').paused, document.querySelector('video').controls]), [true, false])
    await page.getByText('Recorded on Sunday 27 December').waitFor()
    await page.getByText('Works until 4 January').waitFor()
    assert.match(await page.getByRole('status').textContent(), /The video is ready/)
    assert.equal(await page.title(), 'A video for you · Dulo')
    await play.focus()
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0.3, null, { polling: 50 })
    assert.deepEqual(
      await page.evaluate(() => [document.querySelector('video').controls, document.querySelector('video').muted, document.activeElement.id]),
      [false, false, 'toggle']
    )
    assert.equal(await page.locator('#controls').isVisible(), true)
    assert.equal(await play.isVisible(), false)
  })

  test('jumps with byte ranges', async (t) => {
    const { page, requests, visit, play } = await open(t)
    await visit()
    await play.click()
    await page.evaluate(() => (document.querySelector('video').currentTime = 18))
    await page.waitForFunction(() => document.querySelector('video').currentTime > 18.2 && !document.querySelector('video').seeking, null, { polling: 50 })
    const starts = requests.map(({ headers }) => +/bytes=(\d+)/.exec(headers.range)?.[1]).filter((start) => start > 0)
    assert.ok(starts.some((start) => start > video.length / 2), `asked from ${starts}`)
  })

  test('the ID goes to Google only, and never in a Referer', async (t) => {
    const { page, google, requests, visit } = await open(t)
    google.media = refused
    await visit()
    await frame(page).waitFor()
    await Promise.all([page.waitForEvent('download'), page.locator('#download').click()])
    const hosts = new Set(requests.map(({ url }) => new URL(url).host))
    assert.deepEqual([...hosts].sort(), ['drive.google.com', 'drive.usercontent.google.com', 'www.googleapis.com'])
    for (const { url, headers } of requests) assert.equal(headers.referer, `${origin}/`, url)
    assert.deepEqual(await page.context().cookies(), [])
  })

  test('Download saves the file and leaves the page open', async (t) => {
    const { page, visit, play } = await open(t)
    await visit()
    await play.waitFor()
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()])
    assert.equal(download.suggestedFilename(), 'Dulo.mp4')
    assert.equal(new URL(download.url()).searchParams.get('id'), ID)
    assert.ok(await play.isVisible())
  })

  test('shows that it is loading, and nothing moves when the video arrives', async (t) => {
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1440, height: 900 }]) {
      const { page, google, visit, play } = await open(t, { viewport })
      let go
      const held = new Promise((resolve) => (go = resolve))
      const { info, media } = google
      google.info = (route) => held.then(() => info(route))
      google.media = (route) => held.then(() => media(route))
      const places = () => page.evaluate(() => ['#about h1', '#until', '#made'].map((part) => JSON.stringify(document.querySelector(part).getBoundingClientRect())))
      await visit()
      await page.getByText('Loading…').waitFor()
      const earlier = await places()
      go()
      await play.waitFor()
      await page.getByText('Recorded on').waitFor()
      assert.deepEqual(await places(), earlier, `${viewport.width}`)
    }
  })

  test('the whole picture fits on every screen, as large as possible', async (t) => {
    const { page, visit, play } = await open(t)
    await visit()
    await play.waitFor()
    for (const [width, height] of [[320, 568], [390, 844], [844, 390], [768, 1024], [1440, 900], [2560, 1440]]) {
      await page.setViewportSize({ width, height })
      const [box, room, wide] = await page.evaluate(() => {
        const size = (part) => document.querySelector(part).getBoundingClientRect().toJSON()
        return [size('video'), size('main'), document.documentElement.scrollWidth]
      })
      assert.ok(Math.abs(box.width / box.height - 1.6) < 0.02, `${width}: shape ${box.width}x${box.height}`)
      assert.ok(Math.abs(box.width - room.width) < 1 || Math.abs(box.height - room.height) < 1, `${width}: does not fill the room`)
      assert.ok(box.left >= 0 && box.top >= 0 && box.right <= width + 0.5 && box.bottom <= height + 0.5, `${width}: cut off`)
      assert.ok(wide <= width, `${width}: scrolls sideways`)
    }
  })

  test("shows Google's player when Google refuses the file", async (t) => {
    const { page, google, visit } = await open(t)
    google.media = refused
    await visit()
    await frame(page).waitFor()
    assert.equal(await frame(page).getAttribute('src'), `https://drive.google.com/file/d/${ID}/preview`)
    await page.getByText('Recorded on Sunday 27 December').waitFor()
  })

  test("shows Google's player when Google refuses the key, and without a key", async (t) => {
    const first = await open(t)
    first.google.info = first.google.media = refused
    await first.visit()
    await frame(first.page).waitFor()
    const second = await open(t, { base: '/nokey/v/' })
    await second.visit()
    await frame(second.page).waitFor()
    assert.deepEqual(second.requests.map(({ url }) => new URL(url).host), ['drive.google.com'])
    for (const { page } of [first, second]) assert.equal(await page.locator('#download').isVisible(), false) // nobody knows what it is
  })

  test('a file that is not a video is not shown and not offered as a download', async (t) => {
    const { page, google, requests, visit, heading } = await open(t)
    google.info = (route) => route.fulfill({ headers: cors, json: { name: 'Invoice.pdf', mimeType: 'application/pdf' } })
    google.media = refused
    await visit()
    await heading('There is no video at this address')
    assert.equal(await page.locator('#download').isVisible(), false)
    assert.deepEqual([...new Set(requests.map(({ url }) => new URL(url).host))], ['www.googleapis.com'])
  })

  test('still uploading: says so, looks again by itself, less and less often', async (t) => {
    const all = await open(t, { address: link(DAY, { made: NOW - HOUR }) })
    const { page, google, visit, heading, play } = all
    const { info } = google
    google.info = google.media = missing
    await visit()
    await heading('The video is not here yet')
    assert.match(await page.getByRole('status').textContent(), /not here yet.*still being uploaded/s)
    const { first, gaps } = await watch(all, 180)
    assert.ok(first <= 6, `first look after ${first} s`)
    assert.ok(gaps.at(-1) > 2 * gaps[0], `gaps ${gaps}`)
    google.info = info
    google.media = send
    await page.clock.runFor(61_000)
    await play.waitFor()
  })

  test('a new link: looks at the latest every 10 seconds', async (t) => {
    const all = await open(t)
    all.google.info = all.google.media = missing
    await all.visit()
    await all.heading('The video is not here yet')
    const { gaps } = await watch(all, 100)
    assert.ok(gaps.length >= 8 && Math.max(...gaps) <= 11, `gaps ${gaps}`)
  })

  test('deleted: a 404 long after the link was made', async (t) => {
    const { google, visit, heading, play, page } = await open(t, { address: link(5 * HOUR, { made: NOW - 13 * HOUR }) })
    google.info = google.media = missing
    await visit()
    await heading('This video is gone')
    google.info = (route) => route.fulfill({ headers: cors, json: details })
    google.media = send
    await page.getByRole('button', { name: 'Try again' }).click()
    await page.clock.runFor(1000)
    await play.waitFor()
  })

  test('time is up: asks Google once, and does not load the video', async (t) => {
    const { page, requests, visit, heading } = await open(t, { address: link(-HOUR) })
    await visit()
    await heading('This link has ended')
    assert.equal(await page.title(), 'This link has ended · Dulo')
    await page.clock.runFor(60_000)
    assert.equal(requests.length, 1)
    assert.equal(looks(requests), 1)
  })

  test('time is up and Google does not answer, or cannot be asked: it is over', async (t) => {
    for (const answer of [unplugged, refused, missing]) {
      const { google, visit, heading } = await open(t, { address: link(-HOUR) })
      google.info = google.media = answer
      await visit()
      await heading('This link has ended')
    }
    const { requests, visit, heading } = await open(t, { address: link(-HOUR), base: '/nokey/v/' })
    await visit()
    await heading('This link has ended')
    assert.deepEqual(requests, [])
  })

  test('time runs out while the video plays', async (t) => {
    const { page, visit, play, heading } = await open(t, { address: link(HOUR) })
    await visit()
    await play.waitFor()
    assert.equal(await works(page), 'today, 11:00')
    await play.click()
    await page.clock.fastForward(HOUR)
    await heading('This link has ended')
    assert.equal(await page.evaluate(() => document.querySelector('video').getAttribute('src')), null)
  })

  test('the time of day when the end is near, in the language of the visitor', async (t) => {
    const cases = [[HOUR, 'today, 11:00'], [7 * HOUR, 'today, 17:00'], [24 * HOUR, 'tomorrow, 10:00'], [30 * HOUR, 'tomorrow, 16:00'], [48 * HOUR, '30 December']]
    for (const [left, words] of cases) {
      const { page, visit, play } = await open(t, { address: link(left) })
      await visit()
      await play.waitFor()
      assert.equal(await works(page), words)
    }
    const { page, visit, play } = await open(t, { address: link(7 * HOUR), locale: 'de-DE' })
    await visit()
    await play.waitFor()
    assert.equal(await works(page), 'heute, 17:00')
  })

  test('a link that never ends has no "Works until" line', async (t) => {
    const { page, visit, play } = await open(t, { address: link(Infinity) })
    await visit()
    await play.waitFor()
    assert.equal(await page.getByText('Works until').isVisible(), false)
    await page.clock.fastForward(40 * DAY)
    await wait(100)
    assert.ok(await play.isVisible())

    // changed to never after the link was sent
    const changed = await open(t, { address: link(-HOUR) })
    changed.google.info = told('never')
    await changed.visit()
    await changed.play.waitFor()
    assert.equal(await changed.page.getByText('Works until').isVisible(), false)
  })

  test('the time was extended on Google: the old link still works', async (t) => {
    const { page, google, requests, visit, play } = await open(t, { address: link(-HOUR) })
    google.info = told(NOW + 6 * HOUR)
    await visit()
    await play.waitFor()
    assert.equal(await works(page), 'today, 16:00')
    assert.match(new URL(requests[0].url).searchParams.get('fields'), /(^|,)properties(,|$)/)
    await play.click()
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0.3, null, { polling: 50 })
  })

  test('the time is extended while the page is open: it goes on', async (t) => {
    const { page, google, visit, play } = await open(t, { address: link(HOUR) })
    await visit()
    await play.waitFor()
    google.info = told(NOW + 7 * HOUR)
    await page.clock.fastForward(HOUR)
    await page.getByText('today, 17:00').waitFor()
    assert.ok(await play.isVisible())
  })

  test('a link edited by hand to a later end: what Google says counts', async (t) => {
    const { page, google, visit, heading } = await open(t, { address: link(30 * DAY) })
    google.info = told(NOW - HOUR)
    await visit()
    await heading('This link has ended')
    assert.match(await page.getByRole('status').textContent(), /limited time/)
    assert.equal(await page.evaluate(() => document.querySelector('video').getAttribute('src')), null)
  })

  test('no connection: tries again on a press and when the connection is back', async (t) => {
    const { page, google, visit, heading, play } = await open(t)
    const { info } = google
    google.info = google.media = unplugged
    await visit()
    await heading('No connection')
    let release
    const held = new Promise((resolve) => (release = resolve))
    google.info = google.media = (route) => held.then(() => unplugged(route))
    await page.getByRole('button', { name: 'Try again' }).click()
    await page.getByText('Loading…').waitFor()
    release()
    await page.clock.runFor(600)
    await heading('No connection')
    google.info = info
    google.media = send
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await play.waitFor()
  })

  test('the connection breaks in the middle: carries on from the same place', async (t) => {
    const { page, google, visit, heading, play } = await open(t)
    await visit()
    await play.click()
    await page.evaluate(() => (document.querySelector('video').currentTime = 12))
    await page.waitForFunction(() => document.querySelector('video').currentTime > 12, null, { polling: 50 })
    const { info } = google
    google.info = google.media = unplugged
    await page.evaluate(() => document.querySelector('video').dispatchEvent(new Event('error')))
    await heading('No connection')
    google.info = info
    google.media = send
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await play.waitFor()
    assert.ok((await at(page)) >= 12)
  })

  test('no ID, a broken ID, and a link that is cut off', async (t) => {
    const [, end, made] = link().split('.')
    for (const address of ['', '#', '#hello', `#${ID}`, `#${ID}.`, `#${ID}.t1`, `#${ID}.${end}`, `#${ID}.${end}.${made.slice(0, 3)}`, `#<img src=x>.${end}.${made}`]) {
      const { page, requests, visit, heading, close } = await open(t, { address })
      await visit()
      await heading('There is no video at this address')
      assert.equal(await page.getByRole('link', { name: 'More about Dulo' }).getAttribute('href'), '../')
      assert.deepEqual(requests, [])
      await close()
    }
  })

  test('another link in the same tab opens that video', async (t) => {
    const { page, visit, heading, play } = await open(t)
    await visit()
    await play.waitFor()
    await page.evaluate((hash) => (location.hash = hash), link(-HOUR))
    await heading('This link has ended')
  })

  test("the day is in the visitor's language, and a strange name stays harmless", async (t) => {
    const { page, google, visit } = await open(t, { locale: 'de-DE', timezoneId: 'Europe/Berlin' })
    google.info = (route) => route.fulfill({ headers: cors, json: { ...details, name: '<img src=x onerror=alert(1)>' } })
    await visit()
    const time = page.locator('#recorded time')
    await time.waitFor()
    assert.deepEqual([await time.textContent(), await time.getAttribute('lang')], ['Montag, 28. Dezember', 'de-DE'])
    assert.equal(await page.locator('img').count(), 1)
  })

  test('readable in light and dark, still with reduced motion', async (t) => {
    for (const colorScheme of ['light', 'dark']) {
      const { page, visit } = await open(t, { colorScheme, reducedMotion: 'reduce' })
      await visit()
      const lowest = await page.evaluate(() => {
        const parseRgba = (colour) => {
          const parts = (colour.match(/[\d.]+/g) || []).map(Number)
          return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1]
        }
        const blend = (top, bottom) => {
          const a = top[3]
          return [top[0] * a + bottom[0] * (1 - a), top[1] * a + bottom[1] * (1 - a), top[2] * a + bottom[2] * (1 - a), 1]
        }
        const light = ([r, g, b]) => {
          const [rl, gl, bl] = [r, g, b].map((part) => (part /= 255) <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)
          return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl + 0.05
        }
        const contrast = (a, b) => Math.max(light(a) / light(b), light(b) / light(a))
        const backgroundOf = (el) => {
          const layers = []
          for (let cur = el; cur; cur = cur.parentElement) {
            const c = parseRgba(getComputedStyle(cur).backgroundColor)
            if (c[3] > 0) layers.push(c)
            if (c[3] === 1) break
          }
          let out = parseRgba(getComputedStyle(document.body).backgroundColor)
          for (let i = layers.length - 1; i >= 0; i--) out = blend(layers[i], out)
          return out
        }
        const words = [...document.querySelectorAll('h1, p, a, #retry')]
          .filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== 'hidden')
          .map((part) => contrast(parseRgba(getComputedStyle(part).color), backgroundOf(part)))
        const { fill, backgroundColor } = getComputedStyle(document.querySelector('#play svg'))
        return Math.min(...words, contrast(parseRgba(fill), parseRgba(backgroundColor)))
      })
      assert.ok(lowest >= 4.5, `${colorScheme}: ${lowest}`)
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#notice i')).animationName), 'none')
    }
  })

  test('a video in a bucket: plays, jumps, can be saved, and Google hears nothing', async (t) => {
    const { page, google, requests, visit, play } = await open(t, { address: bucket() })
    google.bucket = send
    await visit()
    await play.waitFor()
    await page.getByText('Recorded on Sunday 27 December').waitFor()
    assert.equal(await works(page), '4 January')
    assert.equal(await page.locator('#download').getAttribute('href'), SIGNED)
    assert.equal(await page.getByText('Report abuse').isVisible(), false)
    await play.click()
    await page.evaluate(() => (document.querySelector('video').currentTime = 18))
    await reaches(page, 18.2)
    const starts = requests.map(({ headers }) => +/bytes=(\d+)/.exec(headers.range)?.[1])
    assert.ok(starts.some((start) => start > video.length / 2), `asked from ${starts}`)
    assert.deepEqual([...new Set(requests.map(({ url }) => url))], [SIGNED])
  })

  test('a video in a bucket: the end of the link counts, and nobody is asked', async (t) => {
    const late = await open(t, { address: bucket(SIGNED, -HOUR) })
    await late.visit()
    await late.heading('This link has ended')
    await late.page.clock.runFor(60_000)
    assert.deepEqual(late.requests, [])

    const { page, google, requests, visit, play, heading } = await open(t, { address: bucket(SIGNED, HOUR) })
    google.bucket = send
    await visit()
    await play.click()
    await page.clock.fastForward(HOUR)
    await heading('This link has ended')
    assert.equal(await page.evaluate(() => document.querySelector('video').getAttribute('src')), null)
    assert.ok(requests.every(({ url }) => url === SIGNED))
  })

  test('a video in a bucket: still uploading, then no connection, then there', async (t) => {
    const { page, google, visit, heading, play } = await open(t, { address: bucket() })
    google.bucket = missing
    await visit()
    await heading('The video is not here yet')
    await page.context().setOffline(true)
    await page.clock.runFor(5000)
    await heading('No connection')
    google.bucket = send
    await page.context().setOffline(false)
    await play.waitFor()
  })

  test('a video in a bucket: deleted, and carries on after an error', async (t) => {
    const { page, google, visit, heading, play } = await open(t, { address: bucket(SIGNED, DAY, { made: NOW - 13 * HOUR }) })
    google.bucket = refused
    await visit()
    await heading('This video is gone')
    google.bucket = send
    await page.getByRole('button', { name: 'Try again' }).click()
    await page.clock.runFor(1000)
    await play.click()
    await page.evaluate(() => (document.querySelector('video').currentTime = 12))
    await reaches(page, 12)
    await page.evaluate(() => document.querySelector('video').dispatchEvent(new Event('error')))
    await play.waitFor()
    assert.ok((await at(page)) >= 12)
  })

  test('only https addresses are opened, and http on this computer for tests', async (t) => {
    const good = bucket()
    const bad = [
      ...['http://evil.example/video.mp4', 'http://127.0.0.1.evil.example/video.mp4', 'javascript:alert(document.domain)', 'data:video/mp4;base64,AAAA', 'blob:https://bucket.example/1', 'ftp://127.0.0.1/video.mp4', 'https://user:pass@bucket.example/video.mp4', 'https://user@bucket.example/video.mp4', 'no address at all'].map((url) => bucket(url)),
      good.replace('#s3.', '#s3.A').replace(/\.0?[\da-z]+\.[\da-z]+$/, (end) => 'A'.repeat((5 - (good.split('.')[1].length + 1) % 4) % 4) + end), // 4n + 1 letters are never base64
      good.replace('#s3.', '#s3.%'),
      good.replace('#s3.', '#s4.'),
      '#s3',
      '#s3.',
      good.split('.').slice(0, 2).join('.'),
      good.split('.').slice(0, 3).join('.')
    ]
    for (const address of bad) {
      const { page, requests, visit, heading, close } = await open(t, { address })
      await visit()
      await heading('There is no video at this address')
      assert.equal(await page.locator('#download').isVisible(), false)
      assert.deepEqual(requests, [], address)
      await close()
    }
    const { google, visit, play } = await open(t, { address: bucket(`http://${LOCAL}/video.mp4`) })
    google.bucket = send
    await visit()
    await play.waitFor()
  })

  test('the speed goes round, and is remembered', async (t) => {
    const { page, visit, play } = await open(t)
    const speed = page.getByRole('button', { name: 'Playback speed' })
    const rate = () => page.evaluate(() => document.querySelector('video').playbackRate)
    await visit()
    await play.waitFor()
    assert.deepEqual([await speed.textContent(), await rate()], ['1×', 1])
    for (const next of [1.25, 1.5, 2, 1, 1.25]) {
      await speed.click()
      assert.deepEqual([await speed.textContent(), await speed.getAttribute('aria-label'), await rate()], [`${next}×`, `Playback speed ${next}×`, next])
    }
    await page.reload()
    await play.click()
    assert.deepEqual([await speed.textContent(), await rate()], ['1.25×', 1.25])
    await page.evaluate(() => localStorage.setItem('dulo-speed', '99'))
    await page.reload()
    await play.waitFor()
    assert.deepEqual([await speed.textContent(), await rate()], ['1×', 1])
  })

  test('works from the keyboard', async (t) => {
    const { page, visit, play } = await open(t)
    const now = () => page.evaluate(() => (({ paused, muted, currentTime }) => ({ paused, muted, currentTime }))(document.querySelector('video')))
    await visit()
    await play.waitFor()
    await page.keyboard.press('l') // not before it plays
    assert.ok((await now()).currentTime < 1)
    await page.keyboard.press('k')
    await reaches(page, 0.2)
    await page.keyboard.press('K')
    assert.equal((await now()).paused, true)
    const { currentTime } = await now()
    const jumped = async (key, distance) => {
      await page.keyboard.press(key)
      assert.ok(Math.abs((await now()).currentTime - currentTime - distance) < 0.01, key)
    }
    await jumped('l', 10)
    await jumped('j', 0)
    await page.evaluate(() => document.activeElement.blur())
    await jumped('ArrowRight', 5)
    await jumped('ArrowLeft', 0)
    await page.keyboard.press('j')
    assert.equal((await now()).currentTime, 0)
    await page.keyboard.press('m')
    assert.equal((await now()).muted, true)
    await page.keyboard.press('Control+m')
    assert.equal((await now()).muted, true)
    await page.keyboard.press('Space')
    assert.equal((await now()).paused, false)
    await page.getByRole('button', { name: 'Playback speed' }).focus()
    await page.keyboard.press('Space') // presses the button, and only that
    assert.equal((await now()).paused, false)
    assert.equal(await page.locator('#speed').textContent(), '1.25×')
    await page.keyboard.press('f')
    await page.waitForFunction(() => document.fullscreenElement?.id === 'picture')
    await page.keyboard.press('f')
    await page.waitForFunction(() => !document.fullscreenElement)
  })

  test('a link to a moment starts there, and can be copied', async (t) => {
    for (const address of [link(), bucket()]) {
      const { page, google, visit, play, close } = await open(t, { address: `${address}&t=12` })
      google.bucket = send
      await page.addInitScript(() => (navigator.clipboard.writeText = async (text) => void (window.copied = text)))
      await visit()
      await play.waitFor()
      assert.equal(await page.locator('#stamp').isVisible(), false)
      await play.click()
      await reaches(page, 12)
      await page.keyboard.press('k')
      await page.keyboard.press('l')
      const moment = await at(page)
      assert.ok(moment >= 12)
      const copy = page.getByRole('button', { name: `Copy at 0:${Math.floor(moment)}` })
      await copy.click()
      await page.getByRole('button', { name: 'Copied' }).waitFor()
      assert.equal(await page.evaluate(() => window.copied), `${origin}/v/${address}&t=${Math.floor(moment)}`)
      await page.clock.runFor(1600)
      await copy.waitFor()
      // not allowed to copy: does not say that it did
      await page.evaluate(() => (navigator.clipboard.writeText = () => Promise.reject(new Error('no'))))
      await copy.click()
      await wait(50)
      assert.ok(await copy.isVisible())
      await page.evaluate(() => {
        Object.defineProperty(document.querySelector('video'), 'currentTime', { value: 3723.9 })
        document.querySelector('video').dispatchEvent(new Event('timeupdate'))
      })
      await page.getByRole('button', { name: 'Copy at 1:02:03' }).waitFor()
      await close()
    }
    for (const end of ['&t=', '&t=-1', '&t=1.5', '&t=1234567', '&t=12&t=13', '&u=1', 'xyz', '.1']) {
      const { requests, visit, heading, close } = await open(t, { address: link() + end })
      await visit()
      await heading('There is no video at this address')
      assert.deepEqual(requests, [], end)
      await close()
    }
  })

  test('counts down the last five minutes, unless there is more time after all', async (t) => {
    const { page, google, visit, play } = await open(t, { address: link(6 * 60_000) })
    const line = page.locator('#until')
    await visit()
    await play.waitFor()
    assert.equal(await line.textContent(), 'Works until today, 10:06')
    const { height } = await line.boundingBox()
    await page.clock.runFor(2 * 60_000)
    assert.equal(await line.textContent(), 'Closes in 4 min')
    await page.clock.runFor(3.5 * 60_000)
    assert.match(await line.textContent(), /^Closes in (30|2\d) s$/)
    assert.equal((await line.boundingBox()).height, height)
    google.info = told(NOW + 7 * HOUR)
    await page.clock.runFor(31_000)
    await page.getByText('Works until today, 17:00').waitFor()
    assert.ok(await play.isVisible())
  })

  test('an impossible end on Google does no harm', async (t) => {
    for (const until of ['999999999999999999999', '1e99', '-5', '']) {
      const { page, google, visit, play, close } = await open(t, { address: link(HOUR) })
      google.info = told(until)
      await visit()
      await play.waitFor()
      assert.equal(await works(page), 'today, 11:00')
      await close()
    }
  })

  test('a video that is not there yet is asked for once, not at every look', async (t) => {
    const all = await open(t)
    all.google.info = all.google.media = missing
    await all.visit()
    await all.heading('The video is not here yet')
    await watch(all, 60)
    assert.ok(looks(all.requests) > 4)
    assert.ok(all.requests.length - looks(all.requests) <= 1)
  })

  test('Google refuses the details but sends the video, a little later', async (t) => {
    const { page, google, visit, play } = await open(t)
    google.info = refused
    google.media = (route) => wait(700).then(() => send(route))
    await visit()
    await play.waitFor()
    assert.equal(await frame(page).count(), 0)
  })

  test('says where to report a video at Google', async (t) => {
    const { page, visit, play } = await open(t)
    await visit()
    await play.waitFor()
    const report = page.getByRole('link', { name: 'Report abuse' })
    assert.deepEqual(
      [await report.getAttribute('href'), await report.getAttribute('target'), await report.getAttribute('rel')],
      [`https://drive.google.com/abuse?id=${ID}`, '_blank', 'noopener noreferrer']
    )
  })

  test('no button moves when the video arrives or starts', async (t) => {
    for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
      for (const address of [link(), bucket()]) {
        const { page, google, visit, play, close } = await open(t, { viewport, address })
        let go
        const held = new Promise((resolve) => (go = resolve))
        google.media = google.bucket = (route) => held.then(() => send(route))
        google.info = (route) => held.then(() => route.fulfill({ headers: cors, json: details }))
        await page.addInitScript(() => localStorage.setItem('dulo-speed', '1.25'))
        const places = (...parts) => page.evaluate((parts) => parts.map((part) => [part, JSON.stringify(document.querySelector(part).getBoundingClientRect())]), parts)
        const buttons = ['main', '#download', '#speed', '#abuse', '#made']
        await visit()
        await page.getByText('Loading…').waitFor()
        assert.equal(await page.locator('#speed').isVisible(), false)
        const earlier = await places('#about h1', '#until', ...buttons)
        go()
        await play.waitFor()
        await page.getByText('Recorded on').waitFor()
        assert.deepEqual(await places('#about h1', '#until', ...buttons), earlier)
        await play.click()
        await page.locator('#stamp').waitFor()
        await page.evaluate(() => scrollTo(0, 0))
        assert.deepEqual(await places(...buttons), earlier.slice(2), `${viewport.width}`)
        await close()
      }
    }
  })

  test('custom cinema controls: pause, skip, seek, volume, theater and shortcuts dialog', async (t) => {
    const { page, visit, play } = await open(t, { viewport: { width: 1280, height: 800 } })
    await visit()
    await play.click()
    await reaches(page, 0.2)
    assert.equal(await page.evaluate(() => document.querySelector('video').controls), false)

    await page.locator('#toggle').click()
    assert.equal(await page.evaluate(() => document.querySelector('video').paused), true)
    await page.locator('#forward').click()
    await wait(120)
    assert.ok((await at(page)) >= 10)
    await page.locator('#back').click()
    await wait(120)
    assert.ok((await at(page)) < 2)

    const slider = page.getByRole('slider', { name: 'Seek' })
    await slider.focus()
    await page.keyboard.press('ArrowRight')
    assert.ok(Math.abs((await at(page)) - 5) < 0.8)
    await page.keyboard.press('Home')
    assert.equal(await at(page), 0)
    await page.keyboard.press('End')
    assert.ok((await at(page)) >= 19)
    await page.keyboard.press('m')
    assert.equal(await page.evaluate(() => document.querySelector('video').muted), true)
    await page.keyboard.press('m')
    assert.equal(await page.evaluate(() => document.querySelector('video').muted), false)
    await page.keyboard.press('k')
    assert.equal(await page.evaluate(() => document.querySelector('video').paused), false)
    await page.keyboard.press(' ')
    assert.equal(await page.evaluate(() => document.querySelector('video').paused), true)

    await page.locator('#volume').fill('40')
    await page.locator('#volume').dispatchEvent('input')
    assert.ok(Math.abs(await page.evaluate(() => document.querySelector('video').volume) - 0.4) < 0.02)
    assert.equal(await page.evaluate(() => localStorage.getItem('dulo-volume')), '0.4')
    await page.locator('#mute').click()
    assert.equal(await page.evaluate(() => document.querySelector('video').muted), true)
    await page.locator('#mute').click()
    assert.equal(await page.evaluate(() => document.querySelector('video').muted), false)

    await page.locator('#theater').click()
    assert.equal(await page.evaluate(() => document.body.dataset.theater), '1')
    await page.locator('#theater').click()
    assert.equal(await page.evaluate(() => document.body.dataset.theater), undefined)

    await page.locator('#help').focus()
    await page.keyboard.press('Enter')
    assert.equal(await page.locator('#keys').evaluate((el) => el.open), true)
    const keysBox = await page.locator('#keys').boundingBox()
    await page.mouse.click(keysBox.x + 8, keysBox.y + keysBox.height - 8)
    assert.equal(await page.locator('#keys').evaluate((el) => el.open), true)
    const beforeKey = await at(page)
    await page.keyboard.press('j')
    assert.equal(await at(page), beforeKey)
    await page.locator('#keys button.close').click()
    assert.equal(await page.locator('#keys').evaluate((el) => el.open), false)
    assert.equal(await page.evaluate(() => document.activeElement.id), 'help')

    await page.locator('#toggle').click()
    await page.mouse.move(10, 10)
    await page.clock.runFor(2700)
    assert.equal(await page.locator('#picture').getAttribute('data-idle'), '')
  })

  test('Reply with Dulo and GitHub links work without blocking playback or leaking requests', async (t) => {
    const { page, requests, visit, play } = await open(t, { viewport: { width: 1280, height: 800 } })
    await visit()
    await play.click()
    await reaches(page, 0.2)

    assert.equal(requests.some(({ url }) => /github\.com/i.test(url)), false)
    for (const href of [
      'https://github.com/Thanujgthub/dulo',
      'https://github.com/Thanujgthub/dulo/releases/latest/download/Dulo-Setup.exe',
      'https://github.com/Thanujgthub/dulo/releases/latest/download/Dulo-arm64.dmg',
      'https://github.com/Thanujgthub/dulo/releases/latest/download/Dulo-x64.dmg'
    ]) {
      const links = page.locator(`a[href="${href}"]`)
      const count = await links.count()
      assert.ok(count >= 1, `missing link ${href}`)
      for (let i = 0; i < count; i++) {
        assert.equal(await links.nth(i).getAttribute('target'), '_blank', href)
        assert.equal(await links.nth(i).getAttribute('rel'), 'noopener noreferrer', href)
      }
    }

    await page.locator('#answer').click()
    assert.equal(await page.locator('#reply').evaluate((el) => el.open), true)
    assert.equal(await page.evaluate(() => document.querySelector('video').paused), false)
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('#reply').evaluate((el) => el.open), false)
    assert.equal(await page.evaluate(() => document.activeElement.id), 'answer')
  })

  test('Reload player refreshes Google preview iframe when no key is set', async (t) => {
    const { page, requests, visit } = await open(t, { base: '/nokey/v/' })
    await visit()
    await frame(page).waitFor()
    const before = requests.filter(({ url }) => new URL(url).host === 'drive.google.com').length
    await page.getByRole('button', { name: 'Reload player' }).click()
    await wait(300)
    const after = requests.filter(({ url }) => new URL(url).host === 'drive.google.com').length
    assert.ok(after > before)
  })

  test('small, and without anything from elsewhere', async () => {
    const texts = await Promise.all(files.map((name) => readFile(path.join(root, 'site/v', name), 'utf8')))
    assert.ok(texts.reduce((sum, text) => sum + Buffer.byteLength(text), 0) < 60_000)
    assert.doesNotMatch(texts[0], /<(script|link rel="stylesheet")[^>]*https?:/)
    assert.match(texts[0], /name="robots" content="noindex"/)
  })
})
