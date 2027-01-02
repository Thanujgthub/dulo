// Links to videos on the user's own Google Drive, or in the user's own S3 or R2 bucket.
import { powerSaveBlocker, safeStorage, shell } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createDrive } from './drive.js'
import { createS3, normalizeS3Config } from './s3.js'

const PAGE = 'https://thanujgthub.github.io/dulo/v/' // where the folder site/v is online
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const S3_HOURS = 168 // a signed address cannot last longer
const LONGEST = 2 ** 31 - 1 // setTimeout cannot wait longer

// What a person reads when something does not work, by its reason.
const SIGN_IN = {
  cancelled: 'You stopped the sign-in.',
  denied: 'Dulo did not get your permission at Google. Sign in again to give it.',
  'no-drive': 'Allow Google Drive access to send videos as links.',
  'no-client': 'Google sign-in is not available in this copy of Dulo yet.',
  late: 'Dulo waited 5 minutes for your answer in the browser. Sign in again.',
  offline: 'Dulo could not reach Google. Check your internet connection, then sign in again.',
  failed: 'Google did not finish the sign-in. Try again.'
}
const NO_KEYS = 'This computer did not let Dulo keep the sign-in safely, so Dulo did not ask Google.'
const NO_BROWSER = 'Dulo could not open your browser. Check your default browser, then sign in again.'
const EITHER = {
  missing: 'The video is not in its folder any more.',
  closed: 'This link has already closed.',
  busy: 'Wait until the upload is done.',
  cancelled: 'You signed out, so there is no link.'
}
const WHY = {
  ...EITHER,
  'no-client': SIGN_IN['no-client'],
  full: 'Your Google Drive is full. Make room there, then try again.',
  offline: 'Dulo could not reach Google Drive. Check your internet connection.',
  'signed-out': 'Google has signed you out. Sign in again.'
}
const why = ({ reason }) => WHY[reason] ?? 'Google Drive answered with an error. Try again.'
const WHY_S3 = {
  ...EITHER,
  offline: 'Dulo could not reach your storage. Check its address and your internet connection.',
  denied: 'Your storage did not accept the keys. Check both of them.',
  clock: 'The clock of this computer is wrong. Set the right time, then try again.',
  'not-found': 'There is no bucket with this name.',
  'no-never': 'With this bucket a link works for 7 days at most.',
  invalid: 'Check the address, the bucket name and both keys.'
}
const whyS3 = ({ reason }) => WHY_S3[reason] ?? 'Your storage answered with an error. Try again.'
const because = (reason) => Object.assign(new Error(reason), { reason })

function readClient(file, packaged) {
  try {
    const { installed, servers } = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    const id = installed?.client_id
    const secret = installed?.client_secret
    if (typeof id === 'string' && /^[\w.-]+\.apps\.googleusercontent\.com$/.test(id) &&
      typeof secret === 'string' && secret.trim() && !/\s/.test(secret)) {
      return { ...(!packaged && servers), client: { id, secret } }
    }
  } catch {} // ignore a missing or unusable client without quoting its contents
}

function replaceFile(file, data) {
  const next = `${file}.${randomUUID()}.tmp`
  try {
    writeFileSync(next, data)
    renameSync(next, file)
  } finally {
    rmSync(next, { force: true })
  }
}

async function readEncrypted(file) {
  const bytes = await readFile(file)
  const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(bytes)
  if (shouldReEncrypt) {
    try {
      const { result: current } = await safeStorage.decryptStringAsync(bytes)
      const encrypted = await safeStorage.encryptStringAsync(current)
      if (readFileSync(file).equals(bytes)) replaceFile(file, encrypted)
      return current
    } catch {} // a temporary failure to rotate does not lose the existing sign-in
  }
  return result
}

async function readS3(file, packaged) {
  try {
    const { options, ...config } = JSON.parse(await readEncrypted(file))
    return createS3(normalizeS3Config(config), packaged ? undefined : options) // only tests have options
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn("Can't use the saved cloud storage settings.")
  }
}

