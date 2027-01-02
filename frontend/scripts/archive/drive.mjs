import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, constants, link, lstat, mkdtemp, open, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { isArchiveFile } from './snapshot.mjs'

const remote = 'hsufamily-drive:'
const folder = 'HsuFamily-Archive-v1'
const archive = remote + folder
const executeFile = promisify(execFile)
const ageHeader = Buffer.from('age-encryption.org/v1\n-> ')

function checkFiles(files) {
  if (!Array.isArray(files) || !files.length || new Set(files).size !== files.length ||
      !files.every(isArchiveFile)) throw new Error('備份檔名不符或重複')
}

async function validateConfig(path) {
  const invalid = new Error('請使用本人專用的 rclone 設定檔（600、單一 hsufamily-drive、drive.file）')
  const info = await lstat(path).catch(() => null)
  if (!info?.isFile() || info.uid !== process.getuid() || (info.mode & 0o077) || info.size > 65536) throw invalid
  const text = await readFile(path, 'utf8').catch(() => { throw invalid })
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  if (lines.shift() !== '[hsufamily-drive]') throw invalid
  const values = new Map()
  for (const line of lines) {
    const match = /^(type|token|client_id|client_secret|scope|team_drive|root_folder_id|service_account_file)\s*=\s*(.*)$/.exec(line)
    if (!match || values.has(match[1])) throw invalid
    values.set(match[1], match[2])
  }
  if (values.get('type') !== 'drive' || values.get('scope') !== 'drive.file' || !values.get('token') ||
      values.get('team_drive') || values.get('service_account_file') ||
      ![undefined, '', 'root'].includes(values.get('root_folder_id'))) throw invalid
}

function connect(config, execute = executeFile) {
  if (!config) throw new Error('缺少專用設定檔')
  const path = resolve(config)
  // 不繼承可能改寫遠端或開啟記錄的環境變數，不回傳含路徑或權杖的程序錯誤。
  return async (command, ...args) => {
    await validateConfig(path)
    try {
      const { stdout } = await execute('rclone', [command, ...args, '--config', path,
        '--ask-password=false', '--drive-skip-shortcuts', '--drive-auth-owner-only', '--drive-scope', 'drive.file',
      ], { env: { PATH: process.env.PATH }, maxBuffer: 32 * 1024 * 1024 })
      if (command === 'lsjson' || command === 'about') return JSON.parse(stdout)
    } catch {
      throw new Error('rclone ' + command + ' 失敗；請核對設定、授權與網路')
    }
  }
}

async function fingerprint(path, stage) {
  if (!(await lstat(path)).isFile()) throw new Error('只接受一般檔案')
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  let output
  try {
    const header = Buffer.alloc(ageHeader.length)
    await file.read(header, 0, header.length, 0)
    if (!header.equals(ageHeader)) throw new Error('檔案不是二進位 age 格式')
    if (stage) output = await open(stage, 'wx', 0o600)
    const hash = createHash('md5')
    let size = 0
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      hash.update(chunk)
      size += chunk.length
      if (output) await output.writeFile(chunk)
    }
    return { size, md5: hash.digest('hex') }
  } finally {
    await Promise.all([file.close(), output?.close()])
  }
}

async function inspect(run, path, ...flags) {
  const rows = await run('lsjson', path, '--metadata', '--drive-metadata-permissions', 'read', ...flags)
  if (!Array.isArray(rows)) throw new Error('Drive 清單格式不符')
  const entries = new Map()
  for (const row of rows) {
    if (!row?.Name || row.Path !== row.Name || entries.has(row.Name)) throw new Error('Drive 路徑不符或重複')
    const metadata = row.Metadata
    // rclone 可能把擁有者只列在 owner；任何其他存取權都拒絕。
    if (!metadata?.owner || (metadata.permissions !== undefined && !ownerOnly(metadata.permissions))) {
      throw new Error('無法確認 Drive 項目未共用')
    }
    entries.set(row.Name, row)
  }
  return entries
}

function ownerOnly(permissions) {
  try {
    const rows = JSON.parse(permissions)
    return Array.isArray(rows) && rows.every(p => p.role === 'owner' && p.type === 'user')
  } catch {
    return false
  }
}

async function hasFolder(run) {
  const rows = await inspect(run, remote, '--include', '/' + folder, '--include', '/' + folder + '/')
  if (!rows.has(folder)) return false
  if (rows.get(folder).IsDir !== true) throw new Error('Drive 備份路徑不是資料夾')
  return true
}

function inventory(run) {
  return inspect(run, archive, '--hash', '--hash-type', 'md5')
}

function verify(row, local) {
  if (row?.IsDir !== false || row.Size !== local.size || row.Hashes?.md5 !== local.md5) {
    throw new Error('Drive 密文校驗失敗，已停止傳輸')
  }
}

// 只傳遞私有副本；避免配額查詢後有人替換來源，讓 rclone 重新開啟未驗證的檔案。
async function upload(run, base, name, expected) {
  const outgoing = await mkdtemp(join(tmpdir(), 'family-drive-'))
  try {
    const path = join(outgoing, name)
    const copy = await fingerprint(join(base, name), path)
    if (copy.size !== expected.size || copy.md5 !== expected.md5) throw new Error('備份來源校驗失敗')
    await run('copyto', path, archive + '/' + name, '--immutable', '--checksum')
  } finally {
    await rm(outgoing, { recursive: true, force: true })
  }
}

