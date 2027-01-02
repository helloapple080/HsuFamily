import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import * as drive from './drive.mjs'
import * as rotation from './retention.mjs'
import { snapshot, verify } from './snapshot.mjs'

const now = new Date('2027-01-31T14:00:00Z')
const image = 'blob-' + 'a'.repeat(64) + '-' + 'b'.repeat(64) + '.age'
const point = (date, blobs = [], schema = 'v7') => {
  const id = date.padEnd(17, '0') + '-0123456789abcdef.age'
  const manifest = 'manifest-' + id
  return { manifest, files: ['db-' + id, ...blobs, manifest], schema }
}

test('台灣午夜換日、週一換週；本機最近七日與四週、Drive 最近十四日與八週各取最後一份', () => {
  const days = Array.from({length: 31}, (_, i) => point('202701' + String(i + 1).padStart(2, '0')))
  const midnight = point('202701301600')
  const evening = point('202701301559')
  const snapshots = [...days, midnight, evening]
  const retained = target => {
    const { manifests } = rotation.planRetention({ snapshots, target, now })
    return snapshots.filter(s => !manifests.includes(s.manifest)).map(s => s.manifest.slice(15, 21))
  }
  assert.deepEqual(retained('local'), ['100000','170000','240000','250000','260000','270000','280000','290000','310000','301559'])
  assert.deepEqual(retained('drive'), ['030000','100000','170000','180000','190000','200000','210000','220000',
    '230000','240000','250000','260000','270000','280000','290000','310000','301559'])
})

test('Drive 十二個月份與五個年份不受較短保留週期或缺日影響', () => {
  const snapshots = ['20220101','20230301','20241201','20250101','20251231','20260101',
    ...Array.from({length: 11}, (_, i) => '2026' + String(i + 2).padStart(2, '0') + '01'),
    ...Array.from({length: 16}, (_, i) => '202701' + (i + 10))].map(date => point(date))
  const { manifests } = rotation.planRetention({ snapshots, target: 'drive', now })
  assert.deepEqual(manifests.filter(name => name.slice(9, 13) !== '2027').sort(),
    [point('20220101'), point('20250101'), point('20260101')].map(s => s.manifest))
})

test('遷移前後、手動保護、最後引用未滿 90 天與仍被保留快照引用的照片均可還原', () => {
  const shared = image.replaceAll('b'.repeat(64), 'c'.repeat(64))
  const old = point('2026103100', [image, shared], 'v6')
  const recent = point('202611021401', [image])
  const before = point('2026103101', [], 'v6')
  const after = point('2026103102')
  const pinned = point('2026103103', [shared])
  const snapshots = [old, before, after, pinned, point('2026103104'), recent, point('2026110215'),
    ...Array.from({length: 20}, (_, i) => point('202701' + (i + 10)))]
  const opts = {snapshots, target: 'local', now, pins: [pinned.manifest]}
  const { files } = rotation.planRetention(opts)
  assert.ok(files.includes(old.manifest))
  for (const item of [before, after, pinned, recent]) {
    for (const name of item.files) assert.ok(!files.includes(name))
  }
  const later = rotation.planRetention({...opts, now: new Date('2027-02-01T00:00:00Z')})
  assert.ok(later.files.includes(image))
  assert.ok(!later.files.includes(shared))
})

test('拒絕日期溢位、未來清單及重複清單', () => {
  for (const snapshots of [[point('20260229')], [point('20280101')], [point('20270101'), point('20270101')]]) {
    assert.throws(() => rotation.planRetention({snapshots, target:'local', now}), /清單/)
  }
})

const migrations = new URL('../../edge/migrations/', import.meta.url)
const sql = await Promise.all((await readdir(migrations)).filter(file => /^000[1-7]_.*\.sql$/.test(file))
  .sort().map(file => readFile(new URL(file, migrations), 'utf8')))
const folder = 'HsuFamily-Archive-v1'
const remote = 'hsufamily-drive:'
const archive = remote + folder

// 只替換 rclone 程序；快照、金鑰、SQLite 還原、權限、檔案操作均使用真實流程。
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'family-retention-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const config = join(root, 'drive.conf')
  const identity = join(root, 'key')
  const dir = join(root, 'snapshots')
  await writeFile(config, '[hsufamily-drive]\ntype = drive\nscope = drive.file\ntoken = synthetic\n', {mode:0o600})
  execFileSync('age-keygen', ['-o',identity], {stdio:'ignore'})
  const state = { entries: new Map(), trash: new Map(), total: 1e8, free: 1e7 }
  const row = (name, value) => ({
    Name: name, Path: name, ID: 'id-' + name, Metadata: {owner: 'owner@example.invalid'},
    IsDir: !value, Size: value ? value.length : -1,
    Hashes: value ? {md5: createHash('md5').update(value).digest('hex')} : undefined,
  })
  const json = data => ({stdout: JSON.stringify(data)})
  const execute = async (_, args) => {
    const [command, source, destination] = args
    if (command === 'lsjson' && source === remote) return json([row(folder)])
    if (command === 'lsjson' && source === archive) {
      const result = Array.from(state.entries, ([key, value]) => row(key, value))
      return json(state.edit?.(result) ?? result)
    }
    if (command === 'about' && source === remote) return json({free: state.free, total: state.total})
    assert.ok(source.startsWith(archive + '/'))
    const file = source.slice(archive.length + 1)
    const data = state.entries.get(file)
    if (command === 'copyto') {
      await writeFile(destination, state.corrupt === file ? Buffer.from('bad') : data, {flag:'wx'})
      state.afterRead?.()
    } else if (command === 'deletefile' && args.includes('--drive-use-trash=true')) {
      state.trash.set(file, data)
      state.entries.delete(file)
    } else throw new Error('不允許這個指令')
    return {stdout: ''}
  }
  const checkOriginal = async () => {throw new Error('本組沒有原圖')}
  const opts = {dir, identity, config, now, execute, checkOriginal}
  const points = []
  for (const hour of [7,8,9,10,11]) {
    points.push(await snapshot({...opts, now:new Date(Date.UTC(2027,0,31,hour)),
      sql: Buffer.from(sql.slice(0,hour === 7 ? 6 : 7).join('\n'))}))
  }
  const [before, after, pinned, expired, latest] = points
  opts.latest = latest.manifest
  opts.pins = [pinned.manifest]
  for (const name of await readdir(dir)) state.entries.set(name, await readFile(join(dir,name)))
  return {root, opts, state, before, after, pinned, expired, latest}
}