/** Checks the bucket and keeps its keys encrypted in `folder`. The message of an error is for the user. */
export async function saveS3({ folder, config, options, packaged = false }) {
  try {
    const clean = normalizeS3Config(config)
    const opts = packaged ? undefined : options
    await createS3(clean, { requestTimeout: 20_000, giveUp: 0, ...opts }).check()
    const data = await safeStorage.encryptStringAsync(JSON.stringify({ ...clean, ...(opts && { options: opts }) }))
    replaceFile(path.join(folder, 's3-login'), data)
    return { provider: 's3', canNever: Boolean(clean.publicUrl) }
  } catch (error) {
    throw new Error(error.reason ? whyS3(error) : 'Dulo could not keep the settings of your storage.')
  }
}

// In the background Dulo keeps trying for minutes. Nobody wants to wait that long for a button.
const PATIENCE = 20_000
const NOT_YET = 'Google has not answered yet. Dulo shows the new time when it is set.'
const soon = (promise) =>
  Promise.race([
    promise,
    sleep(PATIENCE, undefined, { ref: false }).then(() => {
      throw because('offline')
    })
  ])

// The size of the file that is about to go up.
const sizeOf = async (video) => {
  try {
    return (await stat(video)).size
  } catch {
    throw because('missing')
  }
}

// The page reads the end and the time of the click from the link.
const seconds = (time) => Math.round(time / 1000).toString(36)
const address = (id, until, made, online) => online
  ? `${PAGE}#${id}.${until ? seconds(until) : 0}.${seconds(made)}`
  : `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`

/** A saved bucket goes first. Only source builds use test endpoints. */
export async function openLinks({ folder, tell, accountChanged = () => {}, packaged = false }) {
  const s3File = path.join(folder, 's3-login')
  const s3 = await readS3(s3File, packaged)
  if (s3) return openS3({ s3, folder, file: s3File, tell })
  const own = readClient(path.join(folder, 'google.json'), packaged)
  const bundled = readClient(path.join(import.meta.dirname, 'google.json'), packaged)
  const google = (packaged ? bundled ?? own : own ?? bundled) ?? {}
  const file = path.join(folder, 'google-login')
  let token
  if (google.client) {
    try {
      const text = await readEncrypted(file)
      if (text.startsWith('{')) {
        const grant = JSON.parse(text)
        if (grant.client === google.client.id && typeof grant.refresh === 'string') token = grant.refresh
      } else if (!own || own.client.id === google.client.id) token = text // the old format held just the token
    } catch {} // no saved sign-in, or its key is unavailable
  }
  return openDrive({ google, folder, file, token, tell, accountChanged })
}

