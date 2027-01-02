// Path-style S3 requests for a user's own bucket. Keep credentials and signed URLs out of errors.
import { createHash, createHmac } from 'node:crypto'
import { open } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'

const fail = (reason, again = false) => Object.assign(new Error(reason), { reason, again })
const trim = (value = '') => {
  if (typeof value !== 'string') throw fail('invalid')
  return value.trim()
}

function base(value, endpoint = false) {
  const url = URL.parse(value)
  if (!url || !/^https?:\/\/[^/]/i.test(value) || /[?#\\\r\n\t]/.test(value) || url.username || url.password) throw fail('invalid')
  if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) throw fail('invalid')
  if (endpoint && url.pathname !== '/') throw fail('invalid')
  return url.href.replace(/\/+$/, '')
}

export function normalizeS3Config(raw) {
  let endpoint = trim(raw?.endpoint)
  if (/^[a-f0-9]{32}$/i.test(endpoint)) endpoint = `https://${endpoint.toLowerCase()}.r2.cloudflarestorage.com`
  const bucket = trim(raw?.bucket)
  const accessKeyId = trim(raw?.accessKeyId)
  const secretAccessKey = trim(raw?.secretAccessKey)
  const region = trim(raw?.region) || 'auto'
  const publicUrl = trim(raw?.publicUrl)
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,62}$/.test(bucket) || !accessKeyId || !secretAccessKey) throw fail('invalid')
  if (/[^\x21-\x7e]/.test(accessKeyId + region)) throw fail('invalid')
  return { endpoint: base(endpoint.replace(/\/+$/, ''), true), bucket, accessKeyId, secretAccessKey, region, publicUrl: publicUrl && base(publicUrl) }
}

const encodeRfc3986 = (str) => encodeURIComponent(str).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
function encodeKey(key) {
  // URL would silently resolve dot segments, potentially addressing a different object on DELETE.
  if (typeof key !== 'string' || !key || !key.isWellFormed() || /(^|\/)\.{1,2}(\/|$)/.test(key)) throw fail('invalid')
  return key.split('/').map(encodeRfc3986).join('/')
}

function canonicalQuery(params = {}) {
  return Object.entries(params)
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)])
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1))
    .map(([key, value]) => `${key}=${value}`).join('&')
}

function amzDate(ms) {
  const date = new Date(ms)
  if (!Number.isFinite(date.getTime())) throw fail('invalid')
  const long = date.toISOString().replace(/[:-]|\.\d{3}/g, '')
  return { long, short: long.slice(0, 8) }
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const hmac = (key, text) => createHmac('sha256', key).update(text).digest()
function signingKey(secret, shortDate, region, service = 's3') {
  return [shortDate, region, service, 'aws4_request'].reduce(hmac, 'AWS4' + secret)
}

const algorithm = 'AWS4-HMAC-SHA256'
const scopeFor = (config, date) => `${date.short}/${config.region}/s3/aws4_request`
function sign(config, date, method, url, query, headers, payload) {
  const names = Object.keys(headers).sort()
  const signed = names.join(';')
  const lines = names.map((name) => `${name}:${headers[name]}\n`).join('')
  const canonical = [method, url.pathname, query, lines, signed, payload].join('\n')
  const scope = scopeFor(config, date)
  const message = [algorithm, date.long, scope, sha256(canonical)].join('\n')
  const signature = hmac(signingKey(config.secretAccessKey, date.short, config.region), message).toString('hex')
  return { signature, signed, scope }
}

const bucketUrl = (config) => `${config.endpoint}/${encodeRfc3986(config.bucket)}`
export function presignGet(rawConfig, key, { expiresIn = 3600, now = Date.now() } = {}) {
  const config = normalizeS3Config(rawConfig)
  const path = encodeKey(key)
  if (!expiresIn) {
    if (!config.publicUrl) throw fail('no-never')
    return `${config.publicUrl}/${path}`
  }
  const url = new URL(`${bucketUrl(config)}/${path}`)
  const date = amzDate(now)
  const query = canonicalQuery({
    'X-Amz-Algorithm': algorithm,
    'X-Amz-Credential': `${config.accessKeyId}/${scopeFor(config, date)}`,
    'X-Amz-Date': date.long,
    'X-Amz-Expires': Math.min(604_800, Math.max(1, Math.floor(expiresIn))),
    'X-Amz-SignedHeaders': 'host'
  })
  const { signature } = sign(config, date, 'GET', url, query, { host: url.host }, 'UNSIGNED-PAYLOAD')
  return `${url}?${query}&X-Amz-Signature=${signature}`
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const encodeXml = (str) => str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const decodeXml = (str) => str.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (all, code) => {
  if (code[0] !== '#') return entities[code]
  const n = code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1))
  return n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : all
})
const texts = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))].map(([, text]) => decodeXml(text))
const field = (xml, tag) => texts(xml, tag)[0] ?? ''

