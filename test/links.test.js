// src/links.js in plain Node: a made-up Electron, a pretend Google and a clock that the tests move.
// Needs node --experimental-test-module-mocks.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { mock, test } from 'node:test'
import { CLIENT, FOLDER, fakeGoogle } from './fake-google.js'

const awake = new Set()
let blockers = 0
let decrypted = 0
let keys = true // whether the system can encrypt
const opened = [] // addresses outside this computer: noted, never visited
const visit = (url) => (url.startsWith('http://127.0.0.1:') ? fetch(url).then((response) => response.text()) : opened.push(url))
let browser = visit
mock.module('electron', {
  namedExports: {
    powerSaveBlocker: { start: () => (awake.add(++blockers), blockers), stop: (id) => awake.delete(id) },
    safeStorage: {
      async encryptStringAsync(text) {
        if (!keys) throw new Error('no key store')
        return Buffer.from(text)
      },
      decryptStringAsync: async (bytes) => (decrypted++, { result: bytes.toString(), shouldReEncrypt: false })
    },
    shell: { openExternal: (url) => browser(url) }
  }
})
const { openLinks, saveS3 } = await import('../src/links.js')
const { clock, day, recorded, timeIn, weight, when } = await import('../src/words.js')

const PAGE = 'https://thanujgthub.github.io/dulo/v/'
const NOW = Date.parse('2026-12-28T10:00:00.000Z')
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const PART = 256 * 1024
const ANYONE = [{ type: 'anyone', role: 'reader' }]
const base36 = (time) => Math.round(time / 1000).toString(36)

// The clock of the tests stands still, so waiting uses the real one.
const later = globalThis.setTimeout
const nap = (time = 5) => new Promise((done) => later(done, time))
async function until(check, what) {
  for (let tries = 0; tries < 1000; tries++) {
    if (await check()) return
    await nap()
  }
  assert.fail(`never happened: ${what}`)
}

async function setup(t, { connect = true, ...more } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW })
  const google = await fakeGoogle()
  const folder = await mkdtemp(path.join(tmpdir(), 'dulo-links-'))
  // giveUp 0: what does not work at once, does not work
  const servers = { ...google.addresses, page: `${google.url}/player`, partSize: PART, pause: 2, longest: 20, giveUp: 0, ...more }
  await writeFile(path.join(folder, 'google.json'), JSON.stringify({ installed: { client_id: CLIENT.id, client_secret: CLIENT.secret }, servers }))
  const news = []
  const changes = []
  const runs = []
  const start = async () => {
    const link = await openLinks({ folder, tell: (value) => news.push(value), accountChanged: () => changes.push('account') })
    runs.push(link)
    return link
  }
  const links = await start()
  t.after(async () => {
    for (const run of runs) await run.disconnect()
    google.close()
    await rm(folder, { recursive: true, force: true })
    assert.deepEqual(google.wrong, [])
  })
  if (connect) {
    assert.deepEqual(await links.connect(), { ok: true })
    await links.sweep()
  }
  async function video(name = 'Talk', size = PART + 1000) {
    const file = path.join(folder, `${name}.mp4`)
    await writeFile(file, randomBytes(size))
    return file
  }
  return { google, links, news, changes, folder, video, again: start }
}

const videos = (google) => [...google.files].filter(([, file]) => file.mimeType !== FOLDER)
const ids = (google) => videos(google).map(([id]) => id)
const count = (google, what) => google.seen.filter((line) => line.split(' ')[0] === what).length
const states = (news, state) => news.filter((value) => value.state === state)
const done = ({ links }) => until(() => !links.uploading, 'the upload ends')

// Holds every part of an upload until the function it returns is called.
function hold(google) {
  let release
  const held = new Promise((resolve) => (release = resolve))
  google.trouble = (what) => (what === 'part' ? held : undefined)
  return () => {
    google.trouble = () => {}
    release()
  }
}

async function shared(all, name, hours) {
  const answer = await all.links.share(await all.video(name), hours)
  assert.ok(answer.id, answer.message)
  await done(all)
  return answer
}

test('a source build without a client still answers the Google button', { skip: existsSync(path.join(import.meta.dirname, '../src/google.json')) }, async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'dulo-links-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  await writeFile(path.join(folder, 'google.json'), '{"installed":{"client_id":"wrong","client_secret":"test"}}')
  const links = await openLinks({ folder, tell: () => {} })
  assert.equal(links.connected, false)
  assert.equal(links.canSignIn, false)
  const message = 'Google sign-in is not available in this copy of Dulo yet.'
  assert.deepEqual(await links.connect(), { ok: false, reason: 'no-client', message })
  assert.deepEqual(await links.share(path.join(folder, 'Talk.mp4'), 1), { reason: 'no-client', message })
})

test('not connected: a recording is not uploaded', async (t) => {
  const { google, links, video } = await setup(t, { connect: false })
  links.prepare(await video())
  await links.drop()
  await links.sweep()
  await nap(30)
  assert.equal(links.connected, false)
  assert.equal(links.uploading, false)
  assert.deepEqual(google.seen, [])
  await assert.rejects(links.list(), { message: 'Google has signed you out. Sign in again.' })
})

test('each way a sign-in can fail has its own reason and sentence', async (t) => {
  const { google, links } = await setup(t, { connect: false })
  t.after(() => (browser = visit))
  const refused = async (reason, words, during = () => {}) => {
    const answer = links.connect()
    await during()
    const { message, ...rest } = await answer
    assert.deepEqual(rest, { ok: false, reason })
    assert.match(message, words)
    assert.ok(message.split(' ').length <= 20, message)
    assert.equal(links.connected, false)
  }
  google.consent = 'no'
  await refused('denied', /your permission at Google/)
  google.consent = 'unticked'
  await refused('no-drive', /Allow Google Drive access/)
  google.consent = 'yes'

  let asked
  browser = (url) => (asked = url)
  const waits = () => until(() => asked, 'the browser is asked for').then(() => (asked = undefined))
  await refused('late', /waited 5 minutes/, () => waits().then(() => t.mock.timers.tick(5 * MINUTE)))
  await refused('cancelled', /stopped the sign-in/, () => waits().then(links.cancelConnect))
  browser = () => Promise.reject(new Error('none'))
  await refused('failed', /could not open your browser/)
  browser = async (url) => {
    const { redirect_uri: to, state } = Object.fromEntries(new URL(url).searchParams)
    await fetch(`${to}/?${new URLSearchParams({ error: 'server_error', state })}`)
  }
  await refused('failed', /did not finish the sign-in/)
})

test('whose Drive it is: known after the sign-in, and again in the next run', async (t) => {
  const { links, again } = await setup(t)
  await until(() => links.who === 'someone@example.com', 'Google has said it')
  assert.equal(links.name, 'Someone')
  assert.equal(links.picture, '')
  assert.equal(links.room, 10_000_000_000)
  const next = await again()
  assert.equal(next.who, '')
  await next.sweep()
  await until(() => next.who === 'someone@example.com', 'Google has said it')
  await next.disconnect()
  assert.equal(next.who, '')
})

