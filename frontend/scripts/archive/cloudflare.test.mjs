import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { exportSql, operations } from './cloudflare.mjs'

const revision = 'ba5d1765-888c-4268-a74c-d5a72f312345'
const raw = Buffer.from('fake')
const sha256 = createHash('sha256').update(raw).digest('hex')
const pending = {revision, sha256, bytes:raw.length, state:'pending'}

test('透過專用管線取得 SQL，不可把 CLI 訊息混入', async () => {
  const sql = await exportSql(async args => {
    await writeFile(args.at(-1), 'SELECT 42;')
    return Buffer.from('not sql')
  })
  assert.equal(sql.toString(),'SELECT 42;')
  await assert.rejects(exportSql(async () => { throw Error('unavailable') }))
})

test('只清理版本與摘要符合、狀態鎖定成功的原圖', async () => {
  const commands = []
  const api = operations(async args => {
    commands.push(args)
    return Buffer.from(JSON.stringify([{success:true, results: [{revision}]}]))
  })
  await api.release([{revision,sha256}])
  assert.match(commands[0].join(' '), /removing.+sha256/)
  assert.match(commands[0].join(' '), /portal_vault_receipts.*sha256/s)
  assert.deepEqual(commands[1],['kv','key','delete','original/'+revision,'--binding','FAMILY_MEDIA'])
  assert.match(commands[2].join(' '),/archived/)
  await assert.rejects(api.release([{revision:"bad'",sha256}]))
  assert.equal(commands.length,3)
})

test('回報容量只接受整數，不抹去上次成功日期', async () => {
  const sql = []
  const api = operations(async args => {
    sql.push(args.at(-1))
    return Buffer.from('[{"success":true,"results":[]}]')
  })
  await api.health('verified',{free:5,total:10,bytes:4},{expired:2,bytes:1})
  await api.health('failed')
  assert.match(sql[0],/5,10,4,2,1/)
  assert.match(sql[1],/coalesce\(excluded.last_success_at,last_success_at\)/i)
  await assert.rejects(api.health('verified',{free:'0);--',total:10,bytes:4}))
  assert.equal(sql.length,2)
})

test('鎖定失敗或已歸檔不再動 KV',async () => {
  let calls=0
  const api = operations(async () => {
    calls++
    return Buffer.from('[{"success":true,"results":[]}]')
  })
  await api.release([{revision,sha256}])
  assert.equal(calls,1)
})

test('未完成的暫存只在長度、摘要與解密都正確時轉為 ready',async () => {
  for (const broken of ['corrupt','invalid','ok']) {
    const calls = []
    const api = operations(async args => {
      calls.push(args)
      if(args[0]==='kv') return broken==='corrupt' ? Buffer.from('test') : raw
      return Buffer.from(JSON.stringify([{success:true,results:[pending]}]))
    })
    const check = async () => {if (broken==='invalid') throw new Error()}
    if (broken==='ok') {
      assert.equal(await api.reconcile(check),true)
      assert.match(calls.at(-1).join(' '),/UPDATE.+ready/)
    } else {
      await assert.rejects(api.reconcile(check))
      assert.equal(calls.length,2)
    }
  }
})
