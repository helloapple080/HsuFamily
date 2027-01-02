import { z } from 'zod'
import { archivePublicKey, galleryLimits, originalLimits, originalTypes } from '@/lib/hosted/photo-contract'
import { portalResponse } from './http'
import { LimitExceeded, readBounded } from './photos'

// 暫存中及移除中的原圖仍占 KV 空間；歸檔後只保留 D1 索引。
export const galleryUsage = `SELECT (SELECT coalesce(sum(bytes), 0) FROM portal_gallery) +
  (SELECT coalesce(sum(bytes), 0) FROM portal_originals WHERE state <> 'archived') AS usedBytes`
const evidence = `SELECT checked_at,result FROM portal_archive_status WHERE id=1
  UNION ALL SELECT checked_at,result FROM portal_storage_health WHERE source='cloud'`
const fresh = "result='verified' AND checked_at BETWEEN unixepoch()-172800 AND unixepoch()"
const recentVerification = `SELECT 1 FROM (${evidence}) WHERE ${fresh}`
export const archiveStatus = `SELECT checked_at AS checkedAt,result FROM (${evidence})
  ORDER BY (${fresh}) DESC,checked_at DESC LIMIT 1`

export async function activeRecipient(recipient?: string) {
  if (!recipient) return
  try {
    await archivePublicKey(recipient)
    return recipient
  } catch { return undefined }
}

const header = z.strictObject({
  alg: z.literal('RSA-OAEP-256'), enc: z.literal('A256GCM'), kid: z.uuid(), cty: z.enum(originalTypes),
})

// Worker 只有公鑰，只能核對封裝和版本。離線端持私鑰才可驗證認證標籤及原圖。
function validEnvelope(bytes: Uint8Array, revision: string) {
  const text = new TextDecoder().decode(bytes)
  if (text.length !== bytes.length) return false
  const parts = text.split('.', 6)
  if (parts.length !== 5) return false
  const [protectedHeader, key, iv, data, tag] = parts
  if (protectedHeader.length > 512 || key.length !== 512 || iv.length !== 16 || tag.length !== 22 ||
      data.length > Math.ceil(originalLimits.plain * 4 / 3)) return false
  for (const part of parts) {
    const remainder = part.length % 4
    if (!part || remainder === 1 || /[^A-Za-z0-9_-]/.test(part) ||
      (remainder === 2 && !/[AQgw]$/.test(part)) || (remainder === 3 && !/[AEIMQUYcgkosw048]$/.test(part))) return false
  }
  try {
    const parsed = header.safeParse(JSON.parse(atob(protectedHeader.replace(/-/g, '+').replace(/_/g, '/'))))
    return parsed.success && parsed.data.kid === revision
  } catch { return false }
}

export async function stageOriginal(request: Request, db: D1Database, kv: KVNamespace, kind: string, id: string,
  slot: number, revision: string, recipient?: string) {
  if (!await activeRecipient(recipient)) return portalResponse(503, '原圖備份尚未設定')
  // 舊分頁不可把原圖加密給已停用的公鑰；備份停擺時不可累積新的暫存。
  if (request.headers.get('X-Archive-Recipient') !== recipient) return portalResponse(409, '備份設定已變更，請重新載入')
  if (!await db.prepare(recentVerification).first()) return portalResponse(503, '雲端備份尚未通過近期驗證')
  const invalid = () => portalResponse(415, '請提供與照片版本相符的加密原圖')
  if (request.headers.get('Content-Type') !== 'application/jose') return invalid()
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = await readBounded(request, originalLimits.encrypted)
  } catch (error) {
    if (error instanceof LimitExceeded) return portalResponse(413, '加密原圖太大')
    throw error
  }
  if (!validEnvelope(bytes, revision)) return invalid()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  // 版本、額度與占位以同一 SQL 判斷。預覽若正在移除，便不能補寫原圖。
  const reserved = await db.prepare(`INSERT INTO portal_originals (revision, bytes, sha256)
    SELECT revision, ?, ? FROM portal_gallery
    WHERE kind = ? AND record_id = ? AND slot = ? AND revision = ? AND state = 'ready'
      AND EXISTS (${recentVerification}) AND (${galleryUsage}) + ? <= ?
    ON CONFLICT DO NOTHING RETURNING revision`)
    .bind(bytes.length, sha256, kind, id, slot, revision, bytes.length, galleryLimits.stop).first()
  if (!reserved) {
    const used = await db.prepare(galleryUsage).first<number>('usedBytes')
    return used === null || used + bytes.length > galleryLimits.stop ? portalResponse(507, '家庭照片已達安全容量')
      : portalResponse(409, '照片版本已變更或已有原圖，請重新載入')
  }
  // 即使 KV 寫入或 D1 確認中斷也不能覆寫或刪除；保留 pending 供離線核對。
  await kv.put('original/' + revision, bytes)
  const ready = await db.prepare(`UPDATE portal_originals SET state = 'ready'
    WHERE revision = ? AND state = 'pending' AND sha256 = ? RETURNING revision, state`).bind(revision, sha256).first()
  return ready ? portalResponse(201, '原圖已暫存，等待歸檔', ready) : portalResponse(503, '請核對原圖狀態')
}