test('account details do not hold up sign-in and notify the main window when ready', async (t) => {
  const { google, links, changes } = await setup(t, { connect: false })
  let release
  const held = new Promise((resolve) => (release = resolve))
  t.after(() => release())
  google.trouble = (what) => (what === 'about' ? held : undefined)
  assert.deepEqual(await links.connect(), { ok: true })
  assert.equal(links.who, '')
  assert.equal(links.room, undefined)
  assert.deepEqual(changes, [])
  release()
  await until(() => changes.length === 1, 'the account update')
  assert.equal(links.name, 'Someone')
  assert.equal(links.room, 10_000_000_000)
})

test('checks the player once with a bare HEAD before returning a link', async (t) => {
  const all = await setup(t)
  assert.deepEqual(await all.links.list(), [])
  assert.deepEqual(all.google.pageRequests, [])
  const first = await shared(all, 'Talk', 1)
  assert.ok(first.link.startsWith(PAGE))
  await all.links.list()
  await all.links.extend(first.id, 2)
  assert.deepEqual(all.google.pageRequests, [{ method: 'HEAD', cookie: undefined, authorization: undefined, referer: undefined }])
})

test('an offline player uses the Drive video page for sharing, listing and expiry', async (t) => {
  const all = await setup(t)
  all.google.pageStatus = 503
  const first = await shared(all, 'Talk', 1)
  assert.equal(first.link, `https://drive.google.com/file/d/${first.id}/view`)
  all.google.pageStatus = 200
  assert.equal((await all.links.list())[0].link, first.link)
  const changed = await all.links.extend(first.id, 2)
  assert.equal(changed.link, first.link)
  assert.equal(changed.until, NOW + 2 * HOUR)
  assert.equal(all.google.pageRequests.length, 1)
  t.mock.timers.tick(2 * HOUR)
  await until(() => !all.google.files.has(first.id), 'the timed fallback link is deleted')
  assert.deepEqual(await all.links.list(), [])
})

test('prepare uploads in private, share opens the same file: one upload', async (t) => {
  const all = await setup(t)
  const { google, links, news } = all
  const file = await all.video()
  links.prepare(file)
  links.prepare(file)
  assert.equal(links.uploading, true)
  assert.equal(awake.size, 1)
  await done(all)
  assert.equal(awake.size, 0)
  const [[id, onDrive]] = videos(google)
  assert.deepEqual(onDrive.permissions, [], 'private until a time was picked')
  assert.deepEqual(onDrive.appProperties, { dulo: '1', until: String(NOW + DAY) })
  assert.equal(count(google, 'share'), 0)
  assert.equal(links.closing, undefined)
  assert.deepEqual(await links.list(), [])
  assert.ok(states(news, 'running').length > 0)
  assert.deepEqual(news.at(-1), { id, state: 'finished', done: 1 })

  const answer = await links.share(file, 24)
  assert.deepEqual(answer, { id, link: `${PAGE}#${id}.${base36(NOW + DAY)}.${base36(NOW)}`, until: NOW + DAY })
  await done(all)
  assert.deepEqual(google.files.get(id).permissions, ANYONE)
  assert.deepEqual(google.files.get(id).properties, { until: String(NOW + DAY) })
  assert.equal(count(google, 'start'), 1)
  assert.equal(links.closing, NOW + DAY)
  assert.equal(states(news, 'finished').length, 2)
})

test('share while the video still goes up: the link is there at once, public when the bytes are', async (t) => {
  const all = await setup(t)
  const { google, links, news } = all
  const release = hold(google)
  const file = await all.video()
  links.prepare(file)
  const answer = await links.share(file, 7)
  assert.equal(answer.until, NOW + 7 * HOUR)
  assert.equal(links.uploading, true)
  assert.equal(links.closing, NOW + 7 * HOUR)
  assert.deepEqual(videos(google), [])
  assert.deepEqual((await links.list()).map(({ id, link }) => [id, link]), [[answer.id, answer.link]])
  release()
  await done(all)
  assert.deepEqual(google.files.get(answer.id).permissions, ANYONE)
  assert.deepEqual([count(google, 'start'), count(google, 'patch'), states(news, 'finished').length], [1, 1, 1])
})

test('share without a sign-in opens no browser and sends nothing, also when Google has ended it', async (t) => {
  const all = await setup(t, { connect: false })
  const { google, links } = all
  t.after(() => (browser = visit))
  browser = () => assert.fail('a browser')
  const file = await all.video()
  const signedOut = { reason: 'signed-out', message: 'Google has signed you out. Sign in again.' }
  assert.deepEqual(await links.share(file, 1), signedOut)
  assert.deepEqual(google.seen, [])

  browser = visit
  assert.deepEqual(await links.connect(), { ok: true })
  await nap(50)
  assert.deepEqual(videos(google), [], 'signing in publishes nothing')
  google.withdraw()
  assert.deepEqual(await links.share(file, 1), signedOut)
  assert.equal(links.connected, false)
  assert.deepEqual(videos(google), [])
})

test('only a video that somebody may have a link to counts as sent', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const release = hold(google)
  const file = await all.video()
  const other = await all.video('Other')
  links.prepare(file)
  assert.deepEqual([links.uploading, links.sentUploading, links.uploadingFile(file), links.uploadingFile(other)], [true, false, true, false])
  await links.share(file, 1)
  assert.deepEqual([links.uploading, links.sentUploading, links.uploadingFile(file)], [true, true, true])
  release()
  await done(all)
  assert.deepEqual([links.sentUploading, links.uploadingFile(file)], [false, false])
})

test('an older video: a link from an earlier run gets the new time, without another upload', async (t) => {
  const all = await setup(t)
  const { google, news } = all
  const file = await all.video()
  const first = await all.links.share(file, 1)
  await done(all)
  t.mock.timers.tick(1000)

  const next = await all.again()
  await next.sweep()
  const second = await next.share(file, 24)
  await done({ links: next })
  assert.equal(second.id, first.id)
  assert.equal(second.until, NOW + 1000 + DAY)
  assert.deepEqual(google.files.get(first.id).properties, { until: String(second.until) })
  assert.deepEqual(news.at(-1), { id: first.id, state: 'finished', done: 1 })
  assert.equal(next.closing, second.until)
  assert.equal(count(google, 'start'), 1)

  // Another video that was given the same name is not that video.
  await writeFile(file, randomBytes(500))
  const last = await (await all.again()).share(file, 1)
  assert.notEqual(last.id, first.id)
  await until(() => google.files.get(last.id)?.permissions.length, 'the other video is there')
  assert.equal(google.files.get(last.id).data.length, 500)
})

test('a video that is not in its folder any more is not sent', async (t) => {
  const { google, links, folder } = await setup(t)
  const answer = await links.share(path.join(folder, 'gone.mp4'), 1)
  assert.deepEqual(answer, { reason: 'missing', message: 'The video is not in its folder any more.' })
  assert.deepEqual([count(google, 'ids'), links.uploading, links.closing], [1, false, undefined])
})

test('without internet at the start, old links are looked for again later', async (t) => {
  const all = await setup(t)
  const { google } = all
  const { id } = await shared(all, 'Talk', 1)
  google.trouble = () => 'drop'
  const next = await all.again()
  await next.sweep()
  assert.equal(next.closing, undefined)
  google.trouble = () => {}
  t.mock.timers.tick(10 * MINUTE)
  await until(() => next.closing === NOW + HOUR, 'the open link is known')
  t.mock.timers.tick(50 * MINUTE)
  await until(() => !google.files.has(id), 'the link is closed')
})

