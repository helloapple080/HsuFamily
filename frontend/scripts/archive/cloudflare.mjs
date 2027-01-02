import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const exec = promisify(execFile)
const cwd = fileURLToPath(new URL('../../',import.meta.url))
const binding = ['--binding','FAMILY_MEDIA']

export async function wrangler(args, vault = false) {
  const logs = await mkdtemp(join(tmpdir(),'family-logs-'))
  try {
    const {stdout} = await exec(process.execPath, [
      'node_modules/wrangler/bin/wrangler.js', ...args, '--remote', '--config',
      vault ? 'wrangler.vault.local.jsonc' : 'wrangler.staging.local.jsonc',
    ], {cwd, env:{...process.env,WRANGLER_LOG_PATH:logs,WRANGLER_SEND_METRICS:'false',CI:'true'},
      encoding:'buffer',timeout:180000,maxBuffer:26*1024*1024})
    return stdout
  } catch {
    throw new Error('Cloudflare 作業失敗，請核對授權與額度')
  } finally {
    await rm(logs,{recursive:true,force:true})
  }
}

export async function exportSql(run = wrangler) {
  const dir = await mkdtemp(join(tmpdir(),'family-sql-'))
  const pipe = join(dir,'database.pipe')
  const controller = new AbortController()
  try {
    await exec('mkfifo',['-m','600',pipe])
    const read = exec('/bin/cat',[pipe],{
      signal:controller.signal,timeout:190000,encoding:'buffer',maxBuffer:128*1024*1024,
    })
    const [{stdout}] = await Promise.all([read, run(['d1','export','DB','--output',pipe])])
    if (!stdout.length) throw new Error('匯出為空')
    return stdout
  } finally {
    controller.abort()
    await rm(dir,{recursive:true,force:true})
  }
}

// Wrangler CLI 無參數綁定介面，遠端條件限固定長度、嚴格允許清單的識別碼及雜湊。
function predicate({revision,sha256}) {
  if(typeof revision !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(revision)
    || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error('原圖識別不符')
  return "revision='"+revision+"' AND sha256='"+sha256+"'"
}

export function operations(run = wrangler) {
  async function query(sql) {
    const [response] = JSON.parse((await run(['d1','execute','DB','--json','--command',sql])).toString())
    if (!response?.success || !Array.isArray(response.results)) throw new Error('D1 回應失敗')
    return response.results
  }
  const readKv = key => {
    if (!/^(original|gallery)\/[a-f0-9-]{36}$/.test(key)) throw new Error('照片路徑錯誤')
    return run(['kv','key','get',key,...binding])
  }
  return {
    readKv,
    async reconcile(checkOriginal) {
      const rows = await query("SELECT revision,sha256,bytes,state FROM portal_originals WHERE state <> 'archived'")
      for (const row of rows) {
        if (row.state !== 'pending') continue
        const id = predicate(row)
        const raw = await readKv('original/'+row.revision)
        if (row.bytes !== raw.length || createHash('sha256').update(raw).digest('hex') !== row.sha256) {
          throw new Error('暫存不完整')
        }
        await checkOriginal(row.revision,raw)
        await query("UPDATE portal_originals SET state='ready' WHERE state='pending' AND "+id)
      }
      return rows.length > 0
    },
    async release(originals) {
      for (const obj of originals) {
        const id = predicate(obj)
        const locked = await query("UPDATE portal_originals SET state='removing' WHERE state IN ('ready','removing') AND "+id+
          " AND EXISTS (SELECT 1 FROM portal_vault_receipts WHERE "+id+") RETURNING revision")
        if (!locked.length) continue
        if (locked.length !== 1 || locked[0].revision !== obj.revision) throw new Error('暫存版本不符')
        await run(['kv','key','delete','original/'+obj.revision,...binding])
        await query("UPDATE portal_originals SET state='archived' WHERE state='removing' AND "+id)
      }
    },
    async health(result,usage,preview) {
      if (!['local','verified','drive_error','failed'].includes(result)) throw new Error('狀態不明')
      const stats=[usage?.free,usage?.total,usage?.bytes,preview?.expired,preview?.bytes].map(n=>{
        if(n === undefined) return 'NULL'
        if(!Number.isSafeInteger(n)||n<0) throw new Error('統計錯誤')
        return n
      })
      await query(`INSERT INTO portal_storage_health(source,checked_at,result,drive_free,drive_total,
        archive_bytes,candidates,reclaim_bytes,last_success_at)
        VALUES ('mac',unixepoch(),'${result}',${stats.join(',')},${result==='verified'?'unixepoch()':'NULL'})
        ON CONFLICT(source) DO UPDATE SET checked_at=excluded.checked_at,result=excluded.result,
        drive_free=excluded.drive_free,drive_total=excluded.drive_total,archive_bytes=excluded.archive_bytes,
        candidates=excluded.candidates,reclaim_bytes=excluded.reclaim_bytes,
        last_success_at=coalesce(excluded.last_success_at,last_success_at)`)
    },
    async status(result) {
      if (!['local','verified','drive_error','failed'].includes(result)) throw new Error('狀態不明')
      await query("INSERT OR REPLACE INTO portal_archive_status(id,checked_at,result) VALUES (1,unixepoch(),'"+result+"')")
    },
  }
}
