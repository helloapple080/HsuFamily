import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const manifestPattern = /^manifest-\d{17}-[a-f0-9]{16}\.age$/
const blobPattern = /^blob-[a-f0-9]{64}-[a-f0-9]{64}\.age$/
const digestPattern = /^[a-f0-9]{64}$/
const keyPattern = /^(?:gallery|original)\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const sha256 = data => createHash('sha256').update(data).digest('hex')

export function isArchiveFile(name) {
  return typeof name === 'string' && (manifestPattern.test(name) ||
    /^db-\d{17}-[a-f0-9]{16}\.age$/.test(name) || blobPattern.test(name))
}

function ensure(condition, message = '加密備份驗證失敗') {
  if (!condition) throw new Error(message)
}

// 只在記憶體處理明文；不把子程序錯誤、SQL 或圖片內容寫入日誌。
function age(command, args, input) {
  const result = spawnSync(command, args, { input, maxBuffer: 512 * 1024 * 1024, timeout: 120_000 })
  ensure(result.status === 0 && result.stdout?.length, 'age 無法加解密，請確認工具、金鑰與檔案')
  return result.stdout
}

async function decrypt(dir, file, identity) {
  const path = join(dir, file)
  ensure((await lstat(path)).isFile())
  return age('age', ['-d', '-i', identity], await readFile(path))
}

// 0006 整庫匯出應含全部應用表、索引和撤權觸發器；舊 R2 參照無法由 KV 補回。
const requiredSchema = [
  'portal_access', 'portal_records', 'portal_photos', 'portal_household_notes', 'portal_gallery', 'portal_reminders',
  'portal_records_creator', 'portal_members_order', 'portal_active_members_order', 'portal_itineraries_cursor',
  'portal_worship_order', 'portal_events_overlap', 'portal_events_repeat', 'portal_household_recent',
  'portal_household_creator', 'portal_gallery_note', 'portal_gallery_record', 'portal_cancel_reminders',
]

function restoreIndex(sql, inspectSchema) {
  const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false })
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(sql)
    // 不允許外部檔案、改寫暫存位置或將記憶體資料庫匯出到磁碟。
    const commands = text.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]/g, ' ')
    ensure(!text.includes('\0') && !/\b(?:attach|vacuum|temp_store|temp_store_directory|data_store_directory)\b/i.test(commands))
    db.exec('PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF;')
    db.exec(text)
    const schema = new Set(db.prepare('SELECT name FROM sqlite_schema').all().map(row => row.name))
    ensure(requiredSchema.every(name => schema.has(name)))
    ensure(db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok')
    ensure(!db.prepare('PRAGMA foreign_key_check').get())
    ensure(!db.prepare('SELECT 1 FROM portal_photos LIMIT 1').get())
    if (inspectSchema) {
      const objects = db.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY type, name').all()
      inspectSchema(sha256(JSON.stringify(objects)))
    }
    const rows = db.prepare('SELECT revision, bytes, state FROM portal_gallery ORDER BY revision').all()
    for (const row of rows) {
      row.key = 'gallery/' + row.revision
      ensure(keyPattern.test(row.key) && row.state === 'ready')
    }
    if (schema.has('portal_originals')) {
      const originals = db.prepare('SELECT revision, bytes, sha256, state FROM portal_originals ORDER BY revision').all()
      for (const row of originals) {
        row.key = 'original/' + row.revision
        ensure(keyPattern.test(row.key) && digestPattern.test(row.sha256))
        ensure(['ready', 'removing', 'archived'].includes(row.state))
        rows.push(row)
      }
    }
    return rows
  } catch {
    throw new Error('D1 還原或結構檢查失敗，請確認完整匯出、外鍵與照片狀態')
  } finally {
    db.close()
  }
}

// 第一道雜湊定位不可變的版本，第二道綁定鍵和內容，避免重用被對調的等長密文。
function blobName(key, data) {
  const bound = createHash('sha256').update(key).update(data).digest('hex')
  return `blob-${sha256(key)}-${bound}.age`
}

async function readManifest({ dir, identity, manifest }, pending = false) {
  ensure(typeof manifest === 'string' && manifestPattern.test(manifest))
  const data = await decrypt(dir, pending ? manifest + '.part' : manifest, identity)
  try {
    const { version, database, blobs } = JSON.parse(data.toString('utf8'))
    ensure(version === 1 && database.file === manifest.replace('manifest-', 'db-') && digestPattern.test(database.sha256))
    ensure(Array.isArray(blobs) && blobs.every(blob => typeof blob.file === 'string' && blobPattern.test(blob.file) &&
      digestPattern.test(blob.sha256) && keyPattern.test(blob.key) && Number.isSafeInteger(blob.bytes) && blob.bytes > 0))
    const files = [database.file, ...blobs.map(blob => blob.file), manifest]
    ensure(new Set(files).size === files.length)
    return { database, blobs, files }
  } catch {
    throw new Error('加密清單格式不符')
  }
}

export async function listFiles(options) {
  return (await readManifest(options)).files
}