test('a link that never closes is left alone', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const answer = await shared(all, 'Talk', 0)
  assert.equal(answer.until, undefined)
  assert.equal(answer.link, `${PAGE}#${answer.id}.0.${base36(NOW)}`)
  assert.deepEqual(google.files.get(answer.id).properties, { until: 'never' })
  assert.equal(links.closing, undefined)
  t.mock.timers.tick(20 * DAY)
  await links.sweep()
  assert.deepEqual(ids(google), [answer.id])
  assert.deepEqual(await links.list(), [{ id: answer.id, name: 'Talk.mp4', link: answer.link, until: undefined }])
})

test('two simultaneous Drive links for the same video make one upload and keep the last time', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  assert.equal(links.canSignIn, true)
  const file = await all.video()
  const listsBefore = count(google, 'list')
  const [first, second] = await Promise.all([links.share(file, 1), links.share(file, 24)])
  await done(all)
  assert.equal(second.id, first.id)
  assert.equal(count(google, 'list') - listsBefore, 1)
  assert.equal(count(google, 'start'), 1)
  assert.deepEqual(google.files.get(first.id).properties, { until: String(NOW + DAY) })
  assert.equal(links.closing, NOW + DAY)
})

test('another pick changes the time of the same file, and the last one stays', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const file = await all.video()
  const first = await links.share(file, 1)
  const answers = await Promise.all([links.share(file, 0), links.share(file, 24)])
  await done(all)
  assert.deepEqual(answers.map(({ id }) => id), [first.id, first.id])
  assert.notEqual(answers[1].link, first.link)
  assert.deepEqual(google.files.get(first.id).properties, { until: String(NOW + DAY) })
  assert.equal(links.closing, NOW + DAY)
  await links.share(file, 0)
  await done(all)
  assert.equal(links.closing, undefined)
  assert.equal(count(google, 'start'), 1)
})

test('drop leaves nothing on the Drive, before, during and after the upload', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const file = await all.video()

  links.prepare(file) // before it has even begun
  await links.drop()

  hold(google) // never released: the upload is cut off
  links.prepare(file)
  await until(() => count(google, 'part') > 0, 'a part is on its way')
  await links.drop()
  assert.equal(links.uploading, false)

  google.trouble = () => {}
  links.prepare(file)
  await done(all)
  assert.equal(videos(google).length, 1)
  await links.drop()
  assert.deepEqual(videos(google), [])
  assert.equal(awake.size, 0)

  // and a link is not dropped
  const { id } = await shared(all, 'Talk', 1)
  assert.equal(links.drop(), undefined)
  assert.deepEqual(ids(google), [id])
})

test('the next recording drops the private copy of the one before', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  links.prepare(await all.video('first'))
  await done(all)
  links.prepare(await all.video('second'))
  await done(all)
  await until(() => videos(google).length === 1, 'the first copy is deleted')
  assert.equal(videos(google)[0][1].name, 'second.mp4')
})

test('an earlier video with a link still says how its upload goes', async (t) => {
  const all = await setup(t)
  const { google, links, news, video } = all
  const release = hold(google)
  const { id } = await links.share(await video('First'), 1)
  links.prepare(await video('Second'))
  release()
  await done(all)
  assert.deepEqual(news.filter((one) => one.id === id).at(-1), { id, state: 'finished', done: 1 })
})

test('each link is deleted at its time, not before', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const short = await shared(all, 'short', 1)
  const long = await shared(all, 'long', 7)
  assert.equal(links.closing, NOW + HOUR)
  t.mock.timers.tick(HOUR - 1000)
  await nap(50)
  assert.deepEqual(ids(google), [short.id, long.id])
  t.mock.timers.tick(1000)
  await until(() => !google.files.has(short.id), 'the first link closes')
  await until(() => links.closing === NOW + 7 * HOUR, 'the second is next')
  assert.ok(google.files.has(long.id))
  t.mock.timers.tick(6 * HOUR)
  await until(() => !google.files.has(long.id), 'the second link closes')
  await until(() => links.closing === undefined, 'nothing is left to close')
})

test('no connection at that moment: tries again every minute', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const { id } = await shared(all, 'Talk', 1)
  google.trouble = (what) => (what === 'delete' ? 'drop' : undefined)
  t.mock.timers.tick(HOUR)
  assert.equal(links.closing, NOW + HOUR + MINUTE)
  await until(() => count(google, 'delete') > 0, 'the first try')
  await nap(50)
  assert.ok(google.files.has(id))
  google.trouble = () => {}
  t.mock.timers.tick(MINUTE)
  await until(() => !google.files.has(id), 'the second try')
  await until(() => links.closing === undefined, 'nothing is left to close')
})

test('a link that is still going up when its time is up is stopped', async (t) => {
  const all = await setup(t)
  const { google, links, news } = all
  hold(google)
  await links.share(await all.video(), 1)
  await until(() => count(google, 'part') > 0, 'a part is on its way')
  t.mock.timers.tick(HOUR)
  await until(() => !links.uploading && links.closing === undefined, 'the upload stops')
  assert.deepEqual(states(news, 'failed').map(({ message }) => message), ['The time of the link was over before the upload was done.'])
  assert.deepEqual(videos(google), [])
})

test('a time further away than one timer can wait', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const end = NOW + 40 * DAY
  google.files.set('far', { name: 'far.mp4', createdTime: new Date().toISOString(), appProperties: { dulo: '1', until: String(end) }, permissions: ANYONE })
  await links.sweep()
  assert.equal(links.closing, end)
  t.mock.timers.tick(2 ** 31 - 1)
  await nap(50)
  assert.ok(google.files.has('far'))
  t.mock.timers.tick(end - Date.now())
  await until(() => !google.files.has('far'), 'it closes')
})

test('a new run learns the open links and deletes what is due', async (t) => {
  const all = await setup(t)
  const { google } = all
  const { id } = await shared(all, 'Talk', 24)
  google.files.set('forgotten', { name: 'forgotten.mp4', appProperties: { dulo: '1', until: String(NOW - 1) }, permissions: [] })
  const next = await all.again()
  assert.equal(next.closing, undefined)
  await next.sweep()
  assert.equal(next.closing, NOW + DAY)
  assert.deepEqual(ids(google), [id])
})

test('list: all open links, the newest first, or why not', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const earlier = NOW - HOUR
  google.files.set('old', { name: 'old.mp4', createdTime: new Date(earlier).toISOString(), appProperties: { dulo: '1', until: 'never' }, permissions: ANYONE })
  const { id, link } = await shared(all, 'Talk', 7)
  assert.deepEqual(await links.list(), [
    { id, name: 'Talk.mp4', link, until: NOW + 7 * HOUR },
    { id: 'old', name: 'old.mp4', link: `${PAGE}#old.0.${base36(earlier)}`, until: undefined }
  ])

  // The search of the Drive can miss a new file for a while. Later it is right: somebody deleted the file there.
  google.files.get(id).appProperties = {}
  assert.deepEqual((await links.list()).map((open) => open.id), [id, 'old'])
  const now = performance.now()
  t.mock.method(performance, 'now', () => now + 3 * MINUTE)
  assert.deepEqual((await links.list()).map((open) => open.id), ['old'])

  google.trouble = (what) => (what === 'list' ? 'drop' : undefined)
  await assert.rejects(links.list(), { message: 'Dulo could not reach Google Drive. Check your internet connection.' })
})

