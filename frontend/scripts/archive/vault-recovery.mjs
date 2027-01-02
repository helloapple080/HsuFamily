import { isDeepStrictEqual } from 'node:util'
import { createPrivateKey, createHash } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile, lstat, realpath } from 'node:fs/promises'
import { join, dirname, basename, isAbsolute, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { compactDecrypt } from 'jose'
import ts from 'typescript'
import { z } from 'zod'
import { checkProfile } from '../free-profile.mjs'
import { originalReader } from './workflow.mjs'
import { validateJpeg } from './snapshot.mjs'
import { wrangler } from './cloudflare.mjs'

const root = new URL('../../',import.meta.url)
const tables=['portal_access','portal_records','portal_household_notes','portal_photos',
  'portal_gallery','portal_reminders','portal_originals']
const digest=raw=>createHash('sha256').update(raw).digest('hex')
function ensure(ok) {
  if (!ok) throw new Error('備援驗證失敗')
}

export function profile(primary, id, template) {
  const [db]=primary.d1_databases
  ensure(z.uuid().safeParse(id).success && id!==db.database_id && primary.kv_namespaces && primary.vars.ARCHIVE_RECIPIENT)
  return {name:'hsu-family-vault',main:'edge/vault.ts',compatibility_date:template.compatibility_date,
    workers_dev:false,preview_urls:false,send_metrics:false,triggers:{crons:['*/5 * * * *']},
    d1_databases:[db,{binding:'VAULT',database_name:'hsu-family-vault',database_id:id,migrations_dir:'edge/vault-schema'}],
    kv_namespaces:primary.kv_namespaces,vars:{ARCHIVE_RECIPIENT:primary.vars.ARCHIVE_RECIPIENT}}
}

async function settings() {
  const read=async name=>readFile(new URL('wrangler.'+name+'.jsonc',root),'utf8')
  const primary=ts.parseConfigFileTextToJson('primary.json',await read('staging.local'))
  const vault=JSON.parse(await read('vault.local'))
  ensure(!primary.error && checkProfile(primary.config))
  const expected=profile(primary.config,vault.d1_databases[1].database_id,JSON.parse(await read('vault')))
  ensure(isDeepStrictEqual(expected,vault))
}

const validName=/^(day\/\d{4}-\d\d-\d\d|(?:original|gallery)\/[a-f0-9-]{36})$/
export function fromDownload(dir) {
  ensure(isAbsolute(dir))
  return async name=>{
    ensure(validName.test(name))
    const file=join(dir,name.replace('/','-')+'.jwe')
    const stat=await lstat(file)
    ensure(stat.isFile() && stat.size>0 && stat.size<=6*1024*1024)
    return readFile(file,'utf8')
  }
}

async function remote(name) {
  ensure(validName.test(name))
  const sql="SELECT part,data,bytes,digest FROM vault_parts JOIN vault_files USING(name) WHERE verified=1 AND name='"+
    name+"' ORDER BY part"
  const [result]=JSON.parse((await wrangler(['d1','execute','VAULT','--json','--command',sql],true)).toString())
  ensure(result.success && result.results.length && result.results.every((part,i)=>part.part===i))
  const text=result.results.map(part=>part.data).join('')
  ensure(text.length===result.results[0].bytes && digest(text)===result.results[0].digest)
  return text
}

async function unseal(raw,key,name) {
  const {protectedHeader,plaintext}=await compactDecrypt(raw,key,{
    keyManagementAlgorithms:['RSA-OAEP-256'],contentEncryptionAlgorithms:['A256GCM'],
  })
  ensure(protectedHeader.kid===name)
  return Buffer.from(plaintext)
}

async function rebuild(db, data) {
  const migrations=new URL('edge/migrations/',root)
  const files=(await readdir(migrations)).filter(name=>/^000[1-8]_.*\.sql$/.test(name)).sort()
  ensure(files.length===8)
  for (const file of files) db.exec(await readFile(new URL(file,migrations),'utf8'))
  ensure(Object.keys(data).length===tables.length && data.portal_photos.length===0)
  let rows=0
  for (const table of tables) {
    const columns=db.prepare('PRAGMA table_info('+table+')').all().map(col=>col.name)
    const sql='INSERT INTO '+table+' ('+columns.join(',')+') VALUES ('+columns.map(()=>'?').join(',')+')'
    const insert=db.prepare(sql)
    ensure(Array.isArray(data[table]) && data[table].length<=2500)
    for (const row of data[table]) {
      insert.run(...columns.map(name=>row[name] ?? null))
      rows++
    }
  }
  ensure(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok' && !db.prepare('PRAGMA foreign_key_check').get())
  return rows
}

// 驗證時不落地；只有明確指定新目錄才匯出。無遠端寫入或還原到正式站的命令。
export async function recover({date,key,read=remote,out}) {
  ensure(z.iso.date().safeParse(date).success)
  const day='day/'+date
  const original=originalReader(key)
  const raw=await unseal(await read(day),key,day)
  const snapshot=JSON.parse(raw.toString('utf8'))
  const {files,tables:data}=snapshot
  ensure(snapshot.version===1 && snapshot.day===day &&
    new Date(Date.parse(snapshot.at)+8*3600000).toISOString().slice(0,10)===date)
  const db=new DatabaseSync(':memory:')
  try {
    const rows=await rebuild(db,data)
    const expected=new Map()
    for(const row of data.portal_originals) expected.set('original/'+row.revision,row)
    for(const row of data.portal_gallery) expected.set('gallery/'+row.revision,row)
    ensure(Array.isArray(files) && files.length===expected.size)
    if(out) {
      ensure(isAbsolute(out))
      const target=join(await realpath(dirname(out)),basename(out))
      ensure(!(target+sep).startsWith(await realpath(new URL('../',root))+sep))
      await mkdir(target,{mode:0o700})
      out=target
    }
    for(const {name,bytes,digest:hash} of files) {
      ensure(expected.has(name) && /^(gallery|original)\/[a-f0-9-]{36}$/.test(name))
      const row=expected.get(name)
      expected.delete(name)
      const payload=await read(name)
      ensure(payload.length===bytes && digest(payload)===hash)
      if(name.startsWith('original/')) {
        ensure(hash===row.sha256 && bytes===row.bytes)
        await original(row.revision,payload)
      } else {
        const jpeg=await unseal(payload,key,name)
        ensure(jpeg.length===row.bytes)
        await validateJpeg(jpeg)
        if(out) await writeFile(join(out,row.revision+'.jpg'),jpeg,{flag:'wx',mode:0o600})
      }
      if(out && name.startsWith('original/')) await writeFile(join(out,row.revision+'.jwe'),payload,{flag:'wx',mode:0o600})
    }
    if(out) {
      db.prepare('VACUUM INTO ?').run(join(out,'portal.sqlite'))
      await writeFile(join(out,'snapshot.json'),raw,{flag:'wx',mode:0o600})
    }
    return {rows,media:files.length}
  } finally { db.close() }
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  process.umask(0o077)
  try {
    const [mode,date,out]=process.argv.slice(2)
    const source=process.env.HSU_VAULT_DOWNLOAD
    if(!source || mode==='check') await settings()
    if(mode==='check') console.log('已核對私人站、專用備援庫、排程及公鑰，沒有公開入口。')
    else {
      ensure((mode==='verify' && !out) || (mode==='export' && out))
      const file=join(process.env.HSU_ARCHIVE_KEYS,'original.pem')
      const stat=await lstat(file)
      ensure(stat.isFile() && !(stat.mode & 0o077) && stat.uid===process.getuid())
      const key=createPrivateKey(await readFile(file))
      const {rows,media}=await recover({date,key,out,read:source?fromDownload(source):remote})
      console.log('已隔離還原 '+rows+' 筆、驗證 '+media+' 個媒體，未寫入線上資料。')
    }
  } catch {
    console.error('未完成，請查設定、日期、私鑰、授權及備援完整性。未完成的輸出可能含私人資料，請勿當成完整備份。')
    process.exitCode=1
  }
}
