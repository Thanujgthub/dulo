import assert from 'node:assert/strict'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createS3, normalizeS3Config, presignGet } from '../src/s3.js'

const PART = 256 * 1024
const CONFIG = { endpoint: 'https://storage.example', bucket: 'dulo-test', accessKeyId: 'test-id', secretAccessKey: 'test-secret', region: 'eu-west-1' }
const hash = (body) => createHash('sha256').update(body).digest('hex')
const mac = (key, value) => createHmac('sha256', key).update(value).digest()
const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  .replaceAll("'", '&apos;').replaceAll('!', '&#33;').replaceAll('★', '&#x2605;')

// Encode UTF-8 bytes independently of the client's URI encoder.
function escapeBytes(value) {
  return Array.from(Buffer.from(value), (byte) => {
    const c = String.fromCharCode(byte)
    return /[A-Za-z0-9._~-]/.test(c) ? c : '%' + byte.toString(16).toUpperCase().padStart(2, '0')
  }).join('')
}

// Derive the entire expected signature from what arrived on the wire and the server's own credentials.
function verify({ headers, method }, url, body, config) {
  assert.equal(headers.host, new URL(config.endpoint).host)
  const query = new URLSearchParams(url.search)
  const presigned = query.has('X-Amz-Signature')
  const signature = query.get('X-Amz-Signature')
  query.delete('X-Amz-Signature')
  const date = presigned ? query.get('X-Amz-Date') : headers['x-amz-date']
  assert.match(date, /^\d{8}T\d{6}Z$/)
  const day = date.slice(0, 8)
  const scope = `${day}/${config.region}/s3/aws4_request`
  const credential = config.accessKeyId + '/' + scope
  const payload = presigned ? 'UNSIGNED-PAYLOAD' : hash(body)
  const names = presigned ? ['host'] : ['content-md5', 'content-type', 'host', 'x-amz-content-sha256', 'x-amz-copy-source', 'x-amz-date'].filter((name) => name in headers)
  const signed = names.join(';')
  const path = url.pathname.split('/').map((s) => escapeBytes(decodeURIComponent(s))).join('/')
  assert.equal(url.pathname, path)
  const args = [...query].map(([k, v]) => escapeBytes(k) + '=' + escapeBytes(v)).sort().join('&')
  const fields = names.map((key) => key + ':' + headers[key].trim()).join('\n')
  const request = `${method}\n${path}\n${args}\n${fields}\n\n${signed}\n${payload}`
  const daily = mac('AWS4' + config.secretAccessKey, day)
  const regional = mac(daily, config.region)
  const key = mac(mac(regional, 's3'), 'aws4_request')
  const expected = mac(key, `AWS4-HMAC-SHA256\n${date}\n${scope}\n${hash(request)}`).toString('hex')
  const timestamp = Date.parse(date.replace(/^(....)(..)(..)T(..)(..)(..)Z$/, '$1-$2-$3T$4:$5:$6Z'))
  if (presigned) {
    assert.equal(method, 'GET')
    assert.equal(query.size, 5)
    assert.equal(query.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256')
    assert.equal(query.get('X-Amz-Credential'), credential)
    assert.equal(query.get('X-Amz-SignedHeaders'), 'host')
    assert.equal(signature, expected)
    const seconds = Number(query.get('X-Amz-Expires'))
    assert.ok(Number.isInteger(seconds) && seconds >= 1 && seconds <= 604800)
    return timestamp + seconds * 1000 > Date.now()
  }
  assert.ok(Math.abs(timestamp - Date.now()) < 60_000)
  assert.equal(headers['x-amz-content-sha256'], payload)
  assert.equal(headers.authorization, `AWS4-HMAC-SHA256 Credential=${credential}, SignedHeaders=${signed}, Signature=${expected}`)
  return true
}

async function setup(t, options) {
  const objects = new Map()
  const uploads = new Map()
  const seen = []
  const wrong = []
  const config = { ...CONFIG }
  const fake = { objects, uploads, seen, config }
  const server = createServer(async (req, res) => {
    const reply = (status, data = '') => res.writeHead(status).end(data)
    try {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = Buffer.concat(chunks)
      const url = new URL(req.url, config.endpoint)
      if (!verify(req, url, body, config)) return reply(403, '<Error><Code>ExpiredRequest</Code></Error>')
      const [, bucket, ...segments] = url.pathname.split('/')
      assert.equal(bucket, config.bucket)
      const id = decodeURIComponent(segments.join('/'))
      const query = Object.fromEntries(url.searchParams)
      const { headers, method } = req
      const call = { method, id, query }
      seen.push(call)
      const status = fake.fail?.(call)
      if (status === 'hang') return
      if (status) return reply(status)
      if (!id && method === 'GET') {
        assert.equal(query['list-type'], '2')
        if (query['max-keys']) {
          assert.deepEqual(query, { 'list-type': '2', 'max-keys': '1' })
          return reply(200, '<ListBucketResult/>')
        }
        assert.equal(query.prefix, 'dulo/')
        const keys = [...objects.keys()].filter((name) => name.startsWith(query.prefix))
        const token = query['continuation-token']
        const start = token ? Number(token.split(':')[0]) : 0
        if (token) assert.equal(token, start + ':+/=& !')
        const contents = keys.slice(start, start + 2).map((name) =>
          `<Contents>\n<Key>${xml(name)}</Key>\n<Size>${objects.get(name).length}</Size>\n</Contents>`).join('')
        const next = keys.length > start + 2 ? `<NextContinuationToken>${start + 2}:+/=&amp; !</NextContinuationToken>` : ''
        return reply(200, `<ListBucketResult>${contents}${next}</ListBucketResult>`)
      }
      assert.ok(id)
      if (method === 'GET') {
        assert.ok(query['X-Amz-Signature'])
        return objects.has(id) ? reply(200, objects.get(id)) : reply(404)
      }
      if (method === 'POST' && 'uploads' in query) {
        assert.deepEqual(query, { uploads: '' })
        assert.equal(headers['content-type'], 'video/mp4')
        const uploadId = 'upload+/=& !'
        uploads.set(uploadId, { id, parts: [] })
        return reply(200, `<InitiateMultipartUploadResult><UploadId>${xml(uploadId)}</UploadId></InitiateMultipartUploadResult>`)
      }
      if (query.uploadId) {
        const upload = uploads.get(query.uploadId)
        assert.equal(upload?.id, id)
        const { parts } = upload
        if (method === 'DELETE') {
          uploads.delete(query.uploadId)
          return reply(204)
        }
        if (method === 'PUT') {
          assert.equal(query.partNumber, String(parts.length + 1))
          const etag = hash(body)
          parts.push(body)
          res.setHeader('etag', parts.length % 2 ? etag : '"' + etag + '"')
          return reply(200)
        }
        assert.equal(method, 'POST')
        assert.equal(headers['content-type'], 'application/xml')
        const expected = parts.map((part, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>"${hash(part)}"</ETag></Part>`).join('')
        assert.equal(body.toString(), `<CompleteMultipartUpload>${expected}</CompleteMultipartUpload>`)
        if (fake.completeError) return reply(200, '  \n<Error><Code>InvalidPart</Code></Error>')
        uploads.delete(query.uploadId)
        objects.set(id, Buffer.concat(parts))
        return reply(200, '<CompleteMultipartUploadResult/>')
      }
      assert.deepEqual(query, {})
      if (method === 'DELETE') return reply(objects.delete(id) ? 204 : 404)
      assert.equal(method, 'PUT')
      if (headers['x-amz-copy-source']) {
        const prefix = `/${config.bucket}/`
        assert.ok(headers['x-amz-copy-source'].startsWith(prefix))
        const source = decodeURIComponent(headers['x-amz-copy-source'].slice(prefix.length))
        if (!objects.has(source)) return reply(404)
        objects.set(id, objects.get(source))
        return reply(200, '<CopyObjectResult/>')
      }
      assert.equal(headers['content-type'], 'video/mp4')
      objects.set(id, body)
      return reply(200)
    } catch (error) {
      wrong.push(error)
      reply(403)
    }
  })
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
    if (wrong.length) throw wrong[0]
  })
  config.endpoint = `http://127.0.0.1:${server.address().port}`
  fake.s3 = createS3(config, { partSize: PART, pause: 1, longest: 5, giveUp: 40, ...options })
  return fake
}

async function video(t, size) {
  const dir = await mkdtemp(join(tmpdir(), 'dulo-s3-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'video.mp4')
  const bytes = randomBytes(size)
  await writeFile(file, bytes)
  return { file, bytes }
}

test('normalize account IDs, whitespace, region and public base paths', () => {
  const account = 'ABCDEF01'.repeat(4)
  const raw = { endpoint: ' ' + account + ' ', bucket: ' dulo-test ', accessKeyId: ' test-id ', secretAccessKey: ' test-secret ', region: ' ', publicUrl: ' https://cdn.example/v/// ' }
  assert.deepEqual(normalizeS3Config(raw), {
    ...CONFIG, endpoint: `https://${account.toLowerCase()}.r2.cloudflarestorage.com`, region: 'auto', publicUrl: 'https://cdn.example/v'
  })
  assert.deepEqual(normalizeS3Config({ ...CONFIG, endpoint: ' https://storage.example/// ' }), { ...CONFIG, publicUrl: '' })
  assert.equal(normalizeS3Config({ ...CONFIG, endpoint: 'http://localhost:9000/' }).endpoint, 'http://localhost:9000')
})

test('reject invalid configuration and unsafe object paths', () => {
  const bad = {
    endpoint: ['', 'broken', 'http://example.org', 'ftp://localhost', 'https://me:pw@example.org', 'https://example.org/v', 'https://example.org?x', 'https://example.org/#x'],
    publicUrl: ['http://example.org', 'https://me@example.org', 'https://cdn.example/v?token', 'https://cdn.example/#a', 'no'],
    bucket: ['', 'bad/name', 'with space', '-bad', 'x'.repeat(64)], accessKeyId: [' ', 1], secretAccessKey: [' ', null]
  }
  for (const [key, values] of Object.entries(bad)) {
    for (const value of values) assert.throws(() => normalizeS3Config({ ...CONFIG, [key]: value }), { reason: 'invalid' })
  }
  assert.throws(() => normalizeS3Config(null), { reason: 'invalid' })
  for (const id of ['', undefined, 1, 'dulo/../other']) assert.throws(() => presignGet(CONFIG, id), { reason: 'invalid' })
})

test('the server verifies presigned GETs including reserved bytes, scope, port, clamping and expiry', async (t) => {
  const { config, objects, s3 } = await setup(t)
  const id = "dulo/a b/!★'()*+%?#.mp4"
  objects.set(id, Buffer.from('video'))
  const now = Date.now()
  for (const [expiresIn, expected] of [[undefined, 3600], [609999, 604800], [36.9, 36], [-5, 1]]) {
    const url = new URL(presignGet(config, id, { expiresIn, now: now + 1000 }))
    assert.equal(url.searchParams.get('X-Amz-Expires'), String(expected))
    const result = await fetch(url)
    assert.equal(result.status, 200)
    assert.equal(await result.text(), 'video')
  }
  assert.equal(new URL(s3.url(id, now + 1001, now)).searchParams.get('X-Amz-Expires'), '2')
  const expired = await fetch(presignGet(config, id, { expiresIn: 10, now: now - 60_000 }))
  assert.equal(expired.status, 403)
  assert.match(await expired.text(), /ExpiredRequest/)
})

test('never requires a public URL and leaves the bucket out of it', () => {
  const s3 = createS3(CONFIG)
  assert.equal(s3.canNever, false)
  assert.throws(() => s3.url('dulo/movie', 0), { reason: 'no-never' })
  const cdn = createS3({ ...CONFIG, publicUrl: 'https://cdn.example/videos/' })
  assert.equal(cdn.canNever, true)
  assert.equal(cdn.url("dulo/! '()*.mp4"), 'https://cdn.example/videos/dulo/%21%20%27%28%29%2A.mp4')
})

test('check probes one key and changes nothing in the bucket', async (t) => {
  const fake = await setup(t)
  await fake.s3.check()
  assert.deepEqual(fake.seen.map(({ method }) => method), ['GET'])
})

test('single PUTs preserve empty, small and exactly one part files, and DELETE accepts 404', async (t) => {
  const { s3, seen, objects } = await setup(t)
  const id = await s3.reserve({ name: 'Übung ★ مرحبا #1/2\\3\n.mp4', made: 123, until: 999 })
  assert.equal(id, 'dulo/123-999-Übung ★ مرحبا #1_2_3_.mp4')
  assert.equal(await s3.reserve({ made: 5 }), 'dulo/5-0-Video.mp4')
  for (const size of [0, 40, PART]) {
    const { file, bytes } = await video(t, size)
    const progress = []
    await s3.upload(file, { id, onProgress: (part) => progress.push(part) })
    assert.deepEqual(progress, [1])
    assert.ok(objects.get(id).equals(bytes))
  }
  await assert.rejects(s3.upload('none.mp4', { id }), { reason: 'missing' })
  await s3.remove(id)
  await s3.remove(id)
  assert.equal(objects.size, 0)
  assert.deepEqual(seen.map((call) => call.method), ['PUT', 'PUT', 'PUT', 'DELETE', 'DELETE'])
  for (const key of [null, undefined, '', 'dulo/1-1-a/../../other']) await assert.rejects(s3.remove(key), { reason: 'invalid' })
})

test('multipart retries only the failed part, then completes with each ETag and all bytes in order', async (t) => {
  const fake = await setup(t)
  const { file, bytes } = await video(t, 2 * PART + 35)
  const id = await fake.s3.reserve()
  let retries = 0
  fake.fail = ({ query }) => query.partNumber === '2' && retries++ === 0 ? 503 : undefined
  const progress = []
  await fake.s3.upload(file, { id, onProgress: (part) => progress.push(part) })
  assert.deepEqual(fake.seen.map(({ query }) => query.partNumber).filter(Boolean), ['1', '2', '2', '3'])
  assert.ok(fake.objects.get(id).equals(bytes))
  assert.deepEqual(progress, [PART / bytes.length, 2 * PART / bytes.length, 1, 1])
  assert.equal(fake.uploads.size, 0)
})

test('cancellation drops the multipart session and deletes the key without retrying further parts', async (t) => {
  const { s3, uploads, objects, seen } = await setup(t)
  const { file } = await video(t, PART + 1)
  const stop = new AbortController()
  const id = await s3.reserve()
  await assert.rejects(s3.upload(file, { id, signal: stop.signal, onProgress: () => stop.abort() }), { reason: 'cancelled' })
  assert.deepEqual(seen.map(({ method }) => method), ['POST', 'PUT', 'DELETE', 'DELETE'])
  assert.ok(seen[2].query.uploadId)
  assert.deepEqual(seen[3].query, {})
  assert.equal(uploads.size, 0)
  assert.equal(objects.size, 0)
})

test('single PUT cancellation cleans up both before sending and after the server stores the bytes', async (t) => {
  const { s3, objects, seen } = await setup(t)
  const { file } = await video(t, 6)
  const id = await s3.reserve()
  await assert.rejects(s3.upload(file, { id, signal: AbortSignal.abort() }), { reason: 'cancelled' })
  const stop = new AbortController()
  await assert.rejects(s3.upload(file, { id, signal: stop.signal, onProgress: () => stop.abort() }), { reason: 'cancelled' })
  assert.deepEqual(seen.map(({ method }) => method), ['DELETE', 'PUT', 'DELETE'])
  assert.equal(objects.size, 0)
})

test('cancellation interrupts a retry wait and cleanup does not inherit the aborted signal', { timeout: 5000 }, async (t) => {
  const fake = await setup(t, { pause: 10_000, longest: 10_000, giveUp: 20_000 })
  const { file } = await video(t, 50)
  const stop = new AbortController()
  fake.fail = ({ method }) => {
    if (method === 'PUT') {
      setTimeout(() => stop.abort(), 25)
      return 503
    }
  }
  await assert.rejects(fake.s3.upload(file, { id: await fake.s3.reserve(), signal: stop.signal }), { reason: 'cancelled' })
  assert.deepEqual(fake.seen.map(({ method }) => method), ['PUT', 'DELETE'])
})

test('a request timeout is distinct from caller cancellation', async (t) => {
  const fake = await setup(t, { requestTimeout: 60, giveUp: 0 })
  fake.fail = () => 'hang'
  await assert.rejects(fake.s3.check(new AbortController().signal), { reason: 'offline', again: true })
  await assert.rejects(fake.s3.check(AbortSignal.abort()), { reason: 'cancelled' })
})

test('HTTP 200 with an XML error is a failed completion and uncommitted parts are released', async (t) => {
  const fake = await setup(t)
  fake.completeError = true
  const { file } = await video(t, PART + 1)
  await assert.rejects(fake.s3.upload(file, { id: await fake.s3.reserve() }), { reason: 'failed' })
  assert.equal(fake.objects.size, 0)
  assert.equal(fake.uploads.size, 0)
})

test('list decodes paginated XML once, filters and sorts, and sweep only removes expired Dulo keys', async (t) => {
  const { s3, objects, seen } = await setup(t)
  const until = Date.now() + 86_400_000
  const name = `&amp; <>"'!★.mp4`
  const active = `dulo/50-${until}-${name}`
  const keep = ['dulo/3-0-forever.mp4', 'other/5-1-private.mp4', 'dulo/unrelated', active, 'dulo/8-1-x/../../other']
  for (const key of [...keep, 'dulo/100-1-old.mp4', 'dulo/200-2-older.mp4']) objects.set(key, Buffer.alloc(17))
  assert.deepEqual(await s3.list(), [
    { id: active, name, made: 50, until, size: 17 },
    { id: keep[0], name: 'forever.mp4', made: 3, until: undefined, size: 17 }
  ])
  assert.equal(seen.length, 3)
  assert.equal(await s3.sweep(), 2)
  assert.deepEqual([...objects.keys()], keep)
  assert.equal(await s3.sweep(), 0)
})

test('sweep continues past individual failures', async (t) => {
  const fake = await setup(t, { giveUp: 0 })
  fake.objects.set('dulo/1-2-first', Buffer.alloc(1))
  fake.objects.set('dulo/3-4-second', Buffer.alloc(1))
  fake.fail = ({ id }) => id.endsWith('first') ? 500 : undefined
  assert.equal(await fake.s3.sweep(), 1)
  assert.deepEqual([...fake.objects.keys()], ['dulo/1-2-first'])
  fake.fail = undefined
  assert.equal(await fake.s3.sweep((id) => id.endsWith('first')), 0, 'one that is being moved is spared')
  assert.deepEqual([...fake.objects.keys()], ['dulo/1-2-first'])
})

test('maps refused, missing, transient, redirect and offline responses', async (t) => {
  const fake = await setup(t, { giveUp: 0 })
  for (const [status, reason, again] of [[401, 'denied', false], [403, 'denied', false], [404, 'not-found', false], [429, 'failed', true], [503, 'failed', true], [301, 'failed', false]]) {
    fake.fail = () => status
    await assert.rejects(fake.s3.check(), { reason, again })
  }
  const offline = createS3({ ...CONFIG, endpoint: 'http://127.0.0.1:1' }, { giveUp: 0 })
  await assert.rejects(offline.list(), { reason: 'offline', again: true })
})

test('a wrong clock of this computer is not told as wrong keys', async (t) => {
  const { s3, seen } = await setup(t)
  const answer = new Response('<Error><Code>RequestTimeTooSkewed</Code><Message>The difference is too large.</Message></Error>', { status: 403 })
  t.mock.method(globalThis, 'fetch', async () => answer)
  await assert.rejects(s3.check(), { reason: 'clock', again: false })
  assert.equal(seen.length, 0)
})

test('move copies within dulo/, deletes the old key, and rejects other namespaces', async (t) => {
  const { s3, objects } = await setup(t)
  await assert.rejects(s3.move('dulo/1-2-gone.mp4', 'dulo/1-3-gone.mp4'), { reason: 'closed' })
  const from = await s3.reserve({ name: 'clip.mp4', made: 100, until: 200 })
  const to = await s3.reserve({ name: 'clip.mp4', made: 100, until: 300 })
  objects.set(from, Buffer.from('bytes'))
  await s3.move(from, to)
  assert.equal(objects.has(from), false)
  assert.deepEqual(objects.get(to), Buffer.from('bytes'))
  await s3.move(to, to)
  assert.deepEqual(objects.get(to), Buffer.from('bytes'))
  await assert.rejects(s3.move('other/a', to), { reason: 'invalid' })
  await assert.rejects(s3.move(to, 'other/b'), { reason: 'invalid' })
  await assert.rejects(s3.remove('other/a'), { reason: 'invalid' })
})