test('unshare: an older link, the newest, one from an earlier run', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  google.files.set('before', { name: 'before.mp4', createdTime: new Date(NOW - DAY).toISOString(), appProperties: { dulo: '1', until: 'never' }, permissions: ANYONE })
  const older = await shared(all, 'older', 1)
  const newer = await shared(all, 'newer', 0)
  await links.unshare(older.id)
  assert.deepEqual(ids(google), ['before', newer.id])
  assert.equal(links.closing, undefined)

  google.trouble = (what) => (what === 'delete' ? 'drop' : undefined)
  await assert.rejects(links.unshare(newer.id), { message: 'Dulo could not reach Google Drive. Check your internet connection.' })
  assert.deepEqual(ids(google), ['before', newer.id])
  google.trouble = () => {}
  await links.unshare(newer.id)
  assert.deepEqual(ids(google), ['before'])
  await links.unshare('before')
  assert.deepEqual(ids(google), [])

  // shared again, it is a new upload
  const again = await shared(all, 'older', 1)
  assert.notEqual(again.id, older.id)
})

test('renamed on Drive: keeps private and shared entries, updates Drive, and survives restart', async (t) => {
  const all = await setup(t)
  const { google, links, folder } = all

  // Private pre-uploaded copy: moved to the new path, reused by share(), and renamed on Drive.
  const first = await all.video('Draft')
  const firstNext = path.join(folder, 'Intro.mp4')
  links.prepare(first)
  await done(all)
  const [[draftId]] = videos(google)
  await rename(first, firstNext)
  links.renamed(first, firstNext)
  await until(() => google.files.get(draftId).name === 'Intro.mp4', 'private copy is renamed on Drive')
  const sharedDraft = await links.share(firstNext, 1)
  await done(all)
  assert.equal(sharedDraft.id, draftId)
  assert.equal(count(google, 'start'), 1)

  // Private copy renamed and then dropped still deletes the file on Drive.
  const second = await all.video('Temp')
  const secondNext = path.join(folder, 'Temp2.mp4')
  links.prepare(second)
  await done(all)
  await rename(second, secondNext)
  links.renamed(second, secondNext)
  await links.drop()
  assert.deepEqual(ids(google), [draftId])

  // Shared video renamed after a restart updates Drive and keeps its link matched across restarts.
  const afterRestart = await all.again()
  await afterRestart.sweep()
  const finalPath = path.join(folder, 'Demo.mp4')
  await rename(firstNext, finalPath)
  afterRestart.renamed(firstNext, finalPath)
  await until(() => google.files.get(draftId).name === 'Demo.mp4', 'shared file is renamed on Drive')
  assert.equal(existsSync(path.join(folder, 'links-names.json')), false)

  const third = await all.again()
  const listed = await third.list()
  assert.equal(listed.length, 1)
  assert.deepEqual([listed[0].id, listed[0].name], [draftId, 'Demo.mp4'])
  const reused = await third.share(finalPath, 24)
  await done({ links: third })
  assert.equal(reused.id, draftId)
  assert.equal(count(google, 'start'), 2)
})

test('renamed on Drive while offline: keeps the new name locally with no error, then tells Google on sweep', async (t) => {
  const all = await setup(t)
  const { google, links, news, folder } = all
  const file = await all.video('Talk')
  const { id } = await links.share(file, 24)
  await done(all)
  const newsBefore = news.length

  // Offline rename in the same session: no error to the user, new name counts locally, persisted across restarts.
  google.trouble = (what) => (what === 'patch' ? 'drop' : undefined)
  const nextPath = path.join(folder, 'Pitch.mp4')
  await rename(file, nextPath)
  links.renamed(file, nextPath)
  await nap(30)
  assert.equal(news.length, newsBefore, 'no user-facing error on rename failure')
  assert.equal(google.files.get(id).name, 'Talk.mp4')
  assert.equal((await links.list())[0].name, 'Pitch.mp4')

  // Still offline across a restart, then renamed again before sweep has ever listed Drive.
  google.trouble = () => 'drop'
  const second = await all.again()
  await second.sweep()
  const thirdPath = path.join(folder, 'Final.mp4')
  await rename(nextPath, thirdPath)
  second.renamed(nextPath, thirdPath)
  assert.equal(existsSync(path.join(folder, 'links-names.json')), true)

  // Back online: sweep sends the final name to Google and clears the local note.
  google.trouble = () => {}
  await second.sweep()
  assert.equal(google.files.get(id).name, 'Final.mp4')
  assert.equal(existsSync(path.join(folder, 'links-names.json')), false)
  assert.equal((await (await all.again()).list())[0].name, 'Final.mp4')

  // Offline rename after restart when no rename note existed yet (resolved by name + size on next sweep).
  google.trouble = () => 'drop'
  const offlineRun = await all.again()
  await offlineRun.sweep()
  const fourthPath = path.join(folder, 'Synced.mp4')
  await rename(thirdPath, fourthPath)
  offlineRun.renamed(thirdPath, fourthPath)
  google.trouble = () => {}
  await offlineRun.sweep()
  assert.equal(google.files.get(id).name, 'Synced.mp4')
  assert.equal(existsSync(path.join(folder, 'links-names.json')), false)
})

test('unshare while the video still goes up stops it', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  hold(google)
  const { id } = await links.share(await all.video(), 24)
  await until(() => count(google, 'part') > 0, 'a part is on its way')
  await links.unshare(id)
  assert.equal(links.uploading, false)
  assert.equal(links.closing, undefined)
  assert.deepEqual(videos(google), [])
})

test('a prepared upload that failed starts again with share', async (t) => {
  const all = await setup(t)
  const { google, links, news } = all
  const file = await all.video()
  google.trouble = (what) => (what === 'part' ? { status: 500 } : undefined)
  links.prepare(file)
  await done(all)
  assert.equal(states(news, 'failed')[0].message, 'Google Drive answered with an error. Try again.')

  google.trouble = (what) => (what === 'list' ? 'drop' : undefined)
  assert.deepEqual(await links.share(file, 1), { reason: 'offline', message: 'Dulo could not reach Google Drive. Check your internet connection.' })
  assert.equal(links.closing, undefined)

  google.trouble = () => {}
  const { id } = await links.share(file, 1)
  await done(all)
  assert.deepEqual(google.files.get(id).permissions, ANYONE)
  assert.equal(videos(google).length, 1)
})

