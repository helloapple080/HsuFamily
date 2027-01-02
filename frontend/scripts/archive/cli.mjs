import { createPrivateKey, createPublicKey } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { lstat, mkdir, readFile, rmdir, statfs, writeFile } from 'node:fs/promises'
import ts from 'typescript'
import { checkProfile } from '../free-profile.mjs'
import { exportSql, operations } from './cloudflare.mjs'
import { snapshot, verify, listFiles, extractOriginal } from './snapshot.mjs'
import { syncDrive, fetchDrive, driveUsage } from './drive.mjs'
import { previewRetention, applyRetention } from './retention.mjs'
import { archive, restore, originalReader, isFull } from './workflow.mjs'

process.umask(0o077)
const [command, manifest, revision] = process.argv.slice(2)
const base = join(homedir(), 'Library', 'Application Support', 'HsuFamily-Archive')
const dir = join(base, 'snapshots')
const lock = join(base, 'running')
const config = join(base, 'drive.conf')
const stateFile = join(base, 'latest.json')
const api = operations()
const services = { ...api, snapshot, verify, listFiles, syncDrive, fetchDrive }
let stage = '設定'
let publish = false

async function privateItem(path, directory = false) {
  const item = await lstat(path)
  if (item.uid !== process.getuid() || (item.mode & 0o077) ||
      !(directory ? item.isDirectory() : item.isFile())) throw new Error('設定權限有誤')
}

async function readState() {
  try {
    await privateItem(stateFile)
    return JSON.parse(await readFile(stateFile,'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
}

async function main() {
  const keys = process.env.HSU_ARCHIVE_KEYS
  if (!keys || !['local','daily','activate','verify','restore','extract','preview','rotate'].includes(command)) {
    throw new Error('參數有誤')
  }
  const identity = join(keys, 'recovery.agekey')
  const privateKey = join(keys, 'original.pem')
  await privateItem(keys, true)
  await privateItem(identity)
  await privateItem(privateKey)
  const key = createPrivateKey(await readFile(privateKey))
  const checkOriginal = originalReader(key)
  const opts = { identity, checkOriginal, dir, manifest, config }
  if (['verify','restore','extract'].includes(command)) {
    stage = '還原'
    if (command === 'extract') {
      const bytes = await extractOriginal({ ...opts, revision })
      const target = join(base, 'recovered-'+revision+'.bin')
      await writeFile(target,bytes,{mode:0o600,flag:'wx'})
      console.log('已在備份主目錄另存原圖（含可能的定位），請妥善保管。')
    } else {
      const {files} = command === 'verify' ? await verify(opts) : await restore(services, opts)
      console.log('已隔離還原並驗證 '+files.length+' 個加密檔，未變更線上資料。')
    }
    return
  }
  if ((manifest && command !== 'rotate') || revision) throw new Error('參數有誤')
  const settings = new URL('../../wrangler.staging.local.jsonc', import.meta.url)
  const parsed = ts.parseConfigFileTextToJson('private.json', await readFile(settings,'utf8'))
  const publicKey = createPublicKey(key).export({type:'spki',format:'der'}).toString('base64')
  if (parsed.error || !checkProfile(parsed.config) || !parsed.config.kv_namespaces ||
      parsed.config.vars.ARCHIVE_RECIPIENT !== publicKey) throw new Error('站點或公鑰不符')
  const state = await readState()
  const now = new Date()
  const rotation = async () => {
    if (state.result !== 'verified' || !state.cloud) throw new Error('請先完成雲端備份')
    const pinsFile = join(base,'pins.json')
    let pins = []
    try {
      await privateItem(pinsFile)
      pins = JSON.parse(await readFile(pinsFile,'utf8'))
      if (!Array.isArray(pins)) throw new Error('保留清單錯誤')
    } catch (error) { if (error.code !== 'ENOENT') throw error }
    const settings={...opts,latest:state.manifest,now:new Date(),pins}
    return command === 'rotate' ? applyRetention(settings,manifest) : previewRetention(settings)
  }
  if (command === 'preview' || command === 'rotate') {
    stage = '保留規則檢查'
    const report = await rotation()
    console.log(JSON.stringify(report,null,2))
    return
  }
  const cloud = command === 'activate' || (command === 'daily' && state.cloud === true)
  publish = command !== 'local'
  const full = command !== 'daily' || isFull(now,state.fullAt)
  const disk = await statfs(base)
  if (disk.bavail * disk.bsize < 2 * 1024 ** 3) throw new Error('本機儲存空間不足')
  stage = '備份'
  const hasStaged = publish && await api.reconcile(checkOriginal)
  const sql = await exportSql()
  const result = await archive(services, { ...opts, cloud, sql, full, readKv:api.readKv, hasStaged })
  console.log('還原驗證成功：'+ result.manifest+' · '+(full ? '完整' : '增量')+' · '+(cloud ? '已核對 Drive' : '僅本機'))
  if (publish) {
    await writeFile(stateFile, JSON.stringify({...result,cloud,at:now.toISOString(),fullAt:full?now.toISOString():state.fullAt}))
    stage = '更新站內狀態'
    await api.status(result.result)
    try {
      const usage = cloud ? await driveUsage(opts) : undefined
      let preview
      if (full && cloud) {
        Object.assign(state,result,{cloud})
        preview = (await rotation().catch(()=>null))?.drive
      }
      await api.health(result.result,usage,preview)
    } catch {
      console.error('備份完成，未能更新容量統計。')
    }
  }
}

async function start() {
  await mkdir(base,{mode:0o700,recursive:true})
  await privateItem(base,true)
  await mkdir(dir,{mode:0o700,recursive:true})
  await privateItem(dir,true)
  await mkdir(lock,{mode:0o700})
  try {
    await main()
  } catch (error) {
    const result = error.message === 'drive_error' ? 'drive_error' : 'failed'
    if (publish) {
      await api.status(result).catch(()=>{})
      await api.health(result).catch(()=>{})
    }
    if (result === 'drive_error') stage = 'Drive 容量、權限、傳輸或還原'
    throw error
  } finally {
    await rmdir(lock)
  }
}

start().catch(()=>{
  console.error(stage+'未完成。請檢查專用資料夾、金鑰、授權與可用空間，保留原檔，不要手動清空暫存。')
  process.exitCode = 1
})
