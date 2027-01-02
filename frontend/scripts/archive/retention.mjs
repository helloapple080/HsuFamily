import { createHash } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { driveArchive } from './drive.mjs'
import { isArchiveFile, listFiles, verifyForRetention } from './snapshot.mjs'

const day = 86_400_000
const limits = { local: [7, 4, 0, 0], drive: [14, 8, 12, 5] }

function ensure(condition, message = '輪替清單不完整或不一致') {
  if (!condition) throw new Error(message)
}

// 檔名是 UTC 時間；先往返驗證日期，避免溢位自動進到下個月。
function timestamp(name) {
  ensure(isArchiveFile(name) && name.startsWith('manifest-'))
  const value = name.slice(9, 26)
  const iso = value.replace(/(....)(..)(..)(..)(..)(..)(...)/, '$1-$2-$3T$4:$5:$6.$7Z')
  const date = new Date(iso)
  ensure(Number.isFinite(+date) && date.toISOString() === iso)
  return +date
}

function buckets(time) {
  const date = new Date(time + 8 * 3600000)
  const iso = date.toISOString()
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
  return [iso.slice(0, 10), date.toISOString().slice(0, 10), iso.slice(0, 7), iso.slice(0, 4)]
}

// 只接受已通過還原的快照；每個週期獨立取最近有備份的日期（週一換週）。
export function planRetention({ snapshots, target, now, pins = [] }) {
  ensure(Object.hasOwn(limits, target) && snapshots.length > 0 && Number.isFinite(+now))
  const points = snapshots.map(s => ({...s, time: timestamp(s.manifest)})).sort((a,b) => b.time - a.time)
  const keep = new Set(pins)
  const periods = limits[target].map(() => new Set())
  const lastReference = new Set()
  for (const [i, item] of points.entries()) {
    const next = points[i - 1]
    ensure(item.time <= now && item.time !== next?.time && item.schema)
    if (next && item.schema !== next.schema) {
      keep.add(item.manifest)
      keep.add(next.manifest)
    }
    for (const [index, key] of buckets(item.time).entries()) {
      const seen = periods[index]
      if (seen.size >= limits[target][index] || seen.has(key)) continue
      seen.add(key)
      keep.add(item.manifest)
    }
    // 連同最後引用的清單、資料庫一起保留，避免下輪無從判斷孤立照片的日期。
    for (const file of item.files) {
      if (!file.startsWith('blob-') || lastReference.has(file)) continue
      if (now - item.time <= 90 * day) keep.add(item.manifest)
      lastReference.add(file)
    }
  }
  const retained = new Set(points.filter(p => keep.has(p.manifest)).flatMap(p => p.files))
  const expired = points.filter(p => !keep.has(p.manifest))
  const manifests = expired.map(p => p.manifest)
  const data = new Set(expired.flatMap(p => p.files).filter(name => !retained.has(name) && !name.startsWith('manifest-')))
  return { manifests, files: [...manifests, ...data] }
}

async function localIndex(dir) {
  const entries = new Map()
  ensure((await lstat(dir)).isDirectory())
  for (const name of (await readdir(dir)).sort()) {
    const path = join(dir,name)
    const info = await lstat(path)
    ensure(info.isFile() && !name.endsWith('.part'))
    const digest = isArchiveFile(name) ? createHash('sha256').update(await readFile(path)).digest('hex') : null
    entries.set(name,{size:info.size,digest})
  }
  return entries
}

const serialize = entries => JSON.stringify([...entries])
async function inspect(opts, target, entries, fetch) {
  const snapshots = []
  const used = new Set()
  const collect = async file => {
    ensure(entries.has(file))
    if (!used.has(file)) await fetch?.(file)
    used.add(file)
  }
  for (const manifest of entries.keys()) {
    if (!isArchiveFile(manifest) || !manifest.startsWith('manifest-')) continue
    const settings = {...opts,manifest}
    await collect(manifest)
    for (const name of await listFiles(settings)) await collect(name)
    snapshots.push(await verifyForRetention(settings))
  }
  ensure(used.has(opts.latest))
  const {files, manifests} = planRetention({...opts,snapshots,target})
  ensure(!files.includes(opts.latest))
  return {files,manifests,expired:manifests.length,kept:snapshots.length-manifests.length,
    snapshots:snapshots.length,unknown:entries.size-used.size,
    bytes:files.reduce((n,name)=>n+entries.get(name).size,0),
    blobs:files.filter(name=>name.startsWith('blob-')).length}
}

async function review(opts, approval) {
  const {dir,latest,now,pins=[]} = opts
  ensure(now - timestamp(latest) >= 0 && now - timestamp(latest) < day)
  const remote = driveArchive(opts)
  const disk = await localIndex(dir)
  const cloud = await remote.list()
  for (const pin of pins) ensure(timestamp(pin) && (disk.has(pin) || cloud.has(pin)))
  const local = await inspect(opts,'local',disk)
  const temp = await mkdtemp(join(tmpdir(),'family-review-'))
  try {
    const drive = await inspect({...opts,dir:temp},'drive',cloud,name=>remote.download(name,temp,cloud.get(name)))
    ensure(serialize(disk) === serialize(await localIndex(dir)) && serialize(cloud) === serialize(await remote.list()))
    const digest = createHash('sha256').update(JSON.stringify([latest,pins,buckets(+now)[0],
      [...disk],[...cloud],local,drive])).digest('hex')
    if (approval !== undefined) {
      ensure(approval === digest)
      const quarantine = join(dirname(dir),'quarantine-'+digest)
      if (local.files.length) await mkdir(quarantine,{mode:0o700})
      for (const name of drive.files) {
        await remote.trash(name,cloud)
        cloud.delete(name)
      }
      ensure(serialize(disk) === serialize(await localIndex(dir)))
      for (const name of local.files) await rename(join(dir,name), join(quarantine,name))
    }
    return {local,drive,approval:digest}
  } finally {
    await rm(temp,{recursive:true,force:true})
  }
}

export const previewRetention = opts => review(opts)
export async function applyRetention(opts, approval) {
  ensure(typeof approval === 'string' && /^[a-f0-9]{64}$/.test(approval))
  return review(opts,approval)
}