test('the link of an upload that failed works after all when it is tried again', async (t) => {
  const all = await setup(t)
  const { google, links, news } = all
  const file = await all.video()
  google.quota = 10
  const first = await links.share(file, 1)
  await done(all)
  assert.deepEqual(news.at(-1), { id: first.id, state: 'failed', done: 0, message: 'Your Google Drive is full. Make room there, then try again.' })
  assert.equal(links.closing, undefined)
  google.quota = Infinity
  const second = await links.share(file, 1)
  await done(all)
  assert.equal(second.id, first.id)
  assert.deepEqual(google.files.get(first.id).permissions, ANYONE)
  assert.equal(links.closing, NOW + HOUR)
})

test('a public step that failed is made again with the same file', async (t) => {
  const all = await setup(t)
  const { google, links, news } = all
  const file = await all.video()
  google.trouble = (what) => (what === 'share' ? { status: 500 } : undefined)
  const first = await links.share(file, 1)
  await done(all)
  assert.equal(news.at(-1).state, 'failed')
  google.trouble = () => {}
  const second = await links.share(file, 1)
  await done(all)
  assert.equal(second.id, first.id)
  assert.deepEqual(google.files.get(first.id).permissions, ANYONE)
  assert.equal(count(google, 'start'), 1)
})

test('signing out takes the private copy away first, and answers whether Google knows', async (t) => {
  const all = await setup(t)
  all.links.prepare(await all.video())
  await done(all)
  assert.equal(ids(all.google).length, 1)
  assert.equal(await all.links.disconnect(), true)
  assert.deepEqual(ids(all.google), [])

  assert.deepEqual(await all.links.connect(), { ok: true })
  all.google.close()
  assert.equal(await all.links.disconnect(), false)
  assert.equal(all.links.connected, false)
})

test('where the sign-in cannot be kept, Google is not asked', async (t) => {
  const { google, links } = await setup(t, { connect: false })
  keys = false
  t.after(() => (keys = true))
  const answer = await links.connect()
  assert.deepEqual(answer, { ok: false, reason: 'failed', message: 'This computer did not let Dulo keep the sign-in safely, so Dulo did not ask Google.' })
  assert.deepEqual(google.prompts, [])
  assert.equal(links.connected, false)
})

test('disconnect forgets what there was to close', async (t) => {
  const all = await setup(t)
  await shared(all, 'Talk', 1)
  assert.equal(existsSync(path.join(all.folder, 'google-folder')), true)
  await all.links.disconnect()
  assert.equal(all.links.connected, false)
  assert.equal(all.links.closing, undefined)
  assert.equal(existsSync(path.join(all.folder, 'google-folder')), false)
})

const ledgerOf = ({ folder }) => {
  const file = path.join(folder, 'links-ledger.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
}

test('a sign-in that Google has ended keeps the times of the links, and the next one closes what is over', async (t) => {
  const all = await setup(t)
  const { google, links, changes } = all
  const first = await shared(all, 'first', 1)
  const second = await shared(all, 'second', 24)
  assert.equal(links.owed, false)
  await until(() => changes.length, 'Google has said whose Drive it is')
  changes.length = 0
  google.withdraw()
  t.mock.timers.tick(HOUR)
  await until(() => !links.connected, 'Dulo learns that the sign-in is gone')
  await until(() => changes.length, 'the page is told')
  assert.equal(links.owed, true)
  t.mock.timers.tick(5 * MINUTE)
  await nap(30)
  assert.deepEqual(Object.keys(ledgerOf(all)).sort(), [first.id, second.id].sort())

  const next = await all.again() // also after a restart
  await next.sweep()
  assert.deepEqual([next.connected, next.owed, next.needsSweep], [false, true, true])
  assert.deepEqual(await next.connect(), { ok: true })
  assert.equal(next.owed, false)
  await until(() => !google.files.has(first.id), 'what is over is closed')
  await until(() => next.closing === second.until, 'the other one is closed in time')
  assert.ok(google.files.has(second.id))
  await until(() => !(first.id in ledgerOf(all)), 'the notes say so')
  t.mock.timers.tick(DAY)
  await until(() => !google.files.has(second.id), 'the other one is closed')
})

test('who signs out owes nothing, also when Google had ended the sign-in before', async (t) => {
  const all = await setup(t)
  await shared(all, 'Talk', 1)
  all.google.withdraw()
  all.google.expire()
  await assert.rejects(all.links.list(), { message: 'Google has signed you out. Sign in again.' })
  assert.equal(all.links.owed, true)
  await all.links.disconnect()
  assert.deepEqual([all.links.owed, all.links.needsSweep, ledgerOf(all)], [false, false, undefined])
})

test('the times of the links outlive a restart, also when the Drive cannot find a video', async (t) => {
  const all = await setup(t)
  const { google } = all
  const lost = await shared(all, 'lost', 1)
  const later = await shared(all, 'later', 24)
  const moved = await shared(all, 'moved', 1)
  await shared(all, 'forever', 0)
  assert.deepEqual(ledgerOf(all), { [lost.id]: lost.until, [later.id]: later.until, [moved.id]: moved.until })

  for (const { id } of [lost, later]) google.files.get(id).appProperties = {} // the search does not know them
  google.files.get(moved.id).appProperties.until = String(NOW + 7 * HOUR) // picked on another computer
  t.mock.timers.setTime(NOW + 2 * HOUR) // Dulo was off meanwhile
  const next = await all.again()
  await next.sweep()
  assert.equal(google.files.has(lost.id), false)
  assert.equal(google.files.has(later.id), true)
  assert.equal(google.files.has(moved.id), true, 'the time on the Drive goes first')
  assert.equal(next.closing, NOW + 7 * HOUR)
  assert.deepEqual(ledgerOf(all), { [later.id]: later.until, [moved.id]: NOW + 7 * HOUR })
})

test('a video that cannot be deleted does not keep the others, and is tried again', async (t) => {
  const all = await setup(t)
  const { google, folder } = all
  await writeFile(path.join(folder, 'links-ledger.json'), JSON.stringify({ one: NOW - 2, two: NOW - 1, bad: 'x' }))
  let tries = 0
  google.trouble = (what) => (what === 'delete' && !tries++ ? { status: 403, reason: 'forbidden' } : undefined)
  const next = await all.again()
  await next.sweep()
  assert.equal(tries, 2)
  assert.deepEqual(ledgerOf(all), { one: NOW - 2 })
  assert.equal(next.closing, undefined)
  await next.sweep()
  assert.equal(ledgerOf(all), undefined)
})

test('broken notes do not stop Dulo', async (t) => {
  const all = await setup(t)
  const { id } = await shared(all, 'Talk', 1)
  await writeFile(path.join(all.folder, 'links-ledger.json'), '{"a')
  const next = await all.again()
  await next.sweep()
  assert.equal(next.closing, NOW + HOUR)
  assert.deepEqual(ledgerOf(all), { [id]: NOW + HOUR })
})

test('disconnect stops an upload that is on its way and forgets the notes', async (t) => {
  const all = await setup(t)
  const { google, links, news } = all
  hold(google)
  await links.share(await all.video(), 1)
  await until(() => count(google, 'part') > 0, 'a part is on its way')
  assert.ok(ledgerOf(all))
  const gone = links.disconnect()
  assert.equal(links.uploading, false)
  assert.equal(links.closing, undefined)
  assert.equal(ledgerOf(all), undefined)
  await gone
  await until(() => awake.size === 0, 'the upload stops')
  await nap(30)
  assert.equal(states(news, 'failed').length, 0)
  assert.deepEqual(videos(google), [])
  assert.equal(ledgerOf(all), undefined)
})

test('disconnect while a link is being made: no link, nothing to close', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  let release
  const held = new Promise((resolve) => (release = resolve))
  google.trouble = (what) => (what === 'ids' ? held : undefined)
  const previous = count(google, 'ids')
  const answer = links.share(await all.video(), 1)
  await until(() => count(google, 'ids') > previous, 'the id is asked for')
  await links.disconnect()
  release()
  assert.deepEqual(await answer, { reason: 'signed-out', message: 'You signed out, so there is no link.' })
  assert.equal(links.closing, undefined)
  assert.equal(ledgerOf(all), undefined)
})

