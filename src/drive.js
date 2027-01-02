// Puts a finished video on the user's own Google Drive, opens it to others and deletes it when its time is up.
// Imports nothing from Electron, so that Node can test it.
import { createHash, randomBytes } from 'node:crypto'
import { open } from 'node:fs/promises'
import { createServer } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'

const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const FOLDER = 'application/vnd.google-apps.folder'
const FOLDER_FIELDS = 'id,name,mimeType,shared,trashed'
const PHOTO_LIMIT = 100_000
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])
const MAX_CHUNK = 8 * 1024 * 1024
const OURS = "appProperties has { key='dulo' and value='1' }"
const GOOGLE = { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', base: 'https://www.googleapis.com' }
const TIMES = { pause: 1000, longest: 64_000, giveUp: 300_000, signInTime: 300_000 }

const fail = (reason, message = reason) => Object.assign(new Error(message), { reason })
const passing = (error) => Object.assign(error, { again: true }) // worth another try
const secret = () => randomBytes(32).toString('base64url')
const json = (text) => {
  try { return JSON.parse(text) ?? {} } catch { return {} }
}

// Only the status and Google's short reason go into the message: never a token or a code.
function failure({ status, text }) {
  const { error } = json(text)
  const why = typeof error === 'string' ? error : (error?.errors?.[0]?.reason ?? '')
  if (why === 'storageQuotaExceeded') return fail('full')
  const again = status >= 500 || status === 429 || why === 'userRateLimitExceeded' || why === 'rateLimitExceeded'
  return Object.assign(fail('failed', `Google answered ${status} ${why}`), { why, again })
}

async function send(url, init, signal, time = 60_000) {
  const limit = AbortSignal.timeout(time)
  try {
    const response = await fetch(url, { ...init, redirect: 'manual', signal: signal ? AbortSignal.any([signal, limit]) : limit })
    return { status: response.status, headers: response.headers, text: await response.text() }
  } catch {
    throw signal?.aborted ? fail('cancelled') : passing(fail('offline'))
  }
}

const post = (body, headers) => ({ method: 'POST', headers: { 'content-type': 'application/json; charset=UTF-8', ...headers }, body: JSON.stringify(body) })

async function read(file, from, length) {
  const bytes = Buffer.allocUnsafe(length)
  for (let done = 0; done < length; ) {
    const { bytesRead } = await file.read(bytes, done, length - done, from + done)
    if (!bytesRead) throw new Error('the video got shorter during the upload')
    done += bytesRead
  }
  return bytes
}

// Every error that leaves the module has a reason.
const told = (run) => (...args) => run(...args).catch((error) => { throw error.reason ? error : fail(error.code === 'ENOENT' ? 'missing' : 'failed', error.message) })

// What the browser shows after Google's page.
const ANSWERS = {
  yes: ['You are signed in.', 'You can close this tab and go back to Dulo.'],
  pending: ['You are signed in.', 'Dulo will finish setting up its folder automatically. You can close this tab and go back to Dulo.'],
  retry: ['One more step at Google.', 'Dulo has opened another tab. Finish signing in there.'],
  'no-drive': ['Google Drive access is needed.', 'Sign in again in Dulo and allow access to Google Drive.'],
  no: ['Dulo could not connect.', 'Close this tab and try again in Dulo.']
}
const answerPage = ([title, text]) => [
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Dulo</title>',
  '<style>:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:#000;color:#fff;',
  'font:17px/1.55 system-ui,-apple-system,sans-serif;text-align:center}main{max-width:420px}h1{margin:0 0 10px;font-size:24px;font-weight:600;',
  'line-height:1.3}p{margin:0;color:rgba(255,255,255,.78)}</style>',
  `<main><h1>${title}</h1><p>${text}</p></main></html>`
].join('')

async function pictureOf(value, request = fetch) {
  const url = URL.parse(value ?? '')
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password ||
    !/^lh\d+\.googleusercontent\.com$/.test(url.hostname)) return ''
  const response = await request(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(4000) })
  const type = response.headers.get('content-type')?.split(';')[0].trim()
  if (!response.ok || !PHOTO_TYPES.has(type) || Number(response.headers.get('content-length')) > PHOTO_LIMIT) {
    await response.body?.cancel()
    return ''
  }
  const chunks = []
  let size = 0
  if (!response.body) return ''
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > PHOTO_LIMIT) return ''
    chunks.push(chunk)
  }
  return size ? `data:${type};base64,${Buffer.concat(chunks, size).toString('base64')}` : ''
}

