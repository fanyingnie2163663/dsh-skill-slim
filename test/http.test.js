import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import {
  BODY_LIMIT,
  createHttpHandler,
  isJsonContentType,
  isLoopbackHost,
  isLoopbackRequest,
  isSameOriginRequest,
  routeNeedsHostIdentity,
  writeJson,
} from '../lib/http.js'

class FakeRequest extends EventEmitter {
  constructor({ method = 'GET', url = '/', headers = {}, remoteAddress = '127.0.0.1' } = {}) {
    super()
    this.method = method
    this.url = url
    this.headers = headers
    this.socket = { remoteAddress }
  }
}

class FakeResponse {
  constructor() {
    this.statusCode = 0
    this.headers = {}
    this.body = ''
    this.writableEnded = false
  }

  writeHead(status, headers) {
    this.statusCode = status
    this.headers = headers
  }

  end(body = '') {
    this.body = body
    this.writableEnded = true
  }

  json() {
    return JSON.parse(this.body)
  }
}

const baseHeaders = { host: '127.0.0.1:4319' }

function writeHeaders(extra = {}) {
  return { ...baseHeaders, 'content-type': 'application/json', ...extra }
}

async function invoke(ctx, route, requestOptions = {}, body, peer) {
  const request = new FakeRequest(requestOptions)
  const response = new FakeResponse()
  const pending = createHttpHandler(ctx, route)(request, response, peer)
  if (body !== undefined) {
    if (Array.isArray(body)) for (const chunk of body) request.emit('data', Buffer.from(chunk))
    else request.emit('data', Buffer.from(body))
  }
  request.emit('end')
  await pending
  return response
}

const readRoute = {
  method: 'GET',
  path: '/api/skill-slim/report',
  hostIdentity: 'optional',
  handler: async () => ({ ok: true, skills: [] }),
}

const writeRoute = {
  method: 'POST',
  path: '/api/skill-slim/toggle',
  hostIdentity: 'required',
  handler: async (payload) => ({ ok: true, echo: payload }),
}

const plainCtx = { get: () => undefined }
const validPeer = {}

test('loopback helpers cover IPv4 / IPv6 / localhost and reject foreign hosts', () => {
  assert.equal(isLoopbackRequest(new FakeRequest()), true)
  assert.equal(isLoopbackRequest(new FakeRequest({ remoteAddress: '::ffff:127.0.0.1' })), true)
  assert.equal(isLoopbackRequest(new FakeRequest({ remoteAddress: '10.0.0.5' })), false)
  assert.equal(isLoopbackHost('127.0.0.1'), true)
  assert.equal(isLoopbackHost('localhost:4319'), true)
  assert.equal(isLoopbackHost('[::1]:1'), true)
  assert.equal(isLoopbackHost('evil.example:4319'), false)
  assert.equal(isLoopbackHost('127.0.0.1:0'), false)
  assert.equal(isLoopbackHost('127.0.0.1:65536'), false)
  assert.equal(isLoopbackHost(''), false)
})

test('same-origin / JSON header helpers follow the fence rules', () => {
  assert.equal(isSameOriginRequest(new FakeRequest({ headers: baseHeaders })), true)
  assert.equal(
    isSameOriginRequest(new FakeRequest({ headers: { ...baseHeaders, origin: 'http://127.0.0.1:4319' } })),
    true,
  )
  assert.equal(
    isSameOriginRequest(new FakeRequest({ headers: { ...baseHeaders, origin: 'http://evil.example' } })),
    false,
  )
  assert.equal(
    isSameOriginRequest(new FakeRequest({ headers: { ...baseHeaders, 'sec-fetch-site': 'cross-site' } })),
    false,
  )
  assert.equal(isJsonContentType(new FakeRequest({ headers: { 'content-type': 'application/json; charset=utf-8' } })), true)
  assert.equal(isJsonContentType(new FakeRequest({ headers: { 'content-type': 'text/plain' } })), false)
})

test('routeNeedsHostIdentity honors explicit metadata and fails closed for writes', () => {
  assert.equal(routeNeedsHostIdentity({ method: 'GET' }), false)
  assert.equal(routeNeedsHostIdentity({ method: 'GET', hostIdentity: 'optional' }), false)
  assert.equal(routeNeedsHostIdentity({ method: 'GET', hostIdentity: 'required' }), true)
  assert.equal(routeNeedsHostIdentity({ method: 'POST' }), true)
  assert.equal(routeNeedsHostIdentity({ method: 'POST', hostIdentity: 'required' }), true)
  assert.equal(routeNeedsHostIdentity({ method: 'POST', hostIdentity: 'optional' }), false)
  assert.equal(routeNeedsHostIdentity({ method: 'DELETE' }), true)
})