export async function syncDrive({ config, dir, files, execute }) {
  checkFiles(files)
  const manifest = files.at(-1)
  const db = manifest.replace(/^manifest-/, 'db-')
  if (!manifest.startsWith('manifest-') || !files.includes(db) ||
      files.slice(0, -1).some(name => name !== db && !name.startsWith('blob-'))) {
    throw new Error('需提供同一份備份，清單必須排在最後')
  }
  const base = resolve(dir)
  if (!(await lstat(base)).isDirectory()) throw new Error('備份目錄不符')
  const local = new Map()
  for (const name of files) local.set(name, await fingerprint(join(base, name)))
  const run = connect(config, execute)
  const exists = await hasFolder(run)
  const rows = exists ? await inventory(run) : new Map()
  const pending = []
  let bytes = 0
  for (const [name, info] of local) {
    if (rows.has(name)) verify(rows.get(name), info)
    else {
      pending.push(name)
      bytes += info.size
    }
  }
  const quota = await run('about', remote, '--json')
  if (!Number.isSafeInteger(quota?.free) || quota.free < bytes) throw new Error('Drive 容量不足或未知')
  if (!exists) {
    await run('mkdir', archive)
    if (!await hasFolder(run)) throw new Error('無法確認 Drive 備份資料夾')
  }

  const sendManifest = pending.includes(manifest)
  const data = pending.filter(name => name !== manifest)
  for (const name of data) await upload(run, base, name, local.get(name))
  if (data.length && sendManifest) {
    const after = await inventory(run)
    for (const name of files.slice(0, -1)) verify(after.get(name), local.get(name))
  }
  if (sendManifest) await upload(run, base, manifest, local.get(manifest))
  if (pending.length) {
    const final = await inventory(run)
    for (const [name, info] of local) verify(final.get(name), info)
  }
  return { uploaded: pending.length, skipped: files.length - pending.length, bytes }
}

export async function fetchDrive({ config, dir, files, execute }) {
  checkFiles(files)
  const base = resolve(dir)
  const info = await lstat(base)
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) {
    throw new Error('請使用私人還原目錄')
  }
  // 第二階段只允許留有第一階段下載的清單，兩次都不可覆寫。
  const existing = await readdir(base)
  if (existing.length) {
    const [name] = existing
    if (existing.length !== 1 || !isArchiveFile(name) || !name.startsWith('manifest-') ||
        files.includes(name) || !(await lstat(join(base, name))).isFile() ||
        !files.includes(name.replace(/^manifest-/, 'db-'))) throw new Error('還原目錄非空或清單不符')
  }
  const run = connect(config, execute)
  if (!await hasFolder(run)) throw new Error('找不到 Drive 備份資料夾')
  const rows = await inventory(run)
  if (files.some(name => rows.get(name)?.IsDir !== false)) throw new Error('找不到 Drive 備份檔案')

  const incoming = await mkdtemp(join(base, '.incoming-'))
  let bytes = 0
  try {
    for (const name of files) {
      const path = join(incoming, name)
      await run('copyto', archive + '/' + name, path, '--immutable', '--checksum')
      const local = await fingerprint(path)
      verify(rows.get(name), local)
      await chmod(path, 0o600)
      bytes += local.size
    }
    // 以硬連結發布已校驗的檔案，目標若在下載中出現則由檔案系統拒絕覆寫。
    for (const name of files) await link(join(incoming, name), join(base, name))
    return { downloaded: files.length, bytes }
  } finally {
    await rm(incoming, { recursive: true, force: true })
  }
}

export async function driveUsage({config, execute}) {
  const run = connect(config, execute)
  if (!await hasFolder(run)) throw new Error('找不到 Drive 備份資料夾')
  const {free, total} = await run('about', remote, '--json')
  let bytes = 0
  for (const [name, item] of await inventory(run)) {
    if (!isArchiveFile(name)) continue
    if (item.IsDir !== false || !Number.isSafeInteger(item.Size) || item.Size < 1) throw new Error('Drive 大小不明')
    bytes += item.Size
  }
  if (![bytes, free, total].every(Number.isSafeInteger) || free < 0 || total < 1 || free > total) {
    throw new Error('Drive 容量未知')
  }
  return {free, total, bytes}
}

// 輪替只允許專用資料夾內的單一密文；不提供清空、遞迴刪除或任意遠端指令。
export function driveArchive({config, execute}) {
  const run = connect(config, execute)
  return {
    async list() {
      if (!await hasFolder(run)) throw new Error('找不到 Drive 備份資料夾')
      const rows = await inventory(run)
      const result = new Map()
      const ids = new Set()
      for (const name of [...rows.keys()].sort()) {
        const {ID, IsDir, Size, Hashes} = rows.get(name)
        if (typeof ID !== 'string' || !ID || ids.has(ID) || name.endsWith('.part') ||
            (isArchiveFile(name) && (IsDir !== false || !Number.isSafeInteger(Size) || Size <= 0 ||
              !/^[a-f0-9]{32}$/.test(Hashes?.md5)))) throw new Error('Drive 清單不完整')
        ids.add(ID)
        result.set(name, {id:ID, size:Size, md5:Hashes?.md5})
      }
      return result
    },
    async download(name, dir, entry) {
      checkFiles([name])
      const path = join(dir, name)
      await run('copyto', archive + '/' + name, path, '--immutable', '--checksum')
      const copy = await fingerprint(path)
      if (copy.md5 !== entry.md5 || copy.size !== entry.size) throw new Error('Drive 密文校驗失敗')
      await chmod(path, 0o600)
    },
    async trash(name, expected) {
      checkFiles([name])
      if (!expected.has(name) || JSON.stringify([...await this.list()]) !== JSON.stringify([...expected])) {
        throw new Error('Drive 清單已變更')
      }
      await run('deletefile', archive + '/' + name, '--drive-use-trash=true')
    },
  }
}
