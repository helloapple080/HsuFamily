import { expect, it } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { checkProfile } from './free-profile.mjs'

const allowed = {
  name: 'hsu-family-staging', main: 'edge/index.ts', workers_dev: true, preview_urls: false, send_metrics: false,
  compatibility_date: '2026-11-13',
  vars: { PORTAL_ORIGIN: 'https://hsu-family-staging.example.workers.dev', ACCESS_ISSUER: 'https://demo.cloudflareaccess.com', ACCESS_AUDIENCE: 'a'.repeat(64) },
  assets: { directory: './dist-spa', not_found_handling: 'single-page-application', run_worker_first: ['/api', '/api/*'] },
  d1_databases: [{ binding: 'DB', database_name: 'hsu-family-staging', database_id: '81110000-0000-4000-8000-000000000001', migrations_dir: 'edge/migrations' }],
}

it('僅可選用一個私人照片 KV 與指定服務識別，不接受明文密鑰', () => {
  const kv = { binding: 'FAMILY_MEDIA', id: 'b'.repeat(32) }
  const vars = { ...allowed.vars, REMINDER_CLIENT_ID: '1'.repeat(32) + '.access' }
  expect(checkProfile({ ...allowed, vars, kv_namespaces: [kv] })).toBe(true)
  expect(checkProfile({ ...allowed, kv_namespaces: [kv, kv] })).toBe(false)
  expect(checkProfile({ ...allowed, kv_namespaces: [{ ...kv, remote: true }] })).toBe(false)
  expect(checkProfile({ ...allowed, vars: { ...vars, SECRET: 'blocked' } })).toBe(false)
})

it('只允許私人站與單一 D1；不接受額外服務、預覽、替代資料庫或付費網域', () => {
  expect(checkProfile(allowed)).toBe(true)
  for (const change of [{ r2_buckets: [] }, { images: {} }, { send_email: [] }, { routes: [] }, { triggers: {} },
    { preview_urls: true }, { env: {} }, { d1_databases: [...allowed.d1_databases, ...allowed.d1_databases] },
    { vars: { ...allowed.vars, PORTAL_ORIGIN: 'https://family.example.org' } }]) {
    expect(checkProfile({ ...allowed, ...change })).toBe(false)
  }
})

it('原圖備份僅允許 RSA-3072 DER SPKI 公鑰，不接受私鑰或無效設定', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 })
  const valid = (value) => checkProfile({ ...allowed, vars: { ...allowed.vars, ARCHIVE_RECIPIENT: value } })
  expect(valid(publicKey.export({ type: 'spki', format: 'der' }).toString('base64'))).toBe(true)
  expect(valid(privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'))).toBe(false)
  expect(valid(Buffer.alloc(422).toString('base64'))).toBe(false)
})