test('GET report is served on loopback with the contract headers', async () => {
  const response = await invoke(plainCtx, readRoute, { headers: baseHeaders })
  assert.equal(response.statusCode, 200)
  assert.equal(response.headers['content-type'], 'application/json; charset=utf-8')
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.equal(response.headers['referrer-policy'], 'no-referrer')
  assert.deepEqual(response.json(), { ok: true, skills: [] })
})

test('the loopback fallback blocks non-loopback peers and non-loopback Host headers', async () => {
  const remote = await invoke(plainCtx, readRoute, { headers: baseHeaders, remoteAddress: '10.0.0.5' })
  assert.equal(remote.statusCode, 403)
  assert.equal(remote.json().code, 'FORBIDDEN')

  const dnsRebinding = await invoke(plainCtx, readRoute, { headers: { host: 'evil.example' } })
  assert.equal(dnsRebinding.statusCode, 403)
  assert.equal(dnsRebinding.json().code, 'FORBIDDEN')

  const missingHost = await invoke(plainCtx, readRoute, { headers: {} })
  assert.equal(missingHost.statusCode, 403)
})

test('the live peer passed by DSH 0.3 WebServer admits a write request', async () => {
  const response = await invoke(
    plainCtx,
    writeRoute,
    {
      method: 'POST',
      headers: writeHeaders({ origin: 'http://127.0.0.1:4319' }),
    },
    JSON.stringify({ id: 'user-dsh::demo', hibernated: true }),
    validPeer,
  )
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.json(), { ok: true, echo: { id: 'user-dsh::demo', hibernated: true } })
})

test('malicious peers are never treated as host confirmation', async () => {
  const aborted = { signal: { aborted: true } }
  const badPrincipal = { principal: 'not-an-object' }

  const writeAborted = await invoke(
    plainCtx,
    writeRoute,
    { method: 'POST', headers: writeHeaders({ origin: 'http://127.0.0.1:4319' }) },
    '{}',
    aborted,
  )
  assert.equal(writeAborted.statusCode, 403)
  assert.equal(writeAborted.json().code, 'HOST_IDENTITY_UNVERIFIED')

  const writeBadPrincipal = await invoke(
    plainCtx,
    writeRoute,
    { method: 'POST', headers: writeHeaders({ origin: 'http://127.0.0.1:4319' }) },
    '{}',
    badPrincipal,
  )
  assert.equal(writeBadPrincipal.statusCode, 403)
  assert.equal(writeBadPrincipal.json().code, 'HOST_IDENTITY_UNVERIFIED')

  const remoteRead = await invoke(
    plainCtx,
    readRoute,
    { headers: baseHeaders, remoteAddress: '10.0.0.5' },
    undefined,
    aborted,
  )
  assert.equal(remoteRead.statusCode, 403)
  assert.equal(remoteRead.json().code, 'FORBIDDEN')
})

test('write routes without host confirmation fail closed on loopback', async () => {
  const required = await invoke(
    plainCtx,
    writeRoute,
    { method: 'POST', headers: writeHeaders({ origin: 'http://127.0.0.1:4319' }) },
    '{}',
  )
  assert.equal(required.statusCode, 403)
  assert.equal(required.json().code, 'HOST_IDENTITY_UNVERIFIED')

  const bareWrite = {
    method: 'POST',
    path: '/api/skill-slim/toggle',
    handler: async () => ({ ok: true }),
  }
  const bare = await invoke(
    plainCtx,
    bareWrite,
    { method: 'POST', headers: writeHeaders({ origin: 'http://127.0.0.1:4319' }) },
    '{}',
  )
  assert.equal(bare.statusCode, 403)
  assert.equal(bare.json().code, 'HOST_IDENTITY_UNVERIFIED')
})

