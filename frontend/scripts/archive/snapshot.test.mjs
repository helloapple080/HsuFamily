import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import sharp from 'sharp'
import * as archive from './snapshot.mjs'

const ageTest = ['age', 'age-keygen'].some(cmd => spawnSync(cmd, ['--version']).error?.code === 'ENOENT')
  ? test.skip : test
const migrationDir = new URL('../../edge/migrations/', import.meta.url)
const schema = (await Promise.all((await readdir(migrationDir))
  .filter(file => /^000[1-6]_.*\.sql$/.test(file)).sort()
  .map(file => readFile(new URL(file, migrationDir), 'utf8')))).join('\n')
const jpeg = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'red' } }).jpeg().toBuffer()
const user = '11111111-1111-4111-8111-111111111111'
const note = '22222222-2222-4222-8222-222222222222'
const revision = '33333333-3333-4333-8333-333333333333'
const galleryKey = 'gallery/' + revision
const originalKey = 'original/' + revision
const jwe = Buffer.from('synthetic.jwe')
const digest = createHash('sha256').update(jwe).digest('hex')
const originalsSchema = await readFile(new URL('0007_originals.sql', migrationDir), 'utf8')
const baseSql = `${schema}
  INSERT INTO portal_access (id, email, role) VALUES ('${user}', 'admin@example.invalid', 'Admin');
  INSERT INTO portal_household_notes (id, category, title, details, created_by)
    VALUES ('${note}', 'water', '測試', '備忘', '${user}');
  INSERT INTO portal_gallery (kind, record_id, slot, revision, bytes, state)
    VALUES ('household', '${note}', 1, '${revision}', ${jpeg.length}, 'ready');`

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'snapshot-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const identity = join(root, 'identity.txt')
  execFileSync('age-keygen', ['-o', identity], { stdio: 'ignore' })
  return {
    dir: join(root, 'archive'), identity, now: new Date('2027-01-01T01:02:03.004Z'),
    sql: Buffer.from(baseSql), readKv: async key => key === galleryKey ? jpeg : null,
  }
}

function withOriginal(state, hash = digest) {
  return Buffer.from(`${baseSql}\n${originalsSchema}
    INSERT INTO portal_originals (revision, bytes, sha256, state)
    VALUES ('${revision}', ${jwe.length}, '${hash}', '${state}');`)
}

test('只接受不含路徑的加密備份檔名', () => {
  const valid = 'manifest-20270101000000000-0123456789abcdef.age'
  assert.equal(archive.isArchiveFile(valid), true)
  assert.equal(archive.isArchiveFile('../' + valid), false)
  assert.equal(archive.isArchiveFile('identity.age'), false)
  assert.equal(archive.isArchiveFile('db.sql'), false)
})

ageTest('只有密文進入備份；只下載清單便能列舉並獨立還原 SQL 與照片', async t => {
  const source = await fixture(t)
  const { manifest, files } = await archive.snapshot(source)
  assert.equal(files.length, 3)
  assert.equal(files.at(-1), manifest)
  assert.deepEqual((await readdir(source.dir)).sort(), [...files].sort())
  const restore = { dir: source.dir + '-restore', identity: source.identity, manifest }
  await mkdir(restore.dir)
  await copyFile(join(source.dir, manifest), join(restore.dir, manifest))
  assert.deepEqual(await archive.listFiles(restore), files)
  for (const file of files) {
    assert.ok(archive.isArchiveFile(file))
    const input = await readFile(join(source.dir, file))
    assert.ok(input.toString('ascii', 0, 21).startsWith('age-encryption.org/v1'))
    if (file === manifest) continue
    const payload = execFileSync('age', ['-d', '-i', source.identity], { input })
    assert.deepEqual(payload, file.startsWith('db-') ? source.sql : jpeg)
    await copyFile(join(source.dir, file), join(restore.dir, file))
  }
  assert.deepEqual(await archive.verify(restore), { files, originals: [] })
})

ageTest('每日不重抓已驗證的照片，完整備份重讀 KV 且不覆蓋舊快照', async t => {
  const source = await fixture(t)
  const first = await archive.snapshot(source)
  const noKv = async () => { throw new Error('KV 不可用') }
  const second = await archive.snapshot({ ...source, readKv: noKv })
  assert.notEqual(second.manifest, first.manifest)
  assert.equal(second.files.filter(file => first.files.includes(file)).length, 1)
  await assert.rejects(archive.snapshot({ ...source, full: true, readKv: noKv }))
  const full = await archive.snapshot({ ...source, full: true })
  assert.notEqual(full.manifest, first.manifest)
  assert.deepEqual((await archive.verify({ ...source, manifest: first.manifest })).files, first.files)
})

