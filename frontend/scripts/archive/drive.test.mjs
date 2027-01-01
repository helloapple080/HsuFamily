import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { CompactEncrypt } from 'jose'
import sharp from 'sharp'
import * as snapshots from './snapshot.mjs'
import { archive, originalReader } from './workflow.mjs'
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import * as drive from './drive.mjs'

const remote = 'hsufamily-drive:'
const folder = 'HsuFamily-Archive-v1'
const prefix = remote + folder + '/'
const profile = '[hsufamily-drive]\ntype = drive\nscope = drive.file\ntoken = synthetic\nteam_drive =\n'
const manifest = 'manifest-20270101000000000-0123456789abcdef.age'
const db = 'db-20270101000000000-0123456789abcdef.age'
const blob = 'blob-' + 'a'.repeat(64) + '-' + 'b'.repeat(64) + '.age'
const files = [blob, db, manifest]
const payload = name => Buffer.from('age-encryption.org/v1\n-> X25519 ' + name)
const privateMetadata = { owner: 'owner@example.invalid', permissions: '[{"type":"user","role":"owner"}]' }

// 只替換外部程序；本機檔案、檔案權限、摘要與參數組裝均跑正式流程。
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'drive-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const config = join(root, 'rclone.conf')
  const dir = join(root, 'archives')
  const restore = join(root, 'restore')
  await writeFile(config, profile, { mode: 0o600 })
  await mkdir(dir, { mode: 0o700 })
  await mkdir(restore, { mode: 0o700 })
  for (const name of files) await writeFile(join(dir, name), payload(name))

  const state = { free: 10000, folders: [], entries: new Map(), calls: [] }
  const entry = (Path, IsDir, bytes) => ({
    Path, Name: Path, IsDir, Metadata: privateMetadata,
    Size: IsDir ? -1 : bytes.length,
    Hashes: IsDir ? undefined : { md5: createHash('md5').update(bytes).digest('hex') },
  })
  async function execute(bin, args, opts) {
    const [command, from, to] = args
    state.calls.push({ bin, args, opts })
    if (command === 'about' && from === remote) return { stdout: JSON.stringify({ free: state.free }) }
    if (command === 'mkdir' && from === remote + folder) {
      state.folders.push(entry(folder, true))
      return { stdout: '' }
    }
    if (command === 'lsjson' && from === remote) return { stdout: JSON.stringify(state.folders) }
    if (command === 'lsjson' && from === remote + folder) {
      const list = [...state.entries].map(([name, bytes]) => entry(name, false, bytes))
      return { stdout: JSON.stringify(state.modify?.(list) ?? list) }
    }
    if (command === 'copyto' && to.startsWith(prefix)) {
      const name = to.slice(prefix.length)
      state.entries.set(name, state.corrupt === name ? payload('corrupt') : await readFile(from))
      return { stdout: '' }
    }
    if (command === 'copyto' && from.startsWith(prefix)) {
      const name = from.slice(prefix.length)
      await writeFile(to, state.corrupt === name ? payload('corrupt') : state.entries.get(name))
      return { stdout: '' }
    }
    throw new Error('未知指令')
  }
  return { opts: { config, dir, files, execute }, state, restore }
}

test('端到端：真實加密原圖、快照、模擬 Drive 回讀、解密，再清理暫存', async t => {
  const {opts, state, restore: dir} = await fixture(t)
  const identity = join(opts.dir,'test-key')
  execFileSync('age-keygen',['-o',identity],{stdio:'ignore'})
  const { publicKey,privateKey } = generateKeyPairSync('rsa',{modulusLength:3072})
  const revision = '33333333-3333-4333-8333-333333333333'
  const image = await sharp({create:{width:6,height:4,channels:3,background:'blue'}}).jpeg().toBuffer()
  const data = Buffer.from(await new CompactEncrypt(image).setProtectedHeader({
    alg:'RSA-OAEP-256',enc:'A256GCM',cty:'image/jpeg',kid:revision,
  }).encrypt(publicKey))
  const sha256 = createHash('sha256').update(data).digest('hex')
  const migrations = new URL('../../edge/migrations/',import.meta.url)
  const source = await Promise.all((await readdir(migrations)).filter(f=>/^000[1-7]_.*\.sql$/.test(f))
    .sort().map(f=>readFile(new URL(f,migrations),'utf8')))
  const sql = Buffer.from(source.join('\n')+
    "\nINSERT INTO portal_originals VALUES ('"+revision+"',"+data.length+",'"+sha256+"','ready');")
  const options = {...opts,dir,identity,sql,checkOriginal:originalReader(privateKey),
    full:true,cloud:true,readKv:async key=>key==='original/'+revision?data:null}
  state.free = 1e7
  let cleaned
  const outcome = await archive({...snapshots,...drive,release: async items=>{cleaned=items}},options)
  assert.equal(outcome.result,'verified')
  assert.deepEqual(cleaned,[{revision,sha256}])
  assert.equal(state.entries.size,3)
  assert.deepEqual(await snapshots.extractOriginal({...options,manifest:outcome.manifest,revision}),image)
})

