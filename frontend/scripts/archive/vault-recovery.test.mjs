import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, createHash } from 'node:crypto'
import { CompactEncrypt } from 'jose'
import { recover, profile, fromDownload } from './vault-recovery.mjs'
import { readFile, mkdtemp, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const keys=generateKeyPairSync('rsa',{modulusLength:3072})
const date='2027-01-02'
const day='day/'+date
const revision='22bcaac3-354e-491f-8936-670e0614498c'
const digest=data=>createHash('sha256').update(data).digest('hex')
const seal=(kid,data)=>new CompactEncrypt(Buffer.from(data))
  .setProtectedHeader({alg:'RSA-OAEP-256',enc:'A256GCM',kid,cty:'image/jpeg'}).encrypt(keys.publicKey)

test('Drive 下載副本在沒有任何雲端設定時仍能還原到新目錄，拒絕重用目錄或連結',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'family-copy-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const tables={portal_access:[],portal_records:[],portal_household_notes:[],portal_photos:[],
    portal_reminders:[],portal_gallery:[],portal_originals:[]}
  const snapshot={version:1,day,at:date+'T00:00:00Z',tables,files:[]}
  const path=join(dir,'day-'+date+'.jwe')
  await writeFile(path,await seal(day,JSON.stringify(snapshot)))
  const out=join(dir,'offline')
  const read=fromDownload(dir)
  const opts={date,read,out,key:keys.privateKey}
  assert.deepEqual(await recover(opts),{rows:0,media:0})
  assert.deepEqual(JSON.parse(await readFile(join(out,'snapshot.json'),'utf8')),snapshot)
  assert.equal((await readFile(join(out,'portal.sqlite'))).subarray(0,6).toString(),'SQLite')
  await assert.rejects(recover(opts))
  await symlink(path,join(dir,'day-2027-01-01.jwe'))
  await assert.rejects(read('day/2027-01-01'))
  await assert.rejects(read('../untrusted'))
})

test('備援設定只能引用本站 DB、KV 和另一個專用 D1，沒有外部入口',async()=>{
  const template=JSON.parse(await readFile('wrangler.vault.jsonc','utf8'))
  const primary={d1_databases:[template.d1_databases[0]],kv_namespaces:template.kv_namespaces,
    vars:{ARCHIVE_RECIPIENT:keys.publicKey.export({type:'spki',format:'der'}).toString('base64')}}
  const good=profile(primary,'f71fccd4-265e-41db-8c20-dff7611fbf7e',template)
  assert.equal(good.workers_dev,false)
  assert.equal(good.d1_databases[1].database_name,'hsu-family-vault')
  assert.throws(()=>profile(primary,primary.d1_databases[0].database_id,template))
  assert.throws(()=>profile(primary,'bogus',template))
})

test('只讀還原驗證表、日期、外鍵與原圖，拒絕缺件、對調與損毀',async()=>{
  const encrypted=await seal(revision,'original')
  const media={name:'original/'+revision,digest:digest(encrypted),bytes:encrypted.length}
  const tables={portal_access:[{id:revision,email:'owner@example.test',role:'Admin',active:1}],
    portal_records:[],portal_household_notes:[],portal_photos:[],portal_reminders:[],portal_gallery:[],
    portal_originals:[{revision,sha256:media.digest,bytes:media.bytes,state:'archived'}]}
  const snapshot={version:1,day,at:date+'T00:00:00Z',tables,files:[media]}
  const run=(data,raw=encrypted,kid=day)=>recover({date,key:keys.privateKey,
    read:async name=>name===day ? seal(kid,JSON.stringify(data)) : raw})
  assert.deepEqual(await run(snapshot),{rows:2,media:1})
  await assert.rejects(run(snapshot,'wrong'))
  await assert.rejects(run(snapshot,encrypted,'day/2027-01-01'))
  await assert.rejects(run({...snapshot,files:[]}))
  await assert.rejects(run({...snapshot,tables:{...tables,portal_access:undefined}}))
  await assert.rejects(run({...snapshot,tables:{...tables,portal_access:[{}]}}))
})