function openDrive({ google, folder, file, token, tell, accountChanged }) {
  const ledger = path.join(folder, 'links-ledger.json')
  const names = openNames(path.join(folder, 'links-names.json'))
  const folderFile = path.join(folder, 'google-folder')
  const tokenKey = () => token && createHash('sha256').update(token).digest('base64url')
  const drive = createDrive({
    ...google,
    browse: (url) => shell.openExternal(url),
    keep: {
      load: () => token,
      async save(next, signal) {
        if (next) {
          const encrypted = await safeStorage.encryptStringAsync(JSON.stringify({ client: google.client.id, refresh: next }))
          if (signal?.aborted) throw because('cancelled')
          replaceFile(file, encrypted)
        } else if (token) {
          rmSync(file, { force: true })
          rmSync(folderFile, { force: true })
          for (const item of videos.values()) item.stop.abort()
          newest = undefined
          videos.clear()
          known.clear()
          listedOnce = false
        }
        const lost = token && !next
        token = next
        if (lost) accountChanged()
      },
      loadFolder() {
        try {
          const { key, id, pending } = JSON.parse(readFileSync(folderFile, 'utf8'))
          if (key === tokenKey() && typeof id === 'string' && id) return { id, pending }
        } catch {} // no folder is known for this sign-in
      },
      saveFolder(known) {
        if (known) replaceFile(folderFile, JSON.stringify({ key: tokenKey(), ...known }))
        else rmSync(folderFile, { force: true })
      }
    }
  })
  const videos = new Map() // path -> { video, id, link, ... }: the newest one, and those with a link
  const taking = new Map() // path -> pending takeOnce(): avoids duplicate Drive checks on double clicks
  const known = new Map() // id -> { name, size }: open links from the latest Drive list
  const renaming = new Set() // ids with an in-flight Drive rename
  const ends = new Map() // id of an open link -> when to close it
  const owed = readLedger(ledger) // the same from an earlier run, until sweep() has compared it with the Drive
  const touched = new Map() // id -> when its time was changed here: what sweep() asked Google before that is old
  const extending = new Map() // id whose time is being changed -> what stops that: neither close() nor sweep() may delete it
  const page = google.page ?? PAGE
  let online
  const playerOnline = () => (online ??= fetch(page, {
    method: 'HEAD', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(3000)
  }).then((response) => response.status === 200, () => false))
  let listedOnce = false
  let newest
  let timer
  let again // the next look for old links, should one not work

  const alive = (item) => !item.failed && !item.stop.signal.aborted
  const busy = (item) => Boolean(item?.steps) && !item.stop.signal.aborted
  // Whether another click can have the same file. A private copy is swept after its time, a link is closed.
  const usable = (item) => item && alive(item) && Date.now() < (item.link ? (item.link.until ?? Infinity) : item.due)
  const byId = (id) => [...videos.values()].find((item) => item.id === id)
  const report = (item, news) => (item === newest || item.link) && !item.stop.signal.aborted && tell({ id: item.id, ...news })
  const soonest = () => (ends.size ? Math.min(...ends.values()) : undefined)
  const setTime = (id, until) => (until ? ends.set(id, until) : ends.delete(id))

  function keepTime(id, until) {
    touched.set(id, performance.now())
    owed.delete(id)
    setTime(id, until)
    save()
  }

  // The search of the Drive can miss a new file for a while, so Dulo also notes the times itself.
  function save() {
    try {
      const times = Object.fromEntries([...owed, ...ends])
      if (Object.keys(times).length) writeFileSync(ledger, JSON.stringify(times))
      else rmSync(ledger, { force: true })
    } catch (error) {
      console.warn('Could not note the open links:', error.message)
    }
  }

  function arm() {
    clearTimeout(timer)
    const next = soonest()
    if (next === undefined || !drive.connected) return // connect() looks again
    timer = setTimeout(close, Math.min(Math.max(next - Date.now(), 0), LONGEST))
    timer.unref() // the app stays alive by `closing`
  }

  // Google cannot end a public link by itself, so Dulo deletes what is due.
  function close() {
    if (!drive.connected) return // the times stay, for the next sign-in
    for (const [id, until] of ends) {
      if (until > Date.now()) continue
      ends.set(id, Date.now() + MINUTE) // the next try, should this one not work
      if (extending.has(id)) continue
      const item = byId(id)
      if (item?.steps) report(item, { state: 'failed', done: 0, message: 'The time of the link was over before the upload was done.' })
      forget(id).catch((error) => console.warn('Could not close a link:', error.message))
    }
    arm()
  }

  async function forget(id) {
    const item = byId(id)
    if (item) {
      item.stop.abort()
      await item.sent.catch(() => {}) // the upload may still be making the file
    }
    await drive.remove(id)
    keepTime(id)
    known.delete(id)
    if (names.byId.delete(id)) names.save()
    if (item && videos.get(item.video) === item) videos.delete(item.video)
    if (item === newest) newest = undefined
    arm()
  }

  async function syncRename(id) {
    if (!drive.connected || renaming.has(id)) return
    renaming.add(id)
    try {
      while (names.byId.has(id) && drive.connected) {
        const name = names.byId.get(id)
        await drive.rename(id, name)
        if (names.byId.get(id) === name) {
          names.byId.delete(id)
          names.save()
        }
      }
    } catch (error) {
      if (error.reason === 'closed') {
        names.byId.delete(id)
        names.save()
      } else console.warn('Could not rename on Google Drive:', error.message)
    } finally {
      renaming.delete(id)
    }
  }

  function rememberOpen(open) {
    listedOnce = true
    reconcileNames(open, known, names)
  }

  async function resolveDriveRenames() {
    if (!drive.connected || !names.byName.size) return
    const open = await soon(drive.list())
    rememberOpen(open)
    for (const id of [...names.byId.keys()]) await syncRename(id)
  }

  async function upload(item) {
    const awake = powerSaveBlocker.start('prevent-app-suspension')
    try {
      await drive.upload(item.video, {
        id: await item.reserved,
        until: item.due,
        name: path.basename(item.video),
        signal: item.stop.signal,
        onProgress: (done) => done < 1 && report(item, { state: 'running', done })
      })
      item.arrived = true
    } finally {
      powerSaveBlocker.stop(awake)
    }
  }

  // Waits for the bytes and makes the file public if a time was picked.
  // One step after the other, so that the time picked last is the one that stays.
  function settle(item) {
    item.steps++
    item.last = item.last.then(async () => {
      let news = { state: 'finished', done: 1 }
      try {
        await item.sent
        const { link } = item
        if (link && link !== item.published && alive(item)) {
          await drive.publish(item.id, link.until)
          item.published = link
        }
      } catch (error) {
        console.warn('Upload stopped:', error.message)
        news = { state: 'failed', done: 0, message: why(error) }
        // Without the file on the Drive there is nothing to try again with.
        if (!item.arrived || error.reason === 'closed') {
          item.failed = true
          keepTime(item.id)
          arm()
        }
      }
      if (!--item.steps) report(item, news)
    })
  }

  // With the id of an upload that failed, the link that was sent already works after all.
  function begin(video, id) {
    drop()
    const item = { video, id, stop: new AbortController(), due: Date.now() + DAY, steps: 0, last: Promise.resolve() }
    item.reserved = id ? Promise.resolve(id) : drive.reserve().then((id) => (item.id = id))
    item.sent = upload(item)
    videos.set(video, item)
    newest = item
    settle(item)
    return item
  }

  // A link from before Dulo was started again: its video is on the Drive already.
  function adopt(video, { id, until, made }) {
    const link = { until, made }
    const item = { video, id, link, published: link, arrived: true, stop: new AbortController(), steps: 0, reserved: Promise.resolve(id), sent: Promise.resolve(), last: Promise.resolve() }
    videos.set(video, item)
    return item
  }

  // What the link of a video leads to: a copy that is there or on its way, or a new one.
  async function takeOnce(video) {
    const here = videos.get(video)
    if (usable(here)) return here
    const size = await sizeOf(video)
    const name = path.basename(video)
    const all = await soon(drive.list())
    rememberOpen(all)
    const open = all.find((one) => (names.byId.get(one.id) ?? one.name) === name && one.size === size)
    if (usable(videos.get(video))) return videos.get(video) // asked for twice at the same time
    return open ? adopt(video, open) : begin(video, here?.failed && !here.arrived ? here.id : undefined)
  }

  function take(video) {
    if (!taking.has(video)) {
      const work = takeOnce(video).finally(() => taking.delete(video))
      taking.set(video, work)
    }
    return taking.get(video)
  }

  function drop() {
    const item = newest
    if (!item || item.link) return
    newest = undefined
    videos.delete(item.video)
    if (item.id && names.byId.delete(item.id)) names.save()
    item.stop.abort()
    return item.sent
      .catch(() => {})
      .then(() => item.id && drive.remove(item.id))
      .catch((error) => console.warn('Could not delete the private copy:', error.message))
  }

  async function list() {
    try {
      const all = await soon(drive.list())
      rememberOpen(all)
      const found = new Map(all.map((open) => [open.id, { ...open }]))
      // What was picked a moment ago may not be on the Drive yet, and its search can miss a new file for a while.
      for (const item of videos.values()) {
        const { id, video, link, steps } = item
        const fresh = steps || performance.now() - touched.get(id) < 2 * MINUTE
        if (id && link && fresh && alive(item)) found.set(id, { id, name: path.basename(video), until: link.until, made: found.get(id)?.made ?? link.made })
      }
      for (const [id, open] of found) if (names.byId.has(id)) open.name = names.byId.get(id)
      const live = found.size ? await playerOnline() : false
      return [...found.values()]
        .filter(({ until }) => (until ?? Infinity) > Date.now())
        .sort((a, b) => b.made - a.made)
        .map(({ id, name, until, made }) => ({ id, name, link: address(id, until, made, live), until }))
    } catch (error) {
      throw new Error(why(error))
    }
  }

  async function sweep() {
    clearTimeout(again)
    if (!drive.connected) return
    if (!drive.who && !drive.account.name) drive.about().then(accountChanged).catch(() => {})
    const began = performance.now()
    const pending = (id) => {
      const item = byId(id)
      return Boolean(item?.link && item.link !== item.published)
    }
    const changed = (id) => extending.has(id) || touched.get(id) >= began || pending(id)
    try {
      await drive.sweep(changed)
      const open = await drive.list()
      rememberOpen(open)
      for (const id of [...names.byId.keys()]) await syncRename(id)
      // Another computer may have picked a later time, so the Drive goes before the notes.
      for (const { id } of open) owed.delete(id)
      const listed = new Set(open.map(({ id }) => id))
      for (const [id, until] of [...owed, ...ends]) {
        if (until > Date.now() || listed.has(id) || changed(id)) continue
        try {
          await forget(id)
        } catch (error) {
          if (error.reason !== 'failed') throw error
          console.warn('Could not close a link:', error.message) // the others still go
        }
      }
      if (!drive.connected) return // disconnected meanwhile
      const picked = [...ends].filter(([id]) => changed(id))
      ends.clear()
      for (const { id, until } of open) if (!changed(id)) setTime(id, until)
      for (const [id, until] of owed) if (until > Date.now()) ends.set(id, until)
      for (const [id, until] of picked) ends.set(id, until)
      // What was picked here is newer than what the Drive says, or not there yet.
      for (const item of videos.values()) if (item.id && item.link && alive(item)) setTime(item.id, item.link.until)
      save()
      arm()
      if (names.byId.size) again = setTimeout(sweep, MINUTE).unref()
    } catch (error) {
      console.warn('Could not look for old links:', error.message)
      const due = Math.min(...owed.values(), ...ends.values()) - Date.now()
      again = setTimeout(sweep, Math.min(Math.max(due, MINUTE), 10 * MINUTE)).unref()
    }
  }

  return {
    provider: 'drive',
    canSignIn: Boolean(google.client),
    canNever: true,
    get connected() {
      return drive.connected
    },
    get who() { return drive.who },
    get name() { return drive.account.name ?? '' },
    get picture() { return drive.account.picture ?? '' },
    get room() { return drive.account.room },
    get uploading() {
      return [...videos.values()].some(busy)
    },
    /** Whether somebody may have the link of a video that still goes up. */
    get sentUploading() {
      return [...videos.values()].some((item) => item.link && busy(item))
    },
    uploadingFile: (video) => busy(videos.get(video)),
    renamed(file, next) {
      if (!file || !next || file === next) return
      const item = videos.get(file)
      if (item) {
        videos.delete(file)
        item.video = next
        videos.set(next, item)
      }
      if (!drive.connected) return
      const id = recordRename(path.basename(file), path.basename(next), item?.id, sizeNow(next), known, listedOnce, names)
      if (id) syncRename(id)
      else if (names.byName.size) resolveDriveRenames().catch(() => {})
    },
    get closing() {
      return soonest()
    },
    get needsSweep() {
      return Boolean(google.client && (soonest() || owed.size))
    },
    /** Links have to be closed, but Google has ended the sign-in. Who signs out is told before that Dulo cannot close them any more. */
    get owed() {
      return this.needsSweep && !drive.connected
    },

    /** Opens the browser. Answers { ok: true } or { ok: false, reason, message }. */
    async connect() {
      try {
        await safeStorage.encryptStringAsync('x')
      } catch (error) {
        console.warn('No key store:', error.message) // the sign-in could not be kept, so Google is not asked for it
        return { ok: false, reason: 'failed', message: NO_KEYS }
      }
      try {
        await drive.connect()
      } catch (error) {
        console.warn('Not connected:', error.message)
        const reason = error.reason in SIGN_IN ? error.reason : 'failed'
        return { ok: false, reason, message: error.why === 'browser' ? NO_BROWSER : SIGN_IN[reason] }
      }
      sweep()
      return { ok: true }
    },
    cancelConnect: drive.cancel,

    /** Answers false when Google could not be told. */
    async disconnect() {
      const dropped = drop() // a copy without a link goes while Dulo still may delete it
      for (const item of videos.values()) item.stop.abort()
      newest = undefined
      videos.clear() // another account does not have these files
      known.clear()
      listedOnce = false
      names.byId.clear()
      names.byName.clear()
      names.save()
      ends.clear()
      owed.clear()
      save()
      arm()
      await Promise.race([dropped, sleep(5000, undefined, { ref: false })])
      return drive.disconnect()
    },

    // The video goes up right away, private, so that the link is there at once when a time is picked.
    prepare(video) {
      if (drive.connected && !usable(videos.get(video))) begin(video)
    },

    /**
     * Answers as soon as the link is known, with { id, link, until } or { reason, message }. The video follows in the
     * background. A video that has an open link keeps it and gets the new time. Never signs in by itself.
     */
    async share(video, hours) {
      const made = Date.now() // the time counts from the click
      try {
        if (!google.client) throw because('no-client')
        if (!drive.connected) throw because('signed-out')
        const item = await take(video)
        const before = item.link
        const link = (item.link = { until: hours ? made + hours * HOUR : undefined, made }) // from here on drop() leaves it
        const [id, live] = await Promise.all([soon(item.reserved), playerOnline()]).catch((error) => {
          if (item.link === link) item.link = before
          throw error
        })
        if (item.stop.signal.aborted) throw because('cancelled')
        keepTime(id, link.until)
        arm()
        settle(item)
        return { id, link: address(id, link.until, made, live), until: link.until }
      } catch (error) {
        console.warn('No link:', error.message)
        return { reason: error.reason === 'cancelled' ? 'signed-out' : error.reason, message: why(error) }
      }
    },

    // Another time, counted from now, for a link that is already out. When Google takes too long, this answers { late, message },
    // and tell() gets the link when it has the new time after all.
    async extend(id, hours) {
      const now = Date.now()
      const until = hours ? now + hours * HOUR : undefined
      const item = byId(id)
      const before = item?.link
      const stop = new AbortController()
      extending.get(id)?.abort() // the time picked last is the one that stays
      extending.set(id, stop)
      const over = () => extending.get(id) === stop && extending.delete(id)
      const answer = async () => {
        arm()
        const made = before?.made ?? (await soon(drive.list()).catch(() => [])).find((open) => open.id === id)?.made ?? now
        return { id, link: address(id, until, made, await playerOnline()), until }
      }
      if (item?.steps && alive(item)) {
        item.link = { until, made: before?.made ?? now }
        keepTime(id, until)
        settle(item) // the file may not be there yet: this makes it public after the bytes
        over()
        return answer()
      }
      const step = drive.publish(id, until, stop.signal).then(() => {
        if (!drive.connected) throw because('cancelled')
        if (item?.link !== before) return
        if (item) item.link = item.published = { until, made: before?.made ?? now }
        keepTime(id, until)
      }).finally(over)
      if (item) item.last = step.catch(() => {}) // a pick made meanwhile comes after this one
      try {
        if (await Promise.race([step, sleep(google.patience ?? PATIENCE, true, { ref: false })])) {
          step.then(answer).then((link) => tell({ ...link, state: 'finished', done: 1 }), (error) => console.warn('The time did not change:', error.message))
          return { late: true, message: NOT_YET }
        }
      } catch (error) {
        throw new Error(why(error))
      }
      return answer()
    },

    drop,
    list,

    unshare: (id) =>
      soon(forget(id)).catch((error) => {
        throw new Error(why(error))
      }),
    sweep
  }
}

