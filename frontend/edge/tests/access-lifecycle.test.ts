// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { compactDecrypt, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose'
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from 'wrangler'
import { z } from 'zod'
import { householdLimit } from '@/lib/hosted/household-contract'
import worker from '../index'
import sharp from 'sharp'
import { addCivilDays, taipeiToday } from '@/lib/hosted/civil-date'
import { galleryLimits } from '@/lib/hosted/photo-contract'

const origin = 'https://family.example.test'
const issuer = 'https://test-portal.cloudflareaccess.com'
const audience = 'a'.repeat(64)
const kid = 'synthetic-test-key'
const recordId = '9e43deef-7580-40d1-aa15-e9561971b576'
const worship = { title: '驗收假資料', lunarMonth: 8, lunarDay: 15, leapMonthPolicy: 'RegularOnly', notes: '' }
const recordsPath = '/api/hosted/worship'
const sessionPath = '/api/hosted/auth/me'
const householdPath = '/api/hosted/household'
const note = { category: 'water', title: '演練開關', location: '三樓', details: '只供自動測試' }

interface TestBindings { DB: D1Database; FAMILY_MEDIA: KVNamespace }
let platform: PlatformProxy<TestBindings> | undefined
const clientId = 'a'.repeat(32) + '.access'
let service = ''
let migratedNote: unknown
let publicJwk: JWK
const identities = {
  admin: { id: '4b2d883e-6a6e-48fc-a4da-7119fb2bfdba', email: 'admin@example.test', role: 'Admin' },
  reader: { id: '75a57db9-e68a-4682-b9fb-1b735c5890a7', email: 'reader@example.test', role: 'User' },
  revoked: { id: '2f47a7cd-eca9-492b-9cad-6e3b3625fe58', email: 'revoked@example.test', role: 'User' },
  unlisted: { email: 'unlisted@example.test' },
} as const
type Identity = keyof typeof identities
const tokens = new Map<Identity, string>()

function database() {
  if (!platform) throw new Error('本機 D1 尚未啟動')
  return platform.env.DB
}

beforeAll(async () => {
  platform = await getPlatformProxy<TestBindings>({
    configPath: fileURLToPath(new URL('../../wrangler.jsonc', import.meta.url)),
    persist: false,
    remoteBindings: false,
    envFiles: [],
  })
  const db = database()
  async function migrate(migration: string) {
    const sql = await readFile(new URL(`../migrations/${migration}`, import.meta.url), 'utf8')
    await db.batch(unstable_splitSqlQuery(sql).map((statement) => db.prepare(statement)))
  }
  for (const migration of ['0001_portal.sql', '0002_photos.sql', '0003_household_notes.sql', '0004_household_dates.sql']) {
    await migrate(migration)
  }
  for (const { id, email, role } of [identities.admin, identities.reader, identities.revoked]) {
    await db.prepare('INSERT INTO portal_access (id, email, role) VALUES (?, ?, ?)').bind(id, email, role).run()
  }
  await db.prepare(`INSERT INTO portal_household_notes (id, category, title, location, details, created_by, completed_on, due_on, version)
    VALUES (?, ?, ?, ?, ?, ?, '2024-02-29', '2025-02-28', 7)`)
    .bind(recordId, note.category, note.title, note.location, note.details, identities.admin.id).run()
  await migrate('0005_household_maintenance.sql')
  await migrate('0006_family_services.sql')
  await migrate('0007_originals.sql')
  await migrate('0008_storage_health.sql')
  migratedNote = await db.prepare('DELETE FROM portal_household_notes WHERE id = ? RETURNING *').bind(recordId).first()
  await db.prepare("INSERT INTO portal_records (id, kind, payload, created_by) VALUES (?, 'worship', ?, ?)")
    .bind(recordId, JSON.stringify(worship), identities.admin.id).run()

  const { publicKey, privateKey } = await generateKeyPair('RS256')
  publicJwk = { ...await exportJWK(publicKey), kid, alg: 'RS256' }
  service = await new SignJWT({ common_name: clientId, type: 'app' })
    .setProtectedHeader({ alg: 'RS256', kid }).setIssuer(issuer).setAudience(audience)
    .setSubject('').setIssuedAt().setExpirationTime('10m').sign(privateKey)
  for (const identity of ['admin', 'reader', 'revoked', 'unlisted'] as const) {
    const token = await new SignJWT({ email: identities[identity].email, type: 'app' })
      .setProtectedHeader({ alg: 'RS256', kid }).setIssuer(issuer).setAudience(audience)
      .setSubject(`test-subject-${identity}`).setIssuedAt().setExpirationTime('10m').sign(privateKey)
    tokens.set(identity, token)
  }
}, 15000)

