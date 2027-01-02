import { CompactEncrypt } from 'jose'
import { replicate, type DriveSecrets } from './vault-drive'
import { archivePublicKey } from '@/lib/hosted/photo-contract'

export interface Bindings extends DriveSecrets {
  DB: D1Database
  VAULT: D1Database
  FAMILY_MEDIA: KVNamespace
  ARCHIVE_RECIPIENT: string
}

const tables = ['portal_access','portal_records','portal_household_notes','portal_photos',
  'portal_gallery','portal_reminders','portal_originals'] as const
const encoder = new TextEncoder()
const limit = 360_000_000
const partSize = 384_000
type Row = Record<string,string | number | null>
interface Media {name: string; bytes: number; digest: string | null}
interface Sealed {name: string; digest: string; bytes: number}
const invalid = () => new Error('備援內容未通過驗證')

async function hash(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256',encoder.encode(text))
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
}

export async function readObject(db: D1Database, name: string) {
  const file = await db.prepare('SELECT bytes,digest FROM vault_files WHERE name=?').bind(name).first<Sealed>()
  if (!file) throw invalid()
  const parts = await db.prepare('SELECT data FROM vault_parts WHERE name=? ORDER BY part').bind(name).all<{data:string}>()
  const text = parts.results.map(p=>p.data).join('')
  if (text.length!==file.bytes || await hash(text)!==file.digest) throw invalid()
  return text
}

async function usage(db: D1Database) {
  return await db.prepare('SELECT coalesce(sum(bytes),0) AS size FROM vault_files').first<number>('size') ?? limit
}

// 不使用 REPLACE；同一個版本永遠不可被改寫。重試時先驗證先前已提交的密文。
async function store(db: D1Database, name: string, raw: string) {
  const old = await db.prepare('SELECT verified FROM vault_files WHERE name=?').bind(name).first<{verified:number}>()
  if (old?.verified) return
  if (!old) {
    if (raw.length > 6*1024*1024 || await usage(db)+raw.length > limit) throw invalid()
    const writes=[db.prepare('INSERT INTO vault_files(name,digest,bytes) VALUES (?,?,?)')
      .bind(name,await hash(raw),raw.length)]
    for (let start=0;start<raw.length;start+=partSize) {
      writes.push(db.prepare('INSERT INTO vault_parts(name,part,data) VALUES (?,?,?)')
        .bind(name,start/partSize,raw.slice(start,start+partSize)))
    }
    await db.batch(writes)
  }
  await readObject(db,name)
  await db.prepare('UPDATE vault_files SET verified=1 WHERE name=?').bind(name).run()
}

async function seal(env: Bindings, name: string, bytes: Uint8Array) {
  return new CompactEncrypt(bytes).setProtectedHeader({alg:'RSA-OAEP-256',enc:'A256GCM',kid:name})
    .encrypt(await archivePublicKey(env.ARCHIVE_RECIPIENT))
}

async function saveMedia(env: Bindings, item: Media) {
  const data=await env.FAMILY_MEDIA.get(item.name,'arrayBuffer')
  if (!data || data.byteLength!==item.bytes) throw invalid()
  let payload: string
  if (item.digest) {
    // 原圖已由裝置加密，保留原封裝，私鑰永遠不交給排程。
    payload=new TextDecoder('utf-8',{fatal:true}).decode(data)
    if (await hash(payload)!==item.digest) throw invalid()
  } else {
    payload=await seal(env,item.name,new Uint8Array(data))
  }
  await store(env.VAULT,item.name,payload)
}

async function safeRows(db: D1Database) {
  // 固定表名允許清單，單次 batch 取得相同交易中的資料。
  const batch = await db.batch<Row>(tables.map(name=>db.prepare('SELECT * FROM '+name+' LIMIT 2501')))
  if (batch.some(r=>!r.success || r.results.length>2500)) throw invalid()
  const rows = Object.fromEntries(tables.map((t,i)=>[t,batch[i].results])) as Record<typeof tables[number],Row[]>
  if (rows.portal_photos.length || rows.portal_gallery.some(p=>p.state!=='ready') ||
      rows.portal_originals.some(p=>p.state==='pending')) throw invalid()
  return rows
}

async function report(env: Bindings, ok: boolean) {
  const bytes = await usage(env.VAULT)
  await env.DB.prepare(`INSERT INTO portal_storage_health(source,checked_at,result,archive_bytes,last_success_at)
    VALUES ('vault',unixepoch(),?,?,CASE WHEN ? THEN unixepoch() END)
    ON CONFLICT(source) DO UPDATE SET checked_at=excluded.checked_at,result=excluded.result,
      archive_bytes=excluded.archive_bytes,last_success_at=coalesce(excluded.last_success_at,last_success_at)`)
    .bind(ok?'verified':'failed',bytes,Number(ok)).run()
}