test('extend gives the same file another time', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const { id } = await shared(all, 'Talk', 1)
  t.mock.timers.tick(10 * MINUTE)
  const now = NOW + 10 * MINUTE
  const answer = await links.extend(id, 24)
  assert.deepEqual(answer, { id, link: `${PAGE}#${id}.${base36(now + DAY)}.${base36(NOW)}`, until: now + DAY })
  assert.deepEqual(google.files.get(id).properties, { until: String(now + DAY) })
  assert.equal(links.closing, now + DAY)
  assert.deepEqual(ledgerOf(all), { [id]: now + DAY })
  t.mock.timers.tick(HOUR)
  await nap(50)
  assert.ok(google.files.has(id), 'the first time does not count any more')

  // a link from an earlier run
  const next = await all.again()
  await next.sweep()
  const { link, until: end } = await next.extend(id, 0)
  assert.equal(end, undefined)
  assert.equal(link, `${PAGE}#${id}.0.${base36(NOW)}`)
  assert.deepEqual(google.files.get(id).properties, { until: 'never' })
  assert.equal(next.closing, undefined)

  google.trouble = (what) => (what === 'list' ? { status: 500 } : undefined)
  assert.equal((await next.extend(id, 1)).until, now + HOUR + HOUR, 'the list is not needed')
  assert.equal(count(google, 'start'), 1)
})

test('extend that does not work leaves the time as it was', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const { id, link } = await shared(all, 'Talk', 1)
  google.trouble = (what) => (what === 'patch' ? 'drop' : undefined)
  await assert.rejects(links.extend(id, 24), { message: 'Dulo could not reach Google Drive. Check your internet connection.' })
  assert.equal(links.closing, NOW + HOUR)
  assert.equal((await links.list())[0].link, link)
})

test('a new time that Google sets late is not told as one that did not change', async (t) => {
  const all = await setup(t, { patience: 300 })
  const { google, links, news } = all
  const { id } = await shared(all, 'Talk', 1)
  news.length = 0
  let release
  const held = new Promise((resolve) => (release = resolve))
  google.trouble = (what) => (what === 'patch' ? held : undefined)
  const before = count(google, 'patch')
  const answer = links.extend(id, 24)
  await until(() => count(google, 'patch') > before, 'Google is asked')
  assert.deepEqual(await answer, { late: true, message: 'Google has not answered yet. Dulo shows the new time when it is set.' })
  assert.equal(links.closing, NOW + HOUR)
  release()
  await until(() => news.length, 'the page is told')
  const end = NOW + DAY
  assert.deepEqual(news, [{ id, link: `${PAGE}#${id}.${base36(end)}.${base36(NOW)}`, until: end, state: 'finished', done: 1 }])
  assert.equal(links.closing, end)
  assert.deepEqual(ledgerOf(all), { [id]: end })
  assert.deepEqual(google.files.get(id).properties, { until: String(end) })
})

test('of two new times, the one picked last stays, also when the first one hangs', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const { id } = await shared(all, 'Talk', 1)
  let release
  const held = new Promise((resolve) => (release = () => resolve({ status: 503 })))
  let asked = 0
  google.trouble = (what) => (what === 'patch' && !asked++ ? held : undefined)
  const first = assert.rejects(links.extend(id, 24))
  await until(() => asked, 'the first one is on its way')
  const second = await links.extend(id, 7)
  await first // given up, before Google has answered
  release()
  await nap(50)
  assert.equal(second.until, NOW + 7 * HOUR)
  assert.equal(links.closing, NOW + 7 * HOUR)
  assert.deepEqual(google.files.get(id).properties, { until: String(NOW + 7 * HOUR) })
})

test('a link that gets another time is not swept away, and one that is gone says so', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const { id } = await shared(all, 'Talk', 1)
  t.mock.timers.setTime(NOW + 2 * HOUR) // the computer slept, and the link is over
  let release
  const held = new Promise((resolve) => (release = resolve))
  google.trouble = (what) => (what === 'patch' ? held : undefined)
  const longer = links.extend(id, 24)
  await until(() => count(google, 'patch') > 0, 'Google is asked for another time')
  await links.sweep()
  assert.ok(google.files.has(id), 'deleted while its time was changed')
  release()
  assert.equal((await longer).until, NOW + 2 * HOUR + DAY)
  await links.sweep()
  assert.ok(google.files.has(id))
  assert.equal(links.closing, NOW + 2 * HOUR + DAY)

  google.files.delete(id) // by hand, in Google Drive
  await assert.rejects(links.extend(id, 1), { message: 'This link has already closed.' })
})

test('extend while the video still goes up', async (t) => {
  const all = await setup(t)
  const { google, links } = all
  const release = hold(google)
  const { id } = await links.share(await all.video(), 1)
  await until(() => count(google, 'part') > 0, 'a part is on its way')
  assert.equal((await links.extend(id, 7)).until, NOW + 7 * HOUR)
  assert.equal(links.closing, NOW + 7 * HOUR)
  release()
  await done(all)
  assert.deepEqual(google.files.get(id).properties, { until: String(NOW + 7 * HOUR) })
  assert.deepEqual(google.files.get(id).permissions, ANYONE)
})

test('the sign-in is decrypted once', async (t) => {
  const all = await setup(t)
  const before = decrypted
  const next = await all.again()
  assert.equal(next.connected, true)
  await next.sweep()
  await next.list()
  assert.equal(next.connected, true)
  assert.equal(decrypted, before + 1)
  await next.disconnect()
  assert.equal(next.connected, false)
})

test('a legacy encrypted refresh token still works in a new run', async (t) => {
  const all = await setup(t)
  const refresh = [...all.google.refresh][0]
  await writeFile(path.join(all.folder, 'google-login'), refresh)
  const next = await all.again()
  assert.equal(next.connected, true)
  await next.list()
  assert.deepEqual(all.google.prompts, ['select_account'])
})