function readLedger(file) {
  try {
    return new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8'))).filter(([, until]) => Number.isFinite(until) && until > 0))
  } catch {
    return new Map() // none yet, or broken: the Drive has the times too
  }
}

function sizeNow(file) {
  try {
    return statSync(file).size
  } catch {}
}

function openNames(file) {
  const byId = new Map()
  const byName = new Map()
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    for (const [id, name] of Object.entries(data?.byId ?? {})) if (typeof name === 'string' && name) byId.set(id, name)
    for (const [from, info] of Object.entries(data?.byName ?? {})) {
      if (typeof info?.to === 'string' && info.to) byName.set(from, { to: info.to, size: Number.isFinite(info.size) ? info.size : undefined })
    }
  } catch {} // none yet, or broken
  const save = () => {
    try {
      if (byId.size || byName.size) replaceFile(file, JSON.stringify({ byId: Object.fromEntries(byId), byName: Object.fromEntries(byName) }))
      else rmSync(file, { force: true })
    } catch (error) {
      console.warn('Could not note renamed links:', error.message)
    }
  }
  return { byId, byName, save }
}

function recordRename(oldName, newName, knownId, size, known, listedOnce, names) {
  const match = (entries) => {
    const same = entries.filter(([, name]) => name === oldName)
    return (size === undefined ? undefined : same.find(([id]) => known.get(id)?.size === size)) ?? same[0]
  }
  const id = knownId
    ?? match([...names.byId])?.[0]
    ?? match([...known].map(([key, info]) => [key, info.name]))?.[0]
  if (id) {
    names.byId.set(id, newName)
    if (known.has(id)) known.get(id).name = newName
    names.save()
    return id
  }
  if (listedOnce) return
  const chained = [...names.byName.values()].find((entry) => entry.to === oldName)
  if (chained) {
    chained.to = newName
    if (size !== undefined) chained.size = size
  } else names.byName.set(oldName, { to: newName, size })
  names.save()
}

