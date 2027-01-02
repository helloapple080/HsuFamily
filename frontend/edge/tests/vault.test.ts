// @vitest-environment node
import { generateKeyPairSync, createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { compactDecrypt } from 'jose'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import { expect, it } from 'vitest'
import { runBackup, readObject, copyOffsite, type Bindings } from '../vault'

const keys=generateKeyPairSync('rsa',{modulusLength:3072})
const recipient=keys.publicKey.export({type:'spki',format:'der'}).toString('base64')
const date = new Date('2027-01-02T01:17:00Z')
const revision = 'f71fccd4-265e-41db-8c20-dff7611fbf7e'
const user = '8b8129bf-c62c-4fc7-9949-639941ca9243'
it('沒有專用授權不對外傳送，異地失敗不損壞站內快照，重試成功才列為已核對',async()=>{
  const {env,dispose}=await fixture()
  try{
    await runBackup(env,date)
    const sent:string[]=[]
    const transfer=async (_:unknown,file:{name:string},payload:string)=>{
      sent.push(file.name)
      expect(payload).not.toContain('owner@example.test')
      return {free:123,total:345}
    }
    await copyOffsite(env,date,transfer)
    expect(sent).toHaveLength(0)
    const linked={...env,DRIVE_FOLDER_ID:'test',DRIVE_CLIENT_ID:'test',DRIVE_CLIENT_SECRET:'test',DRIVE_REFRESH_TOKEN:'test'}
    const status=()=>env.DB.prepare("SELECT result FROM portal_storage_health WHERE source='cloud'").first('result')
    await expect(copyOffsite(linked,date,async()=>{throw new Error()})).rejects.toThrow()
    expect(await status()).toBe('drive_error')
    await copyOffsite(linked,date,transfer)
    await copyOffsite(linked,date,transfer)
    expect(sent).toEqual(['day/2027-01-02'])
    expect(await status()).toBe('verified')
  }finally{await dispose()}
},15000)
async function fixture() {
  const proxy=await getPlatformProxy<Bindings>({configPath:'wrangler.vault.jsonc',persist:false})
  const env={...proxy.env, ARCHIVE_RECIPIENT:recipient}
  const root=new URL('../migrations/',import.meta.url)
  for (const name of (await readdir(root)).filter(n=>/^000[1-8]_.*\.sql$/.test(n)).sort()) {
    const sql=await readFile(new URL(name,root),'utf8')
    await env.DB.batch(unstable_splitSqlQuery(sql).map(s=>env.DB.prepare(s)))
  }
  const sql=await readFile(new URL('../vault-schema/0001_vault.sql',import.meta.url),'utf8')
  await env.VAULT.batch(unstable_splitSqlQuery(sql).map(s=>env.VAULT.prepare(s)))
  await env.DB.prepare("INSERT INTO portal_access(id,email,role) VALUES (?, 'owner@example.test','Admin')").bind(user).run()
  return {env, dispose:proxy.dispose}
}

it('沒有 HTTP 入口或 Mac，台北同日重試只產生一份可解密的快照',async()=>{
  const {env,dispose}=await fixture()
  try{
    await runBackup(env,date)
    await runBackup(env,date)
    expect(await env.VAULT.prepare("SELECT count(*) n FROM vault_files").first('n')).toBe(1)
    const raw=await readObject(env.VAULT,'day/2027-01-02')
    expect(raw).not.toContain('owner@example.test')
    const {plaintext}=await compactDecrypt(raw,keys.privateKey)
    const data=JSON.parse(new TextDecoder().decode(plaintext))
    expect(data.tables.portal_access[0].id).toBe(user)
    expect(await env.DB.prepare("SELECT result FROM portal_storage_health WHERE source='vault'").first('result')).toBe('verified')
    await runBackup(env,new Date('2027-01-02T16:01:00Z'))
    expect(await env.VAULT.prepare("SELECT count(*) n FROM vault_files").first('n')).toBe(2)
  } finally {await dispose()}
},15000)

it('找不到媒體時不發布成功；重試逐筆封存，保留原始暫存，竄改則還原失敗',async()=>{
  const {env,dispose}=await fixture()
  try{
    const raw='protected-image'
    const hash=createHash('sha256').update(raw).digest('hex')
    await env.DB.prepare("INSERT INTO portal_originals VALUES (?,?,?,'ready')").bind(revision,raw.length,hash).run()
    await expect(runBackup(env,date)).rejects.toThrow()
    expect(await env.DB.prepare("SELECT result FROM portal_storage_health WHERE source='vault'").first('result')).toBe('failed')
    await env.FAMILY_MEDIA.put('original/'+revision,raw)
    await runBackup(env,date)
    await runBackup(env,date)
    expect(await readObject(env.VAULT,'original/'+revision)).toBe(raw)
    expect(await env.DB.prepare("SELECT sha256 FROM portal_vault_receipts WHERE revision=?").bind(revision).first('sha256')).toBe(hash)
    expect(await env.FAMILY_MEDIA.get('original/'+revision)).toBe(raw)
    await env.VAULT.prepare("UPDATE vault_parts SET data='corrupted'").run()
    await expect(readObject(env.VAULT,'day/2027-01-02')).rejects.toThrow()
  }finally{await dispose()}
},15000)