async function read(file, offset, length) {
  const bytes = Buffer.allocUnsafe(length)
  for (let done = 0; done < length;) {
    const { bytesRead } = await file.read(bytes, done, length - done, offset + done)
    if (!bytesRead) throw fail('failed')
    done += bytesRead
  }
  return bytes
}

export function createS3(rawConfig, options = {}) {
  const config = normalizeS3Config(rawConfig)
  const {
    partSize = 5 * 1024 * 1024, pause = 1000, longest = 32_000, giveUp = 180_000,
    requestTimeout = 60_000, uploadTimeout = 600_000
  } = options
  if (!Number.isSafeInteger(partSize) || partSize < 1) throw fail('invalid')

  // A null key addresses the bucket. Missing object IDs must never turn into bucket operations.
  async function request(method, key, { query, headers, body, accept = [], signal, time = requestTimeout, retry = true } = {}) {
    const path = key === null ? '' : '/' + encodeKey(key)
    const params = canonicalQuery(query)
    const url = new URL(bucketUrl(config) + path + (params ? '?' + params : ''))
    const hash = sha256(body ?? '')
    async function send() {
      const date = amzDate(Date.now())
      const fields = { ...headers, host: url.host, 'x-amz-content-sha256': hash, 'x-amz-date': date.long }
      const { signature, signed, scope } = sign(config, date, method, url, params, fields, hash)
      fields.authorization = `${algorithm} Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`
      const limit = AbortSignal.timeout(time)
      try {
        const response = await fetch(url, { method, body, headers: fields, redirect: 'manual', signal: signal ? AbortSignal.any([signal, limit]) : limit })
        return { status: response.status, headers: response.headers, text: await response.text() }
      } catch {
        throw signal?.aborted ? fail('cancelled') : fail('offline', true)
      }
    }

    // Count scheduled waits only. Waking a sleeping laptop should not exhaust the retry budget.
    let spent = 0
    let delay = Math.max(1, pause)
    for (;;) {
      if (signal?.aborted) throw fail('cancelled')
      try {
        const answer = await send()
        const { status } = answer
        if (status < 300 || accept.includes(status)) return answer
        if (status === 403 && field(answer.text, 'Code') === 'RequestTimeTooSkewed') throw fail('clock')
        if (status === 401 || status === 403) throw fail('denied')
        if (status === 404) throw fail('not-found')
        throw fail('failed', status >= 500 || status === 429)
      } catch (error) {
        if (signal?.aborted) throw fail('cancelled')
        if (!retry || !error.again || spent >= giveUp) throw error
        const wait = Math.min(giveUp - spent, Math.max(1, Math.min(longest, delay) * (1 + Math.random() / 4)))
        spent += wait
        delay *= 2
        await sleep(wait, undefined, { signal }).catch(() => { throw fail('cancelled') })
      }
    }
  }

  async function check(signal) {
    await request('GET', null, { query: { 'list-type': '2', 'max-keys': '1' }, signal })
    if (signal?.aborted) throw fail('cancelled')
  }

  // The name stays as it is, so that a link can be told from the others by the name of its video.
  async function reserve({ name = 'Video.mp4', until, made = Date.now() } = {}) {
    if (typeof name !== 'string') throw fail('invalid')
    return `dulo/${made}-${until || 0}-${name.toWellFormed().replace(/[\\/\x00-\x1f\x7f]/g, '_')}`
  }

  async function upload(filePath, { id, onProgress = () => {}, signal }) {
    encodeKey(id)
    const headers = { 'content-type': 'video/mp4' }
    let uploadId
    let file
    try {
      if (signal?.aborted) throw fail('cancelled')
      file = await open(filePath, 'r')
      const { size } = await file.stat()
      const chunk = Math.max(partSize, Math.ceil(size / 9500))
      if (size <= chunk) {
        await request('PUT', id, { headers, body: await read(file, 0, size), signal, time: uploadTimeout })
      } else {
        const start = await request('POST', id, { query: { uploads: '' }, headers, signal })
        uploadId = field(start.text, 'UploadId')
        if (!uploadId) throw fail('failed')
        const parts = []
        for (let offset = 0; offset < size;) {
          if (signal?.aborted) throw fail('cancelled')
          const body = await read(file, offset, Math.min(chunk, size - offset))
          const partNumber = String(parts.length + 1)
          const part = await request('PUT', id, { query: { partNumber, uploadId }, body, signal, time: uploadTimeout })
          const etag = part.headers.get('etag')?.trim()
          if (!etag) throw fail('failed')
          const quoted = etag.startsWith('"') ? etag : `"${etag}"`
          parts.push(`<Part><PartNumber>${partNumber}</PartNumber><ETag>${encodeXml(quoted)}</ETag></Part>`)
          offset += body.length
          onProgress(offset / size)
        }
        const body = Buffer.from(`<CompleteMultipartUpload>${parts.join('')}</CompleteMultipartUpload>`)
        const result = await request('POST', id, { query: { uploadId }, headers: { 'content-type': 'application/xml' }, body, accept: [404], signal, time: uploadTimeout })
        if (result.status === 404) {
          const checkObj = await request('HEAD', id, { accept: [404], signal, time: requestTimeout })
          if (checkObj.status !== 200 || Number(checkObj.headers.get('content-length')) !== size) throw fail('failed')
        } else if (/<Error[\s/>]/.test(result.text)) throw fail('failed')
      }
      if (signal?.aborted) throw fail('cancelled')
      onProgress(1)
      if (signal?.aborted) throw fail('cancelled')
    } catch (error) {
      // One attempt without the cancelled signal. Also release uncommitted parts on permanent failures.
      const cleanup = { retry: false, time: Math.min(requestTimeout, 10_000) }
      if (uploadId) await request('DELETE', id, { ...cleanup, query: { uploadId } }).catch(() => {})
      if (signal?.aborted) {
        await request('DELETE', id, cleanup).catch(() => {})
        throw fail('cancelled')
      }
      throw error.reason ? error : fail(error.code === 'ENOENT' ? 'missing' : 'failed')
    } finally {
      await file?.close()
    }
  }

  function url(id, until, now = Date.now()) {
    const expiresIn = until ? Math.min(604_800, Math.max(1, Math.ceil((until - now) / 1000))) : 0
    return presignGet(config, id, { expiresIn, now })
  }

  async function objects() {
    const found = []
    let token
    do {
      const query = { 'list-type': '2', prefix: 'dulo/', ...(token && { 'continuation-token': token }) }
      const { text } = await request('GET', null, { query })
      for (const [block] of text.matchAll(/<Contents>[\s\S]*?<\/Contents>/g)) {
        const id = field(block, 'Key')
        const match = /^dulo\/(\d+)-(\d+)-(.+)$/.exec(id)
        if (!match || /\/\.{1,2}(\/|$)/.test(id)) continue
        const [, made, until, name] = match
        found.push({ id, name, until: Number(until) || undefined, made: Number(made), size: Number(field(block, 'Size')) })
      }
      const next = field(text, 'NextContinuationToken')
      if (next && next === token) throw fail('failed')
      token = next
    } while (token)
    return found
  }

  async function list() {
    return (await objects()).filter((item) => !item.until || item.until > Date.now()).sort((a, b) => b.made - a.made)
  }

  async function remove(id) {
    if (typeof id !== 'string' || !id.startsWith('dulo/')) throw fail('invalid')
    await request('DELETE', id, { accept: [404] })
  }

  async function move(fromId, toId) {
    if (typeof fromId !== 'string' || typeof toId !== 'string' || !fromId.startsWith('dulo/') || !toId.startsWith('dulo/')) throw fail('invalid')
    encodeKey(fromId)
    encodeKey(toId)
    if (toId === fromId) return
    const source = `/${encodeRfc3986(config.bucket)}/${encodeKey(fromId)}`
    // Somebody waits for the answer: one try, but as long as a big file needs.
    const result = await request('PUT', toId, { headers: { 'x-amz-copy-source': source }, time: uploadTimeout, retry: false }).catch((error) => {
      throw error.reason === 'not-found' ? fail('closed') : error
    })
    if (/<Error[\s/>]/.test(result.text)) throw fail('failed')
    try {
      await request('DELETE', fromId, { accept: [404] })
    } catch (error) {
      await request('DELETE', toId, { accept: [404], retry: false }).catch(() => {})
      throw error
    }
  }

  /** Deletes what is over. `spare(id)` is true for a video that is being moved. */
  async function sweep(spare = () => false) {
    let count = 0
    for (const { id, until } of await objects()) {
      if (!(until > 0 && until <= Date.now()) || spare(id)) continue
      try {
        await remove(id)
        count++
      } catch (error) {
        if (error.reason !== 'failed') throw error
      }
    }
    return count
  }

  return {
    get canNever() { return Boolean(config.publicUrl) },
    get bucket() { return config.bucket },
    check, reserve, upload, url, list, remove, move, sweep
  }
}