test('a packaged Dulo does not take servers from google.json', async (t) => {
  const { folder } = await setup(t, { connect: false })
  const links = await openLinks({ folder, tell: () => {}, packaged: true })
  const answer = links.connect()
  await until(() => opened.length, 'the browser is asked for')
  assert.match(opened.pop(), /^https:\/\/accounts\.google\.com\//)
  links.cancelConnect()
  assert.equal((await answer).reason, 'cancelled')
})

// A bucket on 127.0.0.1. test/s3.test.js looks at the signatures.
async function setupS3(t, more) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW })
  const objects = new Map()
  const s3 = { objects, seen: [], trouble: () => {} }
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1')
    const id = decodeURIComponent(pathname.slice('/films/'.length))
    s3.seen.push(`${request.method} ${id}`)
    const status = await s3.trouble(request.method, id)
    if (status) return response.writeHead(status).end()
    if (id && request.method === 'PUT') {
      const copy = request.headers['x-amz-copy-source']
      if (copy) {
        const source = decodeURIComponent(copy.slice('/films/'.length))
        if (!objects.has(source)) return response.writeHead(404).end()
        objects.set(id, objects.get(source))
        return response.end('<CopyObjectResult/>')
      }
      objects.set(id, Buffer.concat(chunks))
    }
    if (id && request.method === 'DELETE') objects.delete(id)
    const found = searchParams.has('list-type') ? [...objects].map(([key, { length }]) => `<Contents><Key>${key}</Key><Size>${length}</Size></Contents>`) : []
    response.end(`<ListBucketResult>${found.join('')}</ListBucketResult>`)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const folder = await mkdtemp(path.join(tmpdir(), 'dulo-links-'))
  const config = { endpoint: `http://127.0.0.1:${server.address().port}`, bucket: 'films', accessKeyId: 'key-id', secretAccessKey: 'top-secret', ...more }
  const news = []
  const runs = []
  const start = async () => {
    const link = await openLinks({ folder, tell: (value) => news.push(value) })
    runs.push(link)
    return link
  }
  t.after(async () => {
    for (const run of runs) await run?.disconnect()
    server.closeAllConnections()
    server.close()
    await rm(folder, { recursive: true, force: true })
  })
  async function video(name = 'Talk') {
    const file = path.join(folder, `${name}.mp4`)
    await writeFile(file, randomBytes(1000))
    return file
  }
  return { s3, folder, config, options: { pause: 1, longest: 2, giveUp: 0 }, news, start, video }
}

