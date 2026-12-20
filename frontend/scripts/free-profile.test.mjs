import { expect, it } from 'vitest'
import { checkProfile } from './free-profile.mjs'

const allowed = {
  name: 'hsu-family-staging', main: 'edge/index.ts', workers_dev: true, preview_urls: false, send_metrics: false,
  compatibility_date: '2026-11-13',
  vars: { PORTAL_ORIGIN: 'https://hsu-family-staging.example.workers.dev', ACCESS_ISSUER: 'https://demo.cloudflareaccess.com', ACCESS_AUDIENCE: 'a'.repeat(64) },
  assets: { directory: './dist-spa', not_found_handling: 'single-page-application', run_worker_first: ['/api', '/api/*'] },
  d1_databases: [{ binding: 'DB', database_name: 'hsu-family-staging', database_id: '81110000-0000-4000-8000-000000000001', migrations_dir: 'edge/migrations' }],
}

it('只允許私人站與單一 D1；不接受新增服務、預覽、替代資料庫或付費網域', () => {
  expect(checkProfile(allowed)).toBe(true)
  for (const change of [{ r2_buckets: [] }, { images: {} }, { send_email: [] }, { routes: [] }, { triggers: {} },
    { preview_urls: true }, { env: {} }, { d1_databases: [...allowed.d1_databases, ...allowed.d1_databases] },
    { vars: { ...allowed.vars, PORTAL_ORIGIN: 'https://family.example.org' } }]) {
    expect(checkProfile({ ...allowed, ...change })).toBe(false)
  }
})
