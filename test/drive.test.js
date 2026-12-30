import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { createDrive } from '../src/drive.js'
import { CLIENT, FOLDER, fakeGoogle } from './fake-google.js'

const PART = 256 * 1024
const UNTIL = Date.now() + 86_400_000

let scratch
before(async () => (scratch = await mkdtemp(path.join(tmpdir(), 'dulo-drive-'))))
after(() => rm(scratch, { recursive: true, force: true }))

async function video(size) {
  const file = path.join(scratch, `${size}-${Math.random()}.mp4`)
  const bytes = randomBytes(size)
  await writeFile(file, bytes)
  return { file, bytes }
}

// A fake Google, a drive that talks to it and a browser that says yes.
async function setup(t, options = { partSize: PART }) {
  const google = await fakeGoogle()
  const stored = {}
  const pages = []
  // connect() may be done before the browser has read the page, so tests await it
  const browse = (url) => pages.push(fetch(url).then(async (response) => ({
    url: response.url,
    headers: response.headers,
    text: await response.text()
  })))
  const make = (more) =>
    createDrive({
      client: CLIENT,
      keep: {
        load: () => stored.text,
        save: (text) => (stored.text = text),
        loadFolder: () => stored.folder?.key === stored.text ? stored.folder?.state : undefined,
        saveFolder: (state) => (stored.folder = { key: stored.text, state })
      },
      browse,
      ...google.addresses,
      pause: 2,
      longest: 20,
      giveUp: 400,
      ...options,
      ...more
    })
  t.after(() => {
    google.close()
    assert.deepEqual(google.wrong, [])
  })
  return { google, stored, pages, make, drive: make() }
}

async function connected(t, options) {
  const all = await setup(t, options)
  await all.drive.connect()
  return all
}

async function send(all, size = 4 * PART + 1000, more) {
  const { file, bytes } = await video(size)
  const id = await all.drive.reserve()
  const progress = []
  await all.drive.upload(file, { id, name: 'Talk.mp4', until: UNTIL, onProgress: (part) => progress.push(part), ...more })
  return { id, bytes, file, progress }
}

function arrived({ google }, { id, bytes, progress }) {
  const file = google.files.get(id)
  assert.ok(file.data.equals(bytes), 'the bytes differ')
  assert.deepEqual(file.permissions, [], 'others can see it')
  assert.equal(progress.at(-1), 1)
  assert.ok(progress.every((part) => part >= 0 && part <= 1))
}

const reason = (name) => (error) => error.reason === name
const parts = ({ google }) => google.seen.filter((line) => line.startsWith('part'))
const videos = ({ google }) => [...google.files.values()].filter((file) => file.mimeType !== FOLDER)
const videoIds = ({ google }) => [...google.files].filter(([, file]) => file.mimeType !== FOLDER).map(([id]) => id)
const ANYONE = [{ type: 'anyone', role: 'reader' }]

// Fails the nth request of one kind.
const once = (kind, n, action) => {
  let count = 0
  return (what) => (what === kind && ++count === n ? action : undefined)
}