function reconcileNames(remote, known, names, keepIds) {
  known.clear()
  for (const one of remote) known.set(one.id, { name: names.byId.get(one.id) ?? one.name, size: one.size })
  let dirty = false
  if (names.byName.size) {
    for (const [from, { to, size }] of names.byName) {
      const hit = remote.find((one) => !names.byId.has(one.id) && one.name === from && (size === undefined || one.size === size))
      if (hit) {
        names.byId.set(hit.id, to)
        known.get(hit.id).name = to
      }
    }
    names.byName.clear()
    dirty = true
  }
  if (keepIds) {
    for (const id of [...names.byId.keys()]) {
      if (!known.has(id) && !keepIds.has(id)) {
        names.byId.delete(id)
        dirty = true
      }
    }
  }
  if (dirty) names.save()
}

// The same for a bucket. The storage itself ends a signed address on time, so Dulo has nothing to stay open for. The end is
// part of the name in the bucket and of the signature: another time is another address, and the one from before stops working.
function openS3({ s3, folder, file, tell }) {
  const names = openNames(path.join(folder, 's3-names.json'))
  const uploads = new Map() // path -> { video, id, link, stop, sent }: what goes up now
  const known = new Map() // id -> { name, size }: open links from the latest bucket list
  const moving = new Set() // ids of videos that get another time
  const sharing = new Set() // paths whose link is being prepared
  let listedOnce = false
  let connected = true

  const s3Address = (id, until, made) =>
    `${PAGE}#s3.${Buffer.from(s3.url(id, until)).toString('base64url')}.${until ? seconds(until) : 0}.${seconds(made)}`
  const endOf = (from, hours) => (hours ? from + Math.min(hours, S3_HOURS) * HOUR : undefined)
  const partsOf = (id) => /^dulo\/(\d+)-(\d+)-(.+)$/.exec(id) ?? []

  function over(item) {
    if (uploads.get(item.video) === item) uploads.delete(item.video)
  }

  async function upload(item) {
    const awake = powerSaveBlocker.start('prevent-app-suspension')
    const report = (news) => !item.stop.signal.aborted && tell({ id: item.id, ...news })
    let news = { state: 'finished', done: 1 }
    try {
      await s3.upload(item.video, {
        id: item.id,
        signal: item.stop.signal,
        onProgress: (done) => done < 1 && report({ state: 'running', done })
      })
    } catch (error) {
      console.warn('Upload stopped:', error.message)
      news = { state: 'failed', done: 0, message: whyS3(error) }
    } finally {
      powerSaveBlocker.stop(awake)
    }
    over(item)
    report(news)
  }

  async function forget(id) {
    const item = [...uploads.values()].find((one) => one.id === id)
    if (item) {
      item.stop.abort()
      over(item)
      await item.sent // the upload may still be making the file
    }
    await s3.remove(id)
    known.delete(id)
    if (names.byId.delete(id)) names.save()
  }

  function rememberS3(remote) {
    listedOnce = true
    reconcileNames(remote, known, names, new Set([...uploads.values()].map((item) => item.id)))
  }

  async function list() {
    try {
      const remote = await soon(s3.list())
      rememberS3(remote)
      const found = new Map(remote.map((open) => [open.id, { ...open }]))
      for (const { id, video, link } of uploads.values()) found.set(id, { id, name: path.basename(video), ...link })
      for (const [id, open] of found) if (names.byId.has(id)) open.name = names.byId.get(id)
      return [...found.values()]
        // Without the public address it was made with, a link that never ends has no address.
        .filter(({ until }) => (until ? until > Date.now() : s3.canNever))
        .sort((a, b) => b.made - a.made)
        .map(({ id, name, until, made }) => ({ id, name, link: s3Address(id, until, made), until }))
    } catch (error) {
      throw new Error(whyS3(error))
    }
  }

  async function change(id, hours) {
    const [, made, , rawName] = partsOf(id)
    if (!made) throw because('closed')
    if (moving.has(id)) throw because('busy')
    const until = endOf(Date.now(), hours)
    const name = names.byId.get(id) ?? rawName
    moving.add(id)
    try {
      const next = await s3.reserve({ name, until, made })
      await s3.move(id, next)
      const info = known.get(id)
      known.delete(id)
      if (info) known.set(next, { ...info, name })
      if (names.byId.has(id)) {
        names.byId.delete(id)
        if (partsOf(next)[3] !== name) names.byId.set(next, name)
        names.save()
      }
      return { id: next, link: s3Address(next, until, Number(made)), until }
    } finally {
      moving.delete(id)
    }
  }

  return {
    provider: 's3',
    canSignIn: true,
    get canNever() {
      return s3.canNever
    },
    get connected() {
      return connected
    },
    /** The name of the bucket. */
    get who() {
      return connected ? s3.bucket : ''
    },
    get uploading() {
      return uploads.size > 0
    },
    get sentUploading() {
      return uploads.size > 0 // nothing goes up before it has a link
    },
    uploadingFile: (video) => uploads.has(video),
    renamed(file, next) {
      if (!file || !next || file === next) return
      const item = uploads.get(file)
      if (item) {
        uploads.delete(file)
        item.video = next
        uploads.set(next, item)
      }
      if (!connected) return
      const id = recordRename(path.basename(file), path.basename(next), item?.id, sizeNow(next), known, listedOnce, names)
      if (!id && names.byName.size) soon(s3.list()).then(rememberS3).catch(() => {})
    },
    closing: undefined,
    needsSweep: false,

    connect: async () => ({ ok: true }),
    cancelConnect() {},

    disconnect() {
      for (const item of uploads.values()) item.stop.abort()
      uploads.clear()
      known.clear()
      listedOnce = false
      names.byId.clear()
      names.byName.clear()
      names.save()
      rmSync(file, { force: true })
      connected = false
      return true
    },

    prepare() {}, // the end time is part of the name, so nothing goes up before it is picked

    async share(video, hours) {
      const made = Date.now()
      if (sharing.has(video)) return { reason: 'busy', message: WHY_S3.busy }
      sharing.add(video)
      try {
        if (!hours && !s3.canNever) throw because('no-never')
        if (uploads.has(video)) throw because('busy')
        const size = await sizeOf(video)
        const until = endOf(made, hours)
        const rawName = path.basename(video)
        const id = await s3.reserve({ name: rawName, until, made })
        const remote = await soon(s3.list())
        rememberS3(remote)
        const open = remote.find((one) => (names.byId.has(one.id) ? names.byId.get(one.id) === rawName : one.name === partsOf(id)[3]) && one.size === size)
        if (!connected) throw because('cancelled')
        if (uploads.has(video)) throw because('busy') // asked for twice at the same time
        if (open) {
          const answer = await change(open.id, hours)
          tell({ id: answer.id, state: 'finished', done: 1 })
          return answer
        }
        const item = { video, id, link: { until, made }, stop: new AbortController() }
        uploads.set(video, item)
        known.set(id, { name: rawName, size })
        item.sent = upload(item)
        return { id, link: s3Address(id, until, made), until }
      } catch (error) {
        console.warn('No link:', error.message)
        return { reason: error.reason === 'cancelled' ? 'signed-out' : error.reason, message: whyS3(error) }
      } finally {
        sharing.delete(video)
      }
    },

    async extend(id, hours) {
      try {
        if (!hours && !s3.canNever) throw because('no-never')
        if ([...uploads.values()].some((item) => item.id === id)) throw because('busy')
        return await change(id, hours)
      } catch (error) {
        throw new Error(whyS3(error))
      }
    },

    drop() {}, // there are no private copies
    list,

    unshare: (id) =>
      soon(forget(id)).catch((error) => {
        throw new Error(whyS3(error))
      }),

    async sweep() {
      await s3.sweep((id) => moving.has(id)).catch((error) => console.warn('Could not sweep cloud storage:', error.message))
    }
  }
}