// 不對外提供讀寫路由。一次最多搬一張；最後才提交依賴這些物件的快照。
export async function runBackup(env: Bindings,date: Date) {
  const day='day/'+new Date(date.getTime()+8*3600000).toISOString().slice(0,10)
  try {
    const committed = await env.VAULT.prepare('SELECT 1 ok FROM vault_files WHERE name=? AND verified=1').bind(day).first()
    const outstanding = await env.DB.prepare(`SELECT revision, bytes, sha256 FROM portal_originals o
      WHERE state IN ('ready','removing') AND NOT EXISTS (
        SELECT 1 FROM portal_vault_receipts r WHERE r.revision=o.revision AND r.sha256=o.sha256
      ) LIMIT 1`).first<{revision:string;bytes:number;sha256:string}>()
    if (outstanding) {
      const {revision,bytes,sha256}=outstanding
      const name='original/'+revision
      const found=await env.VAULT.prepare('SELECT bytes,digest FROM vault_files WHERE name=? AND verified=1')
        .bind(name).first<Sealed>()
      if (!found) await saveMedia(env,{name,bytes,digest:sha256})
      else if (found.bytes!==bytes || found.digest!==sha256) throw invalid()
      await env.DB.prepare('INSERT OR IGNORE INTO portal_vault_receipts(revision,sha256) VALUES (?,?)')
        .bind(revision,sha256).run()
      return
    }
    if (committed) {
      const last = await env.DB.prepare("SELECT checked_at FROM portal_storage_health WHERE source='vault' AND result='verified'").first<number>('checked_at')
      if (!last || new Date(last*1000+8*3600000).toISOString().slice(0,10)!==day.slice(4)) {
        await readObject(env.VAULT,day)
        await report(env,true)
      }
      return
    }
    const rows=await safeRows(env.DB)
    const index=await env.VAULT.prepare("SELECT name,bytes,digest FROM vault_files WHERE verified=1 AND name NOT LIKE 'day/%'").all<Sealed>()
    const existing=new Map(index.results.map(row=>[row.name,row]))
    const wanted: Media[]=[
      ...rows.portal_originals.map(p=>({name:'original/'+p.revision,bytes:Number(p.bytes),digest:String(p.sha256)})),
      ...rows.portal_gallery.map(p=>({name:'gallery/'+p.revision,bytes:Number(p.bytes),digest:null})),
    ]
    const files: Sealed[]=[]
    for (const item of wanted) {
      const found=existing.get(item.name)
      if (!found) return await saveMedia(env,item)
      if (item.digest && (found.digest!==item.digest || found.bytes!==item.bytes)) throw invalid()
      files.push(found)
    }
    const raw=encoder.encode(JSON.stringify({version:1,day,at:date.toISOString(),tables:rows,files}))
    if (raw.byteLength>1_000_000) throw invalid()
    await store(env.VAULT,day,await seal(env,day,raw))
    await report(env,true)
  } catch {
    await report(env,false)
    throw invalid()
  }
}

// 每次至多回讀一件；先送媒體再送快照，沒有專用授權時不接觸 Google。
export async function copyOffsite(env:Bindings, date:Date, transfer=replicate) {
  if(!env.DRIVE_FOLDER_ID && !env.DRIVE_CLIENT_ID && !env.DRIVE_CLIENT_SECRET && !env.DRIVE_REFRESH_TOKEN) return
  const day='day/'+new Date(date.getTime()+8*3600000).toISOString().slice(0,10)
  try {
    const item=await env.VAULT.prepare(`SELECT name,bytes,digest FROM vault_files
      WHERE verified=1 AND replicated_at IS NULL ORDER BY name LIKE 'day/%',created_at,name LIMIT 1`).first<Sealed>()
    if(!item) return
    const {free,total}=await transfer(env,item,await readObject(env.VAULT,item.name))
    if(item.name===day) {
      const bytes=await usage(env.VAULT)
      await env.DB.prepare(`INSERT INTO portal_storage_health
        (source,checked_at,result,drive_free,drive_total,archive_bytes,last_success_at)
        VALUES ('cloud',unixepoch(),'verified',?,?,?,unixepoch())
        ON CONFLICT(source) DO UPDATE SET checked_at=excluded.checked_at,result=excluded.result,
          drive_free=excluded.drive_free,drive_total=excluded.drive_total,archive_bytes=excluded.archive_bytes,
          last_success_at=excluded.last_success_at`).bind(free,total,bytes).run()
    }
    await env.VAULT.prepare('UPDATE vault_files SET replicated_at=unixepoch() WHERE name=? AND digest=?')
      .bind(item.name,item.digest).run()
  } catch {
    await env.DB.prepare(`INSERT INTO portal_storage_health(source,checked_at,result)
      VALUES ('cloud',unixepoch(),'drive_error')
      ON CONFLICT(source) DO UPDATE SET checked_at=excluded.checked_at,result=excluded.result,
        drive_free=NULL,drive_total=NULL,archive_bytes=NULL`).run()
    throw invalid()
  }
}

const worker = {
  async scheduled(event: ScheduledController,env: Bindings) {
    const date=new Date(event.scheduledTime)
    await runBackup(env,date)
    await copyOffsite(env,date)
  },
}
export default worker