beforeEach(() => {
  // 只替換外部 JWKS 回應；正式入口、簽章驗證與 D1 查詢都照原程式執行。
  const fetchOriginal = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
    String(input) === `${issuer}/cdn-cgi/access/certs`
      ? Promise.resolve(Response.json({ keys: [publicJwk] }))
      : fetchOriginal(input, init))
})

afterAll(async () => { await platform?.dispose() })

function call(identity: Identity, path: string, method = 'GET', from = origin, input: object = { ...worship, title: '不該寫入的假資料' }, match: string | null = '"1"', withDates: boolean | 'maintenance' = false) {
  const token = tokens.get(identity)
  if (!token) throw new Error('未建立合成測試權杖')
  const headers = new Headers({ 'Cf-Access-Jwt-Assertion': token, Origin: from })
  if (match) headers.set('If-Match', match)
  if (withDates) headers.set('Portal-Household-Dates', '1')
  if (withDates === 'maintenance') headers.set('Portal-Household-Maintenance', '1')
  const body = method === 'POST' || method === 'PUT' ? JSON.stringify(input) : undefined
  if (body) headers.set('Content-Type', 'application/json')
  return worker.fetch(new Request(`${origin}${path}`, { method, headers, body }), {
    ...bindings(),
  })
}

function bindings() {
  return { DB: database(), FAMILY_MEDIA: platform?.env.FAMILY_MEDIA, REMINDER_CLIENT_ID: clientId,
    ACCESS_ISSUER: issuer, ACCESS_AUDIENCE: audience, PORTAL_ORIGIN: origin }
}

it('儲存統計只接受同源管理員讀取，不提供查詢參數、寫入或私人欄位', async () => {
  const path = '/api/hosted/storage'
  expect((await call('reader', path)).status).toBe(403)
  expect((await call('unlisted', path)).status).toBe(403)
  expect((await call('admin', path, 'GET', 'https://other.example.test')).status).toBe(403)
  expect((await call('admin', path, 'DELETE')).status).toBe(405)
  expect((await call('admin', path + '?account=123')).status).toBe(400)
  const response = await call('admin', path)
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  expect(await response.json()).toMatchObject({ success: true, data: {
    usedBytes: 0, previews: 0, waiting: 0, archived: 0, recovery: null, health: [],
  } })
})

it('儲存用量比照上傳占位計算，歸檔不佔 KV，三種驗證分開且只回統計', async () => {
  const db = database()
  try {
    await db.batch([
      db.prepare("INSERT INTO portal_gallery (kind, record_id, slot, revision, bytes, state) VALUES ('worship', ?, 1, ?, 55, 'ready')")
        .bind(recordId, crypto.randomUUID()),
      ...['pending', 'ready', 'removing', 'archived'].map(state =>
        db.prepare('INSERT INTO portal_originals VALUES (?, 100, ?, ?)').bind(crypto.randomUUID(), 'a'.repeat(64), state)),
      db.prepare("INSERT INTO portal_archive_status VALUES (1, 1234567000, 'local')"),
      db.prepare("INSERT INTO portal_storage_health VALUES ('mac', 1234567000, 'local', NULL, NULL, NULL, NULL, NULL, 1234567000)"),
      db.prepare("INSERT INTO portal_storage_health VALUES ('cloud', 1234567890, 'verified', 20, 100, 32, 2, 9, 1234567890)"),
      db.prepare("INSERT INTO portal_storage_health VALUES ('vault', 1234567891, 'failed', NULL, NULL, 30, NULL, NULL, 1234566000)"),
    ])
    const result = await (await call('admin', '/api/hosted/storage')).json()
    const empty = { driveFree: null, driveTotal: null, candidates: null, reclaimBytes: null }
    expect(result).toMatchObject({ success: true })
    expect(z.object({ data: z.unknown() }).parse(result).data).toEqual({
      observedAt: expect.any(Number), usedBytes: 355, previews: 1, waiting: 3, archived: 1,
      recovery: { checkedAt: 1234567000, result: 'local' },
      health: [
        { source: 'cloud', checkedAt: 1234567890, result: 'verified', driveFree: 20, driveTotal: 100,
          archiveBytes: 32, candidates: 2, reclaimBytes: 9, lastSuccessAt: 1234567890 },
        { ...empty, source: 'mac', checkedAt: 1234567000, result: 'local', archiveBytes: null, lastSuccessAt: 1234567000 },
        { ...empty, source: 'vault', checkedAt: 1234567891, result: 'failed', archiveBytes: 30, lastSuccessAt: 1234566000 },
      ],
    })
  } finally {
    await db.batch(['portal_gallery', 'portal_originals', 'portal_archive_status', 'portal_storage_health']
      .map(table => db.prepare('DELETE FROM ' + table)))
  }
})