test('只能用專用遠端；以不可覆寫模式傳密文，回讀資料摘要後才提交清單', async t => {
  const { opts, state } = await fixture(t)
  const bytes = files.reduce((n, f) => n + payload(f).length, 0)
  assert.deepEqual(await drive.syncDrive(opts), { uploaded: 3, skipped: 0, bytes })
  assert.deepEqual([...state.entries.keys()], files)
  for (const name of files) assert.deepEqual(state.entries.get(name), payload(name))
  for (const { bin, args, opts: execOpts } of state.calls) {
    assert.equal(bin, 'rclone')
    assert.equal(args[args.indexOf('--config') + 1], opts.config)
    assert.ok(args.includes('--drive-skip-shortcuts') && args.includes('--drive-auth-owner-only'))
    assert.deepEqual(Object.keys(execOpts.env), ['PATH'])
    if (args[0] === 'about') assert.ok(args.includes('--json'))
    if (args[0] === 'copyto') assert.ok(args.includes('--immutable') && args.includes('--checksum'))
    if (args[0] === 'lsjson') {
      assert.ok(args.includes('--metadata'))
      assert.equal(args[args.indexOf('--drive-metadata-permissions') + 1], 'read')
      if (args[1] !== remote) assert.ok(args.includes('--hash'))
    }
  }
})

test('重試只補缺檔；容量只計尚未上傳的密文，同摘要不更新時間', async t => {
  const { opts, state } = await fixture(t)
  await drive.syncDrive(opts)
  state.entries.delete(manifest)
  state.calls.length = 0
  state.free = payload(manifest).length
  assert.deepEqual(await drive.syncDrive(opts), { uploaded: 1, skipped: 2, bytes: state.free })
  state.free = 0
  assert.deepEqual(await drive.syncDrive(opts), { uploaded: 0, skipped: 3, bytes: 0 })
  assert.deepEqual(state.calls.filter(c => c.args[0] === 'copyto').map(c => c.args[2]), [prefix + manifest])
})

test('容量未知或不足時不建資料夾、不上傳', async t => {
  const { opts, state } = await fixture(t)
  for (state.free of [undefined, null, -1, '10000', 1, 9e20]) {
    await assert.rejects(drive.syncDrive(opts), /容量/)
  }
  assert.equal(state.calls.some(c => ['mkdir', 'copyto'].includes(c.args[0])), false)
})

test('上傳讀回不符時不傳清單，同名不符也不覆寫', async t => {
  const { opts, state } = await fixture(t)
  state.corrupt = db
  await assert.rejects(drive.syncDrive(opts), /校驗/)
  assert.ok(!state.entries.has(manifest))
  state.calls.length = 0
  await assert.rejects(drive.syncDrive(opts), /校驗/)
  assert.equal(state.calls.some(c => c.args[0] === 'copyto'), false)
  assert.deepEqual(state.entries.get(db), payload('corrupt'))
})

test('拒絕共用、同名多份或缺少校驗資訊的遠端資料', async t => {
  const { opts, state } = await fixture(t)
  await drive.syncDrive(opts)
  state.calls.length = 0
  for (const modify of [
    rows => [...rows, rows[0]],
    rows => [{ ...rows[0], Hashes: {} }, ...rows.slice(1)],
    rows => [{ ...rows[0], Metadata: { owner: 'owner', permissions: '[{"type":"anyone","role":"reader"}]' } }, ...rows.slice(1)],
  ]) {
    state.modify = modify
    await assert.rejects(drive.syncDrive(opts), /校驗|共用|重複/)
  }
  state.modify = undefined
  state.folders.push(state.folders[0])
  await assert.rejects(drive.syncDrive(opts), /重複/)
  state.folders.pop()
  state.folders[0].Metadata = { owner: 'owner', permissions: '[{"type":"user","role":"writer"}]' }
  await assert.rejects(drive.syncDrive(opts), /共用/)
  assert.equal(state.calls.some(c => c.args[0] === 'copyto'), false)
})

test('不接受混合遠端、廣域授權、改寫根目錄或不受保護的設定', async t => {
  const { opts, state } = await fixture(t)
  for (const text of [
    profile.replace('drive.file', 'drive'),
    profile.replace('type = drive', 'type = local'),
    profile.replace('hsufamily-drive', 'other'),
    profile + '[other]\ntype = drive',
    profile + 'scope = drive',
    profile + 'root_folder_id = shared',
    profile + 'token_url = https://example.invalid',
    profile.replace('team_drive =', 'team_drive = shared'),
  ]) {
    await writeFile(opts.config, text)
    await assert.rejects(drive.syncDrive(opts), /設定/)
  }
  await writeFile(opts.config, profile)
  await chmod(opts.config, 0o644)
  await assert.rejects(drive.syncDrive(opts), /設定/)
  await chmod(opts.config, 0o600)
  const link = join(opts.dir, 'linked')
  await symlink(opts.config, link)
  await assert.rejects(drive.syncDrive({ ...opts, config: link }), /設定/)
  assert.equal(state.calls.length, 0)
})