function roomLeft({ limit, usage } = {}) {
  if (!/^\d+$/.test(limit) || !/^\d+$/.test(usage)) return
  const left = BigInt(limit) - BigInt(usage)
  if (left <= BigInt(Number.MAX_SAFE_INTEGER)) return left > 0n ? Number(left) : 0
}

export function createDrive({ client, keep, browse, ...options }) {
  const { auth, token, revoke, base, pause, longest, giveUp, signInTime } = { ...GOOGLE, ...TIMES, ...options }
  const adaptive = options.partSize === undefined
  const files = `${base}/drive/v3/files`
  const one = (id) => `${files}/${encodeURIComponent(id)}`
  let access // { token, until }
  let renewing
  let signingIn // the sign-in that waits for the browser
  let folderId
  let findingFolder
  let pendingFolder
  let account = {}
  let readingAccount
  let session = new AbortController()

  async function tokens(fields, signal) {
    const answer = await send(token, { method: 'POST', body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, ...fields }) }, signal)
    const data = json(answer.text)
    if (answer.status !== 200 || !data.access_token) throw failure(answer)
    return data
  }

  // A minute early, so that it does not end on the way.
  const remember = (data) => (access = { token: data.access_token, until: Date.now() + (data.expires_in - 60) * 1000 })

  async function renew() {
    const refresh = keep.load()
    if (!refresh) throw fail('signed-out')
    try {
      const data = await tokens({ grant_type: 'refresh_token', refresh_token: refresh })
      if (keep.load() !== refresh) throw fail('signed-out') // disconnected meanwhile
      return remember(data).token
    } catch (error) {
      if (error.why !== 'invalid_grant') throw error
      if (keep.load() === refresh) {
        resetAccount()
        await keep.save(undefined)
      }
      throw fail('signed-out')
    }
  }

  function accessToken() {
    if (access && Date.now() < access.until) return access.token
    if (!renewing) {
      const work = renew().finally(() => {
        if (renewing === work) renewing = undefined
      })
      renewing = work
    }
    return renewing
  }

  async function call(url, { accept = [], signal, time, ...init } = {}) {
    for (let second = false; ; second = true) {
      const used = await accessToken()
      const answer = await send(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${used}` } }, signal, time)
      if (answer.status === 401 && !second) {
        if (access?.token === used) access = undefined
        continue
      }
      if (answer.status < 300 || accept.includes(answer.status)) return answer
      throw failure(answer)
    }
  }

  // Longer and longer waits with some randomness, until too long has passed without progress.
  function patience(signal) {
    let spent = 0
    let tries = 0
    return {
      reset: () => (spent = tries = 0),
      async wait(error) {
        if (!error.again || spent >= giveUp) throw error
        const time = Math.min(pause * 2 ** tries++, longest) * (1 + Math.random() / 4)
        spent += time
        await sleep(time, undefined, { signal }).catch(() => { throw fail('cancelled') })
      }
    }
  }

  async function patiently(run, signal) {
    for (const patient = patience(signal); ; ) {
      try { return await run() } catch (error) { await patient.wait(error) }
    }
  }

  async function search(q, fields, signal) {
    const found = []
    let page
    do {
      const query = new URLSearchParams({ q, fields: `nextPageToken,files(${fields})`, pageSize: '100', ...(page && { pageToken: page }) })
      const data = json((await call(`${files}?${query}`, { signal })).text)
      found.push(...data.files)
      page = data.nextPageToken
    } while (page)
    return found
  }

  async function reserve(signal) {
    const result = await call(`${files}/generateIds?count=1&space=drive&type=files`, { signal })
    return json(result.text).ids[0]
  }

  async function makeFolder(signal, retrying = false) {
    const saved = pendingFolder ?? keep.loadFolder?.()
    const byId = (id) => call(`${one(id)}?fields=${FOLDER_FIELDS}`, { accept: [404], signal })
    const suitable = (file) => file.name === 'Dulo' && file.mimeType === FOLDER && file.shared === false && !file.trashed
    const rememberFolder = (id, pending = false) => {
      if (signal.aborted) throw fail('cancelled')
      keep.saveFolder?.({ id, pending })
      pendingFolder = pending ? { id, pending } : undefined
      return id
    }
    if (saved && !saved.pending) {
      const answer = await byId(saved.id)
      if (suitable(json(answer.text))) return saved.id
    }
    if (!saved?.pending) {
      const found = await search(`name = 'Dulo' and mimeType = '${FOLDER}' and trashed = false`, 'id,shared', signal)
      // Videos inherit the folder's permissions before the user chooses to share them.
      const privateFolder = found.find((f) => f.shared === false)
      if (privateFolder) return rememberFolder(privateFolder.id)
    }
    // Reuse the ID if Google created the folder but its answer never arrived.
    const id = saved?.pending ? saved.id : rememberFolder(await reserve(signal), true)
    const answer = await call(`${files}?fields=id`, { ...post({ id, name: 'Dulo', mimeType: FOLDER }), accept: [409], signal })
    if (answer.status === 409) {
      const existing = await byId(id)
      if (existing.status === 404) throw passing(fail('failed', 'The new Drive folder is not visible yet'))
      if (!suitable(json(existing.text))) {
        pendingFolder = undefined
        keep.saveFolder?.(undefined)
        if (!retrying) return makeFolder(signal, true)
        throw passing(fail('failed', 'The Drive folder is no longer private'))
      }
    } else if (json(answer.text).id !== id) throw passing(fail('failed', 'Google did not confirm the folder'))
    return rememberFolder(id)
  }

  function folder() {
    if (folderId) return Promise.resolve(folderId)
    if (!findingFolder) {
      const live = session.signal
      const timeout = AbortSignal.timeout(5000)
      const signal = AbortSignal.any([live, timeout])
      const work = makeFolder(signal).then((id) => {
        if (signal.aborted) throw fail('cancelled')
        return (folderId = id)
      }).catch((error) => {
        throw timeout.aborted && !live.aborted ? passing(fail('offline')) : error
      }).finally(() => {
        if (findingFolder === work) findingFolder = undefined
      })
      findingFolder = work
    }
    return findingFolder
  }

  function resetAccount() {
    session.abort()
    session = new AbortController()
    access = renewing = folderId = pendingFolder = findingFolder = readingAccount = undefined
    account = {}
  }

  async function signIn(query, verifier, redirect, signal, consent) {
    const code = query.get('code')
    const refused = query.get('error')
    if (refused === 'access_denied') throw fail('denied')
    if (!code) throw fail('failed', `Google refused the sign-in: ${refused}`)
    const data = await tokens({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect }, signal)
    if (!data.scope?.split(' ').includes(SCOPE)) throw fail('no-drive')
    if (signal.aborted) throw fail('cancelled')
    if (!data.refresh_token) {
      if (!consent) return 'retry'
      throw fail('failed', 'Google sent no refresh token')
    }
    await keep.save(data.refresh_token, signal)
    resetAccount()
    remember(data)
  }

  function connect() {
    if (!client) return Promise.reject(fail('no-client'))
    if (!signingIn) {
      const attempt = (signingIn = { stop: new AbortController() })
      attempt.done = connectOnce(attempt).finally(() => {
        if (signingIn === attempt) signingIn = undefined
      })
    }
    return signingIn.done
  }

  async function connectOnce(attempt) {
    if (keep.load()) {
      await folder().catch(() => {})
      if (attempt.stop.signal.aborted) throw fail('cancelled')
      if (keep.load()) return
    }
    if (await ask(attempt, false) === 'retry') await ask(attempt, true)
  }

  function cancel() {
    signingIn?.stop.abort('cancelled')
    signingIn = undefined
  }

  async function ask(attempt, consent) {
    const { signal } = attempt.stop
    const state = secret()
    const verifier = secret()
    const server = createServer()
    const timer = setTimeout(() => attempt.stop.abort('late'), signInTime)
    let stop
    try {
      await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
      const redirect = `http://127.0.0.1:${server.address().port}`
      const url = new URL(auth)
      const code_challenge = createHash('sha256').update(verifier).digest('base64url')
      const prompt = consent ? 'select_account consent' : 'select_account'
      url.search = new URLSearchParams({
        client_id: client.id, redirect_uri: redirect, response_type: 'code', scope: SCOPE,
        code_challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt
      })
      return await new Promise((resolve, reject) => {
        stop = () => reject(fail(signal.reason))
        if (signal.aborted) return stop()
        signal.addEventListener('abort', stop, { once: true })
        let answered = false
        server.on('request', async (request, response) => {
          const reply = (status, answer) => response.writeHead(status, {
            'content-type': 'text/html; charset=utf-8',
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
            'cache-control': 'no-store',
            connection: 'close'
          }).end(answerPage(answer))
          const [path, search] = request.url.split('?')
          const query = new URLSearchParams(search)
          if (answered || path !== '/' || request.method !== 'GET' || query.get('state') !== state) return reply(400, ANSWERS.no)
          answered = true
          clearTimeout(timer)
          let outcome
          let problem
          try {
            outcome = await signIn(query, verifier, redirect, signal, consent)
            if (outcome !== 'retry') {
              signal.removeEventListener('abort', stop) // the sign-in is kept already
              // At this point the grant is kept even if finishing the folder takes another try.
              outcome = await folder().then(() => 'yes', () => 'pending')
              if (!keep.load()) throw fail(signal.aborted ? 'cancelled' : 'failed', 'Google ended the sign-in during folder setup')
            }
          } catch (error) {
            problem = error
          }
          const done = () => (problem ? reject(problem) : resolve(outcome))
          if (response.destroyed || response.closed) return done()
          response.once('close', done)
          reply(200, problem ? (ANSWERS[problem.reason] ?? ANSWERS.no) : ANSWERS[outcome])
        })
        Promise.resolve().then(() => browse(url.href)).catch(() => {
          reject(Object.assign(fail('failed', 'the browser did not open'), { why: 'browser' }))
        })
      })
    } finally {
      if (stop) signal.removeEventListener('abort', stop)
      clearTimeout(timer)
      server.close()
      server.closeAllConnections()
    }
  }

  /** Account details stay in memory and are shown when they arrive. */
  function about() {
    if (!keep.load()) return Promise.resolve()
    if (!readingAccount) {
      const { signal } = session
      const work = (async () => {
        const fields = 'user(displayName,emailAddress,photoLink),storageQuota(limit,usage)'
        const response = await call(`${base}/drive/v3/about?fields=${fields}`, { signal, time: 5000 })
        const { user, storageQuota } = json(response.text)
        const picture = await pictureOf(user?.photoLink, options.fetchPicture).catch(() => '')
        if (!signal.aborted) {
          account = { who: user?.emailAddress ?? '', name: user?.displayName ?? '', picture, room: roomLeft(storageQuota) }
        }
      })().finally(() => {
        if (readingAccount === work) readingAccount = undefined
      })
      readingAccount = work
    }
    return readingAccount
  }

  async function disconnect() {
    cancel()
    const refresh = keep.load()
    resetAccount()
    await keep.save(undefined)
    if (!refresh) return true
    const { status } = await send(revoke, { method: 'POST', body: new URLSearchParams({ token: refresh }) }, undefined, 10_000).catch(() => ({}))
    return status === 200 || status === 400 // 400: Google does not know it any more
  }

  async function upload(path, { id, name, until, onProgress = () => {}, signal }) {
    const file = await open(path, 'r')
    let made = false
    try {
      const { size } = await file.stat()
      let reusedFolder = folderId !== undefined
      let chunkSize = adaptive ? 512 * 1024 : options.partSize
      const patient = patience(signal)
      let session
      let offset // where the next part starts; undefined: ask Google first
      let have // bytes Google has confirmed
      let lost = 0
      for (;;) {
        try {
          if (!session) {
            const parent = await folder()
            if (signal?.aborted) throw fail('cancelled')
            const about = { id, name, mimeType: 'video/mp4', parents: [parent], appProperties: { dulo: '1', until: String(until) } }
            const declared = { 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(size) }
            const started = await call(`${base}/upload/drive/v3/files?uploadType=resumable`, { ...post(about, declared), accept: reusedFolder ? [404, 409] : [409], signal })
            if (started.status === 404) {
              if (folderId === parent) folderId = undefined
              reusedFolder = false
              continue
            }
            made = true
            if (started.status === 409) break // this ID is already a whole file: an earlier try got through
            session = started.headers.get('location')
            offset = have = 0
          }
          let body
          let range // none for an empty file
          if (offset === undefined) range = `bytes */${size}`
          else if (size) {
            body = await read(file, offset, Math.min(chunkSize, size - offset))
            range = `bytes ${offset}-${offset + body.length - 1}/${size}`
          }
          const answer = await call(session, { method: 'PUT', headers: range && { 'content-range': range }, body, accept: [308, 404, 410], signal, time: 600_000 })
          if (answer.status === 404 || answer.status === 410) {
            if (++lost > 5) throw failure(answer)
            session = undefined
          } else if (answer.status === 308) {
            const next = Number(answer.headers.get('range')?.split('-')[1] ?? -1) + 1
            if (next > have) {
              patient.reset()
              if (adaptive) chunkSize = Math.min(chunkSize * 2, MAX_CHUNK)
            } else if (offset !== undefined) await patient.wait(passing(fail('failed', 'Google kept none of a part')))
            have = offset = next
            onProgress(next / size)
          } else break
        } catch (error) {
          await patient.wait(error)
          offset = undefined
        }
      }
      if (signal?.aborted) throw fail('cancelled')
      onProgress(1)
    } catch (error) {
      if (!signal?.aborted) throw error
      // One try only, so that cancelling does not hang without a connection. sweep() gets leftovers when due.
      if (made) await call(one(id), { method: 'DELETE', accept: [404] }).catch(() => {})
      throw fail('cancelled')
    } finally {
      await file.close()
    }
  }

  // The end time goes first: should this break off in between, the file is private and has one.
  async function publish(id, until, signal) {
    const times = { until: String(until ?? 'never') } // the page can read `properties`, only Dulo `appProperties`
    try {
      await patiently(() => call(one(id), { ...post({ appProperties: times, properties: times }), method: 'PATCH', signal }), signal)
      await patiently(() => call(`${one(id)}/permissions`, { ...post({ type: 'anyone', role: 'reader' }), signal }), signal)
    } catch (error) {
      throw error.why === 'notFound' ? fail('closed') : error
    }
  }

  async function rename(id, name) {
    const { signal } = session
    try {
      await patiently(() => call(one(id), { ...post({ name }), method: 'PATCH', signal }), signal)
    } catch (error) {
      throw error.why === 'notFound' ? fail('closed') : error
    }
  }

  // 'never' and anything else that is not a number never passes.
  const over = (appProperties) => Number(appProperties?.until || NaN) <= Date.now()

  async function list() {
    const found = await patiently(() => search(OURS, 'id,name,size,createdTime,shared,appProperties'))
    return found
      .filter(({ shared, appProperties }) => shared && !over(appProperties))
      .map(({ id, name, size, createdTime, appProperties }) => ({ id, name, size: Number(size), until: Number(appProperties?.until) || undefined, made: Date.parse(createdTime) }))
      .sort((a, b) => b.made - a.made)
  }

  async function remove(id) {
    await patiently(() => call(one(id), { method: 'DELETE', accept: [404] }))
  }

  /** Deletes what is over. `spare(id)` is true for a video whose time was changed since: what Google said about it is old. */
  async function sweep(spare = () => false) {
    const found = await patiently(() => search(OURS, 'id,appProperties'))
    let count = 0
    for (const { id, appProperties } of found) {
      // Checked again here, because deleting cannot be undone.
      if (appProperties?.dulo !== '1' || !over(appProperties) || spare(id)) continue
      try {
        await remove(id)
        count++
      } catch (error) {
        if (error.reason !== 'failed') throw error
        console.error('Could not delete an expired video:', error.message) // the others still go
      }
    }
    return count
  }

  return {
    get connected() {
      return Boolean(keep.load())
    },
    get account() {
      return keep.load() ? account : {}
    },
    get who() {
      return this.account.who ?? ''
    },
    connect: told(connect),
    cancel,
    about: told(about),
    disconnect: told(disconnect),
    reserve: told(() => patiently(() => reserve())),
    upload: told(upload),
    publish: told(publish),
    rename: told(rename),
    list: told(list),
    remove: told(remove),
    sweep: told(sweep)
  }
}
