// A pretend Google on 127.0.0.1, as strict as the real one. Whatever it does not accept goes into `wrong`.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

export const CLIENT = { id: 'test-id.apps.googleusercontent.com', secret: 'test-secret' }
export const SCOPE = 'https://www.googleapis.com/auth/drive.file'
export const FOLDER = 'application/vnd.google-apps.folder'
const OURS = "appProperties has { key='dulo' and value='1' }"
const DULO = `name = 'Dulo' and mimeType = '${FOLDER}' and trashed = false`
const KB256 = 256 * 1024

const random = () => randomBytes(12).toString('base64url')

export async function fakeGoogle() {
  const google = {
    wrong: [], // requests the real Google would not accept
    seen: [], // one line per request
    files: new Map(),
    sessions: new Map(),
    reserved: new Set(),
    codes: new Map(),
    refresh: new Set(),
    access: new Set(),
    consent: 'yes', // 'no', 'unticked'
    who: 'someone@example.com',
    name: 'Someone',
    photo: undefined,
    storageQuota: { limit: '15000000000', usage: '5000000000' },
    offlineGrant: 'always', // 'with-consent', 'never'
    prompts: [],
    pageStatus: 200,
    pageRequests: [],
    lifetime: 3600,
    quota: Infinity,
    pageSize: 2,
    trouble: () => {}, // (what, info) => 'drop' | { status, reason } | 'lose', or a promise that holds the request
    holdToken: undefined, // a promise that holds the answer to a sign-in
    expire: () => google.access.clear(),
    withdraw: () => (google.access.clear(), google.refresh.clear())
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, google.url)
    const { method, headers } = request
    const query = Object.fromEntries(url.searchParams)

    const reply = (status, body, more) => {
      response.writeHead(status, { ...(body && { 'content-type': 'application/json' }), ...more })
      response.end(body && JSON.stringify(body))
    }
    const error = (status, reason) => reply(status, { error: { code: status, message: reason, errors: [{ reason }] } })

    try {
      if (url.pathname === '/player') {
        google.pageRequests.push({ method, cookie: headers.cookie, authorization: headers.authorization, referer: headers.referer })
        return reply(google.pageStatus)
      }
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = Buffer.concat(chunks)
      const what =
        url.pathname === '/auth' ? 'auth'
        : url.pathname === '/token' ? 'token'
        : url.pathname === '/revoke' ? 'revoke'
        : url.pathname === '/drive/v3/about' ? 'about'
        : url.pathname === '/upload/drive/v3/files' ? (method === 'PUT' ? 'part' : 'start')
        : url.pathname === '/drive/v3/files/generateIds' ? 'ids'
        : url.pathname === '/drive/v3/files' ? (method === 'GET' ? 'list' : 'folder')
        : url.pathname.endsWith('/permissions') ? 'share'
        : method === 'GET' ? 'folder-get'
        : method === 'PATCH' ? 'patch'
        : 'delete'
      const range = headers['content-range']
      google.seen.push(range ? `${what} ${range}` : what)

      if (what === 'auth') {
        assert.equal(method, 'GET')
        const { redirect_uri, state, code_challenge, prompt, ...rest } = query
        assert.deepEqual(rest, { client_id: CLIENT.id, response_type: 'code', scope: SCOPE, code_challenge_method: 'S256', access_type: 'offline' })
        assert.match(prompt, /^select_account( consent)?$/)
        google.prompts.push(prompt)
        assert.match(redirect_uri, /^http:\/\/127\.0\.0\.1:\d+$/)
        assert.match(code_challenge, /^[\w-]{43}$/)
        assert.ok(state.length >= 32)
        const code = random()
        google.codes.set(code, { redirect_uri, code_challenge, prompt })
        const answer = google.consent === 'no' ? { error: 'access_denied', state } : { code, state }
        return reply(302, undefined, { location: `${redirect_uri}/?${new URLSearchParams(answer)}` })
      }

      if (what === 'token' || what === 'revoke') {
        assert.equal(method, 'POST')
        assert.match(headers['content-type'], /^application\/x-www-form-urlencoded/)
        assert.equal(url.search, '')
        const form = Object.fromEntries(new URLSearchParams(body.toString()))
        if (what === 'revoke') {
          assert.deepEqual(Object.keys(form), ['token'])
          google.refresh.delete(form.token)
          google.access.clear()
          return reply(200, {})
        }
        const { client_id, client_secret, grant_type, ...rest } = form
        assert.deepEqual([client_id, client_secret], [CLIENT.id, CLIENT.secret])
        const token = random()
        const answer = { access_token: token, expires_in: google.lifetime, token_type: 'Bearer', scope: google.consent === 'unticked' ? 'openid' : SCOPE }
        if (grant_type === 'authorization_code') {
          assert.deepEqual(Object.keys(rest).sort(), ['code', 'code_verifier', 'redirect_uri'])
          const granted = google.codes.get(rest.code)
          assert.ok(granted, 'unknown or used code')
          google.codes.delete(rest.code)
          assert.equal(rest.redirect_uri, granted.redirect_uri)
          assert.match(rest.code_verifier, /^[\w.~-]{43,128}$/)
          assert.equal(createHash('sha256').update(rest.code_verifier).digest('base64url'), granted.code_challenge)
          await google.holdToken
          if (google.offlineGrant === 'always' || (google.offlineGrant === 'with-consent' && granted.prompt.endsWith(' consent'))) {
            answer.refresh_token = `refresh-${random()}`
            google.refresh.add(answer.refresh_token)
          }
        } else {
          assert.equal(grant_type, 'refresh_token')
          assert.deepEqual(Object.keys(rest), ['refresh_token'])
          if (!google.refresh.has(rest.refresh_token)) return reply(400, { error: 'invalid_grant' })
        }
        google.access.add(token)
        return reply(200, answer)
      }

      if (!google.access.has(headers.authorization?.replace(/^Bearer /, ''))) return error(401, 'authError')

      const session = google.sessions.get(query.upload_id)
      const trouble = await google.trouble(what, { range, session })
      if (trouble === 'lose') google.sessions.delete(query.upload_id)
      else if (trouble === 'drop') {
        // the line breaks after part of the bytes have arrived
        if (what === 'part' && body.length) session.data = Buffer.concat([session.data, body.subarray(0, 100_000)])
        return request.socket.destroy()
      } else if (trouble && trouble !== 'lost-folder-reply') return error(trouble.status, trouble.reason ?? 'backendError')

      const json = () => {
        assert.match(headers['content-type'], /^application\/json/)
        return JSON.parse(body)
      }

      if (what === 'about') {
        assert.equal(method, 'GET')
        assert.deepEqual(query, { fields: 'user(displayName,emailAddress,photoLink),storageQuota(limit,usage)' })
        return reply(200, { user: { emailAddress: google.who, displayName: google.name, photoLink: google.photo }, storageQuota: google.storageQuota })
      }

      if (what === 'ids') {
        assert.equal(method, 'GET')
        assert.deepEqual(query, { count: '1', space: 'drive', type: 'files' })
        const id = `id-${random()}`
        google.reserved.add(id)
        return reply(200, { kind: 'drive#generatedIds', space: 'drive', ids: [id] })
      }

      if (what === 'list') {
        const { q, fields, pageSize, pageToken = '0', ...rest } = query
        assert.deepEqual(rest, {})
        assert.ok(q === OURS || q === DULO, `query ${q}`)
        const wanted = fields.match(/^nextPageToken,files\((id|id,shared|id,appProperties|id,name,size,createdTime,shared,appProperties)\)$/)?.[1].split(',')
        assert.ok(wanted, `fields ${fields}`)
        assert.ok(Number(pageSize) >= 1 && Number(pageSize) <= 1000)
        const all = [...google.files].filter(([, file]) => (q === OURS ? file.appProperties?.dulo === '1' : file.name === 'Dulo' && file.mimeType === FOLDER && !file.trashed))
        const from = Number(pageToken)
        const to = from + google.pageSize
        // Only the fields that were asked for. JSON leaves out those a file does not have.
        const found = all.slice(from, to).map(([id, file]) => {
          const known = { ...file, id, size: String(file.data?.length ?? 0), shared: Boolean(file.permissions?.length) }
          return Object.fromEntries(wanted.map((field) => [field, known[field]]))
        })
        return reply(200, { files: found, ...(to < all.length && { nextPageToken: String(to) }) })
      }

      if (what === 'folder') {
        assert.equal(method, 'POST')
        assert.deepEqual(query, { fields: 'id' })
        const { id, ...details } = json()
        assert.ok(google.reserved.has(id), 'folder ID was not reserved')
        assert.deepEqual(details, { name: 'Dulo', mimeType: FOLDER })
        if (google.files.has(id)) return error(409, 'fileIdInUse')
        google.files.set(id, details)
        if (trouble === 'lost-folder-reply') return request.socket.destroy()
        return reply(200, { id })
      }

      if (what === 'start') {
        assert.equal(method, 'POST')
        assert.deepEqual(query, { uploadType: 'resumable' })
        assert.equal(headers['x-upload-content-type'], 'video/mp4')
        assert.match(headers['x-upload-content-length'], /^\d+$/)
        const { id, name, mimeType, parents, appProperties, ...rest } = json()
        assert.deepEqual(rest, {})
        assert.ok(google.reserved.has(id), 'ID was not reserved')
        if (google.files.has(id)) return error(409, 'fileIdInUse')
        assert.equal(mimeType, 'video/mp4')
        assert.ok(name)
        if (!google.files.has(parents[0])) return error(404, 'notFound')
        assert.equal(google.files.get(parents[0])?.mimeType, FOLDER)
        assert.deepEqual(Object.keys(appProperties), ['dulo', 'until'])
        assert.equal(appProperties.dulo, '1')
        assert.match(appProperties.until, /^\d+$/)
        const size = Number(headers['x-upload-content-length'])
        if (size > google.quota) return error(403, 'storageQuotaExceeded')
        const key = random()
        google.sessions.set(key, { id, size, data: Buffer.alloc(0), file: { name, mimeType, parents, appProperties } })
        return reply(200, undefined, { location: `${google.url}/upload/drive/v3/files?uploadType=resumable&upload_id=${key}` })
      }

      if (what === 'part') {
        if (!session) return error(404, 'notFound')
        assert.equal(Number(headers['content-length']), body.length)
        const { size } = session
        if (range === undefined) assert.deepEqual([size, body.length], [0, 0], 'a part without Content-Range')
        else if (range.startsWith('bytes */')) assert.deepEqual([range, body.length], [`bytes */${size}`, 0])
        else {
          const [, from, last, total] = range.match(/^bytes (\d+)-(\d+)\/(\d+)$/).map(Number)
          assert.equal(total, size)
          assert.equal(from, session.data.length, 'part starts in the wrong place')
          assert.equal(last - from + 1, body.length)
          assert.ok(last === size - 1 || body.length % KB256 === 0, 'part is not a multiple of 256 KB')
          session.data = Buffer.concat([session.data, body])
        }
        if (session.data.length < size) return reply(308, undefined, session.data.length ? { range: `bytes=0-${session.data.length - 1}` } : {})
        google.files.set(session.id, { ...session.file, createdTime: new Date().toISOString(), data: session.data, permissions: [] })
        return reply(200, { id: session.id })
      }

      const id = url.pathname.split('/')[4]
      const file = google.files.get(id)
      if (what === 'folder-get') {
        assert.deepEqual(query, { fields: 'id,name,mimeType,shared,trashed' })
        if (!file) return error(404, 'notFound')
        return reply(200, { id, name: file.name, mimeType: file.mimeType, shared: Boolean(file.permissions?.length), trashed: Boolean(file.trashed) })
      }
      if (what === 'share') {
        assert.equal(method, 'POST')
        assert.deepEqual(query, {})
        if (!file) return error(404, 'notFound')
        const permission = json()
        assert.deepEqual(permission, { type: 'anyone', role: 'reader' })
        // There is one permission for anyone: asking again answers with the one that is there.
        if (!file.permissions.length) file.permissions.push(permission)
        return reply(200, { id: 'anyoneWithLink', ...permission })
      }

      if (what === 'patch') {
        assert.equal(url.pathname, `/drive/v3/files/${id}`)
        assert.deepEqual(query, {})
        if (!file) return error(404, 'notFound')
        const patch = json()
        if (Object.keys(patch).length === 1 && typeof patch.name === 'string' && patch.name) {
          file.name = patch.name
          return reply(200, { id })
        }
        const { appProperties, properties, ...rest } = patch
        assert.deepEqual(rest, {})
        assert.deepEqual(Object.keys(appProperties), ['until'])
        assert.match(appProperties.until, /^(\d+|never)$/)
        assert.deepEqual(properties, appProperties)
        // The keys are merged into what the file has.
        file.appProperties = { ...file.appProperties, ...appProperties }
        file.properties = { ...file.properties, ...properties }
        return reply(200, { id })
      }

      assert.equal(method, 'DELETE')
      assert.equal(url.pathname, `/drive/v3/files/${id}`)
      assert.equal(body.length, 0)
      if (!google.files.delete(id)) return error(404, 'notFound')
      reply(204)
    } catch (problem) {
      google.wrong.push(`${method} ${url.pathname}: ${problem.message}`)
      error(400, 'badRequest')
    }
  })

  const listen = () => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  await listen()
  while (server.address().port <= 10080) { // some of these are forbidden for a browser, and for fetch
    await new Promise((resolve) => server.close(resolve))
    await listen()
  }
  google.url = `http://127.0.0.1:${server.address().port}`
  // With the page for watching, or a test would ask the real one on the internet whether it is there.
  google.addresses = { auth: `${google.url}/auth`, token: `${google.url}/token`, revoke: `${google.url}/revoke`, base: google.url, page: `${google.url}/player` }
  google.close = () => (server.closeAllConnections(), server.close())
  return google
}