test('只統計專用 Drive 密文總量；容量不明時不推估', async t => {
  const {opts, state} = await fixture(t)
  const bytes = [...state.entries.values()].reduce((sum, item) => sum + item.length, 0)
  state.entries.set('unknown', Buffer.from('other'))
  assert.deepEqual(await drive.driveUsage(opts), {bytes, total: 1e8, free: 1e7})
  state.free = undefined
  await assert.rejects(drive.driveUsage(opts), /容量/)
})

test('預覽只列同日多餘組；保護遷移與手動清單；忽略未被引用的密文與未知檔案', async t => {
  const {opts, state, expired} = await fixture(t)
  for (const name of ['unrelated', image, point('20261212').files[0]]) {
    await writeFile(join(opts.dir, name), 'other', {mode:0o600})
    state.entries.set(name, Buffer.from('other'))
  }
  const report = await rotation.previewRetention(opts)
  assert.match(report.approval, /^[a-f0-9]{64}$/)
  for (const target of [report.local, report.drive]) {
    assert.deepEqual(target.manifests, [expired.manifest])
    assert.equal(target.unknown, 3)
    assert.equal(target.kept, 4)
    assert.equal(target.expired, 1)
    assert.equal(target.blobs, 0)
    assert.equal(target.snapshots, 5)
    assert.equal(target.bytes, expired.files.reduce((n,f) => n + state.entries.get(f).length, 0))
  }
  assert.equal(state.entries.size, 13)
  assert.equal(state.trash.size, 0)
  assert.equal((await readdir(opts.dir)).length, 13)
})

test('只有精確核准後才可輪替；先移清單，Drive 只到垃圾桶，本機隔離仍能還原', async t => {
  const {root, opts, state, expired} = await fixture(t)
  const {approval} = await rotation.previewRetention(opts)
  await assert.rejects(rotation.applyRetention(opts))
  await assert.rejects(rotation.applyRetention(opts, '0'.repeat(64)))
  await assert.rejects(rotation.applyRetention({...opts, pins:[]}, approval))
  assert.equal(state.entries.size, 10)
  assert.equal((await readdir(opts.dir)).length, 10)
  const result = await rotation.applyRetention(opts, approval)
  assert.equal(result.approval, approval)
  assert.deepEqual([...state.trash.keys()], [expired.manifest, expired.files[0]])
  const dir = join(root, 'quarantine-' + approval)
  assert.deepEqual((await verify({...opts, dir, manifest:expired.manifest})).files, expired.files)
  assert.equal((await readdir(opts.dir)).length, 8)
  assert.equal((await rotation.previewRetention(opts)).drive.expired, 0)
})

test('拒絕 Drive 重名、缺件、取回失敗、變更、過舊、未知保護名稱與本機未完成檔案或符號連結', async t => {
  const {opts, state, expired, before} = await fixture(t)
  const {approval} = await rotation.previewRetention(opts)
  for (const edit of [rows => [...rows,rows[0]], rows => rows.filter(r => r.Name !== before.files[0])]) {
    state.edit = edit
    await assert.rejects(rotation.previewRetention(opts))
  }
  state.edit = null
  state.corrupt = expired.files[0]
  await assert.rejects(rotation.applyRetention(opts, approval))
  state.corrupt = null
  await assert.rejects(rotation.applyRetention({...opts, now:new Date('2027-02-02T12:00:00Z')}, approval))
  await assert.rejects(rotation.previewRetention({...opts,pins:[point('20261201').manifest]}))
  state.afterRead = () => state.entries.set('changed',Buffer.from('unauthorized'))
  await assert.rejects(rotation.applyRetention(opts, approval))
  state.afterRead = null
  state.entries.delete('changed')
  const part = join(opts.dir, opts.latest + '.part')
  await writeFile(part, 'pending', {mode:0o600})
  await assert.rejects(rotation.previewRetention(opts))
  await rm(part)
  await symlink(opts.config,join(opts.dir,image))
  await assert.rejects(rotation.previewRetention(opts))
  assert.equal(state.trash.size, 0)
  assert.equal((await readdir(opts.dir)).length, 11)
})