export async function validateJpeg(data) {
  try {
    const photo = sharp(data, { limitInputPixels: 1280 ** 2 })
    const meta = await photo.metadata()
    ensure(meta.format === 'jpeg' && meta.width <= 1280 && meta.height <= 1280)
    await photo.raw().toBuffer()
  } catch {
    throw new Error('照片不是可還原的家庭 JPEG')
  }
}

async function restore(options, pending, inspectSchema) {
  const { dir, identity } = options
  const { database, blobs, files } = await readManifest(options, pending)
  const sql = await decrypt(dir, database.file, identity)
  ensure(sha256(sql) === database.sha256)
  const rows = restoreIndex(sql, inspectSchema)
  ensure(rows.length === blobs.length)
  const originals = []
  for (const [i, { key, bytes, revision, sha256: digest, state }] of rows.entries()) {
    const blob = blobs[i]
    ensure(blob.key === key && blob.bytes === bytes)
    const data = await decrypt(dir, blob.file, identity)
    ensure(data.length === bytes && blobName(key, data) === blob.file && sha256(data) === blob.sha256)
    if (digest) {
      ensure(blob.sha256 === digest)
      if (options.checkOriginal) ensure(await options.checkOriginal(revision, data) !== false, '原圖驗證失敗')
      if (state !== 'archived') originals.push({ revision, sha256: digest })
    } else {
      await validateJpeg(data)
    }
  }
  return { files, originals }
}

export async function verify(options) {
  return restore(options, false)
}

// 比對還原後的結構，連未標記的舊版遷移也能保留前後兩份；不輸出 SQL 或欄位內容。
export async function verifyForRetention(options) {
  let schema
  const {files} = await restore(options, false, digest => { schema = digest })
  return {manifest: options.manifest, files, schema}
}

export async function extractOriginal({ dir, identity, manifest, revision, checkOriginal }) {
  let result
  await verify({
    dir, identity, manifest,
    async checkOriginal(id, data) {
      const plaintext = await checkOriginal(id, data)
      ensure(Buffer.isBuffer(plaintext) && plaintext.length, '原圖解密失敗')
      if (id === revision) result = plaintext
    },
  })
  ensure(result, '快照內沒有這個版本的原圖')
  return result
}

export async function snapshot({ dir, identity, sql, readKv, checkOriginal, full = false, now = new Date() }) {
  await mkdir(dir, { mode: 0o700, recursive: true })
  const root = await realpath(dir)
  const project = await realpath(fileURLToPath(new URL('../../../', import.meta.url)))
  ensure(root !== project && !root.startsWith(project + sep) && !(await realpath(identity)).startsWith(root + sep),
    '請將備份目錄放在專案外，金鑰另行保管')
  const rows = restoreIndex(sql)
  const recipient = age('age-keygen', ['-y', identity]).toString().trim()
  const save = async (file, data) => {
    const encrypted = age('age', ['-r', recipient], data)
    await writeFile(join(dir, file + '.part'), encrypted, { mode: 0o600, flag: 'wx' })
  }
  const publish = file => rename(join(dir, file + '.part'), join(dir, file))
  const cache = new Map()
  for (const file of await readdir(dir)) {
    if (!blobPattern.test(file)) continue
    const id = file.split('-')[1]
    ensure(!cache.has(id), '同一版本有多份不一致的照片')
    cache.set(id, file)
  }
  const blobs = []
  for (const { key, bytes, sha256: digest, state } of rows) {
    const existing = cache.get(sha256(key))
    // 清理中或已歸檔的原圖不能再依賴 KV，必須從已驗證的備份取回。
    ensure(state === 'ready' || existing, '缺少已歸檔原圖，請先從雲端取回密文')
    const data = existing && (!full || state !== 'ready') ? await decrypt(dir, existing, identity) : await readKv(key)
    ensure(Buffer.isBuffer(data) && data.length === bytes, '照片缺失或大小不符')
    const checksum = sha256(data)
    ensure(!digest || checksum === digest, '原圖內容與 D1 不符')
    const file = blobName(key, data)
    if (existing) {
      ensure(existing === file, '照片內容與舊版本不一致')
    } else {
      if (!digest) await validateJpeg(data)
      await save(file, data)
      await publish(file)
    }
    blobs.push({ key, bytes, file, sha256: checksum })
  }
  const id = now.toISOString().replace(/\D/g, '') + '-' + randomBytes(8).toString('hex') + '.age'
  const manifest = 'manifest-' + id
  const database = { file: 'db-' + id, sha256: sha256(sql) }
  await writeFile(join(dir, database.file), age('age', ['-r', recipient], sql), { mode: 0o600, flag: 'wx' })
  try {
    await save(manifest, Buffer.from(JSON.stringify({ version: 1, full, database, blobs })))
    try {
      // 用即將發行的密文重新還原，驗收前不讓上傳工具看到完整清單。
      const { files } = await restore({ dir, identity, manifest, checkOriginal }, true)
      await publish(manifest)
      return { manifest, files }
    } catch (error) {
      await unlink(join(dir, manifest + '.part'))
      throw error
    }
  } catch (error) {
    await unlink(join(dir, database.file))
    throw error
  }
}