test('明文、目錄穿越、符號連結、重名或清單順序錯誤一律在連線前停止', async t => {
  const { opts, state } = await fixture(t)
  for (const input of [[], ['../' + db, manifest], ['secret.age', manifest], ['a.sql', manifest],
    [manifest, db], [db], [db, db, manifest]]) {
    await assert.rejects(drive.syncDrive({ ...opts, files: input }), /檔名|清單/)
  }
  await writeFile(join(opts.dir, manifest), 'plain SQL')
  await assert.rejects(drive.syncDrive(opts), /age/)
  await unlink(join(opts.dir, manifest))
  await symlink(join(opts.dir, db), join(opts.dir, manifest))
  await assert.rejects(drive.syncDrive(opts), /檔案/)
  assert.equal(state.calls.length, 0)
})

test('容量檢查期間來源被換成明文，不能交給 rclone', async t => {
  const { opts, state } = await fixture(t)
  const execute = async (bin, args, options) => {
    if (args[0] === 'about') await writeFile(join(opts.dir, blob), 'unprotected')
    return opts.execute(bin, args, options)
  }
  await assert.rejects(drive.syncDrive({ ...opts, execute }), /校驗|age/)
  assert.equal(state.calls.some(c => c.args[0] === 'copyto'), false)
})

test('清單回讀也要校驗，遠端摘要異常不得回報成功', async t => {
  const { opts, state } = await fixture(t)
  state.corrupt = manifest
  await assert.rejects(drive.syncDrive(opts), /校驗/)
})

test('傳輸中設定被改為不同類型時停止，不混用兩個遠端', async t => {
  const { opts, state } = await fixture(t)
  const execute = async (bin, args, options) => {
    if (args[0] === 'about') await writeFile(opts.config, profile.replace('type = drive', 'type = local'))
    return opts.execute(bin, args, options)
  }
  await assert.rejects(drive.syncDrive({ ...opts, execute }), /設定/)
  assert.equal(state.calls.some(c => c.args[0] === 'copyto' || c.args[0] === 'mkdir'), false)
})

test('最後回讀時資料檔消失也不得回報完整備份', async t => {
  const { opts, state } = await fixture(t)
  state.modify = rows => state.entries.has(manifest) ? rows.filter(row => row.Name !== db) : rows
  await assert.rejects(drive.syncDrive(opts), /校驗/)
})

test('指令失敗或輸出異常不外洩原始紀錄', async t => {
  const { opts } = await fixture(t)
  for (const execute of [
    async () => { throw new Error('sensitive command output') },
    async () => ({ stdout: 'sensitive malformed JSON' }),
  ]) {
    await assert.rejects(drive.syncDrive({ ...opts, execute }), err => !String(err).includes('sensitive'))
  }
})

test('可在私人暫存目錄先取清單再取密文，不覆寫既有檔案', async t => {
  const { opts, state, restore } = await fixture(t)
  await drive.syncDrive(opts)
  state.calls.length = 0
  const target = { ...opts, dir: restore, files: [manifest] }
  assert.deepEqual(await drive.fetchDrive(target), { downloaded: 1, bytes: payload(manifest).length })
  await assert.rejects(drive.fetchDrive(target), /目錄|覆寫/)
  target.files = [db, blob]
  assert.deepEqual(await drive.fetchDrive(target), { downloaded: 2, bytes: payload(db).length + payload(blob).length })
  for (const name of files) {
    assert.deepEqual(await readFile(join(restore, name)), payload(name))
    assert.equal((await lstat(join(restore, name))).mode & 0o077, 0)
  }
  assert.equal(state.calls.some(c => !['lsjson', 'copyto'].includes(c.args[0])), false)
  assert.deepEqual(state.calls.filter(c => c.args[0] === 'copyto').map(c => c.args[1]),
    [prefix + manifest, prefix + db, prefix + blob])
})

test('下載時拒絕缺檔或損毀的密文，不留下未驗證的檔案', async t => {
  const { opts, state, restore } = await fixture(t)
  const target = { ...opts, dir: restore, files: [manifest] }
  await assert.rejects(drive.fetchDrive(target), /找不到/)
  await drive.syncDrive(opts)
  state.corrupt = manifest
  await assert.rejects(drive.fetchDrive(target), /校驗/)
  state.entries.delete(manifest)
  await assert.rejects(drive.fetchDrive(target), /找不到/)
  assert.deepEqual(await readdir(restore), [])
})

test('下載前擋下越界檔名、符號連結、非私人與非空目錄', async t => {
  const { opts, state, restore } = await fixture(t)
  const target = { ...opts, dir: restore, files: [manifest] }
  await assert.rejects(drive.fetchDrive({ ...target, files: ['../' + manifest] }), /檔名/)
  await chmod(restore, 0o755)
  await assert.rejects(drive.fetchDrive(target), /目錄/)
  await chmod(restore, 0o700)
  await symlink(opts.config, join(restore, manifest))
  await assert.rejects(drive.fetchDrive(target), /目錄|覆寫/)
  await unlink(join(restore, manifest))
  await writeFile(join(restore, 'other'), 'existing')
  await assert.rejects(drive.fetchDrive(target), /目錄/)
  assert.equal(state.calls.length, 0)
})