test('a host connection fence is authoritative when it is available', async () => {
  const allowing = {
    get: (name) =>
      name === 'connection'
        ? { requestRejection: () => undefined }
        : undefined,
  }
  const allowed = await invoke(allowing, readRoute, { headers: { host: 'evil.example' }, remoteAddress: '10.0.0.5' })
  assert.equal(allowed.statusCode, 200)

  const rejecting = {
    get: (name) =>
      name === 'connection'
        ? { requestRejection: () => ({ status: 403 }) }
        : undefined,
  }
  const rejected = await invoke(rejecting, readRoute, { headers: baseHeaders })
  assert.equal(rejected.statusCode, 403)
  assert.equal(rejected.json().code, 'FORBIDDEN')
})

test('connection.requestRejection admits writes and passes explicit rejections through', async () => {
  const allowing = {
    get: (name) =>
      name === 'connection'
        ? { requestRejection: () => undefined }
        : undefined,
  }
  const allowed = await invoke(
    allowing,
    writeRoute,
    { method: 'POST', headers: writeHeaders({ origin: 'http://127.0.0.1:4319' }) },
    '{}',
  )
  assert.equal(allowed.statusCode, 200)

  for (const [status, code] of [
    [401, 'UNAUTHORIZED'],
    [503, 'HOST_AUTH_UNAVAILABLE'],
    [403, 'FORBIDDEN'],
  ]) {
    const rejecting = {
      get: (name) =>
        name === 'connection'
          ? { requestRejection: () => ({ status }) }
          : undefined,
    }
    const response = await invoke(rejecting, readRoute, { headers: baseHeaders })
    assert.equal(response.statusCode, status)
    assert.equal(response.json().code, code)
  }
})

test('connection.admit confirms the caller and passes 401 / 503 / 403 rejections through', async () => {
  const allowing = {
    get: (name) =>
      name === 'connection'
        ? { admit: () => ({ peer: { principal: { id: 'local' } } }) }
        : undefined,
  }
  const allowedRead = await invoke(allowing, readRoute, { headers: { host: 'evil.example' }, remoteAddress: '10.0.0.5' })
  assert.equal(allowedRead.statusCode, 200)
  const allowedWrite = await invoke(
    allowing,
    writeRoute,
    { method: 'POST', headers: writeHeaders({ origin: 'http://127.0.0.1:4319' }) },
    '{}',
  )
  assert.equal(allowedWrite.statusCode, 200)

  for (const [status, code] of [
    [401, 'UNAUTHORIZED'],
    [503, 'HOST_AUTH_UNAVAILABLE'],
    [403, 'FORBIDDEN'],
  ]) {
    const rejecting = {
      get: (name) =>
        name === 'connection'
          ? { admit: () => ({ rejection: status }) }
          : undefined,
    }
    const response = await invoke(rejecting, readRoute, { headers: baseHeaders })
    assert.equal(response.statusCode, status)
    assert.equal(response.json().code, code)
  }

  const malformed = {
    get: (name) =>
      name === 'connection'
        ? { admit: () => ({ peer: { signal: { aborted: true } } }) }
        : undefined,
  }
  const unconfirmedWrite = await invoke(
    malformed,
    writeRoute,
    { method: 'POST', headers: writeHeaders({ origin: 'http://127.0.0.1:4319' }) },
    '{}',
  )
  assert.equal(unconfirmedWrite.statusCode, 403)
  assert.equal(unconfirmedWrite.json().code, 'HOST_IDENTITY_UNVERIFIED')
  const fallbackRead = await invoke(malformed, readRoute, { headers: baseHeaders })
  assert.equal(fallbackRead.statusCode, 200)
})

test('a throwing connection fence degrades to the loopback boundary', async () => {
  const throwing = {
    get: (name) =>
      name === 'connection'
        ? {
            requestRejection: () => {
              throw new Error('boom')
            },
          }
        : undefined,
  }
  const remote = await invoke(throwing, readRoute, { headers: baseHeaders, remoteAddress: '10.0.0.5' })
  assert.equal(remote.statusCode, 403)
  const local = await invoke(throwing, readRoute, { headers: baseHeaders })
  assert.equal(local.statusCode, 200)
  const writeAttempt = await invoke(
    throwing,
    writeRoute,
    { method: 'POST', headers: writeHeaders({ origin: 'http://127.0.0.1:4319' }) },
    '{}',
  )
  assert.equal(writeAttempt.statusCode, 403)
  assert.equal(writeAttempt.json().code, 'HOST_IDENTITY_UNVERIFIED')
})