it('私照限同源管理員寫入、檢查內容與版本，保護原紀錄並讓核准家人看圖', async () => {
  const path = '/api/hosted/photos/worship/' + recordId
  const jpeg = await sharp({ create: { width: 4, height: 3, channels: 3, background: 'red' } }).jpeg().toBuffer()
  const put = (bytes: Uint8Array, who: Identity = 'admin', slot = 1) => worker.fetch(new Request(origin + path + '/' + slot, {
    method: 'PUT', headers: { Origin: origin, 'Content-Type': 'image/jpeg', 'Cf-Access-Jwt-Assertion': tokens.get(who)! },
    body: new Uint8Array(bytes),
  }), bindings())
  expect((await put(jpeg, 'reader')).status).toBe(403)
  expect((await put(jpeg, 'admin', 6)).status).toBe(400)
  expect((await put(jpeg.subarray(0, 20))).status).toBe(415)
  expect((await put(await sharp(jpeg).withExif({ IFD0: { Artist: 'private' } }).jpeg().toBuffer())).status).toBe(415)
  expect((await put(new Uint8Array(300001))).status).toBe(413)
  expect((await put(jpeg)).status).toBe(201)
  expect((await put(jpeg)).status).toBe(409)
  // 以小容量模擬家庭共用總額，不真的上傳數百 MB。
  const originalLimit = galleryLimits.stop
  try {
    Object.assign(galleryLimits, { stop: jpeg.length * 2 - 1 })
    expect((await put(jpeg, 'admin', 2)).status).toBe(507)
    expect((await call('reader', path + '/1?v=' + crypto.randomUUID())).status).toBe(404)
  } finally {
    Object.assign(galleryLimits, { stop: originalLimit })
  }
  const blocked = await call('admin', recordsPath + '/' + recordId, 'DELETE')
  expect(blocked.status).toBe(409)
  expect(await blocked.json()).toMatchObject({ errors: ['PHOTOS_ATTACHED'] })
  expect(await (await call('reader', path)).json()).toMatchObject({ data: { usedBytes: null } })
  const { data } = z.object({ data: z.object({ slots: z.array(z.object({ revision: z.uuid() })), usedBytes: z.number() }) })
    .parse(await (await call('admin', path)).json())
  expect(data.usedBytes).toBe(jpeg.length)
  const rev = data.slots[0].revision
  const url = path + '/1?v=' + rev
  expect((await call('unlisted', url)).status).toBe(403)
  const response = await call('reader', url)
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  expect(Buffer.from(await response.arrayBuffer())).toEqual(jpeg)
  expect((await call('admin', path + '/1', 'DELETE', origin, {}, '"' + crypto.randomUUID() + '"')).status).toBe(409)
  expect((await call('admin', path + '/1', 'DELETE', origin, {}, '"' + rev + '"')).status).toBe(200)
  expect((await call('reader', url)).status).toBe(404)
})

