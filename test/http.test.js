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

async function invoke(ctx, route, requestOptions = {}, body) {
  const request = new FakeRequest(requestOptions)
  const response = new FakeResponse()
  const pending = createHttpHandler(ctx, route)(request, response)
  if (body !== undefined) {
    if (Array.isArray(body)) for (const chunk of body) request.emit('data', Buffer.from(chunk))
    else request.emit('data', Buffer.from(body))
  }
  request.emit('end')
  await pending
  return response
}

const readRoute = { method: 'GET', path: '/api/skill-slim/report', handler: async () => ({ ok: true, skills: [] }) }

const writeRoute = {
  method: 'POST',
  path: '/api/skill-slim/toggle',
  handler: async (payload) => ({ ok: true, echo: payload }),
}

const plainCtx = { get: () => undefined }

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
})

test('method mismatch answers 405', async () => {
  const response = await invoke(plainCtx, writeRoute, { method: 'GET', headers: baseHeaders })
  assert.equal(response.statusCode, 405)
  assert.equal(response.json().code, 'METHOD_NOT_ALLOWED')
})

test('write routes require same-origin, JSON content type and a loopback Host', async () => {
  const crossSite = await invoke(
    plainCtx,
    writeRoute,
    {
      method: 'POST',
      headers: {
        ...baseHeaders,
        'content-type': 'application/json',
        'sec-fetch-site': 'cross-site',
      },
    },
    '{}',
  )
  assert.equal(crossSite.statusCode, 403)
  assert.equal(crossSite.json().code, 'CROSS_ORIGIN_BLOCKED')

  const badOrigin = await invoke(
    plainCtx,
    writeRoute,
    {
      method: 'POST',
      headers: {
        ...baseHeaders,
        'content-type': 'application/json',
        origin: 'http://evil.example',
      },
    },
    '{}',
  )
  assert.equal(badOrigin.statusCode, 403)

  const wrongType = await invoke(
    plainCtx,
    writeRoute,
    { method: 'POST', headers: { ...baseHeaders, 'content-type': 'text/plain' } },
    '{}',
  )
  assert.equal(wrongType.statusCode, 415)
  assert.equal(wrongType.json().code, 'UNSUPPORTED_CONTENT_TYPE')

  const noHost = await invoke(
    plainCtx,
    writeRoute,
    { method: 'POST', headers: { 'content-type': 'application/json' } },
    '{}',
  )
  assert.equal(noHost.statusCode, 403)
  assert.equal(noHost.json().code, 'CROSS_ORIGIN_BLOCKED')
})

test('a same-origin JSON write reaches the handler', async () => {
  const response = await invoke(
    plainCtx,
    writeRoute,
    {
      method: 'POST',
      headers: {
        ...baseHeaders,
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:4319',
      },
    },
    JSON.stringify({ id: 'user-dsh::demo', hibernated: true }),
  )
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.json(), { ok: true, echo: { id: 'user-dsh::demo', hibernated: true } })
})

test('invalid JSON answers 400 and a body above 64 KiB answers 413', async () => {
  const invalid = await invoke(
    plainCtx,
    writeRoute,
    { method: 'POST', headers: { ...baseHeaders, 'content-type': 'application/json' } },
    '{not json',
  )
  assert.equal(invalid.statusCode, 400)
  assert.equal(invalid.json().code, 'INVALID_JSON')

  const tooLarge = await invoke(
    plainCtx,
    writeRoute,
    { method: 'POST', headers: { ...baseHeaders, 'content-type': 'application/json' } },
    ['x'.repeat(BODY_LIMIT), 'y'],
  )
  assert.equal(tooLarge.statusCode, 413)
  assert.equal(tooLarge.json().code, 'PAYLOAD_TOO_LARGE')
})

test('handler status envelopes and thrown errors are serialized safely', async () => {
  const conflict = await invoke(
    plainCtx,
    {
      method: 'POST',
      path: '/api/skill-slim/toggle',
      handler: async () => ({ status: 409, json: { ok: false, code: 'SKILL_CONFLICT' } }),
    },
    { method: 'POST', headers: { ...baseHeaders, 'content-type': 'application/json' } },
    '{}',
  )
  assert.equal(conflict.statusCode, 409)
  assert.equal(conflict.json().code, 'SKILL_CONFLICT')

  const thrown = await invoke(
    plainCtx,
    {
      method: 'POST',
      path: '/api/skill-slim/toggle',
      handler: async () => {
        const error = new Error('disk full')
        error.status = 500
        error.code = 'WRITE_FAILED'
        throw error
      },
    },
    { method: 'POST', headers: { ...baseHeaders, 'content-type': 'application/json' } },
    '{}',
  )
  assert.equal(thrown.statusCode, 500)
  assert.equal(thrown.json().code, 'WRITE_FAILED')
  assert.equal(thrown.json().error, 'disk full')
})