const inside = (link) => {
  const [, address, end, made] = link.match(/#s3\.([\w-]+)\.(\w+)\.(\w+)$/)
  return { url: new URL(Buffer.from(address, 'base64url').toString()), end, made }
}

test('a bucket: saved, shared, changed, listed, extended, deleted and disconnected', async (t) => {
  const all = await setupS3(t)
  const { s3, folder, news } = all
  assert.deepEqual(await saveS3(all), { provider: 's3', canNever: false })
  const links = await all.start()
  assert.deepEqual([links.provider, links.canNever, links.connected, links.closing, links.who], ['s3', false, true, undefined, 'films'])
  assert.deepEqual(await links.connect(), { ok: true })

  let release
  const held = new Promise((resolve) => (release = resolve))
  s3.trouble = (method) => (method === 'PUT' ? held : undefined)
  const file = await all.video()
  links.prepare(file)
  assert.equal(links.uploading, false)
  const first = await links.share(file, 1)
  assert.equal(first.id, `dulo/${NOW}-${NOW + HOUR}-Talk.mp4`)
  assert.equal(first.until, NOW + HOUR)
  const { url, end, made } = inside(first.link)
  assert.equal(url.pathname, `/films/${first.id}`)
  assert.equal(url.searchParams.get('X-Amz-Expires'), '3600')
  assert.deepEqual([end, made], [base36(NOW + HOUR), base36(NOW)])
  assert.equal(s3.objects.size, 0, 'the link is there before the video')
  assert.deepEqual([links.uploading, links.sentUploading, links.uploadingFile(file)], [true, true, true])
  assert.equal(links.closing, undefined)
  assert.equal(awake.size, 1)
  assert.deepEqual(await links.list(), [{ id: first.id, name: 'Talk.mp4', link: first.link, until: first.until }])
  const wait = 'Wait until the upload is done.'
  assert.deepEqual(await links.share(file, 24), { reason: 'busy', message: wait })
  await assert.rejects(links.extend(first.id, 24), { message: wait })
  s3.trouble = () => {}
  release()
  await done({ links })
  assert.deepEqual(news.at(-1), { id: first.id, state: 'finished', done: 1 })
  assert.equal(awake.size, 0)

  const message = 'With this bucket a link works for 7 days at most.'
  assert.deepEqual(await links.share(file, 0), { reason: 'no-never', message })
  await assert.rejects(links.extend(first.id, 0), { message })
  assert.ok(s3.objects.has(first.id), 'a refused time changes nothing')

  // The same video again, also in another run: it gets a new link, and does not go up twice.
  const second = await (await all.start()).share(file, 1000)
  assert.equal(second.id, `dulo/${NOW}-${NOW + 7 * DAY}-Talk.mp4`, 'seven days at most')
  assert.deepEqual(news.at(-1), { id: second.id, state: 'finished', done: 1 })
  assert.deepEqual([...s3.objects.keys()], [second.id])
  await assert.rejects(links.extend(first.id, 24), { message: 'This link has already closed.' })

  t.mock.timers.tick(1000)
  const other = await links.share(await all.video('Other'), 7)
  await done({ links })
  assert.deepEqual((await links.list()).map(({ id }) => id), [other.id, second.id])

  const longer = await links.extend(other.id, 24)
  assert.notEqual(longer.id, other.id)
  assert.equal(longer.until, NOW + 1000 + DAY)
  assert.equal(s3.objects.has(longer.id), true)
  assert.equal(s3.objects.has(other.id), false)
  assert.equal(inside(longer.link).url.searchParams.get('X-Amz-Expires'), '86400')
  assert.equal(inside(longer.link).made, base36(NOW + 1000))
  assert.equal((await links.list())[0].until, longer.until)

  assert.equal(links.drop(), undefined)
  await links.unshare(longer.id)
  assert.deepEqual([...s3.objects.keys()], [second.id])
  await links.unshare(second.id)
  assert.equal(s3.objects.size, 0)
  assert.equal((await links.share(path.join(folder, 'gone.mp4'), 1)).reason, 'missing')

  s3.objects.set(`dulo/1-${NOW - 1}-old.mp4`, Buffer.alloc(1))
  await links.sweep()
  assert.equal(s3.objects.size, 0)

  assert.equal(await links.disconnect(), true)
  assert.deepEqual([links.connected, links.who], [false, ''])
  assert.equal(existsSync(path.join(folder, 's3-login')), false)
  assert.equal((await all.start()).connected, false)
})

test('renamed in own storage: keeps the new name across restarts without copying the video', async (t) => {
  const all = await setupS3(t)
  await saveS3(all)
  const { s3, folder } = all
  const links = await all.start()
  const file = await all.video('Talk')
  const first = await links.share(file, 1)
  await done({ links })
  const putsBefore = s3.seen.filter((line) => line.startsWith('PUT')).length

  // Rename after sharing: no object copy, link URL keeps working, list() reports the new name.
  const nextPath = path.join(folder, 'Demo.mp4')
  await rename(file, nextPath)
  links.renamed(file, nextPath)
  assert.equal(s3.seen.filter((line) => line.startsWith('PUT')).length, putsBefore)
  const listed = await links.list()
  assert.deepEqual(listed, [{ id: first.id, name: 'Demo.mp4', link: first.link, until: first.until }])

  // Survives a restart, and renaming again before list() still chains cleanly without copying.
  const next = await all.start()
  const thirdPath = path.join(folder, 'Final.mp4')
  await rename(nextPath, thirdPath)
  next.renamed(nextPath, thirdPath)
  assert.equal(s3.seen.filter((line) => line.startsWith('PUT')).length, putsBefore)
  assert.deepEqual(await next.list(), [{ id: first.id, name: 'Final.mp4', link: first.link, until: first.until }])

  // Re-sharing or extending reuses the existing object and moves it to the new name.
  const extended = await next.share(thirdPath, 24)
  assert.match(extended.id, /-Final\.mp4$/)
  assert.equal(s3.objects.size, 1)
  assert.equal(existsSync(path.join(folder, 's3-names.json')), false)

  // Rename after restart when no s3-names.json existed yet, then disconnect clears it.
  const cold = await all.start()
  const fourthPath = path.join(folder, 'Clean.mp4')
  await rename(thirdPath, fourthPath)
  cold.renamed(thirdPath, fourthPath)
  assert.equal((await cold.list())[0].name, 'Clean.mp4')
  await cold.disconnect()
  cold.renamed(fourthPath, file) // never throws when disconnected or missing
  assert.equal(existsSync(path.join(folder, 's3-names.json')), false)
})

test('two quick clicks make one link in a bucket', async (t) => {
  const all = await setupS3(t)
  await saveS3(all)
  const links = await all.start()
  const file = await all.video()
  const [first, second] = await Promise.all([links.share(file, 1), links.share(file, 1)])
  assert.equal(second.reason, 'busy')
  await done({ links })
  assert.deepEqual([...all.s3.objects.keys()], [first.id])
  assert.deepEqual(states(all.news, 'failed'), [])
})

test('a bucket is not swept while a video in it gets another time', async (t) => {
  const all = await setupS3(t)
  await saveS3(all)
  const { s3 } = all
  const links = await all.start()
  const { id } = await links.share(await all.video(), 1)
  await done({ links })
  t.mock.timers.setTime(NOW + 2 * HOUR)
  let release
  const held = new Promise((resolve) => (release = resolve))
  s3.trouble = (method) => (method === 'PUT' ? held : undefined)
  const longer = links.extend(id, 24)
  await until(() => s3.seen.at(-1).startsWith('PUT'), 'the copy is asked for')
  await links.sweep()
  release()
  assert.deepEqual([...s3.objects.keys()], [id])
  assert.equal((await longer).id, `dulo/${NOW}-${NOW + 2 * HOUR + DAY}-Talk.mp4`)
  assert.equal(s3.objects.size, 1)
})

test('a bucket with a public address has links that never end', async (t) => {
  const all = await setupS3(t, { publicUrl: 'https://films.example' })
  assert.deepEqual(await saveS3(all), { provider: 's3', canNever: true })
  const links = await all.start()
  const { id, link, until: end } = await links.share(await all.video(), 0)
  await done({ links })
  assert.equal(end, undefined)
  assert.equal(inside(link).url.href, `https://films.example/${id}`)
  assert.equal(inside(link).end, '0')
  assert.equal((await links.extend(id, 0)).link, link)
})

test('a bucket: a failed upload says why, a stopped one says nothing', async (t) => {
  const all = await setupS3(t)
  const { s3, news } = all
  await saveS3(all)
  const links = await all.start()
  s3.trouble = (method) => (method === 'PUT' ? 403 : undefined)
  const { id } = await links.share(await all.video(), 1)
  await done({ links })
  assert.deepEqual(news, [{ id, state: 'failed', done: 0, message: 'Your storage did not accept the keys. Check both of them.' }])

  const never = new Promise(() => {})
  s3.trouble = (method) => (method === 'PUT' ? never : undefined)
  await links.share(await all.video('Other'), 1)
  await until(() => s3.seen.at(-1).startsWith('PUT'), 'the video is on its way')
  links.disconnect()
  assert.equal(links.uploading, false)
  await until(() => awake.size === 0, 'the upload stops')
  assert.equal(news.length, 1)
})

test('saveS3 refuses what does not work, without telling a secret', async (t) => {
  const all = await setupS3(t)
  const { s3, folder, config } = all
  const refused = async (message, more) => {
    await assert.rejects(saveS3({ ...all, ...more }), (error) => {
      assert.equal(error.message, message)
      assert.equal(error.cause, undefined)
      return true
    })
    assert.equal(existsSync(path.join(folder, 's3-login')), false)
  }
  await refused('Check the address, the bucket name and both keys.', { config: { ...config, bucket: 'no/name' } })
  s3.trouble = () => 403
  await refused('Your storage did not accept the keys. Check both of them.')
  s3.trouble = () => 404
  await refused('There is no bucket with this name.')
  s3.trouble = () => {}
  await refused('Dulo could not keep the settings of your storage.', { folder: path.join(folder, 'nowhere') })

  await saveS3({ ...all, packaged: true })
  assert.equal('options' in JSON.parse(readFileSync(path.join(folder, 's3-login'), 'utf8')), false)
  await writeFile(path.join(folder, 's3-login'), 'top-secret')
  const warned = t.mock.method(console, 'warn', () => {})
  assert.equal((await openLinks({ folder, tell: () => {} })).connected, false)
  assert.doesNotMatch(JSON.stringify(warned.mock.calls.map((call) => call.arguments)), /top-secret/)
})

test('words: lengths, sizes, and times that know what day it is', (t) => {
  const now = new Date(2026, 11, 28, 18, 30)
  t.mock.timers.enable({ apis: ['Date'], now })
  assert.deepEqual([0, 42_900, 725_000, 3_729_000, NaN].map(clock), ['0:00', '0:42', '12:05', '1:02:09', '0:00'])
  assert.deepEqual([10, 0.4e6, 12e6, 999.7e6, 1.19e9].map(weight), ['0.1 MB', '0.4 MB', '12 MB', '1 GB', '1.2 GB'])
  const at = (days, hours, minutes) => +new Date(2026, 11, 28 + days, hours, minutes)
  assert.deepEqual([at(0, 18, 40), at(1, 9, 15), at(7, 18, 40)].map(when), ['today, 18:40', 'tomorrow, 09:15', 'Monday 4 January, 18:40'])
  assert.deepEqual([at(0, 0, 0), at(-1, 23, 59), at(-4, 12, 0), at(-370, 12, 0)].map(day), ['Today', 'Yesterday', '24 December', '23 December 2025'])

  const name = 'Dulo 2026-12-28 17.05.09.mp4'
  assert.equal(timeIn(name), +new Date(2026, 11, 28, 17, 5, 9))
  assert.equal(recorded(name), 'Today, 17:05')
  t.mock.timers.setTime(at(1, 0, 1)) // after midnight
  assert.deepEqual([recorded(name), when(at(1, 9, 15))], ['Yesterday, 17:05', 'today, 09:15'])
  assert.deepEqual(['Holiday.mp4', 'Dulo 2026-12-28 17.05.09 for Ann.mp4'].map(recorded), ['Holiday', 'Dulo 2026-12-28 17.05.09 for Ann'])
  assert.equal(timeIn('Holiday.mp4'), undefined)
})