ageTest('缺圖、假圖、長度不符或處理中不發行清單', async t => {
  const source = await fixture(t)
  for (const bad of [null, jpeg.subarray(0, 10), Buffer.alloc(jpeg.length)]) {
    await assert.rejects(archive.snapshot({ ...source, readKv: async () => bad }))
  }
  for (const state of ['pending', 'removing']) {
    const sql = Buffer.from(baseSql + "UPDATE portal_gallery SET state='" + state + "';")
    await assert.rejects(archive.snapshot({ ...source, sql }))
  }
  assert.equal((await readdir(source.dir)).some(file => file.startsWith('manifest-')), false)
})

ageTest('滅失或毀損的照片無法還原；損毀密文也不可當成可重用版本', async t => {
  const source = await fixture(t)
  const { files, manifest } = await archive.snapshot(source)
  const file = join(source.dir, files.find(file => file.startsWith('blob-')))
  const corrupt = await readFile(file)
  corrupt[corrupt.length - 1] ^= 1
  await writeFile(file, corrupt)
  await assert.rejects(archive.verify({ ...source, manifest }))
  await assert.rejects(archive.snapshot(source))
  await rm(file)
  await assert.rejects(archive.verify({ ...source, manifest }))
})

ageTest('拒絕外鍵錯誤、缺少索引或觸發器與會輸出明文的 SQL，而且不洩漏原文', async t => {
  const source = await fixture(t)
  const leak = join(source.dir, 'private.sqlite')
  for (const query of [
    "PRAGMA foreign_keys=OFF; DELETE FROM portal_access;",
    "DROP INDEX portal_gallery_record;",
    "DROP TRIGGER portal_cancel_reminders;",
    "VACUUM INTO '" + leak + "';",
    "ATTACH '" + leak + "' AS export;",
    "thisIsPrivate invalid;",
  ]) {
    const sql = Buffer.from(baseSql + query)
    await assert.rejects(archive.snapshot({ ...source, sql }), err => !err.message.includes('thisIsPrivate'))
  }
  assert.deepEqual(await readdir(source.dir), [])
})

ageTest('還原原圖比對 D1 雜湊與解密結果；清理中與已歸檔只讀本機密文', async t => {
  const source = await fixture(t)
  const options = {
    ...source,
    sql: withOriginal('ready'),
    readKv: async key => key === originalKey ? jwe : source.readKv(key),
  }
  const { manifest, files } = await archive.snapshot(options)
  assert.equal(files.length, 4)
  const checked = []
  const checkOriginal = async (id, raw) => { checked.push({ id, raw }) }
  const verified = await archive.verify({ ...options, manifest, checkOriginal })
  const eligible = [{ revision, sha256: digest }]
  assert.deepEqual(verified.originals, eligible)
  assert.deepEqual(checked, [{ id: revision, raw: jwe }])
  await assert.rejects(archive.verify({ ...options, manifest, checkOriginal: async () => false }))
  for (const state of ['removing', 'archived']) {
    const second = await archive.snapshot({ ...source, sql: withOriginal(state), full: true })
    const result = await archive.verify({ ...source, manifest: second.manifest, checkOriginal })
    assert.deepEqual(result.originals, state === 'removing' ? eligible : [])
  }
  assert.deepEqual(checked, Array(3).fill({ id: revision, raw: jwe }))
})

ageTest('未完成、雜湊不符、無本機歸檔或解密失敗的原圖不發行清單', async t => {
  const source = await fixture(t)
  const readKv = async key => key === originalKey ? jwe : source.readKv(key)
  for (const sql of [withOriginal('pending'), withOriginal('archived'), withOriginal('removing'),
    withOriginal('ready', 'a'.repeat(64))]) {
    await assert.rejects(archive.snapshot({ ...source, readKv, sql }))
  }
  await assert.rejects(archive.snapshot({ ...source, readKv, sql: withOriginal('ready'),
    checkOriginal: async () => { throw new Error('無法解密') },
  }))
  assert.ok((await readdir(source.dir)).every(file => file.startsWith('blob-') && file.endsWith('.age')))
})

ageTest('離線取回指定原圖，版本不存在、解密失敗或整組還原未通過時不交付', async t => {
  const source = await fixture(t)
  await archive.snapshot({ ...source, sql: withOriginal('ready'),
    readKv: async key => key === originalKey ? jwe : source.readKv(key),
  })
  const { manifest, files } = await archive.snapshot({ ...source, sql: withOriginal('archived') })
  const plaintext = Buffer.from('synthetic.original')
  const checkOriginal = async (id, raw) => id === revision && raw.equals(jwe) ? plaintext : false
  const opts = { dir: source.dir, identity: source.identity, manifest, revision, checkOriginal }
  assert.deepEqual(await archive.extractOriginal(opts), plaintext)
  await assert.rejects(archive.extractOriginal({ ...opts, revision: note }))
  await assert.rejects(archive.extractOriginal({ ...opts, checkOriginal: async () => false }))
  await rm(join(source.dir, files.find(file => file.startsWith('db-'))))
  await assert.rejects(archive.extractOriginal(opts))
})
