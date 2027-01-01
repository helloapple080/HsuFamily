import { z } from 'zod'
import { createPublicKey } from 'node:crypto'

function isRecipient(value) {
  try {
    const key = createPublicKey({ key: Buffer.from(value, 'base64'), format: 'der', type: 'spki' })
    return key.asymmetricKeyType === 'rsa' && key.asymmetricKeyDetails.modulusLength === 3072 &&
      key.export({ type: 'spki', format: 'der' }).toString('base64') === value
  } catch { return false }
}

// 採允許清單：未知服務、路由及環境覆寫一律交給維運者先確認。
const profile = z.strictObject({
  $schema: z.string().optional(),
  name: z.literal('hsu-family-staging'), main: z.literal('edge/index.ts'),
  compatibility_date: z.iso.date(), workers_dev: z.literal(true), preview_urls: z.literal(false), send_metrics: z.literal(false),
  vars: z.strictObject({
    PORTAL_ORIGIN: z.string().regex(/^https:\/\/hsu-family-staging\.[a-z0-9-]+\.workers\.dev$/),
    ACCESS_ISSUER: z.string().regex(/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/),
    ACCESS_AUDIENCE: z.string().regex(/^[0-9a-f]{64}$/),
    REMINDER_CLIENT_ID: z.string().regex(/^[a-f0-9]{32}\.access$/).optional(),
    ARCHIVE_RECIPIENT: z.base64().max(600).refine(isRecipient).optional(),
  }),
  kv_namespaces: z.tuple([z.strictObject({
    binding: z.literal('FAMILY_MEDIA'), id: z.string().regex(/^[0-9a-f]{32}$/),
  })]).optional(),
  assets: z.strictObject({
    directory: z.literal('./dist-spa'), not_found_handling: z.literal('single-page-application'),
    run_worker_first: z.tuple([z.literal('/api'), z.literal('/api/*')]),
  }),
  d1_databases: z.tuple([z.strictObject({
    binding: z.literal('DB'), database_name: z.literal('hsu-family-staging'),
    database_id: z.uuid(), migrations_dir: z.literal('edge/migrations'),
  })]),
})

export function checkProfile(config) {
  return profile.safeParse(config).success
}