test('method mismatch answers 405', async () => {
  const response = await invoke(plainCtx, writeRoute, { method: 'GET', headers: baseHeaders })
  assert.equal(response.statusCode, 405)
  assert.equal(response.json().code, 'METHOD_NOT_ALLOWED')
})

test('host-admitted writes still require same-origin and JSON content type', async () => {
  const crossSite = await invoke(
    plainCtx,
    writeRoute,
    {
      method: 'POST',
      headers: writeHeaders({ 'sec-fetch-site': 'cross-site' }),
    },
    '{}',
    validPeer,
  )
  assert.equal(crossSite.statusCode, 403)
  assert.equal(crossSite.json().code, 'CROSS_ORIGIN_BLOCKED')

  const badOrigin = await invoke(
    plainCtx,
    writeRoute,
    {
      method: 'POST',
      headers: writeHeaders({ origin: 'http://evil.example' }),
    },
    '{}',
    validPeer,
  )
  assert.equal(badOrigin.statusCode, 403)
  assert.equal(badOrigin.json().code, 'CROSS_ORIGIN_BLOCKED')

  const wrongType = await invoke(
    plainCtx,
    writeRoute,
    { method: 'POST', headers: { ...baseHeaders, 'content-type': 'text/plain' } },
    '{}',
    validPeer,
  )
  assert.equal(wrongType.statusCode, 415)
  assert.equal(wrongType.json().code, 'UNSUPPORTED_CONTENT_TYPE')
})

test('invalid JSON answers 400 and a body above 64 KiB answers 413', async () => {
  const invalid = await invoke(
    plainCtx,
    writeRoute,
    { method: 'POST', headers: writeHeaders() },
    '{not json',
    validPeer,
  )
  assert.equal(invalid.statusCode, 400)
  assert.equal(invalid.json().code, 'INVALID_JSON')

  const tooLarge = await invoke(
    plainCtx,
    writeRoute,
    { method: 'POST', headers: writeHeaders() },
    ['x'.repeat(BODY_LIMIT), 'y'],
    validPeer,
  )
  assert.equal(tooLarge.statusCode, 413)
  assert.equal(tooLarge.json().code, 'PAYLOAD_TOO_LARGE')
})

test('a prematurely aborted or closed request body answers 400 instead of hanging', async () => {
  for (const eventName of ['aborted', 'close']) {
    const request = new FakeRequest({
      method: 'POST',
      url: '/api/skill-slim/toggle',
      headers: writeHeaders({ origin: 'http://127.0.0.1:4319' }),
    })
    const response = new FakeResponse()
    const pending = createHttpHandler(plainCtx, writeRoute)(request, response, validPeer)
    request.emit(eventName)
    await pending
    assert.equal(response.statusCode, 400)
    assert.equal(response.json().code, 'BODY_READ_FAILED')
  }
})

test('writeJson serializes defensively and skips an already ended response', () => {
  const circular = {}
  circular.self = circular
  const response = new FakeResponse()
  writeJson(response, 200, circular)
  assert.equal(response.statusCode, 200)
  assert.equal(response.json().code, 'RESPONSE_SERIALIZE_FAILED')

  const ended = new FakeResponse()
  ended.writableEnded = true
  writeJson(ended, 200, { ok: true })
  assert.equal(ended.statusCode, 0)
  assert.equal(ended.body, '')
})

test('handler status envelopes and thrown errors are serialized safely', async () => {
  const conflict = await invoke(
    plainCtx,
    {
      method: 'POST',
      path: '/api/skill-slim/toggle',
      hostIdentity: 'required',
      handler: async () => ({ status: 409, json: { ok: false, code: 'SKILL_CONFLICT' } }),
    },
    { method: 'POST', headers: writeHeaders() },
    '{}',
    validPeer,
  )
  assert.equal(conflict.statusCode, 409)
  assert.equal(conflict.json().code, 'SKILL_CONFLICT')

  const thrown = await invoke(
    plainCtx,
    {
      method: 'POST',
      path: '/api/skill-slim/toggle',
      hostIdentity: 'required',
      handler: async () => {
        const error = new Error('disk full')
        error.status = 500
        error.code = 'WRITE_FAILED'
        throw error
      },
    },
    { method: 'POST', headers: writeHeaders() },
    '{}',
    validPeer,
  )
  assert.equal(thrown.statusCode, 500)
  assert.equal(thrown.json().code, 'WRITE_FAILED')
  assert.equal(thrown.json().error, 'disk full')
})