it('只有同源管理員能為現有預覽暫存加密原圖，兩者共用容量，歸檔後移除預覽不影響備份', async () => {
  const path = '/api/hosted/photos/worship/' + recordId
  const { publicKey, privateKey } = await generateKeyPair('RSA-OAEP-256', { modulusLength: 3072 })
  const recipient = Buffer.from(await crypto.subtle.exportKey('spki', publicKey)).toString('base64')
  const env = { ...bindings(), ARCHIVE_RECIPIENT: recipient }
  const list = async (who: Identity) => (await worker.fetch(new Request(origin + path, {
    headers: { 'Cf-Access-Jwt-Assertion': tokens.get(who)! },
  }), env)).json()
  expect(await list('admin')).toMatchObject({ data: { archiveRecipient: recipient } })
  expect(await list('reader')).not.toHaveProperty('data.archiveRecipient')
  expect(await (await call('admin', path)).json()).not.toHaveProperty('data.archiveRecipient')
  await database().prepare("INSERT INTO portal_archive_status VALUES (1,1234567890,'drive_error')").run()
  expect(await list('admin')).toMatchObject({ data: { archiveStatus: { checkedAt: 1234567890, result: 'drive_error' } } })
  expect(await list('reader')).not.toHaveProperty('data.archiveStatus')

  const jpeg = await sharp({ create: { width: 3, height: 3, channels: 3, background: 'red' } }).jpeg().toBuffer()
  const preview = (slot: number) => worker.fetch(new Request(origin + path + '/' + slot, {
    method: 'PUT', headers: { Origin: origin, 'Content-Type': 'image/jpeg', 'Cf-Access-Jwt-Assertion': tokens.get('admin')! },
    body: new Uint8Array(jpeg),
  }), env)
  const { data: { revision } } = z.object({ data: z.object({ revision: z.uuid() }) }).parse(await (await preview(1)).json())
  const original = await sharp(jpeg).withExif({ IFD0: { Artist: 'synthetic' } }).jpeg().toBuffer()
  const { encryptOriginal } = await import('@/lib/hosted/encrypt-original')
  const file = new File([new Uint8Array(original)], 'private.jpg', { type: 'image/jpeg' })
  const jwe = await encryptOriginal(file, recipient, revision)
  const { plaintext, protectedHeader } = await compactDecrypt(jwe, privateKey)
  expect(Buffer.from(plaintext)).toEqual(original)
  expect(protectedHeader).toEqual({ kid: revision, cty: 'image/jpeg', alg: 'RSA-OAEP-256', enc: 'A256GCM' })
  await expect(encryptOriginal(new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'large.jpg', { type: 'image/jpeg' }),
    recipient, revision)).rejects.toThrow()
  await expect(encryptOriginal(file, 'invalid', revision)).rejects.toThrow()
  const match = '"' + revision + '"'
  const upload = (body: BodyInit, headers: Record<string, string> = {}, recipientKey: string | undefined = recipient) =>
    worker.fetch(new Request(origin + path + '/1/original', {
      method: 'PUT', headers: { Origin: origin, 'Cf-Access-Jwt-Assertion': tokens.get('admin')!, 'If-Match': match,
        'Content-Type': 'application/jose', 'X-Archive-Recipient': recipient, ...headers }, body,
    }), { ...env, ARCHIVE_RECIPIENT: recipientKey })
  const remove = () => call('admin', path + '/1', 'DELETE', origin, {}, match)
  expect((await upload(jwe, {}, '')).status).toBe(503)
  expect((await upload(jwe, { Origin: 'https://other.test' })).status).toBe(403)
  expect((await upload(jwe, { 'Cf-Access-Jwt-Assertion': tokens.get('reader')! })).status).toBe(403)
  expect((await upload(jwe, { 'If-Match': '' })).status).toBe(428)
  const db = database()
  await db.prepare('DELETE FROM portal_archive_status').run()
  expect((await upload(jwe)).status).toBe(503)
  for (const [result, age] of [['drive_error', 1], ['local', 1], ['failed', 1], ['verified', 172801], ['verified', -3600]]) {
    await db.prepare('INSERT OR REPLACE INTO portal_archive_status VALUES (1, unixepoch() - ?, ?)').bind(age, result).run()
    expect((await upload(jwe)).status).toBe(503)
  }
  await db.prepare("INSERT INTO portal_storage_health(source,checked_at,result) VALUES ('vault',unixepoch(),'verified')").run()
  expect((await upload(jwe)).status).toBe(503)
  await db.prepare("INSERT INTO portal_storage_health(source,checked_at,result) VALUES ('cloud',unixepoch(),'verified')").run()
  expect((await upload(jwe+'=')).status).toBe(415)
  expect(await list('admin')).toMatchObject({data:{archiveStatus:{result:'verified'}}})
  expect((await upload(jwe, { 'X-Archive-Recipient': 'old' })).status).toBe(409)
  await db.prepare('DELETE FROM portal_storage_health').run()
  await db.prepare("INSERT OR REPLACE INTO portal_archive_status VALUES (1, unixepoch(), 'verified')").run()
  expect((await upload(jwe, { 'X-Archive-Recipient': 'old' })).status).toBe(409)
  const stale = crypto.randomUUID()
  expect((await upload(await encryptOriginal(file, recipient, stale), { 'If-Match': '"' + stale + '"' })).status).toBe(409)
  expect((await upload(await encryptOriginal(file, recipient, stale))).status).toBe(415)
  expect((await upload(new Uint8Array(original))).status).toBe(415)
  expect((await upload(jwe + '=')).status).toBe(415)
  expect((await upload(jwe, { 'Content-Length': String(6 * 1024 * 1024 + 1) })).status).toBe(413)
  const limit = galleryLimits.stop
  const total = jpeg.length + jwe.length
  const row = () => db.prepare('SELECT * FROM portal_originals WHERE revision = ?').bind(revision).first()
  try {
    Object.assign(galleryLimits, { stop: total - 1 })
    expect((await upload(jwe)).status).toBe(507)
    Object.assign(galleryLimits, { stop: total })
    expect((await upload(jwe)).status).toBe(201)
    expect((await preview(2)).status).toBe(507)
    expect(await list('admin')).toMatchObject({ data: { usedBytes: total, slots: [{ originalState: 'ready' }] } })
    expect(await list('reader')).not.toHaveProperty('data.slots.0.originalState')
  } finally { Object.assign(galleryLimits, { stop: limit }) }
  expect(await row()).toMatchObject({ revision, bytes: jwe.length, sha256: createHash('sha256').update(jwe).digest('hex'), state: 'ready' })
  expect((await upload(await encryptOriginal(file, recipient, revision))).status).toBe(409)
  expect(await env.FAMILY_MEDIA?.get('original/' + revision)).toBe(jwe)
  expect((await call('admin', path + '/1/original')).status).toBe(405)
  expect((await remove()).status).toBe(409)
  for (const state of ['pending', 'removing', 'archived']) {
    await db.prepare('UPDATE portal_originals SET state = ? WHERE revision = ?').bind(state, revision).run()
    expect(await list('admin')).toMatchObject({ data: { slots: [{ originalState: state }], usedBytes: state === 'archived' ? jpeg.length : total } })
    expect((await remove()).status).toBe(state === 'archived' ? 200 : 409)
  }
  expect(await row()).toMatchObject({ revision, state: 'archived' })
  expect(await env.FAMILY_MEDIA?.get('original/' + revision)).toBe(jwe)
}, 15000)

