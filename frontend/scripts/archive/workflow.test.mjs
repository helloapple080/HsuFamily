import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { CompactEncrypt } from 'jose'
import { archive, originalReader, isFull, restore } from './workflow.mjs'

const revision = 'ba5d1765-888c-4268-a74c-d5a72f312345'
const sha256 = 'a'.repeat(64)
const files = ['db.age', 'photo.age', 'manifest.age']
const originals = [{ revision, sha256 }]

function fixture() {
  const events = []
  const stub = (event, result) => async () => { events.push(event); return result }
  const services = {
    snapshot: stub('snapshot', { files, manifest: files.at(-1) }),
    verify: stub('verify', { files, originals }),
    syncDrive: stub('sync'),
    fetchDrive: async ({files}) => events.push(files.join(',')),
    listFiles: stub('list', files),
    release: stub('release'),
  }
  return { events, services }
}

test('本地模式不連 Drive、不移除暫存', async () => {
  const {services, events} = fixture()
  assert.equal((await archive(services, { cloud: false })).result, 'local')
  assert.deepEqual(events, ['snapshot','verify'])
})

test('下載後驗證成功才可清理已備份的暫存原圖', async () => {
  const {services, events} = fixture()
  const result = await archive(services, { cloud:true })
  assert.equal(result.result, 'verified')
  assert.deepEqual(events, ['snapshot','verify','sync','manifest.age','list','db.age,photo.age','verify','release'])
})

test('空間不足或雲端還原不符就保留 KV', async () => {
  for (const broken of ['syncDrive','fetchDrive','verify']) {
    const {services, events} = fixture()
    let count = 0
    services[broken] = async () => {
      if (broken === 'verify' && !count++) return {files, originals}
      throw new Error('test')
    }
    await assert.rejects(archive(services, {cloud:true}), /drive_error/)
    assert.ok(!events.includes('release'))
  }
})

test('雲端還原演練只讀、不執行清理', async () => {
  const {services,events} = fixture()
  await restore(services, {manifest:'manifest.age'})
  assert.deepEqual(events, ['manifest.age','list','db.age,photo.age','verify'])
})

test('以台北的星期日或超過七天尚未成功完整備份為準', () => {
  const last = '2027-01-01T00:00:00Z'
  assert.equal(isFull(new Date('2027-01-02T16:00:00Z'),last), true)
  assert.equal(isFull(new Date('2027-01-02T15:59:00Z'),last), false)
  assert.equal(isFull(new Date('2027-01-08T00:00:00Z'),last), true)
  assert.equal(isFull(new Date(),undefined),true)
})

test('原圖解密綁定版本、格式及金鑰，拒絕竄改與冒用', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa',{ modulusLength:3072 })
  const read = originalReader(privateKey)
  const data = Buffer.from('ffd8ffe0abcdffd9','hex')
  const encrypt = (cty) => new CompactEncrypt(data)
    .setProtectedHeader({alg:'RSA-OAEP-256',enc:'A256GCM',kid:revision,cty}).encrypt(publicKey)
  const raw = Buffer.from(await encrypt('image/jpeg'))
  assert.deepEqual(await read(revision, raw), data)
  await assert.rejects(read('wrong', raw))
  await assert.rejects(read(revision, Buffer.from(await encrypt('text/html'))))
  raw[raw.length-4] ^= 1
  await assert.rejects(read(revision,raw))
})