test('from connect to a finished upload', async (t) => {
  const all = await setup(t)
  assert.equal(all.drive.connected, false)
  await all.drive.connect()
  assert.equal(all.drive.connected, true)
  assert.match(all.stored.text, /^refresh-/)
  const page = await all.pages[0]
  assert.match(page.text, /You are signed in\..*You can close this tab and go back to Dulo\./)
  assert.match(page.text, /background:#000;color:#fff/)
  assert.doesNotMatch(page.text, /https?:\/\/|<script|<link|<img/i)
  assert.equal(page.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'")
  await assert.rejects(fetch(page.url), 'the sign-in server is still open')

  const sent = await send(all)
  arrived(all, sent)
  assert.equal(parts(all).length, 5)
  assert.deepEqual(sent.progress, [...sent.progress].sort())
  const file = all.google.files.get(sent.id)
  assert.equal(file.name, 'Talk.mp4')
  assert.deepEqual(file.appProperties, { dulo: '1', until: String(UNTIL) })

  // the second video goes into the same folder
  arrived(all, await send(all, 100))
  assert.equal([...all.google.files.values()].filter((file) => file.mimeType === FOLDER).length, 1)

  await all.drive.remove(sent.id)
  await all.drive.remove(sent.id)
  assert.equal(all.google.files.has(sent.id), false)
})

test('default uploads grow each confirmed part and report intermediate progress', async (t) => {
  const all = await connected(t, {})
  const mib = 1024 * 1024
  const sent = await send(all, 4 * mib)
  arrived(all, sent)
  const sizes = parts(all).map((line) => {
    const [, from, last] = line.match(/^part bytes (\d+)-(\d+)\//)
    return Number(last) - Number(from) + 1
  })
  assert.deepEqual(sizes, [mib / 2, mib, 2 * mib, mib / 2])
  assert.deepEqual(sent.progress, [1 / 8, 3 / 8, 7 / 8, 1])
})

test('uploads skip shared Dulo folders and cache the private folder until disconnect', async (t) => {
  const all = await setup(t)
  const { files, seen } = all.google
  files.set('shared', { name: 'Dulo', mimeType: FOLDER, permissions: ANYONE })
  await all.drive.connect()
  const first = await send(all, 100)
  const [parent] = files.get(first.id).parents
  assert.notEqual(parent, 'shared')
  assert.deepEqual(files.get(parent), { name: 'Dulo', mimeType: FOLDER })
  const second = await send(all, 100)
  assert.deepEqual(files.get(second.id).parents, [parent])
  assert.deepEqual(seen.filter((what) => what === 'list' || what === 'folder'), ['list', 'folder'])
  assert.deepEqual(files.get('shared'), { name: 'Dulo', mimeType: FOLDER, permissions: ANYONE })

  await all.drive.disconnect()
  await all.make().connect() // restore credentials without resetting the original drive's state
  const third = await send(all, 100)
  assert.deepEqual(files.get(third.id).parents, [parent])
  assert.equal(seen.filter((what) => what === 'list').length, 2)
})

test('a deleted cached folder is replaced once when starting an upload', async (t) => {
  const all = await connected(t)
  const { files, seen } = all.google
  const first = await send(all, 100)
  const [parent] = files.get(first.id).parents
  files.delete(parent)
  const second = await send(all, 100)
  arrived(all, second)
  const [replacement] = files.get(second.id).parents
  assert.notEqual(replacement, parent)
  assert.deepEqual(files.get(replacement), { name: 'Dulo', mimeType: FOLDER })
  assert.equal(seen.filter((what) => what === 'start').length, 3)

  all.google.trouble = (what) => (what === 'start' ? { status: 404, reason: 'notFound' } : undefined)
  await assert.rejects(send(all, 100), (error) => error.why === 'notFound')
  assert.equal(seen.filter((what) => what === 'start').length, 5)
})

test('an empty file and a file of exactly one part', async (t) => {
  const all = await connected(t)
  arrived(all, await send(all, 0))
  arrived(all, await send(all, PART))
  assert.deepEqual(parts(all), ['part', `part bytes 0-${PART - 1}/${PART}`])
})

test('a wrong state is refused', async (t) => {
  const all = await setup(t)
  const statuses = []
  const drive = all.make({
    browse: async (url) => {
      const to = new URL(url).searchParams.get('redirect_uri')
      for (const query of ['code=stolen&state=wrong', 'code=stolen', '']) statuses.push((await fetch(`${to}/?${query}`)).status)
      drive.cancel()
    }
  })
  await assert.rejects(drive.connect(), reason('cancelled'), 'it goes on waiting for the right one')
  assert.deepEqual(statuses, [400, 400, 400])
  assert.equal(all.stored.text, undefined)
  assert.equal(all.google.seen.includes('token'), false)
})

async function until(condition, what) {
  for (let tries = 0; !condition(); tries++) {
    assert.ok(tries < 1000, `never: ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

// A sign-in whose browser only notes the pages it is asked for.
async function waiting(t) {
  const all = await setup(t)
  const asked = []
  const drive = all.make({ browse: (url) => asked.push(url) })
  const opened = async (count) => {
    await until(() => asked.length >= count, `page ${count} is opened`)
    return asked[count - 1]
  }
  return { ...all, drive, opened, server: () => new URL(asked[0]).searchParams.get('redirect_uri') }
}

test('two clicks and two tabs exchange one code and make one folder', async (t) => {
  const { drive, google, opened, server } = await waiting(t)
  const first = drive.connect()
  const second = drive.connect()
  const page = await opened(1)
  let release
  google.holdToken = new Promise((done) => (release = done))
  const requests = await Promise.all([fetch(page, { redirect: 'manual' }), fetch(page, { redirect: 'manual' })])
  const tabs = requests.map((response) => response.headers.get('location'))
  const original = fetch(tabs[0])
  await until(() => google.seen.includes('token'), 'first tab is exchanging its code')
  assert.equal((await fetch(tabs[1])).status, 400)
  release()
  assert.match(await (await original).text(), /You are signed in/)
  await Promise.all([first, second])
  assert.equal(drive.connected, true)
  assert.deepEqual(google.prompts, ['select_account', 'select_account'])
  assert.equal(google.seen.filter((line) => line === 'token').length, 1)
  assert.equal(google.files.size, 1)
  await assert.rejects(fetch(server()), 'the sign-in server is still open')
})

test('a missing refresh token opens exactly one consent round', async (t) => {
  const { drive, google, pages } = await setup(t)
  google.offlineGrant = 'with-consent'
  await drive.connect()
  assert.equal(drive.connected, true)
  assert.deepEqual(google.prompts, ['select_account', 'select_account consent'])
  assert.match((await pages[0]).text, /One more step/)
  assert.match((await pages[1]).text, /You are signed in/)
  assert.notEqual((await pages[0]).url, (await pages[1]).url)
  assert.equal(google.files.size, 1)
  await drive.connect()
  assert.equal(google.prompts.length, 2, 'a saved grant needs no browser')
})

test('Google sends no refresh token in either round', async (t) => {
  const { drive, google, stored } = await setup(t)
  google.offlineGrant = 'never'
  await assert.rejects(drive.connect(), { reason: 'failed', message: 'Google sent no refresh token' })
  assert.equal(stored.text, undefined)
  assert.deepEqual(google.prompts, ['select_account', 'select_account consent'])
  assert.equal(google.files.size, 0)
})

test('a lost folder answer survives another run without creating a second folder', async (t) => {
  const all = await setup(t)
  all.google.trouble = once('folder', 1, 'lost-folder-reply')
  await all.drive.connect()
  assert.equal(all.drive.connected, true)
  assert.match((await all.pages[0]).text, /finish setting up its folder automatically/)
  assert.equal(all.google.files.size, 1)
  const pending = all.stored.folder.state
  assert.equal(pending.pending, true)
  const next = all.make()
  await next.connect()
  assert.deepEqual(all.stored.folder.state, { id: pending.id, pending: false })
  assert.deepEqual([...all.google.files.keys()], [pending.id])
  assert.equal(all.google.prompts.length, 1)
})

test('a folder error keeps the sign-in and the first upload finishes the folder', async (t) => {
  const all = await setup(t)
  all.google.trouble = once('folder', 1, { status: 403 })
  await all.drive.connect()
  assert.equal(all.drive.connected, true)
  assert.match((await all.pages[0]).text, /finish setting up its folder automatically/)
  assert.equal(all.google.files.size, 0)
  const sent = await send(all, 100)
  const [parent] = all.google.files.get(sent.id).parents
  assert.equal(parent, all.stored.folder.state.id)
  assert.equal(all.google.files.get(parent).mimeType, FOLDER)
  assert.equal(all.google.prompts.length, 1)
})

test('a renamed or trashed Dulo folder is replaced, including after a lost reply', async (t) => {
  const all = await setup(t)
  await all.drive.connect()
  const firstId = all.stored.folder.state.id

  all.google.files.get(firstId).name = 'Old Dulo'
  await all.make().connect()
  const secondId = all.stored.folder.state.id
  assert.notEqual(secondId, firstId)

  all.google.files.get(secondId).trashed = true
  await all.make().connect()
  const thirdId = all.stored.folder.state.id
  assert.notEqual(thirdId, secondId)

  // A pending folder that was trashed before retry is replaced immediately.
  all.stored.folder = { key: all.stored.text, state: { id: secondId, pending: true } }
  all.google.files.delete(thirdId)
  await all.make().connect()
  const fourthId = all.stored.folder.state.id
  assert.notEqual(fourthId, secondId)
  assert.equal(all.stored.folder.state.pending, false)
  assert.deepEqual(all.google.files.get(fourthId), { name: 'Dulo', mimeType: FOLDER })
})

test('cancel during folder setup keeps the sign-in, disconnect stops it', async (t) => {
  const all = await setup(t)
  let release
  const held = new Promise((resolve) => (release = resolve))
  all.google.trouble = (what) => (what === 'folder' ? held : undefined)
  const first = all.drive.connect()
  await until(() => all.google.seen.includes('folder'), 'folder creation is waiting')
  all.drive.cancel()
  release()
  await first
  assert.equal(all.drive.connected, true)

  await all.drive.disconnect()
  all.google.files.clear()
  let releaseSecond
  const heldSecond = new Promise((resolve) => (releaseSecond = resolve))
  all.google.trouble = (what) => (what === 'folder' ? heldSecond : undefined)
  const second = all.drive.connect()
  await until(() => all.google.seen.filter((line) => line === 'folder').length === 2, 'second folder creation is waiting')
  const gone = all.drive.disconnect()
  releaseSecond()
  await assert.rejects(second, reason('cancelled'))
  await gone
  assert.equal(all.drive.connected, false)
})

test('closing the browser tab during token exchange still finishes cleanly', async (t) => {
  const { drive, google, opened, server } = await waiting(t)
  let release
  google.holdToken = new Promise((resolve) => (release = resolve))
  const joining = drive.connect()
  const page = await opened(1)
  const redirected = await fetch(page, { redirect: 'manual' })
  const tab = new AbortController()
  const closed = fetch(redirected.headers.get('location'), { signal: tab.signal }).catch(() => {})
  await until(() => google.seen.includes('token'), 'code is being exchanged')
  tab.abort()
  await closed
  release()
  await joining
  assert.equal(drive.connected, true)
  await assert.rejects(fetch(server()), 'the sign-in server is still open')
})

test('no answer in the browser: the waiting has an end', async (t) => {
  const { make } = await setup(t)
  await assert.rejects(make({ browse: () => {}, signInTime: 50 }).connect(), reason('late'))
})

test('cancel ends the waiting at once, and a later connect starts from the beginning', async (t) => {
  const { drive, stored, opened, server } = await waiting(t)
  drive.cancel() // nobody waits: nothing happens
  const first = assert.rejects(drive.connect(), reason('cancelled'))
  const page = await opened(1)
  drive.cancel()
  const second = drive.connect()
  await first
  await assert.rejects(fetch(server()), 'the sign-in server is still open')
  await assert.rejects(fetch(page)) // Google sends the browser to a server that is gone
  assert.equal(stored.text, undefined)
  await fetch(await opened(2))
  await second
  assert.equal(drive.connected, true)

  await drive.connect()
  await drive.disconnect()
  assert.equal(drive.connected, false)
})

test('cancel while Google hands over the sign-in keeps nothing of it', async (t) => {
  const { drive, google, stored, opened } = await waiting(t)
  let held
  google.holdToken = new Promise((resolve) => (held = resolve))
  const answer = assert.rejects(drive.connect(), reason('cancelled'))
  let problem
  const tab = fetch(await opened(1)).catch((error) => (problem = error.cause ?? error))
  await until(() => google.seen.includes('token') || problem, 'Google is asked for the sign-in')
  assert.equal(problem, undefined)
  drive.cancel()
  await answer
  held()
  await tab
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(stored.text, undefined)
  assert.equal(drive.connected, false)
})

test('a browser that does not open has a reason', async (t) => {
  const { make } = await setup(t)
  const drive = make({ browse: () => Promise.reject(new Error('no browser')) })
  await assert.rejects(drive.connect(), { reason: 'failed', why: 'browser' })
})

for (const [consent, why, page] of [['no', 'denied', /could not connect/], ['unticked', 'no-drive', /allow access to Google Drive/i]]) {
  test(`permission not granted: ${consent}`, async (t) => {
    const all = await setup(t)
    all.google.consent = consent
    await assert.rejects(all.drive.connect(), reason(why))
    assert.equal(all.drive.connected, false)
    assert.match((await all.pages[0]).text, page)
  })
}

test('whose Drive it is, only for as long as it is connected', async (t) => {
  const { drive, google } = await connected(t)
  assert.equal(drive.who, '')
  await drive.about()
  assert.equal(drive.who, 'someone@example.com')
  google.who = 'other@example.com'
  await drive.disconnect()
  assert.equal(drive.who, '')
  await drive.connect()
  assert.equal(drive.who, '', 'the account before this one')
  await drive.about()
  assert.equal(drive.who, 'other@example.com')
})

test('account details use Drive, and only small Google photos are accepted', async (t) => {
  const requests = []
  let size = 12
  const all = await setup(t, {
    fetchPicture: (url, init) => {
      requests.push({ url: url.href, init })
      return new Response(new Uint8Array(size), { headers: { 'content-type': 'image/jpeg' } })
    }
  })
  await all.drive.connect()
  all.google.photo = 'https://lh3.googleusercontent.com/a/photo'
  await all.drive.about()
  assert.deepEqual(all.drive.account, { who: all.google.who, name: all.google.name, picture: 'data:image/jpeg;base64,AAAAAAAAAAAAAAAA', room: 10_000_000_000 })
  assert.equal(requests[0].url, all.google.photo)
  assert.equal(requests[0].init.credentials, 'omit')
  assert.equal(requests[0].init.redirect, 'error')
  assert.equal(requests[0].init.headers, undefined)

  size = 100_001
  await all.drive.about()
  assert.equal(all.drive.account.picture, '')
  all.google.photo = 'https://lh3.googleusercontent.com.example.net/a/photo'
  all.google.storageQuota = { usage: '123' }
  await all.drive.about()
  assert.equal(all.drive.account.picture, '')
  assert.equal(all.drive.account.room, undefined)
  assert.equal(requests.length, 2)
  await all.drive.disconnect()
  assert.deepEqual(all.drive.account, {})
})

test('a dropped connection and a 503 in the middle', async (t) => {
  const all = await connected(t)
  const drop = once('part', 2, 'drop')
  const busy = once('part', 4, { status: 503 })
  all.google.trouble = (what) => drop(what) ?? busy(what)
  arrived(all, await send(all))
  assert.ok(parts(all).includes(`part bytes */${4 * PART + 1000}`), 'did not ask how much had arrived')
  assert.ok(parts(all).some((line) => line.startsWith(`part bytes ${PART + 100_000}-`)), 'did not go on from there')
})

test('rate limits are waited out', async (t) => {
  const all = await connected(t)
  const troubles = [once('ids', 1, { status: 429, reason: 'rateLimitExceeded' }), once('part', 2, { status: 403, reason: 'userRateLimitExceeded' }), once('patch', 1, { status: 503 }), once('share', 1, 'drop')]
  all.google.trouble = (what) => troubles.map((trouble) => trouble(what)).find(Boolean)
  const sent = await send(all)
  arrived(all, sent)
  await all.drive.publish(sent.id, UNTIL)
  assert.deepEqual(all.google.files.get(sent.id).permissions, ANYONE)
})

test('an expired access token', async (t) => {
  const all = await connected(t)
  all.google.expire()
  let count = 0
  all.google.trouble = (what) => {
    if (what === 'part' && ++count === 2) all.google.expire()
  }
  arrived(all, await send(all))
  const renewals = () => all.google.seen.filter((line) => line === 'token').length - 1
  assert.equal(renewals(), 2)

  // one that is about to end is replaced before it is used
  all.google.lifetime = 30
  all.google.expire()
  await all.drive.reserve()
  const before = renewals()
  await all.drive.reserve()
  assert.equal(renewals(), before + 1)
})

test('a lost upload session starts again', async (t) => {
  const all = await connected(t)
  all.google.trouble = once('part', 3, 'lose')
  arrived(all, await send(all))
  assert.equal(all.google.seen.filter((line) => line === 'start').length, 2)
})

test('a session lost over and over gives up', async (t) => {
  const all = await connected(t)
  all.google.trouble = (what) => (what === 'part' ? 'lose' : undefined)
  await assert.rejects(send(all), reason('failed'))
})

test('an answer lost after the last part, and a second upload with the same ID', async (t) => {
  const all = await connected(t)
  const sent = await send(all)
  await all.drive.upload(sent.file, { id: sent.id, name: 'Talk.mp4', until: UNTIL })
  assert.equal(videos(all).length, 1)
  assert.ok(all.google.files.get(sent.id).data.equals(sent.bytes))
})

test('a full Drive', async (t) => {
  const all = await connected(t)
  all.google.trouble = once('part', 2, { status: 403, reason: 'storageQuotaExceeded' })
  await assert.rejects(send(all), reason('full'))
  all.google.quota = 10
  await assert.rejects(send(all), reason('full'))
})

test('a withdrawn sign-in', async (t) => {
  const all = await connected(t)
  let count = 0
  all.google.trouble = (what) => {
    if (what === 'part' && ++count === 2) all.google.withdraw()
  }
  await assert.rejects(send(all), reason('signed-out'))
  assert.equal(all.stored.text, undefined)
  assert.equal(all.drive.connected, false)
  await assert.rejects(all.drive.reserve(), reason('signed-out'))
})

test('cancelling in the middle', async (t) => {
  const all = await connected(t)
  const abort = new AbortController()
  await assert.rejects(send(all, undefined, { signal: abort.signal, onProgress: () => abort.abort() }), reason('cancelled'))
  assert.equal(videos(all).length, 0)
  assert.equal(parts(all).length, 1)
  assert.equal(all.google.seen.at(-1), 'delete')
})

test('cancelling while the last part is done deletes the file', async (t) => {
  const all = await connected(t)
  const abort = new AbortController()
  all.google.trouble = (what) => {
    if (what === 'part') abort.abort()
  }
  await assert.rejects(send(all, 100, { signal: abort.signal }), reason('cancelled'))
  assert.equal(videos(all).length, 0)
})

test('cancelling during a long wait', async (t) => {
  const all = await connected(t, { pause: 60_000, longest: 60_000, giveUp: 300_000 })
  const abort = new AbortController()
  all.google.trouble = (what) => (what === 'part' ? (setTimeout(() => abort.abort(), 50), { status: 503 }) : undefined)
  await assert.rejects(send(all, 100, { signal: abort.signal }), reason('cancelled'))
})

test('gives up without progress, and says offline without a connection', async (t) => {
  const all = await connected(t)
  all.google.trouble = (what) => (what === 'part' ? { status: 500 } : undefined)
  await assert.rejects(send(all, 100), reason('failed'))
  all.google.trouble = (what) => (what === 'part' ? 'drop' : undefined)
  await assert.rejects(send(all, 100), reason('offline'))
  const away = all.make({ base: 'http://127.0.0.1:1', token: 'http://127.0.0.1:1' })
  await assert.rejects(away.reserve(), reason('offline'))
})

test('sweep deletes only what is due and only our files', async (t) => {
  const all = await connected(t)
  const past = String(Date.now() - 1000)
  const add = (id, appProperties) => all.google.files.set(id, { name: id, appProperties })
  add('due1', { dulo: '1', until: past })
  add('later', { dulo: '1', until: String(UNTIL) })
  add('own-file')
  add('other-app', { until: past })
  add('other-mark', { dulo: '2', until: past })
  add('no-date', { dulo: '1' })
  add('empty-date', { dulo: '1', until: '' })
  add('never', { dulo: '1', until: 'never' })
  add('due2', { dulo: '1', until: past })
  add('due3', { dulo: '1', until: past })
  assert.equal(await all.drive.sweep(), 3)
  assert.deepEqual(videoIds(all), ['later', 'own-file', 'other-app', 'other-mark', 'no-date', 'empty-date', 'never'])
  assert.ok(all.google.seen.filter((line) => line === 'list').length > 1, 'did not follow the pages')
})

test('sweep spares a video whose time was changed meanwhile', async (t) => {
  const all = await connected(t)
  for (const id of ['due', 'changed']) all.google.files.set(id, { name: id, appProperties: { dulo: '1', until: String(Date.now() - 1000) } })
  assert.equal(await all.drive.sweep((id) => id === 'changed'), 1)
  assert.deepEqual(videoIds(all), ['changed'])
})

test('publish writes the end first, then opens the file, and can change the end', async (t) => {
  const all = await connected(t)
  const { id } = await send(all, 100)
  const file = () => all.google.files.get(id)
  assert.deepEqual(file().permissions, [])

  // broken off in between: private, with its end time
  all.google.trouble = (what) => (what === 'share' ? { status: 400 } : undefined)
  await assert.rejects(all.drive.publish(id, UNTIL), reason('failed'))
  assert.deepEqual(file().permissions, [])
  assert.deepEqual(file().appProperties, { dulo: '1', until: String(UNTIL) })

  all.google.trouble = () => {}
  await all.drive.publish(id, UNTIL)
  assert.deepEqual(file().permissions, ANYONE)
  assert.deepEqual(file().properties, { until: String(UNTIL) })

  await all.drive.publish(id)
  assert.deepEqual(file().permissions, ANYONE)
  assert.deepEqual(file().properties, { until: 'never' })
  assert.deepEqual(file().appProperties, { dulo: '1', until: 'never' })
  assert.deepEqual(all.google.seen.slice(-2), ['patch', 'share'])

  await all.drive.remove(id)
  await assert.rejects(all.drive.publish(id, UNTIL), reason('closed'))
})

test('rename updates only the file name on Drive and retries transient errors', async (t) => {
  const all = await connected(t)
  const { id } = await send(all, 100)
  all.google.trouble = once('patch', 1, { status: 503 })
  await all.drive.rename(id, 'Renamed.mp4')
  assert.equal(all.google.files.get(id).name, 'Renamed.mp4')
  assert.deepEqual(all.google.files.get(id).appProperties, { dulo: '1', until: String(UNTIL) })
  await all.drive.remove(id)
  await assert.rejects(all.drive.rename(id, 'Gone.mp4'), reason('closed'))
})

test('list: our public files that are still open, the newest first', async (t) => {
  const all = await connected(t)
  const add = (id, day, until, permissions = ANYONE, mine = '1') =>
    all.google.files.set(id, { name: `${id}.mp4`, createdTime: `2026-01-0${day}T10:00:00.000Z`, appProperties: { dulo: mine, until }, permissions, data: Buffer.alloc(day) })
  add('old', 1, 'never')
  add('new', 3, String(UNTIL))
  add('private', 4, String(UNTIL), [])
  add('over', 5, String(Date.now() - 1000))
  add('foreign', 6, 'never', ANYONE, '2')
  add('middle', 2, String(UNTIL))
  const made = (day) => Date.parse(`2026-01-0${day}T10:00:00.000Z`)
  assert.deepEqual(await all.drive.list(), [
    { id: 'new', name: 'new.mp4', size: 3, until: UNTIL, made: made(3) },
    { id: 'middle', name: 'middle.mp4', size: 2, until: UNTIL, made: made(2) },
    { id: 'old', name: 'old.mp4', size: 1, until: undefined, made: made(1) }
  ])
  assert.ok(all.google.seen.filter((line) => line === 'list').length > 1, 'did not follow the pages')
})

test('disconnect takes the permission back, also without Google', async (t) => {
  const all = await connected(t)
  await all.drive.disconnect()
  assert.equal(all.stored.text, undefined)
  assert.equal(all.google.refresh.size, 0)
  await all.drive.connect()
  await all.make({ revoke: 'http://127.0.0.1:1' }).disconnect()
  assert.equal(all.drive.connected, false)
})

test('a missing video file has a reason too', async (t) => {
  const all = await connected(t)
  await assert.rejects(all.drive.upload(path.join(scratch, 'none.mp4'), { id: 'x', name: 'x', until: UNTIL }), reason('missing'))
})

test('time asleep does not count towards giving up', async (t) => {
  const all = await connected(t)
  const realNow = Date.now
  let slept = 0
  Date.now = () => realNow() + slept
  t.after(() => (Date.now = realNow))
  const drop = once('part', 1, 'drop')
  all.google.trouble = (what) => {
    const action = drop(what)
    if (action) slept = 3_600_000
    return action
  }
  arrived(all, await send(all))
})