it('訂閱限本人、版本保護，排程只回數量，完成後立即消失，機器不能看家族內容', async () => {
  const path = '/api/hosted/reminders'
  const digest = '/api/hosted/digest'
  const poll = (url = digest, client = clientId) => worker.fetch(new Request(origin + url, {
    headers: { 'Cf-Access-Jwt-Assertion': service },
  }), { ...bindings(), REMINDER_CLIENT_ID: client })
  const prefs = { categories: ['household'], leadDays: 7 }
  expect((await call('admin', digest)).status).toBe(403)
  expect((await poll(recordsPath)).status).toBe(401)
  expect((await poll(digest, 'b'.repeat(32) + '.access')).status).toBe(403)
  expect((await call('reader', path, 'PUT', origin, { ...prefs, email: identities.admin.email })).status).toBe(400)
  expect((await call('reader', path, 'PUT', 'https://other.test', prefs)).status).toBe(403)
  expect((await call('reader', path, 'PUT', origin, prefs)).status).toBe(200)
  expect((await call('reader', path, 'PUT', origin, prefs)).status).toBe(409)
  expect(await (await call('admin', path)).json()).toMatchObject({ data: { categories: [] } })
  const db = database()
  await db.prepare('INSERT INTO portal_household_notes (id, category, title, location, details, created_by, due_on) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(recordId, note.category, note.title, note.location, note.details, identities.admin.id, taipeiToday()).run()
  try {
    const response = await poll()
    expect(await response.json()).toMatchObject({ data: { day: taipeiToday(), recipients: [
      { email: identities.reader.email, counts: { household: 1 } },
    ] } })
    expect(await (await poll()).text()).not.toContain(note.title)
    await db.prepare('UPDATE portal_access SET active = 0 WHERE id = ?').bind(identities.reader.id).run()
    expect(await (await poll()).json()).toMatchObject({ data: { recipients: [] } })
    await db.prepare('UPDATE portal_access SET active = 1 WHERE id = ?').bind(identities.reader.id).run()
    expect(await (await poll()).json()).toMatchObject({ data: { recipients: [] } })
    expect((await call('reader', path, 'PUT', origin, prefs, '"3"')).status).toBe(200)
    await db.prepare('UPDATE portal_household_notes SET due_on = NULL WHERE id = ?').bind(recordId).run()
    expect(await (await poll()).json()).toMatchObject({ data: { recipients: [] } })
  } finally {
    await db.prepare('UPDATE portal_access SET active = 1 WHERE id = ?').bind(identities.reader.id).run()
    await db.prepare('DELETE FROM portal_household_notes WHERE id = ?').bind(recordId).run()
  }
})

it('完整成員與同日行程都能寄摘要，隱藏成員不列入，不帶出姓名或備註', async () => {
  const day = addCivilDays(taipeiToday(), 1)
  const member = { name: '測試姓名', title: '測試稱謂', birthday: '2000' + day.slice(4), sortOrder: 1, bio: '測試簡介' }
  const db = database()
  const created: string[] = []
  try {
    for (const isActive of [true, false]) {
      const response = await call('admin', '/api/hosted/members', 'POST', origin, { ...member, isActive })
      created.push(z.object({ data: z.object({ id: z.uuid() }) }).parse(await response.json()).data.id)
    }
    const trip = await call('admin', '/api/hosted/itineraries', 'POST', origin, { title: '測試旅程', date: day, participants: [], tags: [] })
    created.push(z.object({ data: z.object({ id: z.uuid() }) }).parse(await trip.json()).data.id)
    const prefs = { categories: ['birthdays', 'itineraries'], leadDays: 0 }
    expect((await call('admin', '/api/hosted/reminders', 'PUT', origin, prefs)).status).toBe(200)
    const result = await worker.fetch(new Request(origin + '/api/hosted/digest', {
      headers: { 'Cf-Access-Jwt-Assertion': service },
    }), bindings())
    expect(result.status).toBe(200)
    expect((await result.json() as { data: unknown }).data).toEqual({
      day: taipeiToday(), recipients: [{ email: identities.admin.email, counts: { birthdays: 1, itineraries: 1 } }],
    })
  } finally {
    for (const id of created) await db.prepare('DELETE FROM portal_records WHERE id = ?').bind(id).run()
    await db.prepare('DELETE FROM portal_reminders WHERE user_id = ?').bind(identities.admin.id).run()
  }
})

async function expectOriginalRecord(identity: Identity) {
  const response = await call(identity, recordsPath)
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  expect(await response.json()).toMatchObject({ data: [{ ...worship, id: recordId, version: 1 }] })
}

describe('Cloudflare 私人 API 權限整合演練', () => {
  it('既有備忘升級後仍保留內容、原版本及閏日，未設定的週期不憑空新增處理紀錄', () => {
    expect(migratedNote).toMatchObject({
      ...note, id: recordId, version: 7, completed_on: '2024-02-29', due_on: '2025-02-28',
      repeat_months: null, completion_history: '[]',
    })
  })
  it('月曆摘要只提供核准家人，選出跨日行程和有日期的備忘，不回傳全文', async () => {
    const path = '/api/hosted/agenda?start=2027-01-01&end=2027-01-31'
    const env = { DB: database(), ACCESS_ISSUER: issuer, ACCESS_AUDIENCE: audience, PORTAL_ORIGIN: origin }
    expect((await worker.fetch(new Request(`${origin}${path}`), env)).status).toBe(401)
    expect((await call('unlisted', path)).status).toBe(403)
    expect((await call('reader', path, 'POST')).status).toBe(403)
    const trip = {
      title: '跨年行程', date: '2026-12-30', endDate: '2027-01-02',
      description: '這段不進月曆', tags: [], participants: [],
    }
    const result = await call('admin', '/api/hosted/itineraries', 'POST', origin, trip)
    expect(result.status).toBe(201)
    const readId = async (response: Response) => z.object({ data: z.object({ id: z.uuid() }) }).parse(await response.json()).data.id
    const tripId = await readId(result)
    const dueId = await readId(await call('admin', householdPath, 'POST', origin, { ...note, title: '換濾芯', completedOn: null, dueOn: '2027-01-31' }))
    const undatedId = await readId(await call('admin', householdPath, 'POST', origin, note))
    try {
      const response = await call('reader', path)
      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('private, no-store')
      const body = z.object({ data: z.array(z.unknown()) }).parse(await response.json())
      expect(body.data).toEqual([
        { kind: 'itinerary', id: tripId, title: '跨年行程', start: '2026-12-30', end: '2027-01-02' },
        { kind: 'household', id: dueId, title: '換濾芯', start: '2027-01-31', end: '2027-01-31' },
      ])
      expect((await call('reader', '/api/hosted/agenda?start=2027-02-01&end=2027-01-31')).status).toBe(400)
      expect((await call('reader', '/api/hosted/agenda?start=2027-01-01&end=2027-04-01')).status).toBe(400)
      expect((await call('reader', `${path}&start=2027-01-15`)).status).toBe(400)
    } finally {
      await call('admin', `/api/hosted/itineraries/${tripId}`, 'DELETE')
      for (const id of [dueId, undatedId]) await call('admin', `${householdPath}/${id}`, 'DELETE')
    }
  })

  it('已核准的唯讀家人可查詢，但新增、修改與刪除均無效', async () => {
    const session = await call('reader', sessionPath)
    expect(session.status).toBe(200)
    expect(await session.json()).toMatchObject({ data: { role: 'User' } })
    for (const [method, path] of [['POST', recordsPath], ['PUT', `${recordsPath}/${recordId}`], ['DELETE', `${recordsPath}/${recordId}`]]) {
      expect((await call('reader', path, method)).status, method).toBe(403)
    }
    await expectOriginalRecord('reader')
  })

  it('具有有效簽章的未核准帳號也讀不到資料', async () => {
    expect((await call('unlisted', recordsPath)).status).toBe(403)
  })

  it('停用帳號後，同一張未過期權杖立即失去資料讀取資格', async () => {
    await expectOriginalRecord('revoked')
    const update = await database().prepare('UPDATE portal_access SET active = 0 WHERE id = ?').bind(identities.revoked.id).run()
    expect(update.meta.changes).toBe(1)
    for (const path of [sessionPath, recordsPath]) {
      const denied = await call('revoked', path)
      expect(denied.status).toBe(403)
      expect(denied.headers.get('Cache-Control')).toBe('private, no-store')
      expect(await denied.json()).toMatchObject({ data: null })
    }
  })

  it('即使管理員已登入，來自其他網站的寫入也會被擋下', async () => {
    const session = await call('admin', sessionPath)
    expect(session.status).toBe(200)
    expect(await session.json()).toMatchObject({ data: { role: 'Admin' } })
    expect((await call('admin', `${recordsPath}/${recordId}`, 'PUT', 'https://other.example.test')).status).toBe(403)
    await expectOriginalRecord('admin')
  })

  it('家用備忘只供核准家人讀取，管理員寫入有驗證及版本保護', async () => {
    const empty = await call('reader', householdPath)
    expect(empty.status).toBe(200)
    expect(empty.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await empty.json()).toMatchObject({ data: [] })
    expect((await worker.fetch(new Request(`${origin}${householdPath}`), {
      DB: database(), ACCESS_ISSUER: issuer, ACCESS_AUDIENCE: audience, PORTAL_ORIGIN: origin,
    })).status).toBe(401)
    expect((await call('unlisted', householdPath)).status).toBe(403)
    expect((await call('admin', `${householdPath}?search=water`)).status).toBe(400)
    expect((await call('admin', householdPath, 'POST', 'https://other.example.test', note)).status).toBe(403)
    for (const invalid of [{ ...note, category: 'secret' }, { ...note, version: 3 }, { ...note, details: '字'.repeat(2001) }]) {
      expect((await call('admin', householdPath, 'POST', origin, invalid)).status).toBe(400)
    }

    const created = await call('admin', householdPath, 'POST', origin, note)
    expect(created.status).toBe(201)
    const { data: { id } } = z.object({ data: z.object({ id: z.uuid(), version: z.literal(1) }) }).parse(await created.json())
    const path = `${householdPath}/${id}`
    for (const [method, url] of [['POST', householdPath], ['PUT', path], ['DELETE', path]]) {
      expect((await call('reader', url, method, origin, note)).status, method).toBe(403)
    }
    expect(await (await call('reader', householdPath)).json()).toMatchObject({ data: [{ id, ...note, version: 1 }] })
    expect((await call('admin', path, 'PUT', origin, note, null)).status).toBe(428)
    const updated = await call('admin', path, 'PUT', origin, { ...note, location: '一樓' })
    expect(updated.status).toBe(200)
    expect(await updated.json()).toMatchObject({ data: { id, location: '一樓', version: 2 } })
    expect((await call('admin', path, 'PUT', origin, note)).status).toBe(409)
    const stale = await call('admin', path, 'DELETE')
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({ errors: ['VERSION_CONFLICT'] })
    expect((await call('admin', path, 'DELETE', origin, note, '"2"')).status).toBe(200)
    expect(await (await call('admin', householdPath)).json()).toMatchObject({ data: [] })
    expect((await call('admin', path, 'DELETE', origin, note, '"2"')).status).toBe(404)
  })

  it('備忘達到上限後拒絕再新增，原資料仍可查詢', async () => {
    const db = database()
    const seed = db.prepare(`INSERT INTO portal_household_notes (id, category, title, location, details, created_by)
      WITH RECURSIVE numbered(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbered WHERE n < ?)
      SELECT printf('70000000-0000-4000-8000-%012d', n), ?, ?, ?, ?, ? FROM numbered`)
    await seed.bind(householdLimit, note.category, note.title, note.location, note.details, identities.admin.id).run()
    try {
      const full = await call('admin', householdPath, 'POST', origin, note)
      expect(full.status).toBe(409)
      expect(await full.json()).toMatchObject({ errors: ['HOUSEHOLD_LIMIT'] })
      const { data } = z.object({ data: z.array(z.unknown()) }).parse(await (await call('reader', householdPath)).json())
      expect(data).toHaveLength(householdLimit)
    } finally {
      await db.prepare("DELETE FROM portal_household_notes WHERE id LIKE '70000000-0000-4000-8000-%'").run()
    }
  })

  it('備忘日期可設定及清空，舊版未傳日期則保留', async () => {
    const dates = { completedOn: '2026-11-19', dueOn: '2027-02-28' }
    for (const bad of [{ ...dates, dueOn: '2027-02-29' }, { ...dates, dueOn: '2026-10-01' }, { dueOn: dates.dueOn }]) {
      expect((await call('admin', householdPath, 'POST', origin, { ...note, ...bad })).status).toBe(400)
    }
    const created = await call('admin', householdPath, 'POST', origin, { ...note, ...dates }, null, true)
    expect(created.status).toBe(201)
    expect(created.headers.get('Portal-Household-Dates')).toBe('1')
    const body = await created.json()
    expect(body).toMatchObject({ data: dates })
    const { data: { id } } = z.object({ data: z.object({ id: z.uuid() }) }).parse(body)
    const path = `${householdPath}/${id}`
    const legacyEdit = z.object({ data: z.unknown() }).parse(await (await call('admin', path, 'PUT', origin, note)).json())
    const legacyList = z.object({ data: z.array(z.unknown()) }).parse(await (await call('reader', householdPath)).json())
    const legacyRow = { id, ...note, version: 2, updatedAt: expect.any(String) }
    expect(legacyEdit.data).toEqual(legacyRow)
    expect(legacyList.data).toEqual([legacyRow])
    const datedList = await call('reader', householdPath, 'GET', origin, {}, null, true)
    expect(datedList.headers.get('Portal-Household-Dates')).toBe('1')
    expect(await datedList.json()).toMatchObject({ data: [{ id, ...dates }] })
    const cleared = await call('admin', path, 'PUT', origin, { ...note, completedOn: null, dueOn: null }, '"2"', true)
    expect(cleared.status).toBe(200)
    expect(await cleared.json()).toMatchObject({ data: { completedOn: null, dueOn: null, version: 3 } })
    expect((await call('admin', path, 'DELETE', origin, note, '"3"')).status).toBe(200)
  })

  it('只有同源管理員可確認台北今天完成，兩次同版請求只推進一次，舊版編輯不覆蓋歷史', async () => {
    const dates = { completedOn: '2001-01-01', dueOn: '2001-04-01' }
    const input = { ...note, ...dates, repeatMonths: 3 }
    const created = await call('admin', householdPath, 'POST', origin, input, null, 'maintenance')
    expect(created.status).toBe(201)
    expect(created.headers.get('portal-household-maintenance')).toBe('1')
    const { data: { id } } = z.object({ data: z.object({ id: z.uuid() }) }).parse(await created.json())
    const path = `${householdPath}/${id}`
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date())
    const complete = { action: 'complete', completedOn: today }
    try {
      expect((await call('reader', path, 'POST', origin, complete)).status).toBe(403)
      expect((await call('admin', path, 'POST', 'https://other.example.test', complete)).status).toBe(403)
      expect((await call('admin', path, 'POST', origin, complete, null)).status).toBe(428)
      for (const bad of [{ ...complete, completedOn: '2000-01-01' }, { ...complete, completionHistory: [] }]) {
        expect((await call('admin', path, 'POST', origin, bad, '"1"', 'maintenance')).status).toBe(400)
      }
      const requests = await Promise.all([1, 2].map(() => call('admin', path, 'POST', origin, complete, '"1"', 'maintenance')))
      expect(requests.map(({ status }) => status).sort()).toEqual([200, 409])
      expect(await requests.find(({ status }) => status === 409)?.json()).toMatchObject({ errors: ['VERSION_CONFLICT'] })
      const result = await requests.find(({ status }) => status === 200)?.json()
      const history = { completedOn: today, repeatMonths: 3, completionHistory: ['2001-01-01', today] }
      expect(result).toMatchObject({ data: { ...history, version: 2 } })
      const { data: { dueOn } } = z.object({ data: z.object({ dueOn: z.iso.date() }) }).parse(result)
      expect(dueOn > today).toBe(true)
      expect((await call('admin', path, 'POST', origin, complete, '"2"', 'maintenance')).status).toBe(409)
      const legacy = await call('admin', path, 'PUT', origin, { ...note, completedOn: today, dueOn }, '"2"', true)
      expect(await legacy.json()).toMatchObject({ data: { version: 3, dueOn } })
      const oldList = await call('reader', householdPath, 'GET', origin, {}, null, true)
      expect(await oldList.json()).toEqual(expect.objectContaining({ data: [
        { ...note, id, version: 3, completedOn: today, dueOn, updatedAt: expect.any(String) },
      ] }))
      const list = await call('reader', householdPath, 'GET', origin, {}, null, 'maintenance')
      expect(await list.json()).toMatchObject({ data: [{ ...history, id, version: 3, dueOn }] })
      expect((await call('admin', path, 'PUT', origin, { ...input, completionHistory: [] }, '"3"')).status).toBe(400)
      expect((await call('admin', path, 'DELETE', origin, {}, '"3"')).status).toBe(409)
      expect((await call('admin', path, 'DELETE', origin, {}, '"3"', 'maintenance')).status).toBe(200)
    } finally {
      await database().prepare('DELETE FROM portal_household_notes WHERE id = ?').bind(id).run()
    }
  })
})
